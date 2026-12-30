/* Real-Time Volumetric Clouds with 3D Tiling Noise Raymarching,
 * Sun Lighting (Silver Lining, Dark Bellies, Soft Self-Shadowing),
 * Half-Resolution Rendering, Depth-Aware Bilateral Upscaling & Moving Ground Shadows. */
(function () {
  const CLOUD_BOTTOM = 11.5;
  const CLOUD_TOP = 35.0;
  const CLOUD_SCALE = 0.0082; // world units -> 3D noise tile coordinates

  function hash3P(ix, iy, iz, period, seed) {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    const z = ((iz % period) + period) % period;
    let n =
      Math.imul(x, 374761393) +
      Math.imul(y, 668265263) +
      Math.imul(z, 2147483647) +
      Math.imul(seed | 0, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function tileValue3D(u, v, w, period, seed) {
    const x = u * period;
    const y = v * period;
    const z = w * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = fade(x - ix);
    const fy = fade(y - iy);
    const fz = fade(z - iz);

    const c000 = hash3P(ix, iy, iz, period, seed);
    const c100 = hash3P(ix + 1, iy, iz, period, seed);
    const c010 = hash3P(ix, iy + 1, iz, period, seed);
    const c110 = hash3P(ix + 1, iy + 1, iz, period, seed);
    const c001 = hash3P(ix, iy, iz + 1, period, seed);
    const c101 = hash3P(ix + 1, iy, iz + 1, period, seed);
    const c011 = hash3P(ix, iy + 1, iz + 1, period, seed);
    const c111 = hash3P(ix + 1, iy + 1, iz + 1, period, seed);

    const x00 = c000 + (c100 - c000) * fx;
    const x10 = c010 + (c110 - c010) * fx;
    const x01 = c001 + (c101 - c001) * fx;
    const x11 = c011 + (c111 - c011) * fx;
    const y0 = x00 + (x10 - x00) * fy;
    const y1 = x01 + (x11 - x01) * fy;
    return y0 + (y1 - y0) * fz;
  }

  function tileFbm3D(u, v, w, baseP, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let p = baseP;
    for (let i = 0; i < octaves; i++) {
      sum += tileValue3D(u, v, w, p, seed + i * 37) * amp;
      norm += amp;
      p *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  /* Tiling 3D Worley cellular noise (inverted so 1 = fluffy cell center, 0 = crevice) */
  function tileWorley3D(u, v, w, cells, seed) {
    const px = u * cells;
    const py = v * cells;
    const pz = w * cells;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const iz = Math.floor(pz);
    let minD2 = 9.0;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx;
          const cy = iy + dy;
          const cz = iz + dz;
          const ox = hash3P(cx, cy, cz, cells, seed);
          const oy = hash3P(cx, cy, cz, cells, seed + 17);
          const oz = hash3P(cx, cy, cz, cells, seed + 53);
          const vx = cx + ox - px;
          const vy = cy + oy - py;
          const vz = cz + oz - pz;
          const d2 = vx * vx + vy * vy + vz * vz;
          if (d2 < minD2) minD2 = d2;
        }
      }
    }
    return Math.max(0, Math.min(1, 1.0 - Math.sqrt(minD2)));
  }

  function clamp255(v) {
    const n = Math.round(v);
    return n < 0 ? 0 : n > 255 ? 255 : n;
  }

  /* Generate seamless 32x32x32 RGBA Data3DTexture + matching 2D coverage shadow map */
  function generateNoise3D() {
    const size = 32;
    const data = new Uint8Array(size * size * size * 4);
    const shadowSize = 64;
    const shadowData = new Uint8Array(shadowSize * shadowSize * 4);

    for (let z = 0; z < size; z++) {
      const w = z / size;
      for (let y = 0; y < size; y++) {
        const v = y / size;
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const perlin = tileFbm3D(u, v, w, 4, 3, 13);
          const w1 = tileWorley3D(u, v, w, 4, 71);
          const w2 = tileWorley3D(u, v, w, 8, 137);
          const w3 = tileWorley3D(u, v, w, 12, 223);

          // Perlin-Worley base cumulus billow shape (R)
          const pw = perlin * 0.52 + w1 * 0.48;
          const idx = (z * size * size + y * size + x) * 4;
          data[idx] = clamp255(pw * 255);
          data[idx + 1] = clamp255((w1 * 0.5 + w2 * 0.5) * 255);
          data[idx + 2] = clamp255(w3 * 255);
          data[idx + 3] = clamp255(tileFbm3D(u, v, w, 2, 2, 311) * 255);
        }
      }
    }

    const noiseTex = new THREE.Data3DTexture(data, size, size, size);
    noiseTex.format = THREE.RGBAFormat;
    noiseTex.type = THREE.UnsignedByteType;
    noiseTex.minFilter = THREE.LinearFilter;
    noiseTex.magFilter = THREE.LinearFilter;
    noiseTex.wrapS = THREE.RepeatWrapping;
    noiseTex.wrapT = THREE.RepeatWrapping;
    noiseTex.wrapR = THREE.RepeatWrapping;
    noiseTex.unpackAlignment = 1;
    noiseTex.needsUpdate = true;

    // Matching 2D horizontal cloud density slice for moving ground shadows
    for (let z = 0; z < shadowSize; z++) {
      const w = z / shadowSize;
      for (let x = 0; x < shadowSize; x++) {
        const u = x / shadowSize;
        const p = tileFbm3D(u, 0.42, w, 4, 3, 13);
        const w1 = tileWorley3D(u, 0.42, w, 4, 71);
        const d = p * 0.52 + w1 * 0.48;
        const cov = Math.max(0, Math.min(1, (d - 0.50) / 0.34));
        const val = clamp255(cov * 255);
        const i = (z * shadowSize + x) * 4;
        shadowData[i] = val;
        shadowData[i + 1] = val;
        shadowData[i + 2] = val;
        shadowData[i + 3] = 255;
      }
    }
    const shadowTex = new THREE.DataTexture(shadowData, shadowSize, shadowSize, THREE.RGBAFormat);
    shadowTex.minFilter = THREE.LinearFilter;
    shadowTex.magFilter = THREE.LinearFilter;
    shadowTex.wrapS = THREE.RepeatWrapping;
    shadowTex.wrapT = THREE.RepeatWrapping;
    shadowTex.needsUpdate = true;

    return { noiseTex, shadowTex };
  }

  function createVolumetricClouds(renderer, atmosphere, postProcessor) {
    if (!renderer || !renderer.capabilities || !renderer.capabilities.isWebGL2) {
      return null;
    }
    const useHDR = !!(postProcessor && postProcessor.isHDR);
    const rtType = useHDR ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const { noiseTex, shadowTex } = generateNoise3D();

    // Shared drift uniforms referenced by ground cloud shadow shader in atmosphere.js
    const sharedUniforms = {
      uCloudDrift: { value: new THREE.Vector2(0, 0) },
      uCloudShadowMap: { value: shadowTex },
      uCloudShadowScale: { value: CLOUD_SCALE },
      uCloudMidY: { value: (CLOUD_BOTTOM + CLOUD_TOP) * 0.5 },
      uCloudShadowStrength: { value: 0.46 },
    };

    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // Offscreen full-res scene target with DepthTexture for mountain-cloud cutting, bilateral blur & motion blur
    const sceneTarget = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    sceneTarget.depthTexture = new THREE.DepthTexture(2, 2);
    sceneTarget.depthTexture.type = THREE.UnsignedIntType;
    sceneTarget.depthTexture.minFilter = THREE.NearestFilter;
    sceneTarget.depthTexture.magFilter = THREE.NearestFilter;

    // Offscreen half-resolution volumetric cloud target (RGB = linear HDR radiance, A = transmittance)
    const cloudTarget = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    // Pass 2: Half-Resolution 3D Raymarching Cloud Shader (GLSL ES 3.00)
    const raymarchMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uNoise3D: { value: noiseTex },
        uSceneDepth: { value: sceneTarget.depthTexture },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uNear: { value: 0.5 },
        uFar: { value: 650.0 },
        uTime: { value: 0.0 },
        uDrift: sharedUniforms.uCloudDrift,
        uSunDir: atmosphere.uniforms.uAtmoSunDir,
        uZenith: atmosphere.uniforms.uAtmoZenith,
        uRayleigh: atmosphere.uniforms.uAtmoRayleigh,
        uHorizon: atmosphere.uniforms.uAtmoHorizon,
        uMieColor: atmosphere.uniforms.uAtmoMieColor,
        uSunDisc: atmosphere.uniforms.uAtmoSunDisc,
        uCoverage: { value: 0.52 },
        uDensityMul: { value: 0.145 },
        uNightMix: { value: 0.0 },
      },
      vertexShader: `
        out vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        precision highp sampler3D;

        in vec2 vUv;
        out vec4 outColor;

        uniform sampler3D uNoise3D;
        uniform sampler2D uSceneDepth;
        uniform mat4 uInvProj;
        uniform mat4 uCamWorld;
        uniform vec3 uCamPos;
        uniform float uNear;
        uniform float uFar;
        uniform float uTime;
        uniform vec2 uDrift;
        uniform vec3 uSunDir;
        uniform vec3 uZenith;
        uniform vec3 uRayleigh;
        uniform vec3 uHorizon;
        uniform vec3 uMieColor;
        uniform vec3 uSunDisc;
        uniform float uCoverage;
        uniform float uDensityMul;
        uniform float uNightMix;

        const float CLOUD_MIN_Y = ${CLOUD_BOTTOM.toFixed(1)};
        const float CLOUD_MAX_Y = ${CLOUD_TOP.toFixed(1)};
        const float WORLD_SCALE = ${CLOUD_SCALE.toFixed(5)};

        float linearizeDepth(float z) {
          float zNdc = z * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
        }

        // Interleaved gradient noise per-pixel jitter eliminates raymarch layering bands
        float ign(vec2 p) {
          return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
        }

        float hgPhase(float cosTheta, float g) {
          float g2 = g * g;
          return (1.0 - g2) / (4.0 * 3.14159 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.0001), 1.5));
        }

        // Sample tiling 3D Perlin-Worley cumulus density at world position p
        float sampleCloudDensity(vec3 p, bool withDetail) {
          float h = (p.y - CLOUD_MIN_Y) / (CLOUD_MAX_Y - CLOUD_MIN_Y);
          if (h <= 0.0 || h >= 1.0) return 0.0;

          // Rounded cumulus vertical profile (flat darker belly, billowing cauliflower top)
          float heightGrad = smoothstep(0.0, 0.16, h) * smoothstep(1.0, 0.38, h);

          // Sample main shape from tiling 3D noise texture locked with ground shadows
          vec3 uvw = vec3(
            (p.x + uDrift.x) * WORLD_SCALE,
            h * 0.65 + 0.18,
            (p.z + uDrift.y) * WORLD_SCALE
          );
          vec4 n = texture(uNoise3D, uvw);
          float baseShape = n.r;

          // Soft central canyon carving so clouds frame peaks & let you dive into banks
          float corridorFade = smoothstep(10.0, 28.0, abs(p.x)) * 0.32 + 0.68;
          // Occasional drifting bridge cloud straight across the valley to fly through!
          float bridge = smoothstep(0.58, 0.85, n.a);
          float shape = baseShape * mix(corridorFade, 1.0, bridge);

          float thresh = 1.0 - uCoverage;
          float d = clamp((shape - thresh) / max(1.0 - thresh, 0.05), 0.0, 1.0) * heightGrad;
          if (d <= 0.002) return 0.0;

          // High-frequency Worley detail erosion only on primary rays (soft light march doesn't need it)
          if (withDetail) {
            vec3 detUvw = uvw * 2.75 + vec3(uTime * 0.012, 0.0, uTime * 0.008);
            float detail = texture(uNoise3D, detUvw).g;
            d = max(0.0, d - (1.0 - detail) * 0.32 * (1.0 - d));
          }
          return d * uDensityMul;
        }

        // Soft self-shadowing light march toward the single sun direction
        float marchLight(vec3 p, vec3 sunDir) {
          float od = 0.0;
          float stepLen = 3.2;
          for (int i = 0; i < 4; i++) {
            p += sunDir * stepLen;
            od += sampleCloudDensity(p, false) * stepLen;
            if (od > 3.2) break;
            stepLen *= 1.45;
          }
          return exp(-od * 1.15);
        }

        vec3 skyColor(vec3 dir) {
          float elev = clamp(dir.y, 0.0, 1.0);
          float mu = max(dot(dir, normalize(uSunDir)), 0.0001);
          vec3 col = mix(uRayleigh, uZenith, smoothstep(0.08, 0.72, elev));
          col = mix(col, uHorizon, exp(-elev * 5.2) * 0.85);
          col += uMieColor * pow(mu, 8.0) * 0.25 * (0.4 + 0.6 * exp(-elev * 5.2));
          return col;
        }

        void main() {
          // Reconstruct world-space ray from screen UV
          vec4 ndc = vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
          vec4 viewPos = uInvProj * ndc;
          viewPos /= viewPos.w;
          vec3 viewDir = normalize(viewPos.xyz);
          vec3 rayDir = normalize((uCamWorld * vec4(viewDir, 0.0)).xyz);
          vec3 rayOrigin = uCamPos;

          // Linear ray distance to solid geometry (mountains, trees, jets)
          float rawDepth = texture(uSceneDepth, vUv).r;
          float sceneViewZ = linearizeDepth(rawDepth);
          float maxSceneDist = rawDepth >= 0.9999 ? 460.0 : sceneViewZ / max(-viewDir.z, 0.0001);
          float maxDist = min(maxSceneDist, 380.0);

          // Ray-slab intersection with horizontal cloud layer [CLOUD_MIN_Y, CLOUD_MAX_Y]
          float tEnter = 0.0;
          float tExit = 0.0;
          if (abs(rayDir.y) < 0.0005) {
            if (rayOrigin.y >= CLOUD_MIN_Y && rayOrigin.y <= CLOUD_MAX_Y) {
              tEnter = 0.0;
              tExit = maxDist;
            } else {
              outColor = vec4(0.0, 0.0, 0.0, 1.0);
              return;
            }
          } else {
            float t0 = (CLOUD_MIN_Y - rayOrigin.y) / rayDir.y;
            float t1 = (CLOUD_MAX_Y - rayOrigin.y) / rayDir.y;
            tEnter = max(0.0, min(t0, t1));
            tExit = min(maxDist, max(t0, t1));
          }

          if (tExit <= tEnter + 0.5) {
            outColor = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }

          const int STEPS = 26;
          float span = min(tExit - tEnter, 240.0);
          float stepSize = span / float(STEPS);
          float jitter = ign(gl_FragCoord.xy);
          float t = tEnter + stepSize * jitter;

          vec3 sunDir = normalize(uSunDir);
          float cosTheta = dot(rayDir, sunDir);
          // Dual-lobe Henyey-Greenstein phase: bright silver lining edges toward sun
          float phase = mix(hgPhase(cosTheta, 0.78), hgPhase(cosTheta, -0.22), 0.34);
          float silverBoost = pow(max(cosTheta, 0.0001), 10.0) * 1.15;

          vec3 sunTint = mix(uSunDisc, uMieColor, 0.40) * mix(2.95, 1.65, uNightMix);
          vec3 ambientTop = mix(uRayleigh, uSunDisc, 0.25) * mix(0.72, 0.42, uNightMix);
          vec3 ambientBelly = mix(uZenith, vec3(0.08, 0.13, 0.22), 0.52) * mix(0.32, 0.24, uNightMix);
          vec3 horizonSky = skyColor(vec3(rayDir.x, max(rayDir.y, 0.0), rayDir.z));

          vec3 accumLight = vec3(0.0);
          float transmittance = 1.0;

          int emptySteps = 0;
          for (int i = 0; i < STEPS; i++) {
            if (transmittance < 0.03 || t >= tExit) break;
            vec3 pos = rayOrigin + rayDir * t;
            float dens = sampleCloudDensity(pos, t < 200.0);

            if (dens > 0.001) {
              emptySteps = 0;
              float hNorm = clamp((pos.y - CLOUD_MIN_Y) / (CLOUD_MAX_Y - CLOUD_MIN_Y), 0.0, 1.0);
              float lightTrans = marchLight(pos, sunDir);

              // Beer-Powder dark slate bellies & blazing golden-silver lit crowns
              float powder = 1.0 - exp(-dens * 16.0);
              float direct = lightTrans * (phase * 1.32 + silverBoost * 1.25 * (1.0 - hNorm * 0.25)) * (0.36 + 0.94 * powder);

              vec3 amb = mix(ambientBelly, ambientTop, smoothstep(0.0, 0.80, hNorm));
              vec3 scatter = amb + sunTint * direct;

              // Aerial perspective fade for distant cloud banks
              float fadeAmt = clamp(1.0 - exp(-t * 0.0022), 0.0, 0.76);
              scatter = mix(scatter, horizonSky, fadeAmt);

              float stepExt = exp(-dens * stepSize * 1.15);
              float alpha = 1.0 - stepExt;
              accumLight += transmittance * scatter * alpha;
              transmittance *= stepExt;
              t += stepSize;
            } else {
              // Step slightly faster through empty sky between cloud banks
              emptySteps++;
              t += emptySteps > 1 ? stepSize * 1.65 : stepSize;
            }
          }

          outColor = vec4(accumLight, transmittance);
        }
      `,
    });

    // Pass 3: Full-Res Depth-Aware Bilateral Upscale & Composite + ACES Filmic ToneMap + sRGB
    const compositeMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uSceneTex: { value: sceneTarget.texture },
        uSceneDepth: { value: sceneTarget.depthTexture },
        uCloudTex: { value: cloudTarget.texture },
        uCloudTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
        uNear: { value: 0.5 },
        uFar: { value: 650.0 },
        uExposure: { value: 1.08 },
        uLinearOut: { value: postProcessor ? 1.0 : 0.0 },
      },
      vertexShader: `
        out vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;

        in vec2 vUv;
        out vec4 outColor;

        uniform sampler2D uSceneTex;
        uniform sampler2D uSceneDepth;
        uniform sampler2D uCloudTex;
        uniform vec2 uCloudTexel;
        uniform float uNear;
        uniform float uFar;
        uniform float uExposure;
        uniform float uLinearOut;

        float linDepth(float z) {
          float zNdc = z * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.0001);
        }

        // ACES Filmic tone mapping matching Three.js renderer
        vec3 acesFilm(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec3 sceneCol = texture(uSceneTex, vUv).rgb;
          vec4 c0 = texture(uCloudTex, vUv);

          // Sample 4 cardinal half-res neighbors; early-out completely when zero cloud is present
          vec2 uvR = clamp(vUv + vec2(uCloudTexel.x, 0.0), vec2(0.001), vec2(0.999));
          vec2 uvL = clamp(vUv - vec2(uCloudTexel.x, 0.0), vec2(0.001), vec2(0.999));
          vec2 uvU = clamp(vUv + vec2(0.0, uCloudTexel.y), vec2(0.001), vec2(0.999));
          vec2 uvD = clamp(vUv - vec2(0.0, uCloudTexel.y), vec2(0.001), vec2(0.999));
          vec4 cR = texture(uCloudTex, uvR);
          vec4 cL = texture(uCloudTex, uvL);
          vec4 cU = texture(uCloudTex, uvU);
          vec4 cD = texture(uCloudTex, uvD);

          vec3 finalLin = sceneCol;
          float minTrans = min(c0.a, min(min(cR.a, cL.a), min(cU.a, cD.a)));
          if (minTrans < 0.997) {
            float cDepth = linDepth(texture(uSceneDepth, vUv).r);
            float depthInv = 1.0 / max(cDepth * 0.08, 0.4);

            // 5-tap bilateral depth-aware cross blur (cuts 44% of full-res fetches, keeps edges razor sharp)
            vec4 cloudSum = c0;
            float wSum = 1.0;

            float wR = 0.65 * exp(-abs(linDepth(texture(uSceneDepth, uvR).r) - cDepth) * depthInv);
            float wL = 0.65 * exp(-abs(linDepth(texture(uSceneDepth, uvL).r) - cDepth) * depthInv);
            float wU = 0.65 * exp(-abs(linDepth(texture(uSceneDepth, uvU).r) - cDepth) * depthInv);
            float wD = 0.65 * exp(-abs(linDepth(texture(uSceneDepth, uvD).r) - cDepth) * depthInv);

            cloudSum += cR * wR + cL * wL + cU * wU + cD * wD;
            wSum += wR + wL + wU + wD;

            vec4 cloud = cloudSum / max(wSum, 0.0001);
            finalLin = max(sceneCol * cloud.a + cloud.rgb, vec3(0.0));
          }

          // When feeding HDR post-processing chain, output untouched linear HDR
          if (uLinearOut > 0.5) {
            outColor = vec4(finalLin, 1.0);
            return;
          }

          // Standalone fallback: Exposure + ACES tone map + Linear->sRGB encoding
          vec3 mapped = acesFilm(finalLin * uExposure);
          vec3 srgb = pow(max(mapped, vec3(0.0001)), vec3(1.0 / 2.2));
          outColor = vec4(srgb, 1.0);
        }
      `,
    });

    const raymarchScene = new THREE.Scene();
    raymarchScene.add(new THREE.Mesh(quadGeo, raymarchMat));

    const compositeScene = new THREE.Scene();
    compositeScene.add(new THREE.Mesh(quadGeo, compositeMat));

    return {
      sharedUniforms,
      depthTexture: sceneTarget.depthTexture,
      setSize(width, height) {
        const w = Math.max(2, Math.floor(width));
        const h = Math.max(2, Math.floor(height));
        const cw = Math.max(2, Math.ceil(w * 0.5));
        const ch = Math.max(2, Math.ceil(h * 0.5));
        sceneTarget.setSize(w, h);
        cloudTarget.setSize(cw, ch);
        compositeMat.uniforms.uCloudTexel.value.set(1.0 / cw, 1.0 / ch);
      },
      setTheme(theme) {
        const isNight = theme === 'night';
        raymarchMat.uniforms.uNightMix.value = isNight ? 1.0 : 0.0;
        raymarchMat.uniforms.uCoverage.value = isNight ? 0.48 : 0.54;
        sharedUniforms.uCloudShadowStrength.value = isNight ? 0.34 : 0.48;
      },
      render(scene, camera, elapsed, worldScrollZ, exposure) {
        camera.updateMatrixWorld();
        const driftX = elapsed * 2.2;
        const driftZ = -worldScrollZ;
        sharedUniforms.uCloudDrift.value.set(driftX, driftZ);

        // Pass 1: Full-res scene + depth texture
        renderer.setRenderTarget(sceneTarget);
        renderer.render(scene, camera);

        // Pass 2: Half-res 3D volumetric raymarch
        raymarchMat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
        raymarchMat.uniforms.uCamWorld.value.copy(camera.matrixWorld);
        raymarchMat.uniforms.uCamPos.value.copy(camera.position);
        raymarchMat.uniforms.uNear.value = camera.near;
        raymarchMat.uniforms.uFar.value = camera.far;
        raymarchMat.uniforms.uTime.value = elapsed;
        renderer.setRenderTarget(cloudTarget);
        renderer.render(raymarchScene, orthoCam);

        // Pass 3: Full-res bilateral depth-aware blur -> linear HDR target (or screen fallback)
        compositeMat.uniforms.uNear.value = camera.near;
        compositeMat.uniforms.uFar.value = camera.far;
        compositeMat.uniforms.uExposure.value = exposure || 1.08;
        renderer.setRenderTarget(postProcessor ? postProcessor.hdrTarget : null);
        renderer.render(compositeScene, orthoCam);
      },
    };
  }

  window.JetClouds = {
    createVolumetricClouds,
    CLOUD_BOTTOM,
    CLOUD_TOP,
  };
})();
