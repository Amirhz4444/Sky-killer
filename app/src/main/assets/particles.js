/* Layered GPU Particle System for AsemanNavard 3D
 * - Single-draw-call InstancedBufferGeometry pools (all kinematics on GPU):
 *     1. White-hot flash + shockwave ring pool (AdditiveBlending)
 *     2. Fireball -> cooling yellow/orange/black smoke & trail smoke pool (sun-lit, normal-mapped, explosion-lit)
 *     3. Velocity-stretched spark & exhaust streak pool (AdditiveBlending)
 *     4. Tumbling metallic debris shards (depth-tested) that leave live billowing smoke trails
 * - Pooled dynamic PointLights (no shader recompiles) briefly light terrain, trees, water & jets per blast.
 * - World-scroll anchor uniform (uScrollZ) moves all smoke/fire/debris smoothly with zero CPU particle iteration.
 * - Smooth near-camera distance fade on every particle layer. */
(function () {
  const MAX_FLASH = 28;
  const MAX_SMOKE = 1600;
  const MAX_SPARK = 1200;
  const MAX_DEBRIS = 128;
  const MAX_EXP_LIGHTS = 4;

  // Deterministic tiny hash for offline procedural puff/normal/spark textures
  function hash2(x, y, seed) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise(u, v, freq, seed) {
    const x = u * freq;
    const y = v * freq;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const wrap = (n) => ((n % freq) + freq) % freq;
    const a = hash2(wrap(ix), wrap(iy), seed);
    const b = hash2(wrap(ix + 1), wrap(iy), seed);
    const c = hash2(wrap(ix), wrap(iy + 1), seed);
    const d = hash2(wrap(ix + 1), wrap(iy + 1), seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  }

  function fbm2(u, v, octaves, baseFreq, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = baseFreq;
    for (let i = 0; i < octaves; i++) {
      sum += valueNoise(u, v, f, seed + i * 31) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  /* Procedural 128x128 billow puff texture:
   * R = cauliflower density alpha
   * G = tangent normal X (0..1 -> -1..1)
   * B = tangent normal Y (0..1 -> -1..1)
   * A = high-freq erosion/soot breakup mask */
  function createSmokePuffTexture() {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    const height = new Float32Array(size * size);

    for (let y = 0; y < size; y++) {
      const v = (y + 0.5) / size;
      const dy = (v - 0.5) * 2.0;
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size;
        const dx = (u - 0.5) * 2.0;
        const r = Math.hypot(dx, dy);

        const n1 = fbm2(u, v, 4, 4, 17);
        const n2 = fbm2(u, v, 3, 8, 73);
        const radial = Math.max(0, 1.0 - r * r);
        const billow = Math.pow(radial, 1.15) * (0.58 + 0.68 * n1);
        const alpha = Math.max(0, Math.min(1, (billow - 0.14) * 1.45));
        height[y * size + x] = alpha;

        const idx = (y * size + x) * 4;
        data[idx] = Math.round(alpha * 255);
        data[idx + 3] = Math.round(Math.max(0, Math.min(1, 0.32 * n1 + 0.68 * n2)) * 255);
      }
    }

    // Derive soft spherical + bumpy tangent-space normals from billow height field
    for (let y = 0; y < size; y++) {
      const dy = ((y + 0.5) / size - 0.5) * 2.0;
      for (let x = 0; x < size; x++) {
        const dx = ((x + 0.5) / size - 0.5) * 2.0;
        const xm = Math.max(0, x - 1);
        const xp = Math.min(size - 1, x + 1);
        const ym = Math.max(0, y - 1);
        const yp = Math.min(size - 1, y + 1);
        const gx = (height[y * size + xp] - height[y * size + xm]) * 2.2;
        const gy = (height[yp * size + x] - height[ym * size + x]) * 2.2;

        // Blend spherical puff curvature with bump detail so sun hits round volumetric lobes
        let nx = dx * 0.88 - gx;
        let ny = -dy * 0.88 + gy;
        let nz = Math.sqrt(Math.max(0.08, 1.0 - Math.min(0.92, nx * nx + ny * ny)));
        const invLen = 1.0 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;

        const idx = (y * size + x) * 4;
        data[idx + 1] = Math.round((nx * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((ny * 0.5 + 0.5) * 255);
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

  /* Procedural crisp white-hot flash + radial corona + shockwave texture */
  function createFlashTexture() {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const dy = ((y + 0.5) / size - 0.5) * 2.0;
      for (let x = 0; x < size; x++) {
        const dx = ((x + 0.5) / size - 0.5) * 2.0;
        const r = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const spikes = 0.72 + 0.28 * Math.pow(Math.max(0, Math.abs(Math.cos(ang * 4.0))), 3.0);
        const core = Math.exp(-r * r * 14.0);
        const halo = Math.exp(-r * 3.8) * spikes * 0.72;
        const ring = Math.exp(-Math.pow((r - 0.76) * 10.0, 2.0)) * 0.85;
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(Math.min(1, core) * 255);
        data[idx + 1] = Math.round(Math.min(1, halo) * 255);
        data[idx + 2] = Math.round(Math.min(1, ring) * 255);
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

  function makeInstancedQuad(maxCount) {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;
    geo.instanceCount = maxCount;
    return geo;
  }

  function makeDebrisShardGeo(maxCount) {
    const base = new THREE.DodecahedronGeometry(0.45, 0);
    // Flatten and stretch irregularly into torn fuselage/wing scrap silhouette
    const bp = base.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const y = bp.getY(i);
      const z = bp.getZ(i);
      bp.setXYZ(i, x * 1.45, y * 0.42, z * 0.92);
    }
    base.computeVertexNormals();
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.normal = base.attributes.normal;
    geo.instanceCount = maxCount;
    return geo;
  }

  function createParticleSystem(scene, atmosphere) {
    const smokeTex = createSmokePuffTexture();
    const flashTex = createFlashTexture();

    const sharedTime = { value: 0.0 };
    const sharedScrollZ = { value: 0.0 };

    // Shared explosion light uniforms mirrored from pooled THREE.PointLight instances
    const expLightPosArr = [];
    const expLightColArr = [];
    const lightPool = [];
    for (let i = 0; i < MAX_EXP_LIGHTS; i++) {
      const pl = new THREE.PointLight(0xffb347, 0.0, 90, 1.45);
      pl.castShadow = false;
      pl.position.set(0, -500, 0);
      scene.add(pl);
      lightPool.push({
        light: pl,
        active: false,
        x: 0,
        y: 0,
        anchorZ: 0,
        age: 99,
        life: 0.6,
        peakIntensity: 0,
        scale: 1,
        tint: new THREE.Color(1, 0.68, 0.28),
      });
      expLightPosArr.push(new THREE.Vector4(0, -500, 0, 1.0));
      expLightColArr.push(new THREE.Vector3(0, 0, 0));
    }
    const uExpLightPos = { value: expLightPosArr };
    const uExpLightCol = { value: expLightColArr };
    const uHasExpLight = { value: 0.0 };

    const atmoUniforms = atmosphere.uniforms;

    // -------------------------------------------------------------------------
    // 1. FLASH + SHOCKWAVE POOL (AdditiveBlending)
    // -------------------------------------------------------------------------
    const flashGeo = makeInstancedQuad(MAX_FLASH);
    const fOrigin = new Float32Array(MAX_FLASH * 3);
    const fBirth = new Float32Array(MAX_FLASH);
    const fLife = new Float32Array(MAX_FLASH);
    const fSize = new Float32Array(MAX_FLASH);
    const fSeed = new Float32Array(MAX_FLASH);
    const fColor = new Float32Array(MAX_FLASH * 3);
    fBirth.fill(-999);
    fLife.fill(0.1);

    const fOriginAttr = new THREE.InstancedBufferAttribute(fOrigin, 3);
    const fBirthAttr = new THREE.InstancedBufferAttribute(fBirth, 1);
    const fLifeAttr = new THREE.InstancedBufferAttribute(fLife, 1);
    const fSizeAttr = new THREE.InstancedBufferAttribute(fSize, 1);
    const fSeedAttr = new THREE.InstancedBufferAttribute(fSeed, 1);
    const fColorAttr = new THREE.InstancedBufferAttribute(fColor, 3);
    flashGeo.setAttribute('aOrigin', fOriginAttr);
    flashGeo.setAttribute('aBirth', fBirthAttr);
    flashGeo.setAttribute('aLife', fLifeAttr);
    flashGeo.setAttribute('aSize', fSizeAttr);
    flashGeo.setAttribute('aSeed', fSeedAttr);
    flashGeo.setAttribute('aColor', fColorAttr);

    const flashMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uScrollZ: sharedScrollZ,
        uFlashTex: { value: flashTex },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aOrigin;
        attribute float aBirth;
        attribute float aLife;
        attribute float aSize;
        attribute float aSeed;
        attribute vec3 aColor;

        uniform float uTime;
        uniform float uScrollZ;

        varying vec2 vUv;
        varying float vAge;
        varying float vCamFade;
        varying vec3 vColor;

        void main() {
          float age = uTime - aBirth;
          if (age < 0.0 || age > aLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float t = age / aLife;
          vec3 worldCenter = vec3(aOrigin.x, aOrigin.y, aOrigin.z + uScrollZ);

          // Fade smoothly when too close to camera
          float dist = length(worldCenter - cameraPosition);
          vCamFade = smoothstep(2.6, 8.5, dist);
          if (vCamFade <= 0.005) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          // Camera-aligned billboard
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

          float scale = aSize * (0.45 + 1.35 * pow(max(t, 0.0001), 0.36));
          float ang = aSeed * 6.28318;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 lp = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca) * scale;
          vec3 wp = worldCenter + right * lp.x + up * lp.y;

          vUv = uv;
          vAge = t;
          vColor = aColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uFlashTex;
        varying vec2 vUv;
        varying float vAge;
        varying float vCamFade;
        varying vec3 vColor;

        void main() {
          vec3 tex = texture2D(uFlashTex, vUv).rgb;
          float coreFade = pow(max(1.0 - vAge * 1.35, 0.0001), 2.2);
          float haloFade = pow(max(1.0 - vAge, 0.0001), 1.65);
          float ringFade = smoothstep(0.0, 0.16, vAge) * (1.0 - smoothstep(0.32, 1.0, vAge));

          vec3 col = vec3(1.0, 0.99, 0.94) * tex.r * coreFade * 1.55
                   + vColor * tex.g * haloFade * 1.05
                   + mix(vColor, vec3(1.0, 0.94, 0.80), 0.45) * tex.b * ringFade * 0.62;
          col *= vCamFade;
          float lum = max(col.r, max(col.g, col.b));
          if (lum < 0.01) discard;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const flashMesh = new THREE.Mesh(flashGeo, flashMat);
    flashMesh.frustumCulled = false;
    flashMesh.renderOrder = 5;
    scene.add(flashMesh);

    // -------------------------------------------------------------------------
    // 2. BILLOWING FIREBALL -> COOLING SMOKE & TRAIL SMOKE POOL
    // -------------------------------------------------------------------------
    const smokeGeo = makeInstancedQuad(MAX_SMOKE);
    const sOrigin = new Float32Array(MAX_SMOKE * 3);
    const sVel = new Float32Array(MAX_SMOKE * 3);
    const sBirth = new Float32Array(MAX_SMOKE);
    const sLife = new Float32Array(MAX_SMOKE);
    const sSize = new Float32Array(MAX_SMOKE * 2); // start, end
    const sSeed = new Float32Array(MAX_SMOKE * 3); // angle, spin, drag
    const sMode = new Float32Array(MAX_SMOKE);     // 0 = fireball->smoke, 1 = trail smoke, 2 = hot ember/boost puff
    const sColor = new Float32Array(MAX_SMOKE * 3);
    sBirth.fill(-999);
    sLife.fill(0.1);

    const sOriginAttr = new THREE.InstancedBufferAttribute(sOrigin, 3);
    const sVelAttr = new THREE.InstancedBufferAttribute(sVel, 3);
    const sBirthAttr = new THREE.InstancedBufferAttribute(sBirth, 1);
    const sLifeAttr = new THREE.InstancedBufferAttribute(sLife, 1);
    const sSizeAttr = new THREE.InstancedBufferAttribute(sSize, 2);
    const sSeedAttr = new THREE.InstancedBufferAttribute(sSeed, 3);
    const sModeAttr = new THREE.InstancedBufferAttribute(sMode, 1);
    const sColorAttr = new THREE.InstancedBufferAttribute(sColor, 3);
    smokeGeo.setAttribute('aOrigin', sOriginAttr);
    smokeGeo.setAttribute('aVelocity', sVelAttr);
    smokeGeo.setAttribute('aBirth', sBirthAttr);
    smokeGeo.setAttribute('aLife', sLifeAttr);
    smokeGeo.setAttribute('aSize', sSizeAttr);
    smokeGeo.setAttribute('aSeed', sSeedAttr);
    smokeGeo.setAttribute('aMode', sModeAttr);
    smokeGeo.setAttribute('aColor', sColorAttr);

    const smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uScrollZ: sharedScrollZ,
        uSmokeTex: { value: smokeTex },
        uAtmoSunDir: atmoUniforms.uAtmoSunDir,
        uAtmoZenith: atmoUniforms.uAtmoZenith,
        uAtmoRayleigh: atmoUniforms.uAtmoRayleigh,
        uAtmoHorizon: atmoUniforms.uAtmoHorizon,
        uAtmoMieColor: atmoUniforms.uAtmoMieColor,
        uAtmoSunDisc: atmoUniforms.uAtmoSunDisc,
        uAtmoBaseFog: atmoUniforms.uAtmoBaseFog,
        uAtmoValleyFog: atmoUniforms.uAtmoValleyFog,
        uAtmoValleyFalloff: atmoUniforms.uAtmoValleyFalloff,
        uExpLightPos: uExpLightPos,
        uExpLightCol: uExpLightCol,
        uHasExpLight: uHasExpLight,
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      vertexShader: `
        attribute vec3 aOrigin;
        attribute vec3 aVelocity;
        attribute float aBirth;
        attribute float aLife;
        attribute vec2 aSize;
        attribute vec3 aSeed;
        attribute float aMode;
        attribute vec3 aColor;

        uniform float uTime;
        uniform float uScrollZ;

        varying vec2 vUv;
        varying float vAge;
        varying float vMode;
        varying float vCamFade;
        varying float vRot;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vCamRight;
        varying vec3 vCamUp;
        varying vec3 vCamFwd;
        varying float vSeed;

        void main() {
          float age = uTime - aBirth;
          if (age < 0.0 || age > aLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float t = age / aLife;
          float drag = max(aSeed.z, 0.15);

          // Analytical drag displacement + gentle rising thermal buoyancy & lateral crosswind drift
          float dragDist = (1.0 - exp(-drag * age)) / drag;
          vec3 wind = aMode < 0.5
            ? vec3(1.6, 5.2, 0.8) * (age * age * 0.5)
            : vec3(1.4, 2.2, 0.4) * (age * 0.9);
          vec3 worldCenter = vec3(
            aOrigin.x + aVelocity.x * dragDist + wind.x,
            aOrigin.y + aVelocity.y * dragDist + wind.y,
            aOrigin.z + aVelocity.z * dragDist + wind.z + uScrollZ
          );

          // Near-camera fade prevents harsh screen-blocking smoke puffs
          float camDist = length(worldCenter - cameraPosition);
          vCamFade = smoothstep(2.8, 10.5, camDist);
          if (vCamFade <= 0.005) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);

          float grow = pow(max(t, 0.0001), aMode < 0.5 ? 0.52 : 0.65);
          float scale = mix(aSize.x, aSize.y, grow);
          float rot = aSeed.x * 6.28318 + (aSeed.y - 0.5) * age * 1.45;
          float ca = cos(rot);
          float sa = sin(rot);
          vec2 lp = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca) * scale;
          vec3 wp = worldCenter + right * lp.x + up * lp.y;

          vUv = uv;
          vAge = t;
          vMode = aMode;
          vRot = rot;
          vColor = aColor;
          vWorldPos = wp;
          vCamRight = right;
          vCamUp = up;
          vCamFwd = fwd;
          vSeed = aSeed.x;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uSmokeTex;
        uniform vec3 uAtmoSunDir;
        uniform vec3 uAtmoZenith;
        uniform vec3 uAtmoRayleigh;
        uniform vec3 uAtmoHorizon;
        uniform vec3 uAtmoMieColor;
        uniform vec3 uAtmoSunDisc;
        uniform float uAtmoBaseFog;
        uniform float uAtmoValleyFog;
        uniform float uAtmoValleyFalloff;
        uniform vec4 uExpLightPos[${MAX_EXP_LIGHTS}];
        uniform vec3 uExpLightCol[${MAX_EXP_LIGHTS}];
        uniform float uHasExpLight;

        varying vec2 vUv;
        varying float vAge;
        varying float vMode;
        varying float vCamFade;
        varying float vRot;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vCamRight;
        varying vec3 vCamUp;
        varying vec3 vCamFwd;
        varying float vSeed;

        void main() {
          vec4 tex = texture2D(uSmokeTex, vUv);
          float baseAlpha = tex.r;
          float erosion = tex.a;

          // Organic dissolve as smoke ages and dissipates
          float fadeIn = smoothstep(0.0, vMode < 0.5 ? 0.05 : 0.12, vAge);
          float erodeCut = smoothstep(0.18, 1.0, vAge) * 0.78;
          float shapeAlpha = smoothstep(erodeCut, erodeCut + 0.34, baseAlpha * (0.68 + 0.52 * erosion));
          float alpha = shapeAlpha * fadeIn * (1.0 - smoothstep(0.72, 1.0, vAge));
          alpha *= vCamFade * (vMode < 0.5 ? 0.94 : vMode < 1.5 ? 0.56 : 0.65);
          if (alpha < 0.015) discard;

          // Rotate tangent normal to match billboard spin and transform to world space
          vec2 tn = tex.gb * 2.0 - 1.0;
          float ca = cos(vRot);
          float sa = sin(vRot);
          vec2 rtn = vec2(tn.x * ca - tn.y * sa, tn.x * sa + tn.y * ca);
          float nz = sqrt(max(0.08, 1.0 - clamp(dot(rtn, rtn), 0.0, 0.92)));
          vec3 N = normalize(vCamRight * rtn.x + vCamUp * rtn.y - vCamFwd * nz);

          vec3 sunDir = normalize(uAtmoSunDir);
          vec3 toCam = normalize(cameraPosition - vWorldPos);

          // Single-sun wrapped diffuse + forward scattering silver rim
          float ndl = clamp(dot(N, sunDir) * 0.62 + 0.38, 0.0, 1.0);
          float fwdScatter = pow(max(dot(-toCam, sunDir), 0.0001), 4.0) * (1.0 - baseAlpha * 0.55);
          vec3 sunLight = mix(uAtmoSunDisc, uAtmoMieColor, 0.35) * (ndl * 1.15 + fwdScatter * 0.55);
          vec3 skyAmb = mix(uAtmoZenith, uAtmoRayleigh, 0.55) * 0.72 + uAtmoHorizon * 0.35;

          // Brief dynamic explosion flash illumination bouncing into nearby smoke puffs!
          vec3 blastBounce = vec3(0.0);
          if (uHasExpLight > 0.5) {
            for (int i = 0; i < ${MAX_EXP_LIGHTS}; i++) {
              if (uExpLightCol[i].r + uExpLightCol[i].g + uExpLightCol[i].b > 0.005) {
                vec3 toL = uExpLightPos[i].xyz - vWorldPos;
                float d2 = dot(toL, toL) + 12.0;
                float att = clamp(uExpLightPos[i].w / d2, 0.0, 2.2);
                float wrapL = clamp(dot(N, normalize(toL)) * 0.55 + 0.45, 0.0, 1.0);
                blastBounce += uExpLightCol[i] * att * wrapL;
              }
            }
          }

          vec3 finalRgb = vec3(0.0);

          if (vMode < 0.5) {
            // Layered fireball cooling: white-hot -> yellow -> orange -> ember red -> black smoke
            float heat = (1.0 - smoothstep(0.06, 0.56, vAge + (1.0 - erosion) * 0.16 - vSeed * 0.05));
            float coreHot = (1.0 - smoothstep(0.0, 0.22, vAge)) * smoothstep(0.35, 0.85, baseAlpha);

            vec3 whiteYellow = vec3(1.12, 1.02, 0.72);
            vec3 golden = vec3(1.06, 0.72, 0.14);
            vec3 fieryOrange = vec3(0.98, 0.34, 0.05);
            vec3 deepEmber = vec3(0.42, 0.09, 0.02);
            vec3 blackSoot = vec3(0.065, 0.068, 0.075);

            vec3 fireCol = mix(deepEmber, fieryOrange, smoothstep(0.08, 0.38, heat));
            fireCol = mix(fireCol, golden, smoothstep(0.35, 0.68, heat));
            fireCol = mix(fireCol, whiteYellow, smoothstep(0.65, 0.96, heat + coreHot * 0.45));

            // Sun-lit charcoal/gray smoke once cooled
            vec3 sootBase = mix(blackSoot, vec3(0.28, 0.30, 0.33), smoothstep(0.48, 0.96, vAge));
            vec3 smokeLit = sootBase * (skyAmb * 0.95 + sunLight * 1.12 + blastBounce * 0.75);

            float fireMix = smoothstep(0.04, 0.28, heat);
            finalRgb = mix(smokeLit, fireCol * (0.9 + 0.45 * erosion), fireMix);
          } else if (vMode < 1.5) {
            // Expanding, drifting, sun-lit smoke trail (missiles, debris, contrails, damaged planes)
            vec3 lit = vColor * (skyAmb * 0.78 + sunLight * 0.95 + blastBounce * 0.92);
            finalRgb = lit;
          } else {
            // Hot boost / impact puff that cools quickly into wispy tinted vapor
            float h = 1.0 - smoothstep(0.0, 0.48, vAge);
            vec3 cool = vec3(0.68, 0.74, 0.80) * (skyAmb * 0.8 + sunLight * 0.9 + blastBounce * 0.7);
            finalRgb = mix(cool, vColor * 1.15, h);
          }

          // Aerial perspective matching sky atmosphere so distant smoke fades naturally
          vec3 toFrag = vWorldPos - cameraPosition;
          float dFrag = length(toFrag);
          float valF = exp(-max(0.0, vWorldPos.y + 1.5) * uAtmoValleyFalloff);
          float fogD = uAtmoBaseFog + uAtmoValleyFog * valF * 0.6;
          float fogAmt = clamp(1.0 - exp(-dFrag * fogD), 0.0, 0.82);
          vec3 skyFade = mix(uAtmoRayleigh, uAtmoHorizon, 0.55);
          finalRgb = mix(finalRgb, skyFade, fogAmt * (vMode < 0.5 ? 0.55 : 0.85));

          gl_FragColor = vec4(finalRgb, alpha);
        }
      `,
    });

    const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
    smokeMesh.frustumCulled = false;
    smokeMesh.renderOrder = 3;
    scene.add(smokeMesh);

    // -------------------------------------------------------------------------
    // 3. VELOCITY-STRETCHED SPARK & STREAK POOL (AdditiveBlending)
    // -------------------------------------------------------------------------
    const sparkGeo = makeInstancedQuad(MAX_SPARK);
    const kOrigin = new Float32Array(MAX_SPARK * 3);
    const kVel = new Float32Array(MAX_SPARK * 3);
    const kBirth = new Float32Array(MAX_SPARK);
    const kLife = new Float32Array(MAX_SPARK);
    const kParams = new Float32Array(MAX_SPARK * 4); // width, stretch, drag, gravity
    const kColor = new Float32Array(MAX_SPARK * 3);
    kBirth.fill(-999);
    kLife.fill(0.1);

    const kOriginAttr = new THREE.InstancedBufferAttribute(kOrigin, 3);
    const kVelAttr = new THREE.InstancedBufferAttribute(kVel, 3);
    const kBirthAttr = new THREE.InstancedBufferAttribute(kBirth, 1);
    const kLifeAttr = new THREE.InstancedBufferAttribute(kLife, 1);
    const kParamsAttr = new THREE.InstancedBufferAttribute(kParams, 4);
    const kColorAttr = new THREE.InstancedBufferAttribute(kColor, 3);
    sparkGeo.setAttribute('aOrigin', kOriginAttr);
    sparkGeo.setAttribute('aVelocity', kVelAttr);
    sparkGeo.setAttribute('aBirth', kBirthAttr);
    sparkGeo.setAttribute('aLife', kLifeAttr);
    sparkGeo.setAttribute('aParams', kParamsAttr);
    sparkGeo.setAttribute('aColor', kColorAttr);

    const sparkMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uScrollZ: sharedScrollZ,
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aOrigin;
        attribute vec3 aVelocity;
        attribute float aBirth;
        attribute float aLife;
        attribute vec4 aParams;
        attribute vec3 aColor;

        uniform float uTime;
        uniform float uScrollZ;

        varying vec2 vUv;
        varying float vAge;
        varying float vCamFade;
        varying vec3 vColor;

        void main() {
          float age = uTime - aBirth;
          if (age < 0.0 || age > aLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float t = age / aLife;
          float width = aParams.x;
          float stretch = aParams.y;
          float drag = max(aParams.z, 0.15);
          float grav = aParams.w;

          // Position with drag + gravity
          float dFrac = (1.0 - exp(-drag * age)) / drag;
          vec3 worldCenter = vec3(
            aOrigin.x + aVelocity.x * dFrac,
            aOrigin.y + aVelocity.y * dFrac - 0.5 * grav * age * age,
            aOrigin.z + aVelocity.z * dFrac + uScrollZ
          );

          // Instantaneous velocity determines spark streak orientation & length
          vec3 curVel = aVelocity * exp(-drag * age) + vec3(0.0, -grav * age, 0.0);
          float spd = length(curVel);
          vec3 velDir = spd > 0.01 ? (curVel / spd) : vec3(0.0, 1.0, 0.0);

          vec3 toCam = normalize(cameraPosition - worldCenter);
          vec3 side = cross(velDir, toCam);
          float sideLen = length(side);
          side = sideLen > 0.001 ? (side / sideLen) : vec3(1.0, 0.0, 0.0);

          // Stretch directly with speed for cinematic streaking sparks!
          float len = width * 1.4 + spd * stretch;
          float w = width * (1.0 - t * 0.48);

          vec3 wp = worldCenter + velDir * (position.y * len) + side * (position.x * w);
          float camDist = length(worldCenter - cameraPosition);
          vCamFade = smoothstep(2.0, 7.5, camDist);
          vUv = uv;
          vAge = t;
          vColor = aColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying float vAge;
        varying float vCamFade;
        varying vec3 vColor;

        void main() {
          // Sharp glowing elongated streak core with feathered head/tail
          float dx = abs(vUv.x - 0.5) * 2.0;
          float dy = (vUv.y - 0.5) * 2.0;
          float core = exp(-dx * dx * 8.5) * exp(-dy * dy * 2.8);
          float fade = pow(max(1.0 - vAge, 0.0001), 1.35);

          // Sparks cool from white-hot tip to orange/crimson ember tail
          vec3 coolCol = mix(vColor * 0.72, vec3(0.95, 0.28, 0.05), smoothstep(0.25, 0.95, vAge));
          vec3 hotCol = mix(vec3(1.0, 0.98, 0.85), vColor, smoothstep(0.0, 0.45, vAge));
          vec3 col = mix(coolCol, hotCol, smoothstep(0.2, 0.9, vUv.y) * (1.0 - vAge * 0.5));
          col *= core * fade * 1.55 * vCamFade;
          if (max(col.r, max(col.g, col.b)) < 0.015) discard;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
    sparkMesh.frustumCulled = false;
    sparkMesh.renderOrder = 6;
    scene.add(sparkMesh);

    // -------------------------------------------------------------------------
    // 4. TUMBLING METALLIC DEBRIS SHARDS (each emits its own smoke trail!)
    // -------------------------------------------------------------------------
    const debrisGeo = makeDebrisShardGeo(MAX_DEBRIS);
    const dOrigin = new Float32Array(MAX_DEBRIS * 3);
    const dVel = new Float32Array(MAX_DEBRIS * 3);
    const dBirth = new Float32Array(MAX_DEBRIS);
    const dLife = new Float32Array(MAX_DEBRIS);
    const dRot = new Float32Array(MAX_DEBRIS * 4); // spinX, spinY, spinZ, scale
    const dColor = new Float32Array(MAX_DEBRIS * 3);
    dBirth.fill(-999);
    dLife.fill(0.1);

    const dOriginAttr = new THREE.InstancedBufferAttribute(dOrigin, 3);
    const dVelAttr = new THREE.InstancedBufferAttribute(dVel, 3);
    const dBirthAttr = new THREE.InstancedBufferAttribute(dBirth, 1);
    const dLifeAttr = new THREE.InstancedBufferAttribute(dLife, 1);
    const dRotAttr = new THREE.InstancedBufferAttribute(dRot, 4);
    const dColorAttr = new THREE.InstancedBufferAttribute(dColor, 3);
    debrisGeo.setAttribute('aOrigin', dOriginAttr);
    debrisGeo.setAttribute('aVelocity', dVelAttr);
    debrisGeo.setAttribute('aBirth', dBirthAttr);
    debrisGeo.setAttribute('aLife', dLifeAttr);
    debrisGeo.setAttribute('aRot', dRotAttr);
    debrisGeo.setAttribute('aColor', dColorAttr);

    const debrisMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedTime,
        uScrollZ: sharedScrollZ,
        uAtmoSunDir: atmoUniforms.uAtmoSunDir,
        uAtmoSunDisc: atmoUniforms.uAtmoSunDisc,
        uAtmoZenith: atmoUniforms.uAtmoZenith,
      },
      transparent: true,
      depthWrite: true,
      depthTest: true,
      vertexShader: `
        attribute vec3 aOrigin;
        attribute vec3 aVelocity;
        attribute float aBirth;
        attribute float aLife;
        attribute vec4 aRot;
        attribute vec3 aColor;

        uniform float uTime;
        uniform float uScrollZ;

        varying vec3 vNormalW;
        varying vec3 vColor;
        varying float vAge;
        varying float vCamFade;

        mat3 rotEuler(vec3 r) {
          float cx = cos(r.x), sx = sin(r.x);
          float cy = cos(r.y), sy = sin(r.y);
          float cz = cos(r.z), sz = sin(r.z);
          return mat3(
            cy * cz, cy * sz, -sy,
            sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy,
            cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy
          );
        }

        void main() {
          float age = uTime - aBirth;
          if (age < 0.0 || age > aLife) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float t = age / aLife;
          float grav = 24.0;
          float drag = 0.42;
          float dFrac = (1.0 - exp(-drag * age)) / drag;
          vec3 center = vec3(
            aOrigin.x + aVelocity.x * dFrac,
            aOrigin.y + aVelocity.y * dFrac - 0.5 * grav * age * age,
            aOrigin.z + aVelocity.z * dFrac + uScrollZ
          );
          if (center.y < -2.2) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          mat3 m = rotEuler(aRot.xyz * age);
          float sc = aRot.w * (1.0 - smoothstep(0.75, 1.0, t));
          vec3 wp = center + m * (position * sc);
          vNormalW = normalize(m * normal);
          vColor = aColor;
          vAge = t;
          vCamFade = smoothstep(2.0, 7.0, length(center - cameraPosition));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uAtmoSunDir;
        uniform vec3 uAtmoSunDisc;
        uniform vec3 uAtmoZenith;

        varying vec3 vNormalW;
        varying vec3 vColor;
        varying float vAge;
        varying float vCamFade;

        void main() {
          if (vCamFade < 0.02) discard;
          float ndl = max(dot(vNormalW, normalize(uAtmoSunDir)), 0.0);
          vec3 lit = vColor * (uAtmoZenith * 0.65 + uAtmoSunDisc * (0.28 + ndl * 0.95));
          // Glowing red-hot scorched metallic edges cooling rapidly after blast
          float glow = pow(max(1.0 - vAge * 1.65, 0.0001), 2.0);
          lit += vec3(1.0, 0.36, 0.06) * glow * 0.9;
          gl_FragColor = vec4(lit, vCamFade);
        }
      `,
    });

    const debrisMesh = new THREE.Mesh(debrisGeo, debrisMat);
    debrisMesh.frustumCulled = false;
    debrisMesh.renderOrder = 4;
    scene.add(debrisMesh);

    // Ring buffer cursors & dirty flags (only upload GPU buffers when new particles emitted)
    let flashCursor = 0;
    let smokeCursor = 0;
    let sparkCursor = 0;
    let debrisCursor = 0;
    let flashDirty = false;
    let smokeDirty = false;
    let sparkDirty = false;
    let debrisDirty = false;

    // Lightweight tracker for live debris smoke trails (<= 128 slots, zero GC allocs)
    const activeDebris = [];
    for (let i = 0; i < MAX_DEBRIS; i++) {
      activeDebris.push({
        active: false,
        ox: 0, oy: 0, oz: 0,
        vx: 0, vy: 0, vz: 0,
        birth: -999,
        life: 0,
        smokeTimer: 0,
        scale: 1,
      });
    }

    function emitFlash(worldX, worldY, worldZ, size, life, r, g, b) {
      const i = flashCursor;
      flashCursor = (flashCursor + 1) % MAX_FLASH;
      const i3 = i * 3;
      fOrigin[i3] = worldX;
      fOrigin[i3 + 1] = worldY;
      fOrigin[i3 + 2] = worldZ - sharedScrollZ.value;
      fBirth[i] = sharedTime.value;
      fLife[i] = life;
      fSize[i] = size;
      fSeed[i] = Math.random();
      fColor[i3] = r;
      fColor[i3 + 1] = g;
      fColor[i3 + 2] = b;
      flashDirty = true;
    }

    function emitSmoke(
      worldX, worldY, worldZ,
      vx, vy, vz,
      sizeStart, sizeEnd, life,
      mode, drag, r, g, b
    ) {
      const i = smokeCursor;
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      const i3 = i * 3;
      const i2 = i * 2;
      sOrigin[i3] = worldX;
      sOrigin[i3 + 1] = worldY;
      sOrigin[i3 + 2] = worldZ - sharedScrollZ.value;
      sVel[i3] = vx;
      sVel[i3 + 1] = vy;
      sVel[i3 + 2] = vz;
      sBirth[i] = sharedTime.value;
      sLife[i] = life;
      sSize[i2] = sizeStart;
      sSize[i2 + 1] = sizeEnd;
      sSeed[i3] = Math.random();
      sSeed[i3 + 1] = Math.random();
      sSeed[i3 + 2] = drag;
      sMode[i] = mode;
      sColor[i3] = r;
      sColor[i3 + 1] = g;
      sColor[i3 + 2] = b;
      smokeDirty = true;
    }

    function emitSpark(
      worldX, worldY, worldZ,
      vx, vy, vz,
      width, stretch, life,
      drag, gravity, r, g, b
    ) {
      const i = sparkCursor;
      sparkCursor = (sparkCursor + 1) % MAX_SPARK;
      const i3 = i * 3;
      const i4 = i * 4;
      kOrigin[i3] = worldX;
      kOrigin[i3 + 1] = worldY;
      kOrigin[i3 + 2] = worldZ - sharedScrollZ.value;
      kVel[i3] = vx;
      kVel[i3 + 1] = vy;
      kVel[i3 + 2] = vz;
      kBirth[i] = sharedTime.value;
      kLife[i] = life;
      kParams[i4] = width;
      kParams[i4 + 1] = stretch;
      kParams[i4 + 2] = drag;
      kParams[i4 + 3] = gravity;
      kColor[i3] = r;
      kColor[i3 + 1] = g;
      kColor[i3 + 2] = b;
      sparkDirty = true;
    }

    function emitDebris(worldX, worldY, worldZ, vx, vy, vz, scale, life, r, g, b) {
      const i = debrisCursor;
      debrisCursor = (debrisCursor + 1) % MAX_DEBRIS;
      const i3 = i * 3;
      const i4 = i * 4;
      const anchorZ = worldZ - sharedScrollZ.value;
      dOrigin[i3] = worldX;
      dOrigin[i3 + 1] = worldY;
      dOrigin[i3 + 2] = anchorZ;
      dVel[i3] = vx;
      dVel[i3 + 1] = vy;
      dVel[i3 + 2] = vz;
      dBirth[i] = sharedTime.value;
      dLife[i] = life;
      dRot[i4] = (Math.random() - 0.5) * 14.0;
      dRot[i4 + 1] = (Math.random() - 0.5) * 14.0;
      dRot[i4 + 2] = (Math.random() - 0.5) * 14.0;
      dRot[i4 + 3] = scale;
      dColor[i3] = r;
      dColor[i3 + 1] = g;
      dColor[i3 + 2] = b;
      debrisDirty = true;

      const slot = activeDebris[i];
      slot.active = true;
      slot.ox = worldX;
      slot.oy = worldY;
      slot.oz = anchorZ;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.birth = sharedTime.value;
      slot.life = life;
      slot.smokeTimer = 0.02 + Math.random() * 0.02;
      slot.scale = scale;
    }

    function triggerLight(worldX, worldY, worldZ, scale, tintHex) {
      // Pick inactive slot or the one closest to finishing
      let slot = lightPool[0];
      let worstScore = -1;
      for (let i = 0; i < lightPool.length; i++) {
        const l = lightPool[i];
        if (!l.active) {
          slot = l;
          break;
        }
        const progress = l.age / l.life;
        if (progress > worstScore) {
          worstScore = progress;
          slot = l;
        }
      }
      slot.active = true;
      slot.x = worldX;
      slot.y = worldY;
      slot.anchorZ = worldZ - sharedScrollZ.value;
      slot.age = 0;
      slot.life = 0.52 + Math.min(0.42, scale * 0.14);
      slot.scale = scale;
      slot.peakIntensity = Math.min(34, 11.0 + scale * 7.5);
      slot.light.distance = Math.min(180, 62 + scale * 32);
      if (tintHex) slot.tint.setHex(tintHex);
      else slot.tint.setRGB(1.0, 0.70, 0.25);
    }

    // Random unit sphere direction helper
    function randDir() {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const sp = Math.sin(phi);
      return [sp * Math.cos(theta), Math.cos(phi), sp * Math.sin(theta)];
    }

    return {
      spawnExplosion(pos, scale = 1.2, colorHex = 0xff7a1a) {
        const x = pos.x;
        const y = pos.y;
        const z = pos.z;
        const tint = new THREE.Color(colorHex);

        // Layer 1: Blinding white-hot flash + expanding shockwave ring
        emitFlash(x, y, z, 9.5 * scale, 0.22 + scale * 0.04, 1.0, 0.78, 0.36);
        emitFlash(
          x + (Math.random() - 0.5) * scale,
          y + (Math.random() - 0.5) * scale,
          z,
          5.8 * scale,
          0.14,
          1.0, 0.94, 0.68
        );

        // Layer 2: Multi-puff billowing fireball cooling yellow -> orange -> red -> black smoke
        const puffs = Math.min(34, Math.round(14 + scale * 8));
        for (let i = 0; i < puffs; i++) {
          const d = randDir();
          const spd = (5.0 + Math.random() * 18.0) * scale;
          const j = 0.85 * scale;
          const s0 = (1.6 + Math.random() * 2.2) * scale;
          const s1 = s0 * (2.6 + Math.random() * 1.4);
          const life = 1.05 + Math.random() * 0.95 + scale * 0.16;
          emitSmoke(
            x + (Math.random() - 0.5) * j,
            y + (Math.random() - 0.5) * j,
            z + (Math.random() - 0.5) * j,
            d[0] * spd,
            d[1] * spd + 3.2 * scale,
            d[2] * spd,
            s0,
            s1,
            life,
            0, // fireball -> cooling black smoke mode
            1.65 + Math.random() * 0.95,
            tint.r, tint.g, tint.b
          );
        }

        // Layer 3: Fast velocity-stretched fiery sparks arcing with gravity & drag
        const sparks = Math.min(68, Math.round(28 + scale * 16));
        for (let i = 0; i < sparks; i++) {
          const d = randDir();
          const spd = (26.0 + Math.random() * 58.0) * Math.sqrt(scale);
          emitSpark(
            x + d[0] * 0.6 * scale,
            y + d[1] * 0.6 * scale,
            z + d[2] * 0.6 * scale,
            d[0] * spd,
            d[1] * spd + 8.0,
            d[2] * spd,
            0.22 + Math.random() * 0.22,
            0.055 + Math.random() * 0.045,
            0.38 + Math.random() * 0.42,
            2.1 + Math.random() * 1.2,
            28.0,
            1.0,
            0.72 + Math.random() * 0.26,
            0.18 + Math.random() * 0.20
          );
        }

        // Layer 4: Tumbling metallic debris chunks that continuously emit smoke trails
        const pieces = Math.min(14, Math.round(5 + scale * 3.2));
        for (let i = 0; i < pieces; i++) {
          const d = randDir();
          const spd = (16.0 + Math.random() * 34.0) * Math.sqrt(scale);
          emitDebris(
            x, y, z,
            d[0] * spd,
            Math.abs(d[1]) * spd * 0.85 + 7.5,
            d[2] * spd,
            (0.65 + Math.random() * 0.95) * Math.min(1.8, scale * 0.78),
            1.15 + Math.random() * 0.95,
            0.18 + Math.random() * 0.14,
            0.20 + Math.random() * 0.12,
            0.24 + Math.random() * 0.12
          );
        }

        // Layer 5: Dynamic brief explosion illumination lighting up terrain, trees, jets & smoke!
        triggerLight(x, y, z, scale, colorHex);
      },

      spawnHitBurst(pos, isShield = false) {
        const x = pos.x, y = pos.y, z = pos.z;
        const r = isShield ? 0.2 : 1.0;
        const g = isShield ? 0.92 : 0.72;
        const b = isShield ? 1.0 : 0.22;
        emitFlash(x, y, z, isShield ? 3.8 : 2.6, 0.11, r, g, b);
        for (let i = 0; i < 8; i++) {
          const d = randDir();
          const spd = 16 + Math.random() * 24;
          emitSpark(x, y, z, d[0] * spd, d[1] * spd, d[2] * spd, 0.16, 0.04, 0.22 + Math.random() * 0.14, 3.0, 12.0, r, g, b);
        }
        if (!isShield) {
          emitSmoke(x, y, z, (Math.random() - 0.5) * 4, 2.5, (Math.random() - 0.5) * 4, 0.9, 3.4, 0.75, 0, 1.8, 1, 0.65, 0.2);
        }
      },

      spawnTrailSmoke(pos, size = 0.75, colorHex = 0xdbe5ef, mode = 1, life = 1.05, spread = 1.8) {
        const col = new THREE.Color(colorHex);
        emitSmoke(
          pos.x + (Math.random() - 0.5) * 0.28,
          pos.y + (Math.random() - 0.5) * 0.28,
          pos.z + (Math.random() - 0.5) * 0.28,
          (Math.random() - 0.5) * spread,
          (Math.random() - 0.2) * spread + 0.9,
          (Math.random() - 0.5) * spread,
          size,
          size * 4.2,
          life + Math.random() * 0.35,
          mode,
          0.95 + Math.random() * 0.45,
          col.r, col.g, col.b
        );
      },

      spawnExhaustSpark(pos, velZ = 42, r = 1.0, g = 0.75, b = 0.28, width = 0.18, life = 0.22) {
        emitSpark(
          pos.x + (Math.random() - 0.5) * 0.18,
          pos.y + (Math.random() - 0.5) * 0.18,
          pos.z,
          (Math.random() - 0.5) * 4.2,
          (Math.random() - 0.5) * 4.2,
          velZ + Math.random() * 18,
          width,
          0.032,
          life + Math.random() * 0.08,
          2.8,
          0.0,
          r, g, b
        );
      },

      spawnWaterSpray(pos, strength = 1.0, waterY = -1.6, splash = false) {
        const x = pos.x;
        const z = pos.z;
        const mistCount = splash ? Math.min(18, Math.round(8 + strength * 7)) : 2;
        for (let i = 0; i < mistCount; i++) {
          const side = splash ? (Math.random() - 0.5) * 2.0 : (i === 0 ? -1 : 1);
          const ox = x + side * (splash ? Math.random() * 2.6 * strength : (1.1 + Math.random() * 1.4));
          const vx = side * (splash ? 4.0 + Math.random() * 14.0 : 4.5 + Math.random() * 8.5) * strength;
          const vy = (splash ? 10.0 + Math.random() * 18.0 : 3.2 + Math.random() * 5.2) * strength;
          const vz = (Math.random() - 0.5) * 6.0;
          emitSmoke(
            ox,
            waterY + 0.35,
            z + (Math.random() - 0.5) * 1.5,
            vx, vy, vz,
            (splash ? 1.15 : 0.72) * strength,
            (splash ? 4.6 : 3.2) * strength,
            splash ? (0.9 + Math.random() * 0.55) : (0.62 + Math.random() * 0.32),
            1, // sun-lit expanding mist puff
            1.45,
            0.86, 0.94, 0.98
          );
        }

        // Glistening sunlit arcing water droplets kicked up off the river surface
        const dropCount = splash ? Math.min(28, Math.round(14 + strength * 10)) : 4;
        for (let i = 0; i < dropCount; i++) {
          const side = splash ? (Math.random() - 0.5) * 2.0 : (Math.random() > 0.5 ? 1 : -1);
          const vx = side * (6.0 + Math.random() * 16.0) * strength;
          const vy = (splash ? 14.0 + Math.random() * 22.0 : 6.0 + Math.random() * 9.0) * strength;
          const vz = (Math.random() - 0.5) * 14.0;
          emitSpark(
            x + side * (splash ? Math.random() * 1.8 : 0.9),
            waterY + 0.4,
            z,
            vx, vy, vz,
            0.18 + Math.random() * 0.14,
            0.036,
            0.42 + Math.random() * 0.28,
            1.2,
            30.0,
            0.82, 0.95, 1.0
          );
        }
      },

      clear() {
        fBirth.fill(-999);
        sBirth.fill(-999);
        kBirth.fill(-999);
        dBirth.fill(-999);
        flashDirty = smokeDirty = sparkDirty = debrisDirty = true;
        for (let i = 0; i < activeDebris.length; i++) activeDebris[i].active = false;
        for (let i = 0; i < lightPool.length; i++) {
          lightPool[i].active = false;
          lightPool[i].light.intensity = 0;
          expLightColArr[i].set(0, 0, 0);
        }
      },

      update(dt, elapsed, worldScrollZ) {
        sharedTime.value = elapsed;
        sharedScrollZ.value = worldScrollZ;

        // 1. Update pooled dynamic explosion lights (affect PBR terrain, trees, jets + smoke shader)
        let anyExpLight = false;
        for (let i = 0; i < lightPool.length; i++) {
          const l = lightPool[i];
          if (!l.active) {
            l.light.intensity = 0;
            expLightColArr[i].set(0, 0, 0);
            continue;
          }
          l.age += dt;
          if (l.age >= l.life) {
            l.active = false;
            l.light.intensity = 0;
            expLightColArr[i].set(0, 0, 0);
            continue;
          }
          anyExpLight = true;
          const t = l.age / l.life;
          const flicker = 1.0 + 0.14 * Math.sin(elapsed * 52.0 + i * 7.3);
          const falloff = Math.pow(Math.max(0, 1.0 - t), 1.9) * flicker;
          const wz = l.anchorZ + worldScrollZ;
          l.light.position.set(l.x, l.y, wz);

          // Shift light color hot white-yellow -> roaring orange -> deep ember red
          const lr = 1.0;
          const lg = t < 0.3 ? 0.94 - t * 0.6 : Math.max(0.18, 0.76 - (t - 0.3) * 0.85);
          const lb = t < 0.25 ? 0.72 - t * 2.2 : 0.06;
          l.light.color.setRGB(lr, lg, lb);
          l.light.intensity = l.peakIntensity * falloff;

          expLightPosArr[i].set(l.x, l.y, wz, 220.0 + l.scale * 160.0);
          const sI = falloff * (1.2 + l.scale * 0.45);
          expLightColArr[i].set(lr * sI, lg * sI, lb * sI);
        }
        uHasExpLight.value = anyExpLight ? 1.0 : 0.0;

        // 2. Emit billowing sun-lit smoke trails from active hurtling debris shards!
        const grav = 24.0;
        const drag = 0.42;
        for (let i = 0; i < activeDebris.length; i++) {
          const d = activeDebris[i];
          if (!d.active) continue;
          const age = elapsed - d.birth;
          if (age >= d.life) {
            d.active = false;
            continue;
          }
          const dFrac = (1.0 - Math.exp(-drag * age)) / drag;
          const wx = d.ox + d.vx * dFrac;
          const wy = d.oy + d.vy * dFrac - 0.5 * grav * age * age;
          const wz = d.oz + d.vz * dFrac + worldScrollZ;
          if (wy < -2.2) {
            d.active = false;
            continue;
          }
          d.smokeTimer -= dt;
          if (d.smokeTimer <= 0) {
            d.smokeTimer = 0.045 + Math.random() * 0.02;
            const hot = Math.max(0, 1.0 - age / (d.life * 0.65));
            const shade = 0.20 + 0.16 * (1.0 - hot);
            emitSmoke(
              wx, wy, wz,
              (Math.random() - 0.5) * 1.8,
              1.6 + Math.random() * 1.2,
              (Math.random() - 0.5) * 1.8,
              0.42 * d.scale + 0.25,
              2.6 * d.scale + 1.1,
              0.85 + Math.random() * 0.45,
              1, // sun-lit smoke trail
              1.25,
              shade + hot * 0.24,
              shade + hot * 0.08,
              shade
            );
          }
        }

        // 3. Push dirty GPU buffers once per frame (zero wasted uploads)
        if (flashDirty) {
          fOriginAttr.needsUpdate = true;
          fBirthAttr.needsUpdate = true;
          fLifeAttr.needsUpdate = true;
          fSizeAttr.needsUpdate = true;
          fSeedAttr.needsUpdate = true;
          fColorAttr.needsUpdate = true;
          flashDirty = false;
        }
        if (smokeDirty) {
          sOriginAttr.needsUpdate = true;
          sVelAttr.needsUpdate = true;
          sBirthAttr.needsUpdate = true;
          sLifeAttr.needsUpdate = true;
          sSizeAttr.needsUpdate = true;
          sSeedAttr.needsUpdate = true;
          sModeAttr.needsUpdate = true;
          sColorAttr.needsUpdate = true;
          smokeDirty = false;
        }
        if (sparkDirty) {
          kOriginAttr.needsUpdate = true;
          kVelAttr.needsUpdate = true;
          kBirthAttr.needsUpdate = true;
          kLifeAttr.needsUpdate = true;
          kParamsAttr.needsUpdate = true;
          kColorAttr.needsUpdate = true;
          sparkDirty = false;
        }
        if (debrisDirty) {
          dOriginAttr.needsUpdate = true;
          dVelAttr.needsUpdate = true;
          dBirthAttr.needsUpdate = true;
          dLifeAttr.needsUpdate = true;
          dRotAttr.needsUpdate = true;
          dColorAttr.needsUpdate = true;
          debrisDirty = false;
        }
      },
    };
  }

  window.JetParticles = {
    createParticleSystem,
  };
})();
