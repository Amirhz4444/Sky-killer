/* Main Three.js 3D Jet Combat Engine for AsemanNavard */
(function () {
  const GAME_CONFIG = {
    CHUNK_LEN: 120,
    CHUNK_COUNT: 6,
    TERRAIN_W: 280,
    SEG_X: 56,
    SEG_Z: 26,
    TREES_PER_CHUNK: 520,
    BOULDERS_PER_CHUNK: 38,
    BOUND_X: 22,
    MIN_Y: 4.5,
    MAX_Y: 22.5,
    BASE_SPEED: 88,
    BOOST_SPEED: 152,
  };

  const JET_STATS = {
    falcon: { maxHull: 100, maxShield: 60, agility: 1.0, fireRate: 0.115, missileCd: 3.4 },
    thunder: { maxHull: 135, maxShield: 75, agility: 0.88, fireRate: 0.135, missileCd: 2.5 },
    phantom: { maxHull: 85, maxShield: 55, agility: 1.24, fireRate: 0.095, missileCd: 3.1 },
  };

  const THEME_COLORS = {
    canyon: {
      fog: 0xd99e6e,
      fogDensity: 0.0033,
      water: 0x0d7c8a,
      waterEmissive: 0x042b33,
      hemiSky: 0x8fd0ff,
      hemiGround: 0xa05a32,
      sun: 0xfff0d4,
      sunInt: 1.45,
      cloud: 0xfff7ee,
      ambient: 0x455a75,
    },
    night: {
      fog: 0x09162e,
      fogDensity: 0.0036,
      water: 0x0a294d,
      waterEmissive: 0x003355,
      hemiSky: 0x3b8eff,
      hemiGround: 0x101830,
      sun: 0x9de8ff,
      sunInt: 1.25,
      cloud: 0x314a70,
      ambient: 0x1d2b45,
    },
  };

  class JetGame {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.hudCanvas = document.getElementById('hud-overlay');
      this.hudCtx = this.hudCanvas.getContext('2d');

      this.phase = 'menu'; // menu | playing | paused | gameover
      this.appActive = true;
      this.jetClass = 'falcon';
      this.theme = 'canyon';
      this.autoFire = true;
      this.manualFire = false;
      this.boosting = false;

      // Input state
      this.joyX = 0;
      this.joyY = 0;
      this.dragActive = false;
      this.dragId = null;
      this.dragLastX = 0;
      this.dragLastY = 0;
      this.dragVelX = 0;
      this.dragVelY = 0;
      this.lastTapTime = 0;

      // Player state
      this.playerPos = new THREE.Vector3(0, 11, 0);
      this.playerVel = new THREE.Vector2(0, 0);
      this.playerRoll = 0;
      this.playerPitch = 0;
      this.barrelRollTimer = 0;
      this.barrelRollDir = 1;
      this.rollCooldown = 0;
      this.invulnTimer = 0;
      this.shieldFlash = 0;
      this.hitFlash = 0;
      this.ringFlash = 0;

      // Combat & scoring
      this.stats = JET_STATS.falcon;
      this.hull = this.stats.maxHull;
      this.shield = this.stats.maxShield;
      this.shieldRegenDelay = 0;
      this.missiles = 4;
      this.maxMissiles = 4;
      this.missileReloadTimer = 0;
      this.boostEnergy = 100;
      this.score = 0;
      this.kills = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.wave = 1;
      this.waveSpawned = 0;
      this.waveTarget = 6;
      this.waveCooldown = 0;
      this.spawnTimer = 1.2;
      this.ringTimer = 5.0;
      this.fireTimer = 0;
      this.fireSide = 1;
      this.boss = null;
      this.lockedTarget = null;
      this.worldScrollZ = 0;
      this.elapsed = 0;
      this.shakeMag = 0;
      this.shakeTime = 0;
      this.camPos = new THREE.Vector3(0, 15.4, 15.6);
      this.camVel = new THREE.Vector3(0, 0, 0);
      this.camLook = new THREE.Vector3(0, 11.7, -32);
      this.camRoll = 0;

      // Entity pools
      this.terrainChunks = [];
      this.clouds = [];
      this.enemies = [];
      this.playerBullets = [];
      this.enemyBullets = [];
      this.missilesActive = [];
      this.rings = [];
      this.pickups = [];
      this.particles = [];
      this.floaters = [];
      this.speedLines = [];
      this.contrailLeft = [];
      this.contrailRight = [];
      this.contrailTimer = 0;

      // Bridge throttling & lightweight per-pass CPU timing telemetry
      this.hudEmitTimer = 0;
      this.lastFrameTime = performance.now();
      this.reflectSkipList = [];
      this.tmpVecA = new THREE.Vector3();
      this.tmpVecB = new THREE.Vector3();
      this.perfStats = { waterMs: 0, cloudsMs: 0, postMs: 0, simMs: 0, frameMs: 0 };

      this.initThree();
      this.initSpeedLines();
      this.bindEvents();
      this.resize();
      this.emitHud(true);

      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);
    }

    initThree() {
      try {
        this.renderer = new THREE.WebGLRenderer({
          canvas: this.canvas,
          antialias: true,
          powerPreference: 'high-performance',
        });
      } catch (e) {
        this.renderer = new THREE.WebGLRenderer({
          canvas: this.canvas,
          antialias: false,
          powerPreference: 'default',
        });
      }
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
      });
      this.canvas.addEventListener('webglcontextrestored', () => {
        this.resize();
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
      if (THREE.SRGBColorSpace) {
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;

      this.scene = new THREE.Scene();
      const tc = THEME_COLORS[this.theme];
      this.scene.fog = new THREE.FogExp2(tc.fog, tc.fogDensity);

      this.camera = new THREE.PerspectiveCamera(64, 1, 0.5, 650);
      this.camera.position.set(0, 15.5, 16);

      // Unified single-sun atmospheric scattering sky dome (Rayleigh + Mie + cirrus / stars / aurora)
      this.atmosphere = window.JetAtmosphere.getAtmosphere(this.theme);
      this.skyDome = this.atmosphere.skyDome;
      this.scene.add(this.skyDome);

      // Panoramic distant alpine silhouette ring framing the horizon behind the canyon
      if (window.JetModels && window.JetModels.createDistantMountainRange) {
        this.distantRange = window.JetModels.createDistantMountainRange(this.atmosphere);
        this.scene.add(this.distantRange);
      }

      // Lights driven strictly by the same sun direction & scatter model
      this.hemiLight = new THREE.HemisphereLight(tc.hemiSky, tc.hemiGround, 1.0);
      this.scene.add(this.hemiLight);

      this.ambientLight = new THREE.AmbientLight(tc.ambient, 0.42);
      this.scene.add(this.ambientLight);

      this.sunLight = new THREE.DirectionalLight(tc.sun, 1.95);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 25;
      this.sunLight.shadow.camera.far = 480;
      this.sunLight.shadow.camera.left = -115;
      this.sunLight.shadow.camera.right = 115;
      this.sunLight.shadow.camera.top = 115;
      this.sunLight.shadow.camera.bottom = -115;
      this.sunLight.shadow.bias = -0.0008;
      this.sunLight.target.position.set(0, 6, -65);
      this.scene.add(this.sunLight.target);
      this.scene.add(this.sunLight);

      // Sync sky, fog, sunlight, ambient fill, and exposure to the single sun
      this.atmosphere.setTheme(
        this.theme,
        this.scene,
        this.sunLight,
        this.hemiLight,
        this.ambientLight,
        this.renderer
      );
      this.sunLight.position
        .copy(this.sunLight.target.position)
        .addScaledVector(this.atmosphere.preset.sunDir, 200);

      // Cinematic HDR post-processing chain (per-pixel motion blur, soft HDR bloom, ACES, teal/warm grade, vignette, grain)
      this.post = window.JetPost
        ? window.JetPost.createPostProcessor(this.renderer)
        : null;
      if (this.post) {
        this.post.setTheme(this.theme);
      }

      // Real-time 3D noise raymarched volumetric clouds (half-res + bilateral depth-aware upscale -> linear HDR target)
      this.volClouds = window.JetClouds
        ? window.JetClouds.createVolumetricClouds(this.renderer, this.atmosphere, this.post)
        : null;
      if (this.volClouds) {
        this.atmosphere.attachCloudShadows(this.volClouds.sharedUniforms);
        this.volClouds.setTheme(this.theme);
      }

      // Layered GPU instanced particle system (flash, cooling fireball->smoke, stretched sparks, debris w/ trails, blast lights)
      this.gpuParticles = window.JetParticles
        ? window.JetParticles.createParticleSystem(this.scene, this.atmosphere)
        : null;

      this.playerLight = new THREE.PointLight(0x00e5ff, 1.4, 24);
      this.scene.add(this.playerLight);

      // Initialize procedural PBR material library (zero external downloads)
      const matLib = window.JetMaterials.initLibrary();
      this.matLib = matLib;
      window.JetMaterials.setTerrainNightMix(this.theme === 'night');

      // Realistic multi-layer river water with planar terrain/sky reflections, Fresnel, sun sparkles & shore foam
      this.water = window.JetWater
        ? window.JetWater.createRealisticWater(this.scene, this.renderer, this.atmosphere, this.post)
        : null;
      this.waterMat = null;
      if (this.water) {
        this.water.setTheme(this.theme);
        this.waterMesh = this.water.mesh;
      } else {
        const waterGeo = new THREE.PlaneGeometry(360, 760, 12, 16);
        waterGeo.rotateX(-Math.PI / 2);
        this.waterMat = new THREE.MeshStandardMaterial({
          color: tc.water,
          emissive: tc.waterEmissive,
          normalMap: matLib.water.normalMap,
          normalScale: new THREE.Vector2(1.25, 1.25),
          roughnessMap: matLib.water.roughnessMap,
          metalness: 0.78,
          roughness: 1.0,
          transparent: true,
          opacity: 0.94,
        });
        this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
        this.waterMesh.receiveShadow = true;
        this.waterMesh.position.set(0, -1.6, -240);
        this.atmosphere.patchMaterial(this.waterMat);
        this.scene.add(this.waterMesh);
      }
      this.wakeTimer = 0;

      // Removed floating wireframe night GridHelper — replaced by stars, aurora & realistic ocean reflections
      this.gridHelper = null;

      // Terrain chunks (triplanar rock/grass/snow PBR shader + instanced pine forests & boulders)
      this.terrainMat = matLib.terrainMat;

      const treeGeos = window.JetModels.createTreeGeometries();
      this.treeTrunkGeo = treeGeos.trunkGeo;
      this.treeCrownGeo = treeGeos.crownGeo;
      this.boulderGeo = window.JetModels.createBoulderGeometry
        ? window.JetModels.createBoulderGeometry()
        : new THREE.DodecahedronGeometry(1.0, 1);
      // Keep base colors white so per-instance setColorAt tints multiply cleanly
      this.treeTrunkMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: matLib.bark.map,
        normalMap: matLib.bark.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: matLib.bark.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      this.treeCrownMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: matLib.foliage.map,
        normalMap: matLib.foliage.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: matLib.foliage.roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
      });
      this.windTimeUniform = { value: 0.0 };
      this.treeCrownMat.userData.customKey = 'foliage_wind';
      this.treeCrownMat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = this.windTimeUniform;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `
            #include <common>
            uniform float uWindTime;
            `
          )
          .replace(
            '#include <begin_vertex>',
            `
            #include <begin_vertex>
            float windH = clamp((position.y - 1.2) / 6.2, 0.0, 1.0);
            float windPhase = uWindTime * 1.45;
            #ifdef USE_INSTANCING
              windPhase += instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
            #endif
            float gust = sin(windPhase) * 0.14 + cos(windPhase * 0.62) * 0.08;
            transformed.x += gust * windH * windH;
            transformed.z += cos(windPhase * 1.12) * 0.08 * windH * windH;
            `
          );
      };
      this.boulderMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: matLib.rock.albedo,
        normalMap: matLib.rock.normal,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: matLib.rock.roughness,
        roughness: 1.0,
        metalness: 0.06,
      });
      this.atmosphere.patchMaterial(this.treeTrunkMat);
      this.atmosphere.patchMaterial(this.treeCrownMat);
      this.atmosphere.patchMaterial(this.boulderMat);
      this.treeDummy = new THREE.Object3D();

      for (let i = 0; i < GAME_CONFIG.CHUNK_COUNT; i++) {
        const zCenter = 60 - i * GAME_CONFIG.CHUNK_LEN;
        const chunk = this.createTerrainChunk(zCenter);
        this.terrainChunks.push(chunk);
        this.scene.add(chunk);
      }

      // Subtle atmospheric sunlit dust / mist motes streaming past the cockpit for rich parallax scale
      const moteCount = 160;
      const motePos = new Float32Array(moteCount * 3);
      for (let i = 0; i < moteCount; i++) {
        motePos[i * 3] = (Math.random() - 0.5) * 90;
        motePos[i * 3 + 1] = 2 + Math.random() * 28;
        motePos[i * 3 + 2] = 25 - Math.random() * 210;
      }
      const moteGeo = new THREE.BufferGeometry();
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
      this.moteMat = new THREE.PointsMaterial({
        color: 0xffe4b8,
        size: 0.28,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.airMotes = new THREE.Points(moteGeo, this.moteMat);
      this.airMotes.frustumCulled = false;
      this.scene.add(this.airMotes);
      this.reflectSkipList.push(this.airMotes);

      // Fallback clouds only if WebGL2 volumetric raymarched clouds are unavailable
      this.cloudMat = null;
      if (!this.volClouds) {
        this.cloudMat = new THREE.MeshStandardMaterial({
          color: tc.cloud,
          roughness: 0.95,
          metalness: 0.0,
          transparent: true,
          opacity: 0.82,
        });
        this.atmosphere.patchMaterial(this.cloudMat);
        for (let i = 0; i < 18; i++) {
          const cloud = this.createCloudCluster();
          cloud.position.set(
            (Math.random() > 0.5 ? 1 : -1) * (24 + Math.random() * 75),
            22 + Math.random() * 28,
            40 - Math.random() * 520
          );
          this.clouds.push(cloud);
          this.scene.add(cloud);
        }
      }

      // Shared HDR plasma projectile geometries (bright white-hot core + outer additive glow sheath)
      this.bulletCoreGeo = new THREE.CylinderGeometry(0.08, 0.08, 4.4, 5);
      this.bulletCoreGeo.rotateX(Math.PI / 2);
      this.bulletCoreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xdcfbff).multiplyScalar(1.9),
        toneMapped: false,
      });
      this.bulletHaloGeo = new THREE.CylinderGeometry(0.24, 0.24, 5.2, 6);
      this.bulletHaloGeo.rotateX(Math.PI / 2);
      this.bulletHaloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00e5ff).multiplyScalar(1.35),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.enemyBulletCoreGeo = new THREE.SphereGeometry(0.36, 8, 8);
      this.enemyBulletCoreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffe6eb).multiplyScalar(1.8),
        toneMapped: false,
      });
      this.enemyBulletHaloGeo = new THREE.SphereGeometry(0.76, 8, 8);
      this.enemyBulletHaloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff3b4f).multiplyScalar(1.4),
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.missileBodyMat = new THREE.MeshStandardMaterial({
        color: 0xe6edf5,
        map: matLib.metal.map,
        normalMap: matLib.metal.normalMap,
        roughnessMap: matLib.metal.roughnessMap,
        metalness: 0.65,
        roughness: 1.0,
      });
      this.missileFinMat = new THREE.MeshStandardMaterial({
        color: 0x3b4454,
        map: matLib.metal.map,
        normalMap: matLib.metal.normalMap,
        roughnessMap: matLib.metal.roughnessMap,
        metalness: 0.82,
        roughness: 1.0,
      });
      this.missileAccentMat = new THREE.MeshBasicMaterial({ color: 0xffb300 });

      // Player Jet
      this.playerGroup = window.JetModels.createPlayerJet(this.jetClass);
      this.playerGroup.position.copy(this.playerPos);
      this.scene.add(this.playerGroup);

      // Wingtip vapor & exhaust contrail timing state (rendered via GPU smoke/spark pools)
      this.contrailTimer = 0;
      this.exhaustTimer = 0;

      // Pre-spawn 2 decorative rings for menu flythrough
      this.spawnRing(-180, 0, 12);
      this.spawnRing(-340, 8, 13);
    }

    initSpeedLines() {
      this.speedLines = [];
      for (let i = 0; i < 24; i++) {
        this.speedLines.push({
          angle: (i / 24) * Math.PI * 2 + Math.random() * 0.2,
          dist: 0.25 + Math.random() * 0.55,
          len: 0.08 + Math.random() * 0.14,
          speed: 1.4 + Math.random() * 1.4,
        });
      }
    }

    terrainHeight(x, zWorld) {
      return window.JetNoise.sampleTerrain(x, zWorld);
    }

    populateChunk(chunk, zWorldOffset) {
      const pos = chunk.geometry.attributes.position;
      const isNight = this.theme === 'night';
      const noise = window.JetNoise;

      // Update heights with domain-warped ridged multifractal noise.
      // Triplanar rock/grass/snow PBR blending runs per-pixel in terrainMat shader.
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const localZ = pos.getZ(i);
        pos.setY(i, noise.sampleTerrain(x, localZ + zWorldOffset));
      }
      pos.needsUpdate = true;
      chunk.geometry.computeVertexNormals();
      chunk.userData.zWorld = zWorldOffset;

      // Scatter instanced pine trees ONLY on gentle vegetated slopes below treeline + shore boulders
      this.populateChunkTrees(chunk, zWorldOffset, isNight);
      this.populateChunkBoulders(chunk, zWorldOffset, isNight);
    }

    populateChunkBoulders(chunk, zWorldOffset, isNight) {
      const boulders = chunk.userData.boulders;
      if (!boulders) return;
      const noise = window.JetNoise;
      const dummy = this.treeDummy;
      const col = new THREE.Color();
      const halfL = GAME_CONFIG.CHUNK_LEN * 0.5;
      const maxB = GAME_CONFIG.BOULDERS_PER_CHUNK;
      const chunkSeed = Math.floor(zWorldOffset * 0.1) * 19349663;
      let placed = 0;

      for (let attempt = 0; attempt < maxB * 5 && placed < maxB; attempt++) {
        const s0 = noise.hashSeed(chunkSeed + attempt * 5 + 1);
        const s1 = noise.hashSeed(chunkSeed + attempt * 5 + 2);
        const s2 = noise.hashSeed(chunkSeed + attempt * 5 + 3);
        const s3 = noise.hashSeed(chunkSeed + attempt * 5 + 4);
        const s4 = noise.hashSeed(chunkSeed + attempt * 5 + 5);

        const side = s0 > 0.5 ? 1 : -1;
        const x = side * (12.5 + s1 * 38.0);
        const localZ = (s2 * 2 - 1) * halfL;
        const zWorld = localZ + zWorldOffset;
        const h = noise.sampleTerrain(x, zWorld);
        // Anchor boulders naturally along rocky riverbanks & lower cliff talus
        if (h < -2.6 || h > 16.5) continue;

        const sc = 1.0 + s3 * 2.85;
        dummy.position.set(x, h - sc * 0.28, localZ);
        dummy.rotation.set((s3 - 0.5) * 0.4, s4 * Math.PI * 2, (s1 - 0.5) * 0.35);
        dummy.scale.set(sc * (0.85 + s0 * 0.55), sc * (0.65 + s2 * 0.65), sc * (0.85 + s4 * 0.45));
        dummy.updateMatrix();
        boulders.setMatrixAt(placed, dummy.matrix);

        if (isNight) {
          col.setHex(0x28384e).offsetHSL(0, 0, (s4 - 0.5) * 0.08);
        } else {
          col.setHex(h < -0.5 ? 0x3b3834 : 0x6e5948).offsetHSL(0, 0, (s4 - 0.5) * 0.1);
        }
        boulders.setColorAt(placed, col);
        placed++;
      }

      boulders.count = placed;
      boulders.instanceMatrix.needsUpdate = true;
      if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
    }

    populateChunkTrees(chunk, zWorldOffset, isNight) {
      const trunks = chunk.userData.trunks;
      const crowns = chunk.userData.crowns;
      if (!trunks || !crowns) return;

      const noise = window.JetNoise;
      const dummy = this.treeDummy;
      const crownColor = new THREE.Color();
      const trunkColor = new THREE.Color();
      const frostColor = new THREE.Color(isNight ? 0x6ec3e8 : 0xdde6de);
      const halfW = GAME_CONFIG.TERRAIN_W * 0.48;
      const halfL = GAME_CONFIG.CHUNK_LEN * 0.5;
      const maxTrees = GAME_CONFIG.TREES_PER_CHUNK;

      // Deterministic seed per chunk world slice so forests stay cohesive
      const chunkSeed = Math.floor(zWorldOffset * 0.1) * 73856093;
      let placed = 0;

      for (let attempt = 0; attempt < maxTrees * 5 && placed < maxTrees; attempt++) {
        const s0 = noise.hashSeed(chunkSeed + attempt * 3 + 1);
        const s1 = noise.hashSeed(chunkSeed + attempt * 3 + 2);
        const s2 = noise.hashSeed(chunkSeed + attempt * 3 + 3);
        const s3 = noise.hashSeed(chunkSeed + attempt * 3 + 17);
        const s4 = noise.hashSeed(chunkSeed + attempt * 3 + 29);

        const x = (s0 * 2 - 1) * halfW;
        // Keep the central river channel clear for low-altitude flying
        if (Math.abs(x) < 16.5) continue;

        const localZ = (s1 * 2 - 1) * halfL;
        const zWorld = localZ + zWorldOffset;
        const h = noise.sampleTerrain(x, zWorld);

        // Ecological placement rules: above water, below rocky alpine treeline
        if (h < 1.5 || h > 25.5) continue;

        // Strict slope check: trees never cling to sheer cliff faces
        const ny = noise.sampleSlopeNy(x, zWorld);
        if (ny < 0.77) continue;

        // Natural forest grove clustering via domain-warped density field
        const grove = noise.sampleForestDensity(x, zWorld);
        if (grove < 0.39) continue;

        const heightScale = 0.62 + s2 * 0.96;
        const widthScale = heightScale * (0.82 + s3 * 0.36);

        dummy.position.set(x, h - 0.35, localZ);
        dummy.rotation.set(
          (s3 - 0.5) * 0.08,
          s4 * Math.PI * 2,
          (s2 - 0.5) * 0.08
        );
        dummy.scale.set(widthScale, heightScale, widthScale);
        dummy.updateMatrix();
        trunks.setMatrixAt(placed, dummy.matrix);
        crowns.setMatrixAt(placed, dummy.matrix);

        // Natural per-instance foliage & bark color tinting
        if (isNight) {
          const t = s4;
          if (t < 0.35) crownColor.setHex(0x164454);
          else if (t < 0.7) crownColor.setHex(0x1f5b6e);
          else crownColor.setHex(0x2d7b8c);
          trunkColor.setHex(0x262936);
        } else {
          const t = s4;
          if (t < 0.28) crownColor.setHex(0x1f4f32);
          else if (t < 0.56) crownColor.setHex(0x2d6838);
          else if (t < 0.82) crownColor.setHex(0x417c3f);
          else crownColor.setHex(0x6e7d36); // warm sunlit cedar/olive variation
          trunkColor.setHex(0x4d3626).offsetHSL(0, 0, (s3 - 0.5) * 0.08);
        }
        // Subtle altitude frosting near treeline
        if (h > 20.5) {
          crownColor.lerp(frostColor, (h - 20.5) / 8.0);
        }
        crowns.setColorAt(placed, crownColor);
        trunks.setColorAt(placed, trunkColor);
        placed++;
      }

      trunks.count = placed;
      crowns.count = placed;
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    }

    createTerrainChunk(zCenter) {
      const geo = new THREE.PlaneGeometry(
        GAME_CONFIG.TERRAIN_W,
        GAME_CONFIG.CHUNK_LEN,
        GAME_CONFIG.SEG_X,
        GAME_CONFIG.SEG_Z
      );
      geo.rotateX(-Math.PI / 2);
      const count = geo.attributes.position.count;
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const mesh = new THREE.Mesh(geo, this.terrainMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(0, 0, zCenter);

      // Attach shared InstancedMesh forest layers as children so they scroll seamlessly with terrain
      const trunks = new THREE.InstancedMesh(
        this.treeTrunkGeo,
        this.treeTrunkMat,
        GAME_CONFIG.TREES_PER_CHUNK
      );
      const crowns = new THREE.InstancedMesh(
        this.treeCrownGeo,
        this.treeCrownMat,
        GAME_CONFIG.TREES_PER_CHUNK
      );
      const boulders = new THREE.InstancedMesh(
        this.boulderGeo,
        this.boulderMat,
        GAME_CONFIG.BOULDERS_PER_CHUNK
      );
      crowns.castShadow = true;
      crowns.receiveShadow = true;
      boulders.castShadow = true;
      boulders.receiveShadow = true;
      trunks.frustumCulled = false;
      crowns.frustumCulled = false;
      boulders.frustumCulled = false;
      mesh.add(trunks);
      mesh.add(crowns);
      mesh.add(boulders);
      mesh.userData.trunks = trunks;
      mesh.userData.crowns = crowns;
      mesh.userData.boulders = boulders;
      // Thin trunks hidden behind pine crowns are invisible in distorted half-res water reflections
      this.reflectSkipList.push(trunks);

      this.populateChunk(mesh, zCenter);
      return mesh;
    }

    createCloudCluster() {
      const g = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < puffs; i++) {
        const r = 4.2 + Math.random() * 4.5;
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 7, 6), this.cloudMat);
        m.position.set((i - puffs / 2) * 5.2, Math.random() * 2.2, (Math.random() - 0.5) * 4);
        m.scale.set(1.35, 0.55, 0.95);
        g.add(m);
      }
      return g;
    }

    bindEvents() {
      window.addEventListener('resize', () => this.resize());

      this.canvas.addEventListener(
        'pointerdown',
        (e) => {
          window.JetAudio.init();
          if (this.phase !== 'playing') return;
          const now = performance.now();
          if (now - this.lastTapTime < 260) {
            this.triggerBarrelRoll();
          }
          this.lastTapTime = now;

          this.dragActive = true;
          this.dragId = e.pointerId;
          this.dragLastX = e.clientX;
          this.dragLastY = e.clientY;
        },
        { passive: true }
      );

      this.canvas.addEventListener(
        'pointermove',
        (e) => {
          if (!this.dragActive || e.pointerId !== this.dragId) return;
          if (this.phase !== 'playing') return;
          const dx = e.clientX - this.dragLastX;
          const dy = e.clientY - this.dragLastY;
          this.dragLastX = e.clientX;
          this.dragLastY = e.clientY;
          const w = Math.max(300, window.innerWidth);
          const h = Math.max(300, window.innerHeight);
          this.dragVelX = THREE.MathUtils.clamp(dx / (w * 0.018), -1.8, 1.8);
          this.dragVelY = THREE.MathUtils.clamp(-dy / (h * 0.022), -1.8, 1.8);
        },
        { passive: true }
      );

      const endDrag = (e) => {
        if (e.pointerId === this.dragId) {
          this.dragActive = false;
          this.dragId = null;
        }
      };
      this.canvas.addEventListener('pointerup', endDrag, { passive: true });
      this.canvas.addEventListener('pointercancel', endDrag, { passive: true });
    }

    resize() {
      const w = window.innerWidth || document.documentElement.clientWidth || 0;
      const h = window.innerHeight || document.documentElement.clientHeight || 0;
      if (w < 2 || h < 2) {
        this.viewW = 1;
        this.viewH = 1;
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
      this.renderer.setSize(w, h, false);
      if (this.volClouds || this.post || this.water) {
        const buf = new THREE.Vector2();
        this.renderer.getDrawingBufferSize(buf);
        if (this.post) this.post.setSize(buf.x, buf.y);
        if (this.volClouds) this.volClouds.setSize(buf.x, buf.y);
        if (this.water) this.water.setSize(buf.x, buf.y);
      }
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.hudCanvas.width = Math.floor(w * dpr);
      this.hudCanvas.height = Math.floor(h * dpr);
      this.hudCanvas.style.width = w + 'px';
      this.hudCanvas.style.height = h + 'px';
      this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this.viewW = w;
      this.viewH = h;
      this.aspect = w / Math.max(1, h);
      this.baseFov = this.aspect < 0.85 ? 72 : 62;
      this.camera.aspect = this.aspect;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }

    /* Public API invoked by Android Kotlin WebView */
    startGame(jetClass, theme) {
      window.JetAudio.init();
      if (jetClass && jetClass !== this.jetClass) this.setJetClass(jetClass);
      if (theme && theme !== this.theme) this.setTheme(theme);

      this.clearCombatEntities();
      this.stats = JET_STATS[this.jetClass] || JET_STATS.falcon;
      this.hull = this.stats.maxHull;
      this.shield = this.stats.maxShield;
      this.shieldRegenDelay = 0;
      this.missiles = this.maxMissiles;
      this.missileReloadTimer = 0;
      this.boostEnergy = 100;
      this.boosting = false;
      this.score = 0;
      this.kills = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.wave = 1;
      this.waveSpawned = 0;
      this.waveTarget = 6;
      this.waveCooldown = 0;
      this.spawnTimer = 0.9;
      this.ringTimer = 4.2;
      this.barrelRollTimer = 0;
      this.rollCooldown = 0;
      this.invulnTimer = 1.2;
      this.hitFlash = 0;
      this.ringFlash = 0;
      this.shieldFlash = 0;
      this.playerPos.set(0, 11, 0);
      this.playerVel.set(0, 0);
      this.playerRoll = 0;
      this.playerPitch = 0;
      this.joyX = 0;
      this.joyY = 0;
      this.contrailLeft = [];
      this.contrailRight = [];

      this.phase = 'playing';
      this.emitEvent('wave', String(this.wave));
      window.JetAudio.playWaveBanner();
      this.spawnRing(-145, (Math.random() - 0.5) * 14, 12);
      this.emitHud(true);
    }

    pauseGame() {
      if (this.phase === 'playing') {
        this.phase = 'paused';
        window.JetAudio.updateEngine(false, 0, false);
        this.emitHud(true);
      }
    }

    resumeGame() {
      if (this.phase === 'paused') {
        this.phase = 'playing';
        this.lastFrameTime = performance.now();
        this.emitHud(true);
      }
    }

    returnToMenu() {
      this.clearCombatEntities();
      this.phase = 'menu';
      this.boosting = false;
      this.joyX = 0;
      this.joyY = 0;
      this.spawnRing(-180, 0, 12);
      this.spawnRing(-340, 8, 13);
      window.JetAudio.updateEngine(false, 0, false);
      this.emitHud(true);
    }

    setAppActive(active) {
      this.appActive = !!active;
      if (!active) {
        window.JetAudio.updateEngine(false, 0, false);
        if (this.phase === 'playing') {
          this.phase = 'paused';
          this.emitHud(true);
        }
      } else {
        this.lastFrameTime = performance.now();
      }
    }

    setJetClass(cls) {
      if (!JET_STATS[cls]) return;
      this.jetClass = cls;
      this.stats = JET_STATS[cls];
      if (this.playerGroup) this.scene.remove(this.playerGroup);
      this.playerGroup = window.JetModels.createPlayerJet(cls);
      this.playerGroup.position.copy(this.playerPos);
      this.scene.add(this.playerGroup);
      this.emitHud(true);
    }

    setTheme(theme) {
      if (!THEME_COLORS[theme]) return;
      this.theme = theme;
      const tc = THEME_COLORS[theme];
      if (this.waterMat) {
        this.waterMat.color.setHex(tc.water);
        this.waterMat.emissive.setHex(tc.waterEmissive);
      }
      if (this.water) {
        this.water.setTheme(theme);
      }
      if (this.cloudMat) this.cloudMat.color.setHex(tc.cloud);
      if (this.moteMat) {
        this.moteMat.color.setHex(theme === 'night' ? 0x8be4ff : 0xffe4b8);
        this.moteMat.opacity = theme === 'night' ? 0.28 : 0.34;
      }
      this.atmosphere.setTheme(
        theme,
        this.scene,
        this.sunLight,
        this.hemiLight,
        this.ambientLight,
        this.renderer
      );
      this.sunLight.position
        .copy(this.sunLight.target.position)
        .addScaledVector(this.atmosphere.preset.sunDir, 200);
      if (this.volClouds) {
        this.volClouds.setTheme(theme);
      }
      if (this.post) {
        this.post.setTheme(theme);
      }
      window.JetMaterials.setTerrainNightMix(theme === 'night');

      this.terrainChunks.forEach((chunk) => {
        this.populateChunkTrees(chunk, chunk.userData.zWorld, theme === 'night');
        this.populateChunkBoulders(chunk, chunk.userData.zWorld, theme === 'night');
      });
      this.emitHud(true);
    }

    setInput(x, y) {
      this.joyX = THREE.MathUtils.clamp(Number(x) || 0, -1, 1);
      this.joyY = THREE.MathUtils.clamp(Number(y) || 0, -1, 1);
    }

    setBoosting(active) {
      window.JetAudio.init();
      this.boosting = !!active && this.boostEnergy > 4;
    }

    setManualFire(active) {
      window.JetAudio.init();
      this.manualFire = !!active;
    }

    setAutoFire(enabled) {
      this.autoFire = !!enabled;
      this.emitHud(true);
    }

    setMuted(muted) {
      window.JetAudio.setMuted(muted);
      this.emitHud(true);
    }

    triggerBarrelRoll() {
      window.JetAudio.init();
      if (this.phase !== 'playing' || this.rollCooldown > 0 || this.barrelRollTimer > 0) return;
      this.barrelRollTimer = 0.56;
      this.rollCooldown = 2.1;
      this.invulnTimer = Math.max(this.invulnTimer, 0.62);
      this.barrelRollDir = this.playerVel.x >= 0 ? -1 : 1;
      window.JetAudio.playRoll();
    }

    fireMissile() {
      window.JetAudio.init();
      if (this.phase !== 'playing' || this.missiles <= 0) return;
      this.missiles--;
      const mesh = new THREE.Group();
      const inner = window.JetModels.createAirMissileGroup(
        this.missileBodyMat,
        this.missileFinMat,
        this.missileAccentMat
      );
      inner.scale.setScalar(1.85);
      // Orient ogive nose along +Z so lookAt aims straight toward target
      inner.rotation.y = Math.PI;
      mesh.add(inner);
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffd54f })
      );
      glow.position.z = -1.45;
      mesh.add(glow);
      mesh.position.copy(this.playerPos).add(new THREE.Vector3(0, -0.45, -2.5));
      mesh.lookAt(mesh.position.clone().add(new THREE.Vector3(0, 0, -100)));
      this.scene.add(mesh);

      const target = this.lockedTarget || this.findBestTarget();
      this.missilesActive.push({
        mesh,
        vel: new THREE.Vector3(0, 0, -140),
        target,
        life: 3.4,
        smokeTimer: 0,
      });
      this.shakeMag = Math.max(this.shakeMag, 0.25);
      window.JetAudio.playMissile();
      this.emitHud(true);
    }

    clearCombatEntities() {
      const rm = (list) => {
        list.forEach((o) => {
          if (o.mesh) this.scene.remove(o.mesh);
        });
        list.length = 0;
      };
      rm(this.enemies);
      rm(this.playerBullets);
      rm(this.enemyBullets);
      rm(this.missilesActive);
      rm(this.rings);
      rm(this.pickups);
      if (this.gpuParticles) this.gpuParticles.clear();
      if (this.water) this.water.clearWakes();
      this.particles.length = 0;
      this.boss = null;
      this.lockedTarget = null;
      this.floaters.length = 0;
    }

    /* Spawners */
    spawnEnemyWaveUnit() {
      if (this.boss) return;
      if (this.wave % 3 === 0 && this.waveSpawned === 0) {
        this.spawnBoss();
        this.waveSpawned = this.waveTarget;
        return;
      }

      const roll = Math.random();
      const pattern =
        this.wave >= 2 && roll > 0.68
          ? 'ace'
          : this.wave >= 1 && roll > 0.44
          ? 'drone'
          : 'scout';

      const count = pattern === 'scout' && this.waveSpawned + 2 < this.waveTarget ? 3 : 1;
      const baseX = (Math.random() - 0.5) * 26;
      const baseY = 8 + Math.random() * 11;

      for (let i = 0; i < count; i++) {
        const mesh = window.JetModels.createEnemyJet(pattern);
        const offsetX = count === 3 ? (i - 1) * 7.5 : 0;
        const offsetZ = count === 3 ? -Math.abs(i - 1) * 14 : 0;
        mesh.position.set(
          THREE.MathUtils.clamp(baseX + offsetX, -20, 20),
          baseY,
          -265 + offsetZ
        );
        this.scene.add(mesh);
        const hpBase =
          pattern === 'ace' ? 42 + this.wave * 8 : pattern === 'drone' ? 24 + this.wave * 5 : 16 + this.wave * 3;
        this.enemies.push({
          mesh,
          type: pattern,
          hp: hpBase,
          maxHp: hpBase,
          speed: pattern === 'ace' ? 44 + this.wave * 2 : pattern === 'drone' ? 24 : 38 + this.wave * 2,
          phase: Math.random() * Math.PI * 2,
          ampX: pattern === 'ace' ? 10 : pattern === 'drone' ? 4 : 5,
          fireCd: 1.0 + Math.random() * 1.4,
          scoreVal: pattern === 'ace' ? 350 : pattern === 'drone' ? 220 : 120,
          radius: pattern === 'ace' ? 3.5 : pattern === 'drone' ? 2.6 : 2.8,
        });
        this.waveSpawned++;
      }
    }

    spawnBoss() {
      const mesh = window.JetModels.createEnemyJet('boss');
      mesh.position.set(0, 15, -240);
      this.scene.add(mesh);
      const hp = 320 + this.wave * 95;
      this.boss = {
        mesh,
        type: 'boss',
        hp,
        maxHp: hp,
        targetZ: -78,
        phase: 0,
        fireCd: 1.6,
        scoreVal: 2000,
        radius: 6.5,
      };
      this.enemies.push(this.boss);
      this.emitEvent('boss', String(this.wave));
    }

    spawnRing(z, x, y) {
      const mesh = window.JetModels.createEnergyRing(this.theme);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.rings.push({ mesh, passed: false });
    }

    spawnPickup(pos, kind) {
      const mesh = window.JetModels.createPickup(kind);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.pickups.push({ mesh, kind, life: 12 });
    }

    spawnExplosion(pos, scale, colorHex) {
      if (this.gpuParticles) {
        this.gpuParticles.spawnExplosion(pos, scale, colorHex || 0xff7a1a);
      }
      if (this.water && pos.y < this.water.WATER_Y + 11.5) {
        this.water.spawnWake(pos.x, pos.z, 2.2 * scale, 18.0 * scale, 1.35, 0, 1, 0.85);
        if (this.gpuParticles) {
          this.gpuParticles.spawnWaterSpray(pos, Math.min(1.8, scale * 0.9), this.water.WATER_Y, true);
        }
      }
      // Distance-attenuated explosion camera shake that fades quickly
      const dist = this.camera ? pos.distanceTo(this.camera.position) : 40;
      const atten = Math.max(0, 1.0 - dist / 155);
      const impulse = Math.min(1.15, (0.34 + scale * 0.28) * atten * atten + 0.12 * scale * atten);
      this.shakeMag = Math.max(this.shakeMag, impulse);
      window.JetAudio.playExplosion(scale > 1.6);
    }

    spawnSmoke(pos, colorHex, size) {
      if (this.gpuParticles) {
        this.gpuParticles.spawnTrailSmoke(pos, size || 0.65, colorHex || 0xdbe7f3, 1, 0.95, 1.8);
      }
    }

    addFloater(pos3D, text, color) {
      this.floaters.push({
        pos: pos3D.clone(),
        text,
        color,
        life: 1.0,
      });
    }

    findBestTarget() {
      let best = null;
      let bestScore = Infinity;
      for (const e of this.enemies) {
        const dz = this.playerPos.z - e.mesh.position.z;
        if (dz < 12 || dz > 260) continue;
        const dx = Math.abs(e.mesh.position.x - this.playerPos.x);
        const dy = Math.abs(e.mesh.position.y - this.playerPos.y);
        const metric = dx * 2.2 + dy * 2.0 + dz * 0.3;
        if (metric < bestScore) {
          bestScore = metric;
          best = e;
        }
      }
      return best;
    }

    damagePlayer(amount) {
      if (this.invulnTimer > 0 || this.phase !== 'playing') return;
      this.shieldRegenDelay = 3.2;
      this.shakeMag = Math.max(this.shakeMag, 0.65);
      this.hitFlash = 0.72;
      window.JetAudio.playHit();

      if (this.shield > 0) {
        this.shieldFlash = 1.0;
        const absorbed = Math.min(this.shield, amount);
        this.shield -= absorbed;
        amount -= absorbed;
      }
      if (amount > 0) {
        this.hull = Math.max(0, this.hull - amount);
      }
      if (this.hull <= 0) {
        this.spawnExplosion(this.playerPos, 2.2, 0xff9100);
        this.phase = 'gameover';
        this.boosting = false;
        window.JetAudio.updateEngine(false, 0, false);
        this.emitEvent('gameover', String(this.score));
      }
      this.emitHud(true);
    }

    damageEnemy(enemy, dmg, isMissile) {
      enemy.hp -= dmg;
      if (enemy.hp <= 0) {
        const pos = enemy.mesh.position.clone();
        const isBoss = enemy.type === 'boss';
        this.spawnExplosion(pos, isBoss ? 2.8 : isMissile ? 1.5 : 1.15, 0xff8a00);
        this.scene.remove(enemy.mesh);
        const idx = this.enemies.indexOf(enemy);
        if (idx >= 0) this.enemies.splice(idx, 1);
        if (isBoss) {
          this.boss = null;
          this.spawnPickup(pos.clone().add(new THREE.Vector3(-3, 0, 0)), 'repair');
          this.spawnPickup(pos.clone().add(new THREE.Vector3(3, 0, 0)), 'shield');
        } else if (Math.random() < (enemy.type === 'ace' ? 0.35 : 0.14)) {
          this.spawnPickup(pos, Math.random() < 0.55 ? 'repair' : 'shield');
        }

        const gained = enemy.scoreVal * this.combo;
        this.score += gained;
        this.kills++;
        this.combo = Math.min(8, this.combo + 1);
        this.comboTimer = 4.6;
        this.addFloater(pos, '+' + gained, isBoss ? '#FF3B4F' : '#00E5FF');
        this.emitHud(true);
      } else {
        if (this.gpuParticles) {
          this.gpuParticles.spawnHitBurst(enemy.mesh.position, false);
        }
      }
    }

    getPerfStats() {
      return Object.assign({}, this.perfStats);
    }

    renderFrame(scrollDeltaZ, speed, paused) {
      const exposure = this.atmosphere.preset.exposure;
      const t0 = performance.now();
      let t1 = t0;
      let t2 = t0;
      if (this.water) {
        // Reuse valid shadow map during planar reflection instead of rendering shadow map twice
        this.renderer.shadowMap.needsUpdate = false;
        this.water.updateAndReflect(
          this.camera,
          this.elapsed,
          this.worldScrollZ,
          this.gridHelper,
          this.reflectSkipList
        );
        t1 = performance.now();
      }
      // Update directional shadow map ONCE per frame for the main camera pass only
      this.renderer.shadowMap.needsUpdate = !paused;
      if (this.volClouds && this.post) {
        this.volClouds.render(this.scene, this.camera, this.elapsed, this.worldScrollZ, exposure);
        t2 = performance.now();
        this.post.render(
          this.camera,
          this.volClouds.depthTexture,
          this.playerPos,
          this.elapsed,
          scrollDeltaZ,
          speed,
          exposure,
          paused
        );
      } else if (this.post) {
        this.renderer.setRenderTarget(this.post.hdrTarget);
        this.renderer.render(this.scene, this.camera);
        t2 = performance.now();
        this.post.render(
          this.camera,
          null,
          this.playerPos,
          this.elapsed,
          scrollDeltaZ,
          speed,
          exposure,
          paused
        );
      } else if (this.volClouds) {
        this.volClouds.render(this.scene, this.camera, this.elapsed, this.worldScrollZ, exposure);
        t2 = performance.now();
      } else {
        this.renderer.render(this.scene, this.camera);
        t2 = performance.now();
      }
      const t3 = performance.now();
      const s = this.perfStats;
      s.waterMs = s.waterMs * 0.9 + (t1 - t0) * 0.1;
      s.cloudsMs = s.cloudsMs * 0.9 + (t2 - t1) * 0.1;
      s.postMs = s.postMs * 0.9 + (t3 - t2) * 0.1;
      s.frameMs = s.frameMs * 0.9 + (t3 - t0) * 0.1;
    }

    /* Main Loop */
    loop(now) {
      requestAnimationFrame(this.loop);
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      if (!this.appActive || this.phase === 'paused') {
        this.renderFrame(0, 64, true);
        return;
      }

      this.elapsed += dt;
      const isPlaying = this.phase === 'playing';
      const boostActive = isPlaying && this.boosting && this.boostEnergy > 1;
      const speed = boostActive
        ? GAME_CONFIG.BOOST_SPEED
        : isPlaying
        ? GAME_CONFIG.BASE_SPEED + Math.min(28, (this.wave - 1) * 4)
        : 64;

      // Update world scrolling
      this.worldScrollZ += speed * dt;
      for (const chunk of this.terrainChunks) {
        chunk.position.z += speed * dt;
        if (chunk.position.z > 150) {
          let minChunk = this.terrainChunks[0];
          for (const c of this.terrainChunks) {
            if (c.position.z < minChunk.position.z) minChunk = c;
          }
          chunk.position.z = minChunk.position.z - GAME_CONFIG.CHUNK_LEN;
          this.populateChunk(chunk, minChunk.userData.zWorld - GAME_CONFIG.CHUNK_LEN);
        }
        // Skip chunks completely behind the camera (instanced children disable frustumCulled)
        const isBehindCam = chunk.position.z > 80;
        chunk.visible = !isBehindCam;
        // Only visible chunks overlapping sunLight shadow camera frustum cast shadows
        const inShadowRange = !isBehindCam && chunk.position.z > -245 && chunk.position.z < 95;
        chunk.castShadow = inShadowRange;
        if (chunk.userData.crowns) chunk.userData.crowns.castShadow = inShadowRange;
        if (chunk.userData.boulders) chunk.userData.boulders.castShadow = inShadowRange;
      }

      // Drive animated sky cirrus/stars/aurora and foliage wind-sway
      if (this.atmosphere && this.atmosphere.update) {
        this.atmosphere.update(this.elapsed);
      }
      if (this.windTimeUniform) {
        this.windTimeUniform.value = this.elapsed;
      }

      // Stream subtle sunlit air motes past the camera for depth & speed feel
      if (this.airMotes) {
        const mp = this.airMotes.geometry.attributes.position;
        const mSpeed = speed * 0.65 * dt;
        for (let i = 0; i < mp.count; i++) {
          let z = mp.getZ(i) + mSpeed;
          if (z > 28) {
            z = -185 - Math.random() * 25;
            mp.setX(i, (Math.random() - 0.5) * 90);
            mp.setY(i, 2 + Math.random() * 28);
          }
          mp.setZ(i, z);
        }
        mp.needsUpdate = true;
      }

      // Animated water ripple normal/roughness scroll
      if (this.waterMat && this.waterMat.normalMap) {
        const wOff = -(this.worldScrollZ * 0.012) % 1;
        this.waterMat.normalMap.offset.set(Math.sin(this.elapsed * 0.12) * 0.08, wOff);
        this.waterMat.roughnessMap.offset.set(Math.sin(this.elapsed * 0.12) * 0.08, wOff);
      }

      // Low-altitude player jet wake & water spray over river surface
      if (this.water && this.playerPos.y < this.water.WATER_Y + 11.8) {
        this.wakeTimer -= dt;
        if (this.wakeTimer <= 0) {
          this.wakeTimer = boostActive ? 0.032 : 0.044;
          const prox = THREE.MathUtils.clamp(
            1.0 - (this.playerPos.y - (this.water.WATER_Y + 4.8)) / 7.2,
            0.16,
            1.0
          );
          const wScale = boostActive ? 1.25 : 1.0;
          this.water.spawnWake(
            this.playerPos.x,
            this.playerPos.z + 2.4,
            3.4 * wScale,
            23.0 * wScale,
            1.2,
            0,
            0,
            0.62 * prox
          );
          if (this.gpuParticles && prox > 0.25) {
            this.gpuParticles.spawnWaterSpray(
              this.playerPos,
              (0.45 + 0.72 * prox) * wScale,
              this.water.WATER_Y,
              false
            );
          }
        }
      }

      // Clouds
      for (const cloud of this.clouds) {
        cloud.position.z += speed * 0.42 * dt;
        if (cloud.position.z > 70) {
          cloud.position.z = -460 - Math.random() * 80;
          cloud.position.x = (Math.random() > 0.5 ? 1 : -1) * (26 + Math.random() * 72);
        }
      }

      // Player motion
      if (isPlaying) {
        const inputX = this.dragActive ? THREE.MathUtils.clamp(this.joyX + this.dragVelX, -1.5, 1.5) : this.joyX;
        const inputY = this.dragActive ? THREE.MathUtils.clamp(this.joyY + this.dragVelY, -1.5, 1.5) : this.joyY;
        this.dragVelX *= Math.pow(0.08, dt);
        this.dragVelY *= Math.pow(0.08, dt);

        const moveSpeed = 30 * this.stats.agility * (boostActive ? 1.18 : 1.0);
        this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, inputX * moveSpeed, Math.min(1, dt * 11));
        this.playerVel.y = THREE.MathUtils.lerp(this.playerVel.y, inputY * moveSpeed * 0.78, Math.min(1, dt * 11));

        this.playerPos.x = THREE.MathUtils.clamp(
          this.playerPos.x + this.playerVel.x * dt,
          -GAME_CONFIG.BOUND_X,
          GAME_CONFIG.BOUND_X
        );
        this.playerPos.y = THREE.MathUtils.clamp(
          this.playerPos.y + this.playerVel.y * dt,
          GAME_CONFIG.MIN_Y,
          GAME_CONFIG.MAX_Y
        );

        const targetRoll = THREE.MathUtils.clamp(-this.playerVel.x * 0.032, -0.82, 0.82);
        const targetPitch = THREE.MathUtils.clamp(this.playerVel.y * 0.022, -0.45, 0.45);
        this.playerRoll = THREE.MathUtils.lerp(this.playerRoll, targetRoll, Math.min(1, dt * 10));
        this.playerPitch = THREE.MathUtils.lerp(this.playerPitch, targetPitch, Math.min(1, dt * 10));

        // Boost energy
        if (boostActive) {
          this.boostEnergy = Math.max(0, this.boostEnergy - 32 * dt);
          if (this.boostEnergy <= 0.5) this.boosting = false;
        } else {
          this.boostEnergy = Math.min(100, this.boostEnergy + 18 * dt);
        }

        // Shield regen & timers
        this.invulnTimer = Math.max(0, this.invulnTimer - dt);
        this.rollCooldown = Math.max(0, this.rollCooldown - dt);
        this.shieldRegenDelay = Math.max(0, this.shieldRegenDelay - dt);
        if (this.shieldRegenDelay <= 0 && this.shield < this.stats.maxShield) {
          this.shield = Math.min(this.stats.maxShield, this.shield + 7.5 * dt);
        }
        if (this.missiles < this.maxMissiles) {
          this.missileReloadTimer += dt;
          if (this.missileReloadTimer >= this.stats.missileCd) {
            this.missileReloadTimer = 0;
            this.missiles++;
          }
        } else {
          this.missileReloadTimer = 0;
        }

        if (this.comboTimer > 0) {
          this.comboTimer -= dt;
          if (this.comboTimer <= 0) this.combo = 1;
        }

        // Auto / Manual Cannon fire
        this.fireTimer -= dt;
        if ((this.autoFire || this.manualFire) && this.fireTimer <= 0) {
          this.fireTimer = this.stats.fireRate;
          this.spawnPlayerBullet();
        }

        // Wave progression & spawning
        this.updateWave(dt);

        window.JetAudio.updateEngine(true, (speed - 60) / 90, boostActive);
      } else if (this.phase === 'menu') {
        // Autopilot showcase weaving gracefully
        const targetX = Math.sin(this.elapsed * 0.52) * 11;
        const targetY = 12 + Math.sin(this.elapsed * 0.85) * 2.8;
        this.playerRoll = THREE.MathUtils.lerp(
          this.playerRoll,
          (this.playerPos.x - targetX) * 0.14,
          dt * 3
        );
        this.playerPitch = THREE.MathUtils.lerp(
          this.playerPitch,
          (targetY - this.playerPos.y) * 0.08,
          dt * 3
        );
        this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, targetX, dt * 2.2);
        this.playerPos.y = THREE.MathUtils.lerp(this.playerPos.y, targetY, dt * 2.2);

        this.ringTimer -= dt;
        if (this.ringTimer <= 0) {
          this.ringTimer = 4.6;
          this.spawnRing(-320, (Math.random() - 0.5) * 14, 12 + Math.random() * 3);
        }
        window.JetAudio.updateEngine(false, 0, false);
      }

      // Apply player transform & barrel roll
      let extraRoll = 0;
      if (this.barrelRollTimer > 0) {
        this.barrelRollTimer = Math.max(0, this.barrelRollTimer - dt);
        const t = 1 - this.barrelRollTimer / 0.56;
        extraRoll = t * Math.PI * 2 * this.barrelRollDir;
      }
      this.playerGroup.position.copy(this.playerPos);
      this.playerGroup.rotation.set(this.playerPitch, -this.playerRoll * 0.12, this.playerRoll + extraRoll);
      this.playerLight.position.set(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z + 2.5);

      // Dynamic dual-nozzle afterburner flames & glowing turbine cores
      const flameBase = (boostActive ? 1.98 : 0.94);
      this.playerGroup.userData.flames.forEach((f, idx) => {
        const flicker = Math.sin(this.elapsed * 58 + idx * 1.9) * 0.19;
        f.scale.set(boostActive ? 1.24 : 1.0, boostActive ? 1.24 : 1.0, flameBase + flicker);
      });
      if (this.playerGroup.userData.glowDiscs) {
        this.playerGroup.userData.glowDiscs.forEach((d, idx) => {
          const ds = (boostActive ? 1.18 : 0.96) + Math.sin(this.elapsed * 44 + idx * 2.4) * 0.08;
          d.scale.setScalar(ds);
        });
      }

      // Shield flash aura
      this.shieldFlash = Math.max(0, this.shieldFlash - dt * 2.8);
      this.playerGroup.userData.shieldMat.opacity =
        this.barrelRollTimer > 0 ? 0.35 : this.shieldFlash * 0.65;
      this.playerGroup.userData.shieldMesh.rotation.y += dt * 3.2;

      this.hitFlash = Math.max(0, this.hitFlash - dt * 2.4);
      this.ringFlash = Math.max(0, this.ringFlash - dt * 2.2);

      // Contrails
      this.updateContrails(dt, boostActive);

      // Cinematic spring-damped chase camera (delay, lean into turns, pull back, look ahead, terrain guard)
      this.updateCamera(dt, speed, boostActive);

      // Entities update
      this.updateBullets(dt);
      this.updateMissiles(dt);
      this.updateEnemies(dt, speed);
      this.updateRings(dt, speed);
      this.updatePickups(dt, speed);
      this.updateParticles(dt);

      // Lock-on target check
      const prevLock = this.lockedTarget;
      this.lockedTarget = isPlaying ? this.findBestTarget() : null;
      if (this.lockedTarget && this.lockedTarget !== prevLock) {
        window.JetAudio.playLockBeep();
      }

      // Render 3D scene -> volumetric clouds -> HDR post-processing chain + 2D HUD overlay
      this.renderFrame(speed * dt, speed, false);
      this.renderHudOverlay(dt, boostActive);

      // Emit throttled HUD state to Android Compose
      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.08) {
        this.hudEmitTimer = 0;
        this.emitHud(false);
      }
    }

    sampleWorldGround(screenX, screenZ) {
      return window.JetNoise.sampleTerrain(screenX, screenZ - this.worldScrollZ);
    }

    updateCamera(dt, speed, boostActive) {
      const isMenu = this.phase === 'menu';
      const speedNorm = THREE.MathUtils.clamp((speed - 64) / (GAME_CONFIG.BOOST_SPEED - 64), 0, 1.15);

      // 1. Pull back smoothly as speed rises (gentle drop adds sleek heroic silhouette)
      const baseZ = isMenu ? 15.6 : this.aspect < 0.85 ? 17.6 : 14.2;
      const pullBack = isMenu ? 0.0 : speedNorm * 5.2;
      const baseY = isMenu ? 4.1 : this.aspect < 0.85 ? 5.6 : 4.25;

      const targetX = isMenu
        ? this.playerPos.x * 0.72 + Math.sin(this.elapsed * 0.34) * 2.8
        : this.playerPos.x * 0.84 - this.playerVel.x * 0.065;
      const targetY = this.playerPos.y + baseY - (isMenu ? 0 : speedNorm * 0.45);
      const targetZ = this.playerPos.z + baseZ + pullBack;

      // 2. Critically damped spring follow for natural cinematic inertia without overshoot
      const springStep = (pos, vel, target, k) => {
        const c = 2.0 * Math.sqrt(k);
        const acc = (target - pos) * k - vel * c;
        vel += acc * dt;
        pos += vel * dt;
        return [pos, vel];
      };
      [this.camPos.x, this.camVel.x] = springStep(this.camPos.x, this.camVel.x, targetX, isMenu ? 14 : 36);
      [this.camPos.y, this.camVel.y] = springStep(this.camPos.y, this.camVel.y, targetY, isMenu ? 14 : 38);
      [this.camPos.z, this.camVel.z] = springStep(this.camPos.z, this.camVel.z, targetZ, isMenu ? 18 : 28);

      // Keep player reliably visible inside frame even on violent banks/barrel rolls
      this.camPos.x = THREE.MathUtils.clamp(this.camPos.x, this.playerPos.x - 4.4, this.playerPos.x + 4.4);
      this.camPos.y = THREE.MathUtils.clamp(this.camPos.y, this.playerPos.y + 1.85, this.playerPos.y + 7.2);
      this.camPos.z = Math.max(this.camPos.z, this.playerPos.z + 11.2);

      // 3. Multi-probe terrain & sightline clearance so camera NEVER clips cliffs or water
      const waterFloor = (this.water ? this.water.WATER_Y : -1.6) + 2.4;
      let maxGround = this.sampleWorldGround(this.camPos.x, this.camPos.z);
      maxGround = Math.max(maxGround, this.sampleWorldGround(this.camPos.x - 2.3, this.camPos.z));
      maxGround = Math.max(maxGround, this.sampleWorldGround(this.camPos.x + 2.3, this.camPos.z));
      maxGround = Math.max(maxGround, this.sampleWorldGround(this.camPos.x, this.camPos.z - 2.6));
      maxGround = Math.max(maxGround, this.sampleWorldGround(this.camPos.x, this.camPos.z + 2.6));
      // Sightline probes between camera and player keep ridges from blocking the jet
      const p1x = THREE.MathUtils.lerp(this.camPos.x, this.playerPos.x, 0.35);
      const p1z = THREE.MathUtils.lerp(this.camPos.z, this.playerPos.z, 0.35);
      const p2x = THREE.MathUtils.lerp(this.camPos.x, this.playerPos.x, 0.68);
      const p2z = THREE.MathUtils.lerp(this.camPos.z, this.playerPos.z, 0.68);
      maxGround = Math.max(maxGround, this.sampleWorldGround(p1x, p1z) + 0.6);
      maxGround = Math.max(maxGround, this.sampleWorldGround(p2x, p2z) + 0.4);

      const minCamY = Math.max(waterFloor, maxGround + 2.9);
      if (this.camPos.y < minCamY) {
        this.camPos.y = minCamY;
        if (this.camVel.y < 0) this.camVel.y = 0;
      }

      // 4. Look slightly ahead of where the player is moving (never losing sight of player)
      const leadX = isMenu
        ? Math.cos(this.elapsed * 0.52) * 2.2
        : THREE.MathUtils.clamp(this.playerVel.x * 0.22, -5.6, 5.6);
      const leadY = isMenu
        ? Math.cos(this.elapsed * 0.85) * 0.7
        : THREE.MathUtils.clamp(this.playerVel.y * 0.16, -2.6, 2.8);
      const desiredLookX = this.playerPos.x + leadX * 0.72;
      const desiredLookY = this.playerPos.y + (isMenu ? 0.5 : 0.75) + leadY * 0.62;
      const desiredLookZ = this.playerPos.z - 32.0;

      const lookLerp = Math.min(1, dt * (isMenu ? 5.0 : 9.5));
      this.camLook.x = THREE.MathUtils.lerp(this.camLook.x, desiredLookX, lookLerp);
      this.camLook.y = THREE.MathUtils.lerp(this.camLook.y, desiredLookY, lookLerp);
      this.camLook.z = THREE.MathUtils.lerp(this.camLook.z, desiredLookZ, lookLerp);

      // 5. Lean subtly into turns (Dutch roll matches aircraft bank angle)
      const targetRoll = isMenu
        ? -this.playerRoll * 0.11
        : THREE.MathUtils.clamp(-this.playerRoll * 0.20, -0.145, 0.145);
      this.camRoll = THREE.MathUtils.lerp(this.camRoll, targetRoll, Math.min(1, dt * 6.5));

      // 6. Tiny high-speed airframe vibration + crisp exponentially fading explosion shake
      this.shakeTime += dt;
      this.shakeMag *= Math.exp(-dt * 5.8);
      if (this.shakeMag < 0.002) this.shakeMag = 0;

      const buzz = isMenu ? 0 : speedNorm * speedNorm * 0.052;
      const bx = (Math.sin(this.shakeTime * 53.0) + Math.cos(this.shakeTime * 79.0) * 0.6) * buzz;
      const by = (Math.cos(this.shakeTime * 61.0) + Math.sin(this.shakeTime * 87.0) * 0.5) * buzz;

      const sx = (Math.sin(this.shakeTime * 44.0) * 0.7 + Math.cos(this.shakeTime * 67.0) * 0.5) * this.shakeMag * 0.85;
      const sy = (Math.cos(this.shakeTime * 51.0) * 0.7 + Math.sin(this.shakeTime * 73.0) * 0.5) * this.shakeMag * 0.85;
      const sRoll = Math.sin(this.shakeTime * 39.0) * this.shakeMag * 0.028;

      const finalRoll = this.camRoll + sRoll;
      this.camera.up.set(Math.sin(finalRoll), Math.cos(finalRoll), 0).normalize();
      this.camera.position.set(
        this.camPos.x + bx + sx,
        Math.max(minCamY, this.camPos.y + by + sy),
        this.camPos.z
      );
      this.camera.lookAt(this.camLook);

      // 7. Subtle continuous FOV widening as airspeed increases
      const targetFov = this.baseFov + speedNorm * 11.5;
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4.5));
      this.camera.updateProjectionMatrix();
    }

    updateWave(dt) {
      if (this.waveCooldown > 0) {
        this.waveCooldown -= dt;
        if (this.waveCooldown <= 0) {
          this.wave++;
          this.waveSpawned = 0;
          this.waveTarget = 6 + this.wave * 2;
          this.emitEvent('wave', String(this.wave));
          window.JetAudio.playWaveBanner();
        }
        return;
      }

      if (this.waveSpawned < this.waveTarget) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnEnemyWaveUnit();
          this.spawnTimer = Math.max(0.85, 2.0 - this.wave * 0.09);
        }
      } else if (this.enemies.length === 0 && !this.boss) {
        this.waveCooldown = 1.9;
        this.score += 400 * this.wave;
        this.emitHud(true);
      }

      this.ringTimer -= dt;
      if (this.ringTimer <= 0) {
        this.ringTimer = 6.2 + Math.random() * 2.5;
        this.spawnRing(-260, (Math.random() - 0.5) * 28, 7 + Math.random() * 11);
      }
    }

    spawnPlayerBullet() {
      const m = new THREE.Group();
      m.add(new THREE.Mesh(this.bulletCoreGeo, this.bulletCoreMat));
      m.add(new THREE.Mesh(this.bulletHaloGeo, this.bulletHaloMat));
      this.fireSide *= -1;
      const muzzlePos = new THREE.Vector3(
        this.playerPos.x + this.fireSide * 1.45,
        this.playerPos.y - 0.15,
        this.playerPos.z - 2.6
      );
      m.position.copy(muzzlePos);
      this.scene.add(m);
      this.playerBullets.push({
        mesh: m,
        vel: new THREE.Vector3(0, 0, -245),
        life: 1.5,
      });
      if (this.gpuParticles) {
        this.gpuParticles.spawnExhaustSpark(muzzlePos, -65, 0.45, 0.95, 1.0, 0.22, 0.06);
      }
      window.JetAudio.playCannon();
    }

    createEnemyPlasmaBolt() {
      const bm = new THREE.Group();
      bm.add(new THREE.Mesh(this.enemyBulletCoreGeo, this.enemyBulletCoreMat));
      bm.add(new THREE.Mesh(this.enemyBulletHaloGeo, this.enemyBulletHaloMat));
      return bm;
    }

    updateBullets(dt) {
      for (let i = this.playerBullets.length - 1; i >= 0; i--) {
        const b = this.playerBullets[i];
        b.mesh.position.addScaledVector(b.vel, dt);
        b.life -= dt;
        let hit = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (b.mesh.position.distanceTo(e.mesh.position) < e.radius + 1.5) {
            this.damageEnemy(e, 10, false);
            hit = true;
            break;
          }
        }
        if (hit || b.life <= 0) {
          this.scene.remove(b.mesh);
          this.playerBullets.splice(i, 1);
        }
      }

      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        b.mesh.position.addScaledVector(b.vel, dt);
        b.life -= dt;
        if (
          this.phase === 'playing' &&
          b.mesh.position.distanceTo(this.playerPos) < 2.2
        ) {
          if (this.gpuParticles) {
            this.gpuParticles.spawnHitBurst(this.playerPos, this.shield > 0);
          }
          this.damagePlayer(b.dmg || 14);
          this.scene.remove(b.mesh);
          this.enemyBullets.splice(i, 1);
          continue;
        }
        if (b.life <= 0 || b.mesh.position.z > 25) {
          this.scene.remove(b.mesh);
          this.enemyBullets.splice(i, 1);
        }
      }
    }

    updateMissiles(dt) {
      for (let i = this.missilesActive.length - 1; i >= 0; i--) {
        const m = this.missilesActive[i];
        m.life -= dt;
        if (m.target && this.enemies.indexOf(m.target) >= 0) {
          const dir = m.target.mesh.position.clone().sub(m.mesh.position).normalize();
          const currentDir = m.vel.clone().normalize();
          currentDir.lerp(dir, Math.min(1, dt * 8.5)).normalize();
          m.vel.copy(currentDir.multiplyScalar(175));
          m.mesh.lookAt(m.mesh.position.clone().add(m.vel));
        }
        m.mesh.position.addScaledVector(m.vel, dt);
        m.smokeTimer -= dt;
        if (m.smokeTimer <= 0) {
          m.smokeTimer = 0.024;
          if (this.gpuParticles) {
            this.gpuParticles.spawnTrailSmoke(m.mesh.position, 0.72, 0xeae6df, 1, 1.35, 1.6);
            this.gpuParticles.spawnExhaustSpark(m.mesh.position, 32, 1.0, 0.72, 0.24, 0.2, 0.16);
          }
          if (this.water && m.mesh.position.y < this.water.WATER_Y + 9.2) {
            this.water.spawnWake(m.mesh.position.x, m.mesh.position.z + 1.2, 1.8, 12.0, 0.9, 0, 0, 0.45);
            if (this.gpuParticles) {
              this.gpuParticles.spawnWaterSpray(m.mesh.position, 0.48, this.water.WATER_Y, false);
            }
          }
        }

        let exploded = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (m.mesh.position.distanceTo(e.mesh.position) < e.radius + 3.2) {
            this.damageEnemy(e, 72, true);
            exploded = true;
            break;
          }
        }
        if (exploded || m.life <= 0) {
          this.scene.remove(m.mesh);
          this.missilesActive.splice(i, 1);
        }
      }
    }

    updateEnemies(dt, speed) {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.type === 'boss') {
          e.phase += dt * 0.7;
          e.mesh.position.z = THREE.MathUtils.lerp(e.mesh.position.z, e.targetZ, Math.min(1, dt * 1.4));
          e.mesh.position.x = Math.sin(e.phase) * 16;
          e.mesh.position.y = 14 + Math.cos(e.phase * 1.6) * 3.8;
          e.mesh.rotation.z = -Math.cos(e.phase) * 0.14;
          if (e.mesh.userData.turbines) {
            e.mesh.userData.turbines.forEach((t) => (t.rotation.z += dt * 6));
          }
          e.fireCd -= dt;
          if (e.fireCd <= 0 && this.phase === 'playing') {
            e.fireCd = Math.max(0.75, 1.35 - this.wave * 0.04);
            [-5.2, 0, 5.2].forEach((ox) => {
              const origin = e.mesh.position.clone().add(new THREE.Vector3(ox, -0.3, 4.2));
              const dir = this.playerPos.clone().sub(origin).normalize();
              const bm = this.createEnemyPlasmaBolt();
              bm.position.copy(origin);
              this.scene.add(bm);
              this.enemyBullets.push({
                mesh: bm,
                vel: dir.multiplyScalar(78),
                dmg: 16,
                life: 3.5,
              });
            });
          }
          continue;
        }

        e.phase += dt * (e.type === 'ace' ? 2.4 : 1.5);
        e.mesh.position.z += (e.speed + speed * 0.28) * dt;
        e.mesh.position.x += Math.sin(e.phase) * e.ampX * dt * 1.2;
        e.mesh.position.x = THREE.MathUtils.clamp(e.mesh.position.x, -23, 23);
        e.mesh.rotation.z = Math.cos(e.phase) * 0.35;
        if (e.type === 'drone' && e.mesh.userData.ring) {
          e.mesh.userData.ring.rotation.z += dt * 4;
        }
        if (e.mesh.userData.flames) {
          const ef = 0.88 + Math.sin(this.elapsed * 48 + e.phase * 3.0) * 0.22;
          e.mesh.userData.flames.forEach((f) => f.scale.set(1, 1, ef));
        }

        e.fireCd -= dt;
        // Damaged enemies trail billowing dark smoke & sparks
        if (e.hp < e.maxHp * 0.6 && this.gpuParticles) {
          e.smokeTimer = (e.smokeTimer || 0) - dt;
          if (e.smokeTimer <= 0) {
            e.smokeTimer = 0.055;
            this.gpuParticles.spawnTrailSmoke(e.mesh.position, 0.78, 0x26292e, 1, 1.15, 2.2);
            if (Math.random() < 0.35) {
              this.gpuParticles.spawnExhaustSpark(e.mesh.position, 18, 1.0, 0.52, 0.12, 0.16, 0.22);
            }
          }
        }
        // Low-flying enemies kick up wakes and spray on the river surface
        if (this.water && e.mesh.position.y < this.water.WATER_Y + 9.5) {
          e.wakeTimer = (e.wakeTimer || 0) - dt;
          if (e.wakeTimer <= 0) {
            e.wakeTimer = 0.07;
            this.water.spawnWake(e.mesh.position.x, e.mesh.position.z - 1.5, 2.4, 15.0, 1.0, Math.PI, 0, 0.42);
            if (this.gpuParticles) {
              this.gpuParticles.spawnWaterSpray(e.mesh.position, 0.46, this.water.WATER_Y, false);
            }
          }
        }
        if (
          e.fireCd <= 0 &&
          this.phase === 'playing' &&
          e.mesh.position.z < -26 &&
          e.mesh.position.z > -190
        ) {
          e.fireCd = e.type === 'ace' ? 1.15 : 2.1;
          const dir = this.playerPos.clone().sub(e.mesh.position).normalize();
          const bm = this.createEnemyPlasmaBolt();
          bm.position.copy(e.mesh.position);
          this.scene.add(bm);
          this.enemyBullets.push({
            mesh: bm,
            vel: dir.multiplyScalar(72),
            dmg: e.type === 'ace' ? 16 : 12,
            life: 3.2,
          });
        }

        if (
          this.phase === 'playing' &&
          e.mesh.position.distanceTo(this.playerPos) < e.radius + 1.8
        ) {
          this.damagePlayer(24);
          this.spawnExplosion(e.mesh.position, 1.3, 0xff5a36);
          this.scene.remove(e.mesh);
          this.enemies.splice(i, 1);
          continue;
        }

        if (e.mesh.position.z > 24) {
          this.scene.remove(e.mesh);
          this.enemies.splice(i, 1);
        }
      }
    }

    updateRings(dt, speed) {
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.mesh.position.z += speed * dt;
        if (r.mesh.userData.outer) r.mesh.userData.outer.rotation.z += dt * 1.1;
        if (r.mesh.userData.inner) r.mesh.userData.inner.rotation.z -= dt * 2.2;

        if (!r.passed && this.phase === 'playing') {
          const dz = Math.abs(r.mesh.position.z - this.playerPos.z);
          if (dz < 3.6) {
            const dx = r.mesh.position.x - this.playerPos.x;
            const dy = r.mesh.position.y - this.playerPos.y;
            if (Math.hypot(dx, dy) < 7.2) {
              r.passed = true;
              this.combo = Math.min(8, this.combo + 1);
              this.comboTimer = 5.5;
              const pts = 250 * this.combo;
              this.score += pts;
              this.shield = Math.min(this.stats.maxShield, this.shield + 20);
              this.boostEnergy = Math.min(100, this.boostEnergy + 35);
              this.ringFlash = 0.7;
              if (this.gpuParticles) {
                this.gpuParticles.spawnHitBurst(this.playerPos, true);
              }
              this.addFloater(this.playerPos.clone().add(new THREE.Vector3(0, 2, -6)), '+' + pts, '#00E5FF');
              window.JetAudio.playRing();
              this.emitEvent('ring', String(this.combo));
              this.emitHud(true);
            }
          }
        }
        if (r.mesh.position.z > 28) {
          this.scene.remove(r.mesh);
          this.rings.splice(i, 1);
        }
      }
    }

    updatePickups(dt, speed) {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const p = this.pickups[i];
        p.life -= dt;
        p.mesh.position.z += speed * 0.42 * dt;
        p.mesh.userData.core.rotation.y += dt * 2.8;
        p.mesh.userData.core.rotation.x += dt * 1.4;
        p.mesh.userData.halo.rotation.z -= dt * 2.5;

        if (this.phase === 'playing' && p.mesh.position.distanceTo(this.playerPos) < 4.5) {
          if (p.kind === 'repair') {
            this.hull = Math.min(this.stats.maxHull, this.hull + 30);
            this.addFloater(p.mesh.position, '+30 HUL', '#00E5FF');
          } else {
            this.shield = this.stats.maxShield;
            this.missiles = Math.min(this.maxMissiles, this.missiles + 1);
            this.addFloater(p.mesh.position, '+SHD / MSL', '#00E5FF');
          }
          window.JetAudio.playPickup();
          this.scene.remove(p.mesh);
          this.pickups.splice(i, 1);
          this.emitHud(true);
          continue;
        }
        if (p.life <= 0 || p.mesh.position.z > 24) {
          this.scene.remove(p.mesh);
          this.pickups.splice(i, 1);
        }
      }
    }

    updateParticles(dt) {
      if (this.gpuParticles) {
        this.gpuParticles.update(dt, this.elapsed, this.worldScrollZ);
      }
    }

    updateContrails(dt, boostActive) {
      if (!this.gpuParticles) return;
      const tipX = this.playerGroup.userData.wingTipX || 3.1;
      const leftTip = this.tmpVecA;
      const rightTip = this.tmpVecB;

      // Soft sun-lit wingtip vortex vapor trails that thicken dramatically during hard banking turns
      const bankLoad = THREE.MathUtils.clamp(Math.abs(this.playerRoll) / 0.65, 0, 1);
      this.contrailTimer -= dt;
      if (this.contrailTimer <= 0) {
        this.contrailTimer = boostActive || bankLoad > 0.45 ? 0.020 : 0.036;
        leftTip.set(-tipX, 0, 1.15).applyEuler(this.playerGroup.rotation).add(this.playerPos);
        rightTip.set(tipX, 0, 1.15).applyEuler(this.playerGroup.rotation).add(this.playerPos);
        const vaporCol = this.theme === 'night' ? 0x99d6ff : 0xf4f7fb;
        const s = (boostActive ? 0.56 : 0.36) + bankLoad * 0.26;
        const life = (boostActive ? 0.98 : 0.72) + bankLoad * 0.38;
        this.gpuParticles.spawnTrailSmoke(leftTip, s, vaporCol, 1, life, 0.75);
        this.gpuParticles.spawnTrailSmoke(rightTip, s, vaporCol, 1, life, 0.75);
      }

      // Twin-nozzle supersonic afterburner exhaust streaks & heat plumes matching real engine positions
      this.exhaustTimer -= dt;
      if (this.exhaustTimer <= 0) {
        this.exhaustTimer = boostActive ? 0.020 : 0.048;
        leftTip.set(-0.45, 0.0, 2.38).applyEuler(this.playerGroup.rotation).add(this.playerPos);
        rightTip.set(0.45, 0.0, 2.38).applyEuler(this.playerGroup.rotation).add(this.playerPos);
        if (boostActive) {
          this.gpuParticles.spawnExhaustSpark(leftTip, 88, 0.25, 0.88, 1.0, 0.22, 0.20);
          this.gpuParticles.spawnExhaustSpark(rightTip, 88, 0.25, 0.88, 1.0, 0.22, 0.20);
          this.gpuParticles.spawnExhaustSpark(leftTip, 74, 1.0, 0.78, 0.28, 0.16, 0.15);
          this.gpuParticles.spawnExhaustSpark(rightTip, 74, 1.0, 0.78, 0.28, 0.16, 0.15);
          this.gpuParticles.spawnTrailSmoke(leftTip, 0.46, 0x3ec8ff, 2, 0.46, 1.2);
          this.gpuParticles.spawnTrailSmoke(rightTip, 0.46, 0x3ec8ff, 2, 0.46, 1.2);
        } else {
          this.gpuParticles.spawnExhaustSpark(leftTip, 46, 1.0, 0.65, 0.22, 0.12, 0.12);
          this.gpuParticles.spawnExhaustSpark(rightTip, 46, 1.0, 0.65, 0.22, 0.12, 0.12);
        }
      }
    }

    projectToScreen(pos3D) {
      const v = pos3D.clone().project(this.camera);
      if (v.z < -1 || v.z > 1) return null;
      return {
        x: (v.x * 0.5 + 0.5) * this.viewW,
        y: (-v.y * 0.5 + 0.5) * this.viewH,
      };
    }

    renderHudOverlay(dt, boostActive) {
      const ctx = this.hudCtx;
      const w = this.viewW;
      const h = this.viewH;
      ctx.clearRect(0, 0, w, h);

      // Subtle edge vignette strictly on damage or ring pass (leaves center clear)
      if (this.hitFlash > 0.02) {
        const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.34, w / 2, h / 2, h * 0.78);
        g.addColorStop(0, 'rgba(255,59,79,0)');
        g.addColorStop(1, `rgba(255,59,79,${this.hitFlash * 0.38})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      } else if (this.ringFlash > 0.02) {
        const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.38, w / 2, h / 2, h * 0.78);
        g.addColorStop(0, 'rgba(0,229,255,0)');
        g.addColorStop(1, `rgba(0,229,255,${this.ringFlash * 0.2})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      if (this.phase !== 'playing') return;

      const MAIN_RGB = '0, 229, 255';
      const WARN_RGB = '255, 59, 79';

      // Delicate perimeter-only boost airflow streaks (center stays wide open)
      if (boostActive) {
        ctx.save();
        ctx.strokeStyle = `rgba(${MAIN_RGB}, 0.18)`;
        ctx.lineWidth = 1;
        for (const s of this.speedLines) {
          s.dist += s.speed * dt;
          if (s.dist > 1.05) s.dist = 0.56;
          if (s.dist < 0.54) continue;
          const r1 = s.dist * Math.max(w, h) * 0.62;
          const r2 = (s.dist + s.len * 0.7) * Math.max(w, h) * 0.62;
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(s.angle) * r1, h / 2 + Math.sin(s.angle) * r1);
          ctx.lineTo(w / 2 + Math.cos(s.angle) * r2, h / 2 + Math.sin(s.angle) * r2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Minimal hairline boresight ticks (wide open dead center)
      const aimPos = this.projectToScreen(
        this.playerPos.clone().add(new THREE.Vector3(0, 0.1, -60))
      );
      if (aimPos) {
        const isLocked = !!this.lockedTarget;
        ctx.save();
        ctx.strokeStyle = isLocked ? `rgba(${WARN_RGB}, 0.78)` : `rgba(${MAIN_RGB}, 0.42)`;
        ctx.lineWidth = 1;
        const g0 = 11;
        const g1 = 19;
        ctx.beginPath();
        ctx.moveTo(aimPos.x - g1, aimPos.y);
        ctx.lineTo(aimPos.x - g0, aimPos.y);
        ctx.moveTo(aimPos.x + g0, aimPos.y);
        ctx.lineTo(aimPos.x + g1, aimPos.y);
        ctx.moveTo(aimPos.x, aimPos.y - g1);
        ctx.lineTo(aimPos.x, aimPos.y - g0);
        ctx.moveTo(aimPos.x, aimPos.y + g0);
        ctx.lineTo(aimPos.x, aimPos.y + g1);
        ctx.stroke();
        ctx.restore();
      }

      // Crisp tracking corner brackets on EVERY live enemy (contract & turn red on lock)
      const pad = 22;
      ctx.save();
      ctx.font = '500 9px Orbitron, sans-serif';
      ctx.textAlign = 'center';

      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        const isLock = e === this.lockedTarget;
        e.lockAnim = THREE.MathUtils.lerp(e.lockAnim || 0, isLock ? 1 : 0, Math.min(1, dt * 14));
        const la = e.lockAnim;

        const dist = Math.round(e.mesh.position.distanceTo(this.playerPos));
        if (dist > 280) continue;

        const sp = this.projectToScreen(e.mesh.position);
        if (!sp || sp.x < pad || sp.x > w - pad || sp.y < pad || sp.y > h - pad) {
          // Subtle perimeter off-screen directional tick
          const angle = Math.atan2(
            sp ? sp.y - h / 2 : -1,
            sp ? sp.x - w / 2 : (e.mesh.position.x - this.playerPos.x)
          );
          const rx = Math.max(pad, Math.min(w - pad, w / 2 + Math.cos(angle) * (w * 0.44)));
          const ry = Math.max(pad, Math.min(h - pad, h / 2 + Math.sin(angle) * (h * 0.42)));
          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(angle);
          ctx.strokeStyle = isLock ? `rgba(${WARN_RGB}, 0.85)` : `rgba(${MAIN_RGB}, 0.42)`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(5, 0);
          ctx.lineTo(-3, -4);
          ctx.moveTo(5, 0);
          ctx.lineTo(-3, 4);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Smooth blend between main cyan and warning red as lock engages
        const cr = Math.round(THREE.MathUtils.lerp(0, 255, la));
        const cg = Math.round(THREE.MathUtils.lerp(229, 59, la));
        const cb = Math.round(THREE.MathUtils.lerp(255, 79, la));
        const alpha = THREE.MathUtils.lerp(0.62, 0.96, la);
        const strokeCol = `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;

        // Bracket size scales subtly with range and snaps tight on lock
        const baseR = e.type === 'boss'
          ? 34
          : THREE.MathUtils.clamp(380 / Math.max(dist, 18), 11, 24);
        const pulse = la > 0.4 ? Math.sin(this.elapsed * 18) * 1.4 * la : 0;
        const r = baseR * THREE.MathUtils.lerp(1.22, 0.96, la) + pulse;
        const arm = Math.max(4.5, r * 0.36);

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = la > 0.25 ? 1.4 : 1.0;

        // Open L-shaped corner brackets (center stays clear over the aircraft silhouette)
        ctx.beginPath();
        // Top-left
        ctx.moveTo(sp.x - r, sp.y - r + arm);
        ctx.lineTo(sp.x - r, sp.y - r);
        ctx.lineTo(sp.x - r + arm, sp.y - r);
        // Top-right
        ctx.moveTo(sp.x + r - arm, sp.y - r);
        ctx.lineTo(sp.x + r, sp.y - r);
        ctx.lineTo(sp.x + r, sp.y - r + arm);
        // Bottom-left
        ctx.moveTo(sp.x - r, sp.y + r - arm);
        ctx.lineTo(sp.x - r, sp.y + r);
        ctx.lineTo(sp.x - r + arm, sp.y + r);
        // Bottom-right
        ctx.moveTo(sp.x + r - arm, sp.y + r);
        ctx.lineTo(sp.x + r, sp.y + r);
        ctx.lineTo(sp.x + r, sp.y + r - arm);
        ctx.stroke();

        // Rotating inner lock diamond when aim locks onto target
        if (la > 0.08) {
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.rotate(Math.PI * 0.25 + (1 - la) * 0.65);
          ctx.strokeStyle = `rgba(${WARN_RGB}, ${0.85 * la})`;
          ctx.lineWidth = 1.0;
          const dr = r * (0.76 + (1 - la) * 0.28);
          ctx.strokeRect(-dr, -dr, dr * 2, dr * 2);
          ctx.restore();
        }

        // Tiny distance readout beneath bracket
        ctx.fillStyle = strokeCol;
        ctx.shadowColor = 'rgba(6, 14, 24, 0.72)';
        ctx.shadowBlur = 3;
        ctx.fillText(`${dist * 5}M`, sp.x, sp.y + r + 10);

        if (la > 0.35) {
          ctx.fillStyle = `rgba(${WARN_RGB}, ${la})`;
          ctx.fillText('LOCK', sp.x, sp.y - r - 6);
        }
        ctx.shadowBlur = 0;
      }
      ctx.restore();

      // Subtle floating score pops (single Orbitron font, cyan/red only)
      ctx.save();
      ctx.font = '600 11px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(6, 14, 24, 0.8)';
      ctx.shadowBlur = 3;
      for (let i = this.floaters.length - 1; i >= 0; i--) {
        const f = this.floaters[i];
        f.life -= dt * 1.25;
        f.pos.y += dt * 4.5;
        if (f.life <= 0) {
          this.floaters.splice(i, 1);
          continue;
        }
        const sp = this.projectToScreen(f.pos);
        if (sp) {
          const isWarn = f.color === '#FFD54F' || f.color === '#FF3B4F';
          ctx.globalAlpha = Math.max(0, f.life);
          ctx.fillStyle = isWarn ? '#FF3B4F' : '#00E5FF';
          ctx.fillText(f.text.replace(/[^\x20-\x7E]/g, '').trim() || f.text, sp.x, sp.y);
        }
      }
      ctx.restore();
    }

    emitHud(force) {
      if (!window.AndroidBridge || !window.AndroidBridge.onHudUpdate) return;
      const speedKmh = Math.round(
        this.phase === 'playing' && this.boosting ? 1860 : 980 + this.wave * 35
      );
      const altitudeM = Math.round(320 + this.playerPos.y * 42);

      // Export normalized relative radar blips for all live enemies
      const radar = [];
      const rangeX = 36;
      const rangeZ = 240;
      for (let i = 0; i < this.enemies.length && radar.length < 16; i++) {
        const e = this.enemies[i];
        const rx = THREE.MathUtils.clamp((e.mesh.position.x - this.playerPos.x) / rangeX, -0.92, 0.92);
        const rz = THREE.MathUtils.clamp((e.mesh.position.z - this.playerPos.z) / rangeZ, -0.92, 0.45);
        radar.push({
          x: Math.round(rx * 100) / 100,
          z: Math.round(rz * 100) / 100,
          b: e.type === 'boss' ? 1 : 0,
        });
      }

      const payload = {
        phase: this.phase,
        score: this.score,
        wave: this.wave,
        kills: this.kills,
        combo: this.combo,
        hull: Math.round(this.hull),
        maxHull: this.stats.maxHull,
        shield: Math.round(this.shield),
        maxShield: this.stats.maxShield,
        missiles: this.missiles,
        maxMissiles: this.maxMissiles,
        missileProgress:
          this.missiles >= this.maxMissiles ? 1 : this.missileReloadTimer / this.stats.missileCd,
        boost: Math.round(this.boostEnergy),
        rollProgress: this.rollCooldown <= 0 ? 1 : 1 - this.rollCooldown / 2.1,
        speedKmh,
        altitudeM,
        locked: !!this.lockedTarget,
        bossActive: !!this.boss,
        bossHpRatio: this.boss ? Math.max(0, this.boss.hp / this.boss.maxHp) : 0,
        autoFire: this.autoFire,
        muted: window.JetAudio.muted,
        radar,
      };
      try {
        window.AndroidBridge.onHudUpdate(JSON.stringify(payload));
      } catch (e) {
        // Ignore bridge serialization errors
      }
    }

    emitEvent(type, value) {
      if (window.AndroidBridge && window.AndroidBridge.onEvent) {
        try {
          window.AndroidBridge.onEvent(type, value);
        } catch (e) {}
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.JetGame = new JetGame();
  });
})();
