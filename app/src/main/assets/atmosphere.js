/* Single-Sun Atmospheric Scattering System (Rayleigh + Mie + Valley Aerial Perspective)
 * Sky dome, directional sunlight, hemisphere/ambient irradiance, and distance fog
 * ALL derive mathematically from the exact same sun direction and scattering parameters. */
(function () {
  const ATMO_PRESETS = {
    canyon: {
      // Low golden-hour sun (~7.8° elevation) for warm raking light, deep blue shadows, long silhouettes
      sunDir: new THREE.Vector3(0.36, 0.136, -0.923).normalize(),
      rayleighColor: [0.18, 0.44, 0.88],
      zenithColor: [0.032, 0.125, 0.34],
      horizonColor: [0.96, 0.56, 0.28],
      mieColor: [1.0, 0.62, 0.26],
      sunDiscColor: [1.0, 0.94, 0.78],
      baseFog: 0.00125,
      valleyFog: 0.0044,
      valleyFalloff: 0.115,
      mieG: 0.80,
      sunIntensity: 2.95,
      exposure: 1.06,
      isNight: 0.0,
    },
    night: {
      // Low polar moon/twilight (~9.5° elevation) with crisp steel-cyan rim light & deep cobalt shadows
      sunDir: new THREE.Vector3(-0.30, 0.165, -0.939).normalize(),
      rayleighColor: [0.06, 0.20, 0.48],
      zenithColor: [0.008, 0.022, 0.085],
      horizonColor: [0.075, 0.21, 0.39],
      mieColor: [0.36, 0.80, 1.0],
      sunDiscColor: [0.80, 0.96, 1.0],
      baseFog: 0.00145,
      valleyFog: 0.0042,
      valleyFalloff: 0.105,
      mieG: 0.82,
      sunIntensity: 2.05,
      exposure: 1.12,
      isNight: 1.0,
    },
  };

  // Shared GLSL scattering function used identically by BOTH sky dome and aerial perspective fog
  const GLSL_SCATTER_PARS = `
    uniform vec3 uAtmoSunDir;
    uniform vec3 uAtmoZenith;
    uniform vec3 uAtmoRayleigh;
    uniform vec3 uAtmoHorizon;
    uniform vec3 uAtmoMieColor;
    uniform vec3 uAtmoSunDisc;
    uniform float uAtmoMieG;
    uniform float uAtmoBaseFog;
    uniform float uAtmoValleyFog;
    uniform float uAtmoValleyFalloff;

    vec3 computeScatterSky(vec3 dir, bool includeDisc) {
      vec3 d = normalize(dir);
      float elev = clamp(d.y, 0.0, 1.0);
      float mu = max(dot(d, normalize(uAtmoSunDir)), 0.0001);

      // Rayleigh optical depth: deep blue zenith, cooler azure sky away from sun
      float rayPhase = 0.75 * (1.0 + mu * mu);
      vec3 baseSky = mix(uAtmoRayleigh, uAtmoZenith, smoothstep(0.08, 0.72, elev));
      vec3 col = baseSky * (0.68 + 0.34 * rayPhase);

      // Warm horizon haze thickness (thicker at low viewing elevation)
      float horizonBand = exp(-elev * 5.2);
      col = mix(col, uAtmoHorizon, horizonBand * 0.86);

      // Henyey-Greenstein Mie forward scattering (warm glow toward sun, cool away)
      float g = uAtmoMieG;
      float g2 = g * g;
      float hg = (1.0 - g2) / (4.0 * 3.14159 * pow(max(1.0 + g2 - 2.0 * g * mu, 0.0001), 1.5));
      float mieMask = (0.35 + 0.65 * horizonBand);
      col += uAtmoMieColor * min(hg * 0.36, 1.15) * mieMask;

      // Subtle warm glow wrapping around the sun elevation
      col += uAtmoMieColor * pow(mu, 8.0) * 0.28 * (0.4 + 0.6 * horizonBand);

      if (includeDisc) {
        float sunGlow = pow(mu, 180.0) * 1.15;
        float sunCore = smoothstep(0.9988, 0.9997, mu) * 2.2;
        col += uAtmoSunDisc * (sunGlow + sunCore);
      }
      return col;
    }
  `;

  function vec3FromArr(a) {
    return new THREE.Vector3(a[0], a[1], a[2]);
  }

  function colorFromArr(a) {
    return new THREE.Color(a[0], a[1], a[2]);
  }

  // Exact JS mirror of GLSL computeScatterSky for syncing sun, hemisphere, ambient & fog colors
  function evalScatterJS(dir, preset) {
    const d = dir.clone().normalize();
    const elev = Math.max(0, Math.min(1, d.y));
    const mu = Math.max(d.dot(preset.sunDir), 0.0001);
    const rayPhase = 0.75 * (1 + mu * mu);
    const zMix = Math.max(0, Math.min(1, (elev - 0.08) / (0.72 - 0.08)));
    const sZ = zMix * zMix * (3 - 2 * zMix);

    const col = [0, 0, 0];
    const hBand = Math.exp(-elev * 5.2);
    const g = preset.mieG;
    const g2 = g * g;
    const hg = (1 - g2) / (4 * Math.PI * Math.pow(Math.max(1 + g2 - 2 * g * mu, 0.0001), 1.5));
    const mieAmt = Math.min(hg * 0.36, 1.15) * (0.35 + 0.65 * hBand);
    const wrap = Math.pow(mu, 8) * 0.28 * (0.4 + 0.6 * hBand);

    for (let i = 0; i < 3; i++) {
      const base = preset.rayleighColor[i] * (1 - sZ) + preset.zenithColor[i] * sZ;
      let c = base * (0.68 + 0.34 * rayPhase);
      c = c * (1 - hBand * 0.86) + preset.horizonColor[i] * (hBand * 0.86);
      c += preset.mieColor[i] * (mieAmt + wrap);
      col[i] = Math.max(0, Math.min(1, c));
    }
    return new THREE.Color(col[0], col[1], col[2]);
  }

  function createAtmosphere(initialTheme) {
    const p = ATMO_PRESETS[initialTheme] || ATMO_PRESETS.canyon;
    const emptyShadowTex = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    emptyShadowTex.needsUpdate = true;

    const uniforms = {
      uAtmoSunDir: { value: p.sunDir.clone() },
      uAtmoZenith: { value: vec3FromArr(p.zenithColor) },
      uAtmoRayleigh: { value: vec3FromArr(p.rayleighColor) },
      uAtmoHorizon: { value: vec3FromArr(p.horizonColor) },
      uAtmoMieColor: { value: vec3FromArr(p.mieColor) },
      uAtmoSunDisc: { value: vec3FromArr(p.sunDiscColor) },
      uAtmoMieG: { value: p.mieG },
      uAtmoBaseFog: { value: p.baseFog },
      uAtmoValleyFog: { value: p.valleyFog },
      uAtmoValleyFalloff: { value: p.valleyFalloff },
      uCloudShadowMap: { value: emptyShadowTex },
      uCloudDrift: { value: new THREE.Vector2(0, 0) },
      uCloudShadowScale: { value: 0.0082 },
      uCloudMidY: { value: 23.25 },
      uCloudShadowStrength: { value: 0.58 },
      uHasCloudShadow: { value: 0.0 },
      uAtmoNight: { value: p.isNight || 0.0 },
      uAtmoTime: { value: 0.0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vSkyDir;
        void main() {
          vSkyDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        ${GLSL_SCATTER_PARS}
        uniform float uAtmoNight;
        uniform float uAtmoTime;
        varying vec3 vSkyDir;

        float skyHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float skyNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = skyHash(i);
          float b = skyHash(i + vec2(1.0, 0.0));
          float c = skyHash(i + vec2(0.0, 1.0));
          float d = skyHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          vec3 d = normalize(vSkyDir);
          vec3 col = computeScatterSky(d, true);

          // High-altitude sunlit cirrus wisps break up empty daytime zenith sky
          if (d.y > 0.04) {
            vec2 cuv = d.xz / (d.y + 0.22);
            float w1 = skyNoise(cuv * vec2(0.85, 2.6) + vec2(uAtmoTime * 0.004, 0.0));
            float w2 = skyNoise(cuv * vec2(2.1, 5.4) - vec2(0.0, uAtmoTime * 0.006));
            float cirrus = smoothstep(0.56, 0.88, w1 * 0.65 + w2 * 0.35) * smoothstep(0.04, 0.24, d.y) * smoothstep(0.95, 0.42, d.y);
            float mu = max(dot(d, normalize(uAtmoSunDir)), 0.0001);
            vec3 cirrusCol = mix(uAtmoHorizon, uAtmoSunDisc, 0.42 + 0.45 * pow(mu, 4.0));
            col = mix(col, cirrusCol * 1.15, cirrus * mix(0.28, 0.08, uAtmoNight));
          }

          // Crisp polar stars + faint high-altitude aurora ribbon in night theme
          if (uAtmoNight > 0.01 && d.y > 0.08) {
            vec2 sp = floor(vec2(atan(d.z, d.x) * 90.0, asin(clamp(d.y, 0.0, 1.0)) * 90.0));
            float h = skyHash(sp);
            float twinkle = 0.72 + 0.28 * sin(uAtmoTime * (1.8 + h * 3.0) + h * 40.0);
            float star = smoothstep(0.992, 0.9995, h) * smoothstep(0.10, 0.35, d.y) * twinkle;
            col += mix(vec3(0.65, 0.84, 1.0), vec3(1.0, 0.96, 0.88), skyHash(sp + 9.7)) * star * 1.35 * uAtmoNight;

            // Subtle sweeping northern lights curtain
            float aWave = sin(d.x * 5.2 + uAtmoTime * 0.08 + skyNoise(d.xz * 2.4) * 2.5);
            float aDiff = (d.y - (0.30 + aWave * 0.065)) * 12.0;
            float aBand = exp(-(aDiff * aDiff));
            float aRay = skyNoise(vec2(d.x * 16.0 + uAtmoTime * 0.06, d.y * 2.0));
            vec3 aCol = mix(vec3(0.05, 0.78, 0.72), vec3(0.28, 0.45, 0.95), smoothstep(0.26, 0.44, d.y));
            col += aCol * aBand * (0.28 + 0.72 * aRay) * 0.34 * uAtmoNight * smoothstep(0.1, 0.25, d.y);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(540, 32, 20), skyMat);
    skyDome.renderOrder = -10;

    return {
      skyDome,
      uniforms,
      preset: p,
      setTheme(theme, scene, sunLight, hemiLight, ambientLight, renderer) {
        const pr = ATMO_PRESETS[theme] || ATMO_PRESETS.canyon;
        this.preset = pr;
        uniforms.uAtmoSunDir.value.copy(pr.sunDir);
        uniforms.uAtmoZenith.value.set(pr.zenithColor[0], pr.zenithColor[1], pr.zenithColor[2]);
        uniforms.uAtmoRayleigh.value.set(pr.rayleighColor[0], pr.rayleighColor[1], pr.rayleighColor[2]);
        uniforms.uAtmoHorizon.value.set(pr.horizonColor[0], pr.horizonColor[1], pr.horizonColor[2]);
        uniforms.uAtmoMieColor.value.set(pr.mieColor[0], pr.mieColor[1], pr.mieColor[2]);
        uniforms.uAtmoSunDisc.value.set(pr.sunDiscColor[0], pr.sunDiscColor[1], pr.sunDiscColor[2]);
        uniforms.uAtmoMieG.value = pr.mieG;
        uniforms.uAtmoBaseFog.value = pr.baseFog;
        uniforms.uAtmoValleyFog.value = pr.valleyFog;
        uniforms.uAtmoValleyFalloff.value = pr.valleyFalloff;
        uniforms.uAtmoNight.value = pr.isNight || 0.0;

        // Derive ALL scene lights and fog from the exact same sun & scattering math
        const zenithCol = evalScatterJS(new THREE.Vector3(0, 1, 0), pr);
        const horizSunCol = evalScatterJS(pr.sunDir.clone(), pr);
        const horizAwayCol = evalScatterJS(new THREE.Vector3(-pr.sunDir.x, 0.08, -pr.sunDir.z), pr);

        // Directional sunlight: high key intensity for crisp warm-lit ridges vs cool deep shadows
        if (sunLight) {
          sunLight.position.copy(pr.sunDir).multiplyScalar(220);
          sunLight.color.copy(colorFromArr(pr.sunDiscColor)).lerp(colorFromArr(pr.mieColor), 0.34);
          sunLight.intensity = pr.sunIntensity;
        }
        // Restrained cool sky fill & darker ground bounce so cliffs never look washed-out
        if (hemiLight) {
          hemiLight.color.copy(zenithCol).lerp(horizAwayCol, 0.48);
          hemiLight.groundColor
            .copy(horizSunCol)
            .multiplyScalar(theme === 'night' ? 0.16 : 0.24);
          hemiLight.intensity = theme === 'night' ? 0.56 : 0.62;
        }
        // Keep ambient minimal for real AAA chiaroscuro shadow separation
        if (ambientLight) {
          ambientLight.color.copy(horizAwayCol).lerp(zenithCol, 0.55);
          ambientLight.intensity = theme === 'night' ? 0.24 : 0.18;
        }
        // Fallback FogExp2 for unpatched basic sprites matches blended atmospheric horizon
        if (scene && scene.fog) {
          scene.fog.color.copy(horizAwayCol).lerp(horizSunCol, 0.42);
          scene.fog.density = pr.baseFog * 1.15;
        }
        if (renderer) {
          renderer.toneMappingExposure = pr.exposure;
        }
      },
      update(elapsed) {
        uniforms.uAtmoTime.value = elapsed;
      },
      attachCloudShadows(sharedUniforms) {
        if (!sharedUniforms) return;
        uniforms.uCloudShadowMap = sharedUniforms.uCloudShadowMap;
        uniforms.uCloudDrift = sharedUniforms.uCloudDrift;
        uniforms.uCloudShadowScale = sharedUniforms.uCloudShadowScale;
        uniforms.uCloudMidY = sharedUniforms.uCloudMidY;
        uniforms.uCloudShadowStrength = sharedUniforms.uCloudShadowStrength;
        uniforms.uHasCloudShadow.value = 1.0;
      },
      /* Inject exact sky-matched aerial perspective, valley haze & moving cloud shadows into any MeshStandardMaterial */
      injectAerialPerspective(shader) {
        Object.assign(shader.uniforms, uniforms);

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `
            #include <common>
            varying vec3 vAtmoWorldPos;
            `
          )
          .replace(
            '#include <worldpos_vertex>',
            `
            #include <worldpos_vertex>
            vec4 atmoWp = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              atmoWp = instanceMatrix * atmoWp;
            #endif
            atmoWp = modelMatrix * atmoWp;
            vAtmoWorldPos = atmoWp.xyz;
            `
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `
            #include <common>
            ${GLSL_SCATTER_PARS}
            uniform sampler2D uCloudShadowMap;
            uniform vec2 uCloudDrift;
            uniform float uCloudShadowScale;
            uniform float uCloudMidY;
            uniform float uCloudShadowStrength;
            uniform float uHasCloudShadow;
            varying vec3 vAtmoWorldPos;
            `
          )
          .replace(
            '#include <fog_fragment>',
            `
            #include <fog_fragment>
            vec3 atmoToFrag = vAtmoWorldPos - cameraPosition;
            float atmoDist = length(atmoToFrag);
            vec3 atmoViewDir = atmoToFrag / max(atmoDist, 0.001);

            // Moving ground/valley cloud shadows cast along the exact sun direction
            if (uHasCloudShadow > 0.5) {
              float belowLayer = smoothstep(uCloudMidY + 8.0, uCloudMidY - 4.0, vAtmoWorldPos.y);
              if (belowLayer > 0.01) {
                float cloudT = max(0.0, (uCloudMidY - vAtmoWorldPos.y) / max(uAtmoSunDir.y, 0.08));
                vec2 cloudUv = (vAtmoWorldPos.xz + uAtmoSunDir.xz * cloudT + uCloudDrift) * uCloudShadowScale;
                float cloudCov = texture2D(uCloudShadowMap, cloudUv).r;
                if (atmoDist < 180.0) {
                  float cloudCovB = texture2D(uCloudShadowMap, cloudUv + vec2(0.014, -0.011)).r;
                  cloudCov = 0.65 * cloudCov + 0.35 * cloudCovB;
                }
                float cloudShadowMask = cloudCov * uCloudShadowStrength * belowLayer;
                vec3 cloudShadowTint = mix(vec3(0.46, 0.54, 0.68), uAtmoRayleigh * 0.85, 0.32);
                gl_FragColor.rgb *= mix(vec3(1.0), cloudShadowTint, cloudShadowMask);
              }
            }

            // Thicker haze pooling in low valleys; crisp peaks rise above the mist
            float atmoValFrag = exp(-max(0.0, vAtmoWorldPos.y + 1.5) * uAtmoValleyFalloff);
            float atmoValCam = exp(-max(0.0, cameraPosition.y + 1.5) * uAtmoValleyFalloff);
            float atmoDensity = uAtmoBaseFog + uAtmoValleyFog * (0.55 * atmoValFrag + 0.45 * atmoValCam);
            float atmoAmt = 1.0 - exp(-pow(max(atmoDist * atmoDensity, 0.0001), 1.16));
            atmoAmt = clamp(atmoAmt, 0.0, 0.94);

            // Fade strictly into the exact scattered sky color behind the object
            // (cooler blue away from the sun, warmer golden-amber toward it)
            vec3 atmoSkyCol = computeScatterSky(vec3(atmoViewDir.x, max(atmoViewDir.y, 0.0), atmoViewDir.z), false);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, atmoSkyCol, atmoAmt);
            `
          );
      },
      patchMaterial(mat) {
        if (!mat || mat.userData.atmoPatched) return mat;
        mat.fog = false; // prevent double-fog washout with Three.js uniform FogExp2
        const prevCompile = mat.onBeforeCompile;
        mat.onBeforeCompile = (shader, renderer) => {
          if (typeof prevCompile === 'function') {
            prevCompile(shader, renderer);
          }
          this.injectAerialPerspective(shader);
        };
        mat.customProgramCacheKey = () =>
          'atmo_' + (mat.userData.customKey || 'std');
        mat.userData.atmoPatched = true;
        mat.needsUpdate = true;
        return mat;
      },
    };
  }

  let singleton = null;
  function getAtmosphere(initialTheme) {
    if (!singleton) {
      singleton = createAtmosphere(initialTheme || 'canyon');
    }
    return singleton;
  }

  window.JetAtmosphere = {
    getAtmosphere,
    ATMO_PRESETS,
    GLSL_SCATTER_PARS,
  };
})();
