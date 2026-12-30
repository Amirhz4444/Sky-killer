/* Deterministic layered 2D procedural noise: FBM, ridged multifractal, and domain warping */
(function () {
  function hash2(ix, iz) {
    let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function hashSeed(n) {
    let x = Math.imul(n | 0, 1597334677) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
    return ((x ^ (x >>> 13)) >>> 0) / 4294967295;
  }

  function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function valueNoise2D(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const u = fade(fx);
    const v = fade(fz);

    const a = hash2(ix, iz);
    const b = hash2(ix + 1, iz);
    const c = hash2(ix, iz + 1);
    const d = hash2(ix + 1, iz + 1);

    const top = a + (b - a) * u;
    const bot = c + (d - c) * u;
    return top + (bot - top) * v;
  }

  function fbm2D(x, z, octaves) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    const count = octaves || 4;
    for (let i = 0; i < count; i++) {
      sum += (valueNoise2D(x * freq, z * freq) * 2 - 1) * amp;
      norm += amp;
      freq *= 2.07;
      amp *= 0.49;
    }
    return sum / norm;
  }

  function ridged2D(x, z, octaves) {
    let sum = 0;
    let amp = 0.55;
    let freq = 1;
    let weight = 1.0;
    let norm = 0;
    const count = octaves || 4;
    for (let i = 0; i < count; i++) {
      const n = valueNoise2D(x * freq, z * freq) * 2 - 1;
      let signal = 1.0 - Math.abs(n);
      signal = signal * signal * weight;
      weight = Math.min(1.0, Math.max(0.2, signal * 1.8));
      sum += signal * amp;
      norm += amp;
      freq *= 2.13;
      amp *= 0.48;
    }
    return sum / norm;
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  /* Continuous canyon + ridged mountain heightfield with domain warping */
  function sampleTerrain(x, zWorld) {
    // Domain warping prevents repetitive ridges or straight corridor walls
    const wx = fbm2D(x * 0.0085 + 11.4, zWorld * 0.0085 - 4.7, 3) * 26.0;
    const wz = fbm2D(x * 0.0085 - 7.1, zWorld * 0.0085 + 19.3, 3) * 26.0;
    const px = x + wx;
    const pz = zWorld + wz;

    // Secondary micro-warp along Z shifts the winding river valley organically
    const riverOffset = fbm2D(0.35, zWorld * 0.0042 + 3.1, 2) * 14.0;
    const distFromCenter = Math.abs(x - riverOffset * 0.45);

    // Wide playable corridor floor -> gentle foothills -> steep cliffs -> sharp ridged peaks
    const bankStart = 18.0;
    const foothill = smoothstep(bankStart, bankStart + 28.0, distFromCenter);
    const cliffStep = smoothstep(bankStart + 18.0, bankStart + 46.0, distFromCenter);
    const alpineMask = smoothstep(bankStart + 34.0, bankStart + 92.0, distFromCenter);

    // Soft rolling foothills (gentle slopes where trees love to grow)
    const softFbm = fbm2D(px * 0.017, pz * 0.017, 4) * 0.5 + 0.5;
    const micro = fbm2D(px * 0.075, pz * 0.075, 2);

    // Sharp ridged multifractal mountains (with high-frequency crags)
    const ridge = ridged2D(px * 0.0135 + 3.2, pz * 0.0135 - 1.7, 4);
    const secondaryRidge = ridged2D(px * 0.028 - 8.4, pz * 0.028 + 6.1, 3);

    // Terrace shaping creates stratified steep cliff walls interspersed with walkable/treed shelves
    const rawCliff = cliffStep * (12.0 + softFbm * 14.0);
    const terraced = rawCliff + Math.sin(rawCliff * 0.34) * 1.15 * cliffStep;

    const riverFloor = -3.4 + micro * 0.45;
    const foothillH = foothill * (3.2 + softFbm * 10.5);
    const mountainH = alpineMask * (ridge * 46.0 + secondaryRidge * 14.0);

    return riverFloor + foothillH + terraced + mountainH + micro * (0.9 + alpineMask * 1.4);
  }

  /* Approximate surface normal Y component (1 = flat, 0 = vertical cliff) */
  function sampleSlopeNy(x, zWorld) {
    const eps = 2.0;
    const hL = sampleTerrain(x - eps, zWorld);
    const hR = sampleTerrain(x + eps, zWorld);
    const hD = sampleTerrain(x, zWorld - eps);
    const hU = sampleTerrain(x, zWorld + eps);
    const dx = (hR - hL) / (2 * eps);
    const dz = (hU - hD) / (2 * eps);
    return 1.0 / Math.sqrt(dx * dx + dz * dz + 1.0);
  }

  /* Organic grove density field so instanced forests cluster naturally */
  function sampleForestDensity(x, zWorld) {
    const wx = fbm2D(x * 0.012 + 41.2, zWorld * 0.012 + 8.6, 2) * 18.0;
    const wz = fbm2D(x * 0.012 - 22.7, zWorld * 0.012 + 33.4, 2) * 18.0;
    return fbm2D((x + wx) * 0.032, (zWorld + wz) * 0.032, 3) * 0.5 + 0.5;
  }

  window.JetNoise = {
    hash2,
    hashSeed,
    valueNoise2D,
    fbm2D,
    ridged2D,
    smoothstep,
    sampleTerrain,
    sampleSlopeNy,
    sampleForestDensity,
  };
})();
