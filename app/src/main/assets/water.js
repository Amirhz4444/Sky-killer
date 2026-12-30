/* Realistic River Water System for AsemanNavard 3D
 * - Multi-layer moving waves (vertex swell + 5 scrolled normal map octaves at varied scales/angles)
 * - True half-resolution planar reflection of actual terrain, trees, sky, jets & explosions
 *   with Lengyel oblique near-plane clipping (zero shader recompiles) & Schlick Fresnel
 * - Dual-lobe sparkling HDR sunlight path synced to single sun direction
 * - Beer-Lambert depth absorption (darker deep channel, translucent aqua shallows)
 * - Exact shore-hugging animated foam derived from scrolling live terrain depth DataTexture
 * - GPU instanced V-wake & splash ring pool anchored to world scroll (zero CPU loops) */
(function () {
  const WATER_Y = -1.6;
  const DEPTH_COLS = 64;
  const DEPTH_ROWS = 160;
  const DEPTH_SPAN_X = 120.0; // covers x in [-60, +60] (wider than river channel)
  const DEPTH_ROW_Z = 4.0;    // 640m ring buffer along Z
  const MAX_WAKES = 360;

  function hash2(x, y, seed) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function tileNoise(u, v, period, seed) {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const w = (n) => ((n % period) + period) % period;
    const a = hash2(w(ix), w(iy), seed);
    const b = hash2(w(ix + 1), w(iy), seed);
    const c = hash2(w(ix), w(iy + 1), seed);
    const d = hash2(w(ix + 1), w(iy + 1), seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  }

  function tileFbm(u, v, baseP, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let p = baseP;
    for (let i = 0; i < octaves; i++) {
      sum += tileNoise(u, v, p, seed + i * 29) * amp;
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return sum / norm;
  }

  /* Generate seamless 256x256 tiling wave normal + foam breakup map (R/G = normal X/Y, B = crest, A = foam noise) */
  function createWaveNormalTexture() {
    const size = 256;
    const height = new Float32Array(size * size);
    const data = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // Layered rounded trochoidal-like wave sum for organic chop
        const w1 = Math.sin((u * 2 + v * 1) * Math.PI * 2 + tileNoise(u, v, 4, 11) * 1.9) * 0.28;
        const w2 = Math.sin((u * 3 - v * 2) * Math.PI * 2 + tileNoise(u, v, 6, 37) * 1.6) * 0.20;
        const w3 = tileFbm(u, v, 8, 3, 71) * 0.55;
        const w4 = tileFbm(u, v, 16, 2, 131) * 0.24;
        height[y * size + x] = w1 + w2 + w3 + w4;
      }
    }

    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const u = x / size;
        const dx = (height[y * size + xp] - height[y * size + xm]) * 3.4;
        const dy = (height[yp * size + x] - height[ym * size + x]) * 3.4;
        const invLen = 1.0 / Math.hypot(dx, dy, 1.0);
        const nx = -dx * invLen;
        const ny = -dy * invLen;
        const crest = Math.max(0, Math.min(1, (height[y * size + x] + 0.55) * 0.72));
        const foam = tileFbm(u, v, 12, 3, 211);

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round(crest * 255);
        data[idx + 3] = Math.round(foam * 255);
      }
    }

    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  /* Procedural wake texture:
   * R = V-shaped Kelvin chevron wake foam (moving object toward -Z = top of UV)
   * G = expanding circular splash ring foam */
  function createWakeTexture() {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = 1.0 - (y + 0.5) / size; // 0 = front tip (-Z), 1 = rear spread (+Z)
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size;
        const ax = Math.abs(u - 0.5) * 2.0; // 0 center .. 1 edge
        const n = tileFbm(u, v, 8, 2, 97);

        // V-shaped Kelvin arms spreading behind nose
        const armPos = 0.08 + v * 0.76;
        const armDist = Math.abs(ax - armPos);
        const armFoam = Math.exp(-armDist * armDist * 48.0) * (1.0 - v * 0.45) * smoothstepJS(0.0, 0.14, v);
        // Turbulent propwash / jetwash foam down the center spine
        const centerWash = Math.exp(-ax * ax * 18.0) * (1.0 - v * 0.75) * (0.45 + 0.65 * n);
        const chevron = Math.max(0, Math.min(1, (armFoam * 1.15 + centerWash * 0.72) * (0.65 + 0.55 * n)));

        // Circular expanding splash/shockwave ring
        const r = Math.hypot((u - 0.5) * 2.0, (v - 0.5) * 2.0);
        const ring = Math.exp(-Math.pow((r - 0.66) * 8.5, 2.0)) * (0.68 + 0.55 * n);
        const core = Math.exp(-r * r * 7.5) * 0.55 * (0.6 + 0.5 * n);
        const radial = Math.max(0, Math.min(1, ring + core));

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(chevron * 255);
        data[idx + 1] = Math.round(radial * 255);
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function smoothstepJS(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function createRealisticWater(scene, renderer, atmosphere, postProcessor) {
    const useHDR = !!(postProcessor && postProcessor.isHDR);
    const waveTex = createWaveNormalTexture();
    const wakeTex = createWakeTexture();

    // Half-res planar reflection target (mirrors terrain, trees, sky, jets & explosions!)
    const reflTarget = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: useHDR ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });

    const mirrorCam = new THREE.PerspectiveCamera();
    const tmpFwd = new THREE.Vector3();
    const tmpTarget = new THREE.Vector3();
    const clipPlane = new THREE.Plane();
    const clipVec = new THREE.Vector4();
    const qVec = new THREE.Vector4();

    // Scrolling ring-buffer terrain depth DataTexture matching noise.js EXACTLY
    const depthData = new Uint8Array(DEPTH_COLS * DEPTH_ROWS * 4);
    const depthTex = new THREE.DataTexture(depthData, DEPTH_COLS, DEPTH_ROWS, THREE.RGBAFormat);
    depthTex.minFilter = THREE.LinearFilter;
    depthTex.magFilter = THREE.LinearFilter;
    depthTex.wrapS = THREE.ClampToEdgeWrapping;
    depthTex.wrapT = THREE.RepeatWrapping;

    let minCachedRow = 1e9;
    let maxCachedRow = -1e9;

    function fillDepthRow(row) {
      const noise = window.JetNoise;
      const ringRow = ((row % DEPTH_ROWS) + DEPTH_ROWS) % DEPTH_ROWS;
      const noiseZ = row * DEPTH_ROW_Z;
      for (let c = 0; c < DEPTH_COLS; c++) {
        const x = (c / (DEPTH_COLS - 1) - 0.5) * DEPTH_SPAN_X;
        const h = noise.sampleTerrain(x, noiseZ);
        const rawDepth = WATER_Y - h; // >0 underwater, <0 land
        const normDepth = Math.max(0, Math.min(1, rawDepth / 2.2));
        const shoreBand = Math.max(0, Math.min(1, (rawDepth + 2.0) / 4.2));
        const idx = (ringRow * DEPTH_COLS + c) * 4;
        depthData[idx] = Math.round(normDepth * 255);
        depthData[idx + 1] = Math.round(shoreBand * 255);
        depthData[idx + 2] = 0;
        depthData[idx + 3] = 255;
      }
    }

    function updateDepthTexture(worldScrollZ) {
      // Visible Z window in screen space is [-620 .. +140], noiseZ = screenZ - worldScrollZ
      const needMin = Math.floor((-620 - worldScrollZ) / DEPTH_ROW_Z);
      const needMax = Math.ceil((140 - worldScrollZ) / DEPTH_ROW_Z);
      let dirty = false;

      if (minCachedRow > maxCachedRow || Math.abs(needMin - minCachedRow) > DEPTH_ROWS) {
        for (let r = needMin; r <= needMin + DEPTH_ROWS - 1; r++) fillDepthRow(r);
        minCachedRow = needMin;
        maxCachedRow = needMin + DEPTH_ROWS - 1;
        dirty = true;
      } else {
        while (minCachedRow > needMin) {
          minCachedRow--;
          fillDepthRow(minCachedRow);
          maxCachedRow = Math.min(maxCachedRow, minCachedRow + DEPTH_ROWS - 1);
          dirty = true;
        }
        while (maxCachedRow < needMax) {
          maxCachedRow++;
          fillDepthRow(maxCachedRow);
          minCachedRow = Math.max(minCachedRow, maxCachedRow - DEPTH_ROWS + 1);
          dirty = true;
        }
      }
      if (dirty) depthTex.needsUpdate = true;
    }
    updateDepthTexture(0);

    const atmo = atmosphere.uniforms;
    const sharedTime = { value: 0.0 };
    const sharedScrollZ = { value: 0.0 };

    // Water shader colors synced with canyon / night presets
    const waterUniforms = {
      uTime: sharedTime,
      uScrollZ: sharedScrollZ,
      uWaveTex: { value: waveTex },
      uDepthTex: { value: depthTex },
      uReflTex: { value: reflTarget.texture },
      uShallowCol: { value: new THREE.Color(0.06, 0.44, 0.46) },
      uDeepCol: { value: new THREE.Color(0.006, 0.048, 0.095) },
      uFoamCol: { value: new THREE.Color(0.95, 0.96, 0.94) },
      uNightMix: { value: 0.0 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uAtmoSunDir: atmo.uAtmoSunDir,
      uAtmoZenith: atmo.uAtmoZenith,
      uAtmoRayleigh: atmo.uAtmoRayleigh,
      uAtmoHorizon: atmo.uAtmoHorizon,
      uAtmoMieColor: atmo.uAtmoMieColor,
      uAtmoSunDisc: atmo.uAtmoSunDisc,
      uAtmoMieG: atmo.uAtmoMieG,
      uAtmoBaseFog: atmo.uAtmoBaseFog,
      uAtmoValleyFog: atmo.uAtmoValleyFog,
      uAtmoValleyFalloff: atmo.uAtmoValleyFalloff,
      uCloudShadowMap: atmo.uCloudShadowMap,
      uCloudDrift: atmo.uCloudDrift,
      uCloudShadowScale: atmo.uCloudShadowScale,
      uCloudMidY: atmo.uCloudMidY,
      uCloudShadowStrength: atmo.uCloudShadowStrength,
      uHasCloudShadow: atmo.uHasCloudShadow,
    };

    const waterMat = new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: `
        uniform float uTime;
        uniform float uScrollZ;
        uniform sampler2D uDepthTex;

        varying vec3 vWorldPos;
        varying vec4 vClipPos;
        varying float vWaveCrest;

        float sampleDepthV(vec3 wp) {
          float nx = clamp((wp.x + 60.0) / 120.0, 0.005, 0.995);
          float nz = (wp.z - uScrollZ) / ${(DEPTH_ROW_Z).toFixed(1)};
          float ny = (nz + 0.5) / ${(DEPTH_ROWS).toFixed(1)};
          return texture2D(uDepthTex, vec2(nx, ny)).r;
        }

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float d = sampleDepthV(wp.xyz);
          // Damp wave amplitude gently near the shore so edges sit naturally
          float amp = smoothstep(0.0, 0.35, d);

          // Multi-layered vertex swells (big river roll + diagonal cross-swell + chop)
          float sz = wp.z - uScrollZ;
          float w1 = sin(wp.x * 0.14 + sz * 0.068 - uTime * 1.65) * 0.22;
          float w2 = sin(wp.x * 0.26 - sz * 0.115 + uTime * 2.15) * 0.12;
          float w3 = sin(wp.x * 0.52 + sz * 0.240 - uTime * 2.85) * 0.055;
          float disp = (w1 + w2 + w3) * amp;
          wp.y += disp;

          vWorldPos = wp.xyz;
          vWaveCrest = clamp((disp + 0.25) * 1.6, 0.0, 1.0);
          vClipPos = projectionMatrix * viewMatrix * wp;
          gl_Position = vClipPos;
        }
      `,
      fragmentShader: `
        precision highp float;
        ${window.JetAtmosphere.GLSL_SCATTER_PARS}

        uniform float uTime;
        uniform float uScrollZ;
        uniform sampler2D uWaveTex;
        uniform sampler2D uDepthTex;
        uniform sampler2D uReflTex;
        uniform vec3 uShallowCol;
        uniform vec3 uDeepCol;
        uniform vec3 uFoamCol;
        uniform float uNightMix;
        uniform vec2 uResolution;
        uniform sampler2D uCloudShadowMap;
        uniform vec2 uCloudDrift;
        uniform float uCloudShadowScale;
        uniform float uCloudMidY;
        uniform float uCloudShadowStrength;
        uniform float uHasCloudShadow;

        varying vec3 vWorldPos;
        varying vec4 vClipPos;
        varying float vWaveCrest;

        vec2 rotUv(vec2 p, float a) {
          float ca = cos(a), sa = sin(a);
          return vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
        }

        void main() {
          float sz = vWorldPos.z - uScrollZ;
          vec2 wpXZ = vec2(vWorldPos.x, sz);

          // Exact scrolling terrain depth & shore band lookup
          float dx = clamp((vWorldPos.x + 60.0) / 120.0, 0.004, 0.996);
          float dy = (sz / ${(DEPTH_ROW_Z).toFixed(1)} + 0.5) / ${(DEPTH_ROWS).toFixed(1)};
          vec2 depthSample = texture2D(uDepthTex, vec2(dx, dy)).rg;
          float depth = depthSample.r;      // 0 = shore/land, 1 = deepest river channel
          float shoreBand = depthSample.g;  // 0.48 = waterline, >0.48 = water

          // Early discard dry / under-mountain pixels BEFORE wave normals, reflection & sky scatter
          float alpha = smoothstep(0.34, 0.54, shoreBand);
          if (alpha < 0.01) discard;

          vec3 toCam = cameraPosition - vWorldPos;
          float dist = length(toCam);
          vec3 V = toCam / max(dist, 0.001);

          // Blend normals with distance damping; skip fine high-frequency octaves past 260m
          float fineFade = 1.0 - smoothstep(45.0, 260.0, dist);
          vec4 l0 = texture2D(uWaveTex, rotUv(wpXZ * 0.017,  0.22) + vec2( uTime * 0.022, -uTime * 0.036));
          vec4 l1 = texture2D(uWaveTex, rotUv(wpXZ * 0.038, -0.58) + vec2(-uTime * 0.034, -uTime * 0.052));
          vec4 l2 = texture2D(uWaveTex, rotUv(wpXZ * 0.082,  1.05) + vec2( uTime * 0.048,  uTime * 0.026));
          vec2 nAccum =
            (l0.rg * 2.0 - 1.0) * 0.42 +
            (l1.rg * 2.0 - 1.0) * 0.36 +
            (l2.rg * 2.0 - 1.0) * 0.28;
          vec4 l3 = vec4(0.5, 0.5, 0.5, 0.5);
          vec4 l4 = vec4(0.5, 0.5, 0.5, 0.5);
          if (fineFade > 0.01) {
            l3 = texture2D(uWaveTex, rotUv(wpXZ * 0.165, -1.32) + vec2(-uTime * 0.064,  uTime * 0.042));
            l4 = texture2D(uWaveTex, rotUv(wpXZ * 0.340,  0.74) + vec2( uTime * 0.095, -uTime * 0.070));
            nAccum += (l3.rg * 2.0 - 1.0) * (0.20 * fineFade)
                    + (l4.rg * 2.0 - 1.0) * (0.14 * fineFade);
          }
          vec3 N = normalize(vec3(nAccum.x * 0.96, 1.0, nAccum.y * 0.96));

          vec3 sunDir = normalize(uAtmoSunDir);
          float ndv = clamp(dot(N, V), 0.0, 1.0);

          // Physical Schlick Fresnel (water IOR 1.333 -> F0 ~= 0.022, mirror-strong at low viewing angles!)
          float fresnel = 0.026 + 0.974 * pow(max(1.0 - ndv, 0.0001), 4.6);
          fresnel = clamp(fresnel * 1.12, 0.05, 0.96);

          // True planar reflection of terrain, trees, sky, jets & explosions distorted by wave normals
          vec2 screenUv = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
          float distort = mix(0.068, 0.018, smoothstep(0.0, 0.65, ndv)) * (0.45 + 0.55 * fineFade);
          vec2 reflUv = clamp(vec2(screenUv.x, 1.0 - screenUv.y) + N.xz * distort, vec2(0.004), vec2(0.996));
          vec3 planarRefl = texture2D(uReflTex, reflUv).rgb;

          // Sky reflection direction backup & sheen blend
          vec3 R = reflect(-V, N);
          R.y = max(R.y, 0.015);
          vec3 skyRefl = computeScatterSky(R, true);
          vec3 reflCol = mix(planarRefl, skyRefl, 0.22);

          // Cloud shadow modulation on the water body (matches terrain shadows overhead!)
          float cloudShadow = 1.0;
          if (uHasCloudShadow > 0.5) {
            float cloudT = max(0.0, (uCloudMidY - vWorldPos.y) / max(uAtmoSunDir.y, 0.08));
            vec2 cUv = (vWorldPos.xz + uAtmoSunDir.xz * cloudT + uCloudDrift) * uCloudShadowScale;
            float cov = texture2D(uCloudShadowMap, cUv).r;
            cloudShadow = mix(1.0, 0.56, cov * uCloudShadowStrength);
          }

          // Beer-Lambert depth absorption: brighter aqua shallows -> rich darker deep center channel
          float absorb = 1.0 - exp(-depth * 3.15);
          vec3 waterBody = mix(uShallowCol, uDeepCol, absorb);
          // Subtle subsurface scattering glow when sunlight passes forward through steep wave crests
          float sss = pow(max(dot(-V, sunDir + N * 0.35), 0.0001), 4.0) * (0.35 + 0.65 * vWaveCrest);
          waterBody += mix(uShallowCol, uAtmoMieColor, 0.35) * sss * 0.38 * cloudShadow;
          waterBody *= (0.42 + 0.65 * cloudShadow);

          // Combine refracted deep/shallow body with Fresnel-weighted terrain & sky reflection
          vec3 col = mix(waterBody, reflCol, fresnel);

          // Dual-lobe sparkling path of sunlight (broad golden sheen + crisp HDR micro-glints)
          vec3 H = normalize(sunDir + V);
          float ndh = max(dot(N, H), 0.0001);
          float broadGlint = pow(ndh, 58.0) * 0.78;
          // Sharp sparkle shimmer driven by intersecting high-freq wavelets
          float microMask = 0.55 + 0.95 * smoothstep(0.42, 0.90, l3.a * l4.a + 0.25);
          float sharpGlint = pow(ndh, 360.0) * 3.8 * microMask;
          vec3 sunTint = mix(uAtmoSunDisc, uAtmoMieColor, 0.30);
          col += sunTint * (broadGlint + sharpGlint) * cloudShadow;

          // Animated shore foam hugging the exact winding terrain banks!
          float foamNoise = (l1.a * 0.48 + l3.a * 0.34 + l4.a * 0.18);
          // Water lapping waves moving gently onto shore
          float surfWave = sin(depth * 24.0 - uTime * 3.6 + foamNoise * 5.2) * 0.5 + 0.5;
          float surfFoam = smoothstep(0.55, 0.95, surfWave) * (1.0 - smoothstep(0.06, 0.42, depth)) * smoothstep(0.0, 0.05, depth + 0.04);
          // Tight shoreline contact foam bubble band right where water touches rock
          float contactFoam = (1.0 - smoothstep(0.02, 0.18, depth)) * smoothstep(0.32, 0.56, shoreBand);
          // Subtle whitecaps on high wave crests
          float whitecap = smoothstep(0.76, 0.96, vWaveCrest * 0.72 + l2.b * 0.48) * smoothstep(0.28, 0.75, depth) * 0.42;

          float foamMask = clamp((contactFoam * 1.15 + surfFoam * 0.85 + whitecap) * smoothstep(0.26, 0.68, foamNoise + 0.18), 0.0, 0.95);
          vec3 foamLit = uFoamCol * (0.48 + 0.65 * cloudShadow) * mix(vec3(1.0), sunTint, 0.38);
          col = mix(col, foamLit, foamMask);

          // Aerial perspective haze matching atmospheric scatter sky
          vec3 atmoToFrag = vWorldPos - cameraPosition;
          float atmoValFrag = exp(-max(0.0, vWorldPos.y + 1.5) * uAtmoValleyFalloff);
          float atmoValCam = exp(-max(0.0, cameraPosition.y + 1.5) * uAtmoValleyFalloff);
          float atmoDensity = uAtmoBaseFog + uAtmoValleyFog * (0.55 * atmoValFrag + 0.45 * atmoValCam);
          float atmoAmt = clamp(1.0 - exp(-pow(max(dist * atmoDensity, 0.0001), 1.16)), 0.0, 0.94);
          vec3 atmoViewDir = -V;
          vec3 atmoSkyCol = computeScatterSky(vec3(atmoViewDir.x, max(atmoViewDir.y, 0.0), atmoViewDir.z), false);
          col = mix(col, atmoSkyCol, atmoAmt);

          // Soft alpha feather strictly at the dry edge (already computed & early-discarded above)
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    // Match width strictly to river channel depth buffer (116m vs 320m) to eliminate hidden under-mountain overdraw
    const waterGeo = new THREE.PlaneGeometry(116, 760, 28, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(0, WATER_Y, -240);
    waterMesh.renderOrder = 1;
    scene.add(waterMesh);

    // -------------------------------------------------------------------------
    // GPU Instanced Surface Wake & Splash Ring Pool (sits flat at WATER_Y + 0.07)
    // -------------------------------------------------------------------------
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    baseQuad.rotateX(-Math.PI / 2);
    const wakeGeo = new THREE.InstancedBufferGeometry();
    wakeGeo.index = baseQuad.index;
    wakeGeo.attributes.position = baseQuad.attributes.position;
    wakeGeo.attributes.uv = baseQuad.attributes.uv;
    wakeGeo.instanceCount = MAX_WAKES;

    const wOrigin = new Float32Array(MAX_WAKES * 3); // x, y, scrollAnchorZ
    const wBirth = new Float32Array(MAX_WAKES);
    const wLife = new Float32Array(MAX_WAKES);
    const wSize = new Float32Array(MAX_WAKES * 2);   // startSize, endSize
    const wParams = new Float32Array(MAX_WAKES * 3); // angle, mode (0=V-wake, 1=ring), strength
    wBirth.fill(-999);
    wLife.fill(0.1);

    const wOriginAttr = new THREE.InstancedBufferAttribute(wOrigin, 3);
    const wBirthAttr = new THREE.InstancedBufferAttribute(wBirth, 1);
    const wLifeAttr = new THREE.InstancedBufferAttribute(wLife, 1);
    const wSizeAttr = new THREE.InstancedBufferAttribute(wSize, 2);
    const wParamsAttr = new THREE.InstancedBufferAttribute(wParams, 3);
    wakeGeo.setAttribute('aOrigin', wOriginAttr);
    wakeGeo.setAttribute('aBirth', wBirthAttr);
    wakeGeo.setAttribute('aLife', wLifeAttr);
    wakeGeo.setAttribute('aSize', wSizeAttr);
    wakeGeo.setAttribute('aParams', wParamsAttr);

    const wakeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uScrollZ: sharedScrollZ,
        uWakeTex: { value: wakeTex },
        uAtmoSunDisc: atmo.uAtmoSunDisc,
        uAtmoRayleigh: atmo.uAtmoRayleigh,
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 aOrigin;
        attribute float aBirth;
        attribute float aLife;
        attribute vec2 aSize;
        attribute vec3 aParams;

        uniform float uTime;
        uniform float uScrollZ;

        varying vec2 vUv;
        varying float vAge;
        varying float vMode;
        varying float vStrength;
        varying float vCamFade;

        void main() {
          float age = uTime - aBirth;
          if (age < 0.0 || age > aLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float t = age / aLife;
          float sc = mix(aSize.x, aSize.y, pow(max(t, 0.0001), 0.58));
          float ang = aParams.x;
          float ca = cos(ang), sa = sin(ang);
          vec3 lp = vec3(
            (position.x * ca - position.z * sa) * sc,
            0.0,
            (position.x * sa + position.z * ca) * sc
          );
          vec3 wp = vec3(aOrigin.x + lp.x, aOrigin.y, aOrigin.z + uScrollZ + lp.z);
          vCamFade = smoothstep(2.5, 9.0, length(wp - cameraPosition));
          vUv = uv;
          vAge = t;
          vMode = aParams.y;
          vStrength = aParams.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uWakeTex;
        uniform vec3 uAtmoSunDisc;
        uniform vec3 uAtmoRayleigh;

        varying vec2 vUv;
        varying float vAge;
        varying float vMode;
        varying float vStrength;
        varying float vCamFade;

        void main() {
          vec2 wt = texture2D(uWakeTex, vUv).rg;
          float mask = vMode < 0.5 ? wt.r : wt.g;
          float fade = smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(0.32, 1.0, vAge));
          float alpha = mask * fade * vStrength * vCamFade;
          if (alpha < 0.015) discard;
          vec3 foamCol = mix(uAtmoRayleigh, vec3(0.95, 0.97, 0.98), 0.72) * (0.65 + 0.45 * uAtmoSunDisc);
          gl_FragColor = vec4(foamCol, alpha);
        }
      `,
    });

    const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
    wakeMesh.frustumCulled = false;
    wakeMesh.renderOrder = 2;
    scene.add(wakeMesh);

    let wakeCursor = 0;
    let wakeDirty = false;

    function spawnWake(x, z, startSize, endSize, life, angle, mode, strength) {
      const i = wakeCursor;
      wakeCursor = (wakeCursor + 1) % MAX_WAKES;
      const i3 = i * 3;
      const i2 = i * 2;
      wOrigin[i3] = x;
      wOrigin[i3 + 1] = WATER_Y + 0.09;
      wOrigin[i3 + 2] = z - sharedScrollZ.value;
      wBirth[i] = sharedTime.value;
      wLife[i] = life;
      wSize[i2] = startSize;
      wSize[i2 + 1] = endSize;
      wParams[i3] = angle;
      wParams[i3 + 1] = mode; // 0 = V-wake, 1 = circular splash ring
      wParams[i3 + 2] = strength;
      wakeDirty = true;
    }

    function applyObliqueClip(cam) {
      clipPlane.set(new THREE.Vector3(0, 1, 0), -WATER_Y + 0.06);
      clipPlane.applyMatrix4(cam.matrixWorldInverse);
      clipVec.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);

      const proj = cam.projectionMatrix.elements;
      qVec.x = (Math.sign(clipVec.x) + proj[8]) / proj[0];
      qVec.y = (Math.sign(clipVec.y) + proj[9]) / proj[5];
      qVec.z = -1.0;
      qVec.w = (1.0 + proj[10]) / proj[14];
      const dot = clipVec.dot(qVec);
      if (Math.abs(dot) < 0.0001) return;
      clipVec.multiplyScalar(2.0 / dot);
      proj[2] = clipVec.x;
      proj[6] = clipVec.y;
      proj[10] = clipVec.z + 1.0 - 0.002;
      proj[14] = clipVec.w;
    }

    return {
      WATER_Y,
      mesh: waterMesh,
      setSize(width, height) {
        const w = Math.max(2, Math.floor(width));
        const h = Math.max(2, Math.floor(height));
        const rw = Math.max(2, Math.ceil(w * 0.5));
        const rh = Math.max(2, Math.ceil(h * 0.5));
        reflTarget.setSize(rw, rh);
        waterUniforms.uResolution.value.set(w, h);
      },
      setTheme(theme) {
        const isNight = theme === 'night';
        waterUniforms.uNightMix.value = isNight ? 1.0 : 0.0;
        if (isNight) {
          waterUniforms.uShallowCol.value.setRGB(0.02, 0.26, 0.42);
          waterUniforms.uDeepCol.value.setRGB(0.004, 0.018, 0.068);
          waterUniforms.uFoamCol.value.setRGB(0.66, 0.88, 0.98);
        } else {
          waterUniforms.uShallowCol.value.setRGB(0.06, 0.44, 0.46);
          waterUniforms.uDeepCol.value.setRGB(0.006, 0.048, 0.095);
          waterUniforms.uFoamCol.value.setRGB(0.95, 0.96, 0.94);
        }
      },
      spawnWake,
      clearWakes() {
        wBirth.fill(-999);
        wakeDirty = true;
      },
      updateAndReflect(camera, elapsed, worldScrollZ, gridHelper, reflectSkipList) {
        sharedTime.value = elapsed;
        sharedScrollZ.value = worldScrollZ;
        updateDepthTexture(worldScrollZ);

        if (wakeDirty) {
          wOriginAttr.needsUpdate = true;
          wBirthAttr.needsUpdate = true;
          wLifeAttr.needsUpdate = true;
          wSizeAttr.needsUpdate = true;
          wParamsAttr.needsUpdate = true;
          wakeDirty = false;
        }

        // Render true planar reflection of terrain, trees, sky, jets & explosions
        camera.updateMatrixWorld();
        camera.getWorldDirection(tmpFwd);
        mirrorCam.fov = camera.fov;
        mirrorCam.aspect = camera.aspect;
        mirrorCam.near = camera.near;
        mirrorCam.far = camera.far;
        mirrorCam.position.set(camera.position.x, 2 * WATER_Y - camera.position.y, camera.position.z);
        tmpTarget.set(
          mirrorCam.position.x + tmpFwd.x,
          mirrorCam.position.y - tmpFwd.y,
          mirrorCam.position.z + tmpFwd.z
        );
        mirrorCam.up.set(-camera.up.x, camera.up.y, camera.up.z).normalize();
        mirrorCam.lookAt(tmpTarget);
        mirrorCam.updateMatrixWorld();
        mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();
        mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
        applyObliqueClip(mirrorCam);

        const prevTarget = renderer.getRenderTarget();
        const prevGridVis = gridHelper ? gridHelper.visible : false;
        waterMesh.visible = false;
        wakeMesh.visible = false;
        if (gridHelper) gridHelper.visible = false;

        // Temporarily hide invisible sub-meshes (e.g. buried tree trunks, dust motes) in wavy half-res reflection
        const savedVis = [];
        if (reflectSkipList) {
          for (let i = 0; i < reflectSkipList.length; i++) {
            const obj = reflectSkipList[i];
            if (obj && obj.visible) {
              obj.visible = false;
              savedVis.push(obj);
            }
          }
        }

        renderer.setRenderTarget(reflTarget);
        renderer.clear();
        renderer.render(scene, mirrorCam);

        renderer.setRenderTarget(prevTarget);
        waterMesh.visible = true;
        wakeMesh.visible = true;
        if (gridHelper) gridHelper.visible = prevGridVis;
        for (let i = 0; i < savedVis.length; i++) {
          savedVis[i].visible = true;
        }
      },
    };
  }

  window.JetWater = {
    createRealisticWater,
    WATER_Y,
  };
})();
