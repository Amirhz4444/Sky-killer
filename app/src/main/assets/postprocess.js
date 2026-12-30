/* Cinematic HDR Post-Processing Chain for AsemanNavard 3D
 * Order:
 *   1. Linear HDR Scene (+ Volumetric Clouds) -> hdrTarget (RGBA16F when supported)
 *   2. Soft-knee Bright-Pass Extract (quarter-res, Karis anti-firefly) -> bloomA
 *   3. Separable Gaussian Blur (H -> bloomB, V -> bloomA) for soft optical glow only on truly bright pixels
 *   4. Master Final Pass -> Screen:
 *        - Per-pixel camera-velocity motion blur (reprojected from scene depth + forward scroll),
 *          smoothly masked around the player jet so the aircraft stays razor-sharp
 *        - Subtle HDR bloom composite
 *        - ACES Filmic tone mapping
 *        - Subtle cinematic color grading (cool teal shadows, warm golden highlights)
 *        - Light elliptical vignette
 *        - Fine animated film grain
 *        - Linear -> sRGB encoding */
(function () {
  function canUseHalfFloatRT(renderer) {
    if (!renderer || !renderer.capabilities || !renderer.capabilities.isWebGL2) {
      return false;
    }
    const gl = renderer.getContext();
    const ext = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    if (!ext) return false;

    // Tiny completeness probe so unsupported mobile GPUs/emulators safely fall back
    try {
      const fb = gl.createFramebuffer();
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fb);
      return status === gl.FRAMEBUFFER_COMPLETE;
    } catch (e) {
      return false;
    }
  }

  function createPostProcessor(renderer) {
    const isHDR = canUseHalfFloatRT(renderer);
    const rtType = isHDR ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // Full-res linear HDR composite target (receives fullscreen composite pass — needs no depth buffer)
    const hdrTarget = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    // Quarter-res ping-pong targets for ultra-smooth, low-cost soft bloom
    const bloomOpts = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    const bloomA = new THREE.WebGLRenderTarget(2, 2, bloomOpts);
    const bloomB = new THREE.WebGLRenderTarget(2, 2, bloomOpts);

    // Fallback 1x1 depth texture if volumetric clouds are unavailable (WebGL1)
    const fallbackDepthTex = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    fallbackDepthTex.needsUpdate = true;

    // -------------------------------------------------------------------------
    // Pass A: Soft-Knee Bright Extract (with Karis anti-firefly weighting)
    // -------------------------------------------------------------------------
    const brightMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        tInput: { value: hdrTarget.texture },
        uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
        uThreshold: { value: isHDR ? 0.92 : 0.76 },
        uKnee: { value: isHDR ? 0.46 : 0.24 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tInput;
        uniform vec2 uTexel;
        uniform float uThreshold;
        uniform float uKnee;

        float luma(vec3 c) {
          return dot(c, vec3(0.2126, 0.7152, 0.0722));
        }

        // 4-tap box downsample with Karis average suppresses single-pixel spark shimmering
        vec3 sampleBox(vec2 uv) {
          vec2 o = uTexel * 0.5;
          vec3 c0 = max(texture2D(tInput, uv + vec2(-o.x, -o.y)).rgb, vec3(0.0));
          vec3 c1 = max(texture2D(tInput, uv + vec2( o.x, -o.y)).rgb, vec3(0.0));
          vec3 c2 = max(texture2D(tInput, uv + vec2(-o.x,  o.y)).rgb, vec3(0.0));
          vec3 c3 = max(texture2D(tInput, uv + vec2( o.x,  o.y)).rgb, vec3(0.0));
          float w0 = 1.0 / (1.0 + luma(c0));
          float w1 = 1.0 / (1.0 + luma(c1));
          float w2 = 1.0 / (1.0 + luma(c2));
          float w3 = 1.0 / (1.0 + luma(c3));
          return (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(w0 + w1 + w2 + w3, 0.0001);
        }

        void main() {
          vec3 col = sampleBox(vUv);
          float br = max(col.r, max(col.g, col.b));
          float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
          soft = (soft * soft) / max(4.0 * uKnee, 0.0001);
          float contrib = max(soft, br - uThreshold) / max(br, 0.0001);
          // Clamp extreme sun core bursts so bloom stays silky rather than flooding screen
          vec3 outCol = min(col * max(contrib, 0.0), vec3(3.2));
          gl_FragColor = vec4(outCol, 1.0);
        }
      `,
    });

    // -------------------------------------------------------------------------
    // Pass B: Separable 9-tap Gaussian Blur
    // -------------------------------------------------------------------------
    const blurMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        tInput: { value: bloomA.texture },
        uDir: { value: new THREE.Vector2(1 / 160, 0) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tInput;
        uniform vec2 uDir;

        void main() {
          vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
          sum += texture2D(tInput, vUv + uDir * 1.384615).rgb * 0.316216;
          sum += texture2D(tInput, vUv - uDir * 1.384615).rgb * 0.316216;
          sum += texture2D(tInput, vUv + uDir * 3.230769).rgb * 0.070270;
          sum += texture2D(tInput, vUv - uDir * 3.230769).rgb * 0.070270;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    // -------------------------------------------------------------------------
    // Pass C: Final Cinematic Master Pass
    // (Per-pixel Motion Blur -> Soft Bloom -> ACES -> Teal/Warm Grade -> Vignette -> Grain -> sRGB)
    // -------------------------------------------------------------------------
    const finalMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        tHdr: { value: hdrTarget.texture },
        tBloom: { value: bloomA.texture },
        tDepth: { value: fallbackDepthTex },
        uHasDepth: { value: 0.0 },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uNear: { value: 0.5 },
        uFar: { value: 650.0 },
        uScrollDeltaZ: { value: 0.0 },
        uPlayerUv: { value: new THREE.Vector2(0.5, 0.45) },
        uPlayerDist: { value: 16.0 },
        uExposure: { value: 1.08 },
        uBloomStrength: { value: isHDR ? 0.29 : 0.22 },
        uMotionStrength: { value: 0.52 },
        uNightMix: { value: 0.0 },
        uTime: { value: 0.0 },
        uResolution: { value: new THREE.Vector2(1280, 720) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;

        uniform sampler2D tHdr;
        uniform sampler2D tBloom;
        uniform sampler2D tDepth;
        uniform float uHasDepth;
        uniform mat4 uInvViewProj;
        uniform mat4 uPrevViewProj;
        uniform float uNear;
        uniform float uFar;
        uniform float uScrollDeltaZ;
        uniform vec2 uPlayerUv;
        uniform float uPlayerDist;
        uniform float uExposure;
        uniform float uBloomStrength;
        uniform float uMotionStrength;
        uniform float uNightMix;
        uniform float uTime;
        uniform vec2 uResolution;

        float linDepth(float z) {
          float zNdc = z * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
        }

        vec3 acesFilm(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        // Fast monochrome hash grain keyed to pixel + animated frame seed
        float filmGrain(vec2 p, float t) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031 + t * 0.0173);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z) - 0.5;
        }

        void main() {
          vec3 baseCol = texture2D(tHdr, vUv).rgb;
          vec3 hdr = baseCol;

          // 1. Per-pixel camera-velocity motion blur (player jet stays razor-sharp)
          if (uHasDepth > 0.5 && uMotionStrength > 0.001) {
            float rawDepth = texture2D(tDepth, vUv).r;
            float viewZ = linDepth(rawDepth);

            // Reconstruct current world position from depth buffer
            vec4 ndc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
            vec4 wp = uInvViewProj * ndc;
            wp /= max(wp.w, 0.0001);

            // Account for scrolling canyon velocity (damp far sky so stars/sun don't smear)
            float isWorld = 1.0 - smoothstep(260.0, 520.0, viewZ);
            vec4 prevWp = vec4(wp.x, wp.y, wp.z - uScrollDeltaZ * isWorld * 0.48, 1.0);
            vec4 prevClip = uPrevViewProj * prevWp;
            vec2 prevUv = (prevClip.xy / max(prevClip.w, 0.0001)) * 0.5 + 0.5;
            vec2 vel = (vUv - prevUv) * uMotionStrength;

            // Keep player jet completely sharp (combined depth proximity + silhouette zone)
            vec2 pDelta = (vUv - uPlayerUv) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
            float nearPlayerDepth = 1.0 - smoothstep(1.8, 5.2, abs(viewZ - uPlayerDist));
            float nearPlayerScreen = 1.0 - smoothstep(0.06, 0.21, length(pDelta));
            float playerMask = clamp(nearPlayerDepth * nearPlayerScreen, 0.0, 1.0);
            vel *= (1.0 - playerMask);

            // Subtle cap so you feel the rush without ever noticing smearing
            float vLen = length(vel);
            if (vLen > 0.0007) {
              float maxBlur = 0.011;
              if (vLen > maxBlur) vel *= (maxBlur / vLen);

              vec3 accum = baseCol * 0.28;
              accum += texture2D(tHdr, clamp(vUv + vel * 0.25, 0.001, 0.999)).rgb * 0.20;
              accum += texture2D(tHdr, clamp(vUv - vel * 0.25, 0.001, 0.999)).rgb * 0.20;
              accum += texture2D(tHdr, clamp(vUv + vel * 0.62, 0.001, 0.999)).rgb * 0.16;
              accum += texture2D(tHdr, clamp(vUv - vel * 0.62, 0.001, 0.999)).rgb * 0.16;
              hdr = accum;
            }
          }

          // 2. Soft HDR bloom strictly on truly bright pixels
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          hdr += bloom * uBloomStrength;

          // 3. ACES Filmic tone mapping
          vec3 mapped = acesFilm(max(hdr * uExposure, vec3(0.0)));

          // 4. Subtle cinematic color grading: cool teal shadows & warm golden highlights
          float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
          float shadowW = pow(max(1.0 - smoothstep(0.0, 0.48, luma), 0.0001), 1.45);
          float highW = pow(max(smoothstep(0.42, 0.96, luma), 0.0001), 1.35);

          vec3 tealShadow = mix(vec3(-0.026, 0.009, 0.036), vec3(-0.016, 0.014, 0.038), uNightMix);
          vec3 warmHigh = mix(vec3(0.032, 0.012, -0.026), vec3(0.012, 0.010, -0.008), uNightMix);
          vec3 graded = mapped + tealShadow * shadowW + warmHigh * highW;

          // Cinematic filmic contrast & restrained color separation
          vec3 sCurve = graded * graded * (3.0 - 2.0 * clamp(graded, 0.0, 1.0));
          graded = mix(graded, sCurve, 0.22);
          float gLuma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
          graded = mix(vec3(gLuma), graded, 1.08);

          // 5. Light elliptical vignette pulling eye naturally to the jet
          vec2 vc = (vUv - 0.5) * vec2(1.06, 1.0);
          float vig = 1.0 - smoothstep(0.32, 0.92, length(vc)) * 0.18;
          graded *= vig;

          // 6. Subtle film grain (heavier in midtones/shadows, lighter in crisp sky highlights)
          float gAmt = (0.013 + 0.007 * shadowW) * (1.0 - highW * 0.55);
          graded += filmGrain(gl_FragCoord.xy, uTime) * gAmt;

          // 7. Linear -> sRGB display encoding
          vec3 srgb = pow(clamp(graded, 0.0001, 1.0), vec3(1.0 / 2.2));
          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
    });

    const brightScene = new THREE.Scene();
    brightScene.add(new THREE.Mesh(quadGeo, brightMat));
    const blurScene = new THREE.Scene();
    blurScene.add(new THREE.Mesh(quadGeo, blurMat));
    const finalScene = new THREE.Scene();
    finalScene.add(new THREE.Mesh(quadGeo, finalMat));

    const prevViewProj = new THREE.Matrix4();
    const currViewProj = new THREE.Matrix4();
    const tmpPlayerProj = new THREE.Vector3();
    let hasPrev = false;
    let bloomW = 2;
    let bloomH = 2;

    return {
      isHDR,
      hdrTarget,
      setSize(width, height) {
        const w = Math.max(2, Math.floor(width));
        const h = Math.max(2, Math.floor(height));
        hdrTarget.setSize(w, h);
        bloomW = Math.max(2, Math.ceil(w * 0.25));
        bloomH = Math.max(2, Math.ceil(h * 0.25));
        bloomA.setSize(bloomW, bloomH);
        bloomB.setSize(bloomW, bloomH);
        brightMat.uniforms.uTexel.value.set(1.0 / w, 1.0 / h);
        finalMat.uniforms.uResolution.value.set(w, h);
      },
      setTheme(theme) {
        finalMat.uniforms.uNightMix.value = theme === 'night' ? 1.0 : 0.0;
      },
      render(camera, depthTexture, playerPos, elapsed, scrollDeltaZ, speed, exposure, paused) {
        camera.updateMatrixWorld();
        currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        if (!hasPrev) {
          prevViewProj.copy(currViewProj);
          hasPrev = true;
        }

        // Pass 1: Soft-knee HDR bright extract -> bloomA (quarter-res)
        brightMat.uniforms.tInput.value = hdrTarget.texture;
        renderer.setRenderTarget(bloomA);
        renderer.render(brightScene, orthoCam);

        // Pass 2: Separable horizontal blur bloomA -> bloomB
        blurMat.uniforms.tInput.value = bloomA.texture;
        blurMat.uniforms.uDir.value.set(1.35 / bloomW, 0.0);
        renderer.setRenderTarget(bloomB);
        renderer.render(blurScene, orthoCam);

        // Pass 3: Separable vertical blur bloomB -> bloomA
        blurMat.uniforms.tInput.value = bloomB.texture;
        blurMat.uniforms.uDir.value.set(0.0, 1.35 / bloomH);
        renderer.setRenderTarget(bloomA);
        renderer.render(blurScene, orthoCam);

        // Compute player screen-space UV & view distance for sharp-subject mask
        if (playerPos) {
          tmpPlayerProj.copy(playerPos).project(camera);
          finalMat.uniforms.uPlayerUv.value.set(
            tmpPlayerProj.x * 0.5 + 0.5,
            tmpPlayerProj.y * 0.5 + 0.5
          );
          finalMat.uniforms.uPlayerDist.value = camera.position.distanceTo(playerPos);
        }

        // Pass 4: Final cinematic master pass -> Screen
        finalMat.uniforms.tDepth.value = depthTexture || fallbackDepthTex;
        finalMat.uniforms.uHasDepth.value = depthTexture ? 1.0 : 0.0;
        finalMat.uniforms.uInvViewProj.value.copy(currViewProj).invert();
        finalMat.uniforms.uPrevViewProj.value.copy(prevViewProj);
        finalMat.uniforms.uNear.value = camera.near;
        finalMat.uniforms.uFar.value = camera.far;
        finalMat.uniforms.uScrollDeltaZ.value = paused ? 0.0 : scrollDeltaZ;
        // Scale motion blur gently with airspeed so cruise stays crisp & boost feels fast
        const speedNorm = Math.max(0, Math.min(1.25, (speed - 55) / 97));
        finalMat.uniforms.uMotionStrength.value = paused ? 0.0 : 0.36 + speedNorm * 0.34;
        finalMat.uniforms.uExposure.value = exposure || 1.08;
        finalMat.uniforms.uTime.value = elapsed;

        renderer.setRenderTarget(null);
        renderer.render(finalScene, orthoCam);

        // Store matrix for next frame velocity reprojection
        prevViewProj.copy(currViewProj);
      },
    };
  }

  window.JetPost = {
    createPostProcessor,
  };
})();
