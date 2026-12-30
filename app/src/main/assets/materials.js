/* Procedural PBR Material & Texture Generator (100% code-generated, zero downloads)
 * Produces seamless albedo, tangent-space normal, roughness, and metalness maps
 * plus triplanar terrain MeshStandardMaterial via onBeforeCompile. */
(function () {
  // Periodic hash-based value noise so every tile wraps seamlessly at 0..1
  function hash2P(ix, iy, period, seed) {
    const x = ((ix % period) + period) % period;
    const y = ((iy % period) + period) % period;
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed | 0, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function tileNoise(u, v, period, seed) {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = fade(x - ix);
    const fy = fade(y - iy);
    const a = hash2P(ix, iy, period, seed);
    const b = hash2P(ix + 1, iy, period, seed);
    const c = hash2P(ix, iy + 1, period, seed);
    const d = hash2P(ix + 1, iy + 1, period, seed);
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
  }

  function tileFbm(u, v, basePeriod, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let p = basePeriod;
    for (let i = 0; i < octaves; i++) {
      sum += tileNoise(u, v, p, seed + i * 31) * amp;
      norm += amp;
      p *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function clamp255(v) {
    const n = Math.round(v);
    return n < 0 ? 0 : n > 255 ? 255 : n;
  }

  function makeCanvas(size) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }

  function canvasToTex(canvas, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (isColor && THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if (!isColor && THREE.NoColorSpace) {
      tex.colorSpace = THREE.NoColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  }

  /* Convert seamless height buffer [0..1] into tangent-space RGB normal canvas */
  function heightToNormalCanvas(heights, size, strength) {
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;
    const at = (x, y) => {
      const wx = ((x % size) + size) % size;
      const wy = ((y % size) + size) % size;
      return heights[wy * size + wx];
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Sobel gradient for crisp low-noise normal relief
        const tl = at(x - 1, y - 1);
        const t = at(x, y - 1);
        const tr = at(x + 1, y - 1);
        const l = at(x - 1, y);
        const r = at(x + 1, y);
        const bl = at(x - 1, y + 1);
        const b = at(x, y + 1);
        const br = at(x + 1, y + 1);
        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
        const dz = 1.0;
        const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        const i = (y * size + x) * 4;
        d[i] = clamp255((-dx * invLen * 0.5 + 0.5) * 255);
        d[i + 1] = clamp255((-dy * invLen * 0.5 + 0.5) * 255);
        d[i + 2] = clamp255((dz * invLen * 0.5 + 0.5) * 255);
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  /* 1. Stratified Cliff Rock PBR Set (seamless 256x256) */
  function buildRockTextures() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const warp = tileFbm(u, v, 4, 3, 11) * 0.14;
        // Horizontal sedimentary strata + vertical fracture cracks
        const strata = Math.sin((v + warp) * Math.PI * 2 * 6.0) * 0.5 + 0.5;
        const ridge = 1.0 - Math.abs(tileFbm(u, v, 6, 4, 29) * 2.0 - 1.0);
        const grit = tileFbm(u, v, 16, 2, 71);
        const h = clamp01(strata * 0.36 + ridge * 0.44 + grit * 0.2);
        const idx = y * size + x;
        heights[idx] = h;

        const crack = ridge < 0.24 ? (0.24 - ridge) * 3.0 : 0.0;
        const iron = tileFbm(u + 0.3, v * 2.0, 4, 2, 103);
        const baseR = 132 + strata * 34 + iron * 22 - crack * 58 + (grit - 0.5) * 24;
        const baseG = 92 + strata * 22 + iron * 8 - crack * 44 + (grit - 0.5) * 18;
        const baseB = 72 + strata * 16 - crack * 34 + (grit - 0.5) * 16;

        const p = idx * 4;
        albImg.data[p] = clamp255(baseR);
        albImg.data[p + 1] = clamp255(baseG);
        albImg.data[p + 2] = clamp255(baseB);
        albImg.data[p + 3] = 255;

        // Matte cracks/dust (0.95) vs slightly mineral-sheen rock faces (0.64)
        const rough = clamp01(0.68 + crack * 0.28 + (1.0 - grit) * 0.18 - iron * 0.1);
        const rv = clamp255(rough * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    const nrmC = heightToNormalCanvas(heights, size, 3.8);

    return {
      albedo: canvasToTex(albC, true),
      normal: canvasToTex(nrmC, false),
      roughness: canvasToTex(rghC, false),
    };
  }

  /* 2. Organic Alpine Grass & Moss PBR Set (seamless 256x256) */
  function buildGrassTextures() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const clump = tileFbm(u, v, 5, 4, 211);
        const blades = tileFbm(u, v, 24, 2, 307);
        const dryPatch = tileFbm(u + 0.5, v + 0.2, 4, 3, 401);
        const h = clamp01(clump * 0.5 + blades * 0.5);
        const idx = y * size + x;
        heights[idx] = h;

        const dry = Math.max(0, (dryPatch - 0.55) * 2.2);
        const r = 64 + clump * 38 + dry * 56 + (blades - 0.5) * 22;
        const g = 98 + clump * 46 + dry * 22 + (blades - 0.5) * 28;
        const b = 46 + clump * 16 - dry * 6 + (blades - 0.5) * 14;

        const p = idx * 4;
        albImg.data[p] = clamp255(r);
        albImg.data[p + 1] = clamp255(g);
        albImg.data[p + 2] = clamp255(b);
        albImg.data[p + 3] = 255;

        const rough = clamp01(0.76 + (1.0 - blades) * 0.2 + dry * 0.08);
        const rv = clamp255(rough * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    const nrmC = heightToNormalCanvas(heights, size, 3.0);

    return {
      albedo: canvasToTex(albC, true),
      normal: canvasToTex(nrmC, false),
      roughness: canvasToTex(rghC, false),
    };
  }

  /* 3. Wind-Scoured Alpine Snow & Ice Glint PBR Set (seamless 256x256) */
  function buildSnowTextures() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const drift = tileFbm(u * 0.5, v * 2.0, 4, 3, 509);
        const grain = tileFbm(u, v, 24, 2, 613);
        const iceGlint = tileNoise(u, v, 64, 701);
        const h = clamp01(drift * 0.72 + grain * 0.28);
        const idx = y * size + x;
        heights[idx] = h;

        // Subtle blue-grey shadow troughs vs crisp bright wind crests
        const p = idx * 4;
        albImg.data[p] = clamp255(214 + drift * 34);
        albImg.data[p + 1] = clamp255(224 + drift * 28);
        albImg.data[p + 2] = clamp255(236 + drift * 18);
        albImg.data[p + 3] = 255;

        // Micro-crystalline ice glints break up snow roughness
        const rough = iceGlint > 0.88 ? 0.24 : clamp01(0.55 + grain * 0.34 - drift * 0.14);
        const rv = clamp255(rough * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    const nrmC = heightToNormalCanvas(heights, size, 2.2);

    return {
      albedo: canvasToTex(albC, true),
      normal: canvasToTex(nrmC, false),
      roughness: canvasToTex(rghC, false),
    };
  }

  /* 4. Weathered Aircraft Panel Armor PBR Set (512x512):
   * panel lines, rivets, worn bare-metal edges, scratches, grime streaks & heat staining */
  function buildAircraftHullMaps(baseHex, trimHex, isEnemy) {
    const size = 512;
    const base = new THREE.Color(baseHex);
    const trim = new THREE.Color(trimHex);
    const bR = base.r * 255;
    const bG = base.g * 255;
    const bB = base.b * 255;

    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const metC = makeCanvas(size);
    const albCtx = albC.getContext('2d');
    const rghCtx = rghC.getContext('2d');
    const metCtx = metC.getContext('2d');

    const albImg = albCtx.createImageData(size, size);
    const rghImg = rghCtx.createImageData(size, size);
    const metImg = metCtx.createImageData(size, size);

    // Base paint + tonal variation + micro oxidation + grime
    for (let y = 0; y < size; y++) {
      const v = y / size; // 0 = nose, 1 = tail nozzles (heat stain intensifies near 1!)
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = y * size + x;
        const p = idx * 4;

        const mottle = tileFbm(u, v, 8, 4, isEnemy ? 911 : 809);
        const grime = tileFbm(u, v * 0.5, 6, 3, 853);
        const micro = tileFbm(u, v, 32, 2, 887);

        // Panel grid coordinates (staggered access panels)
        const px = (u * 8) % 1;
        const py = (v * 8) % 1;
        const col = Math.floor(u * 8);
        const row = Math.floor(v * 8);
        const panelTone = (hash2P(col, row, 8, 41) - 0.5) * 20;

        // Heat stain / exhaust bluing & soot scorching on aft fuselage (v > 0.68)
        const heatT = clamp01((v - 0.65) / 0.35);
        const heatStreak = heatT * (0.45 + 0.55 * tileFbm(u * 2.0, v, 8, 2, 977));
        const heatBlue = clamp01(1.0 - Math.abs(heatT - 0.45) * 3.8) * heatStreak;
        const heatBronze = clamp01(1.0 - Math.abs(heatT - 0.25) * 4.0) * heatStreak;
        const soot = Math.pow(heatT, 1.8) * (0.55 + grime * 0.45);

        // Oil & dirt streaks flowing aft from panels
        const dirtMask = clamp01((grime - 0.48) * 1.9 + (micro - 0.5) * 0.25);

        let r = bR + panelTone + (mottle - 0.5) * 26 - dirtMask * 34;
        let g = bG + panelTone + (mottle - 0.5) * 24 - dirtMask * 34;
        let b = bB + panelTone + (mottle - 0.5) * 22 - dirtMask * 30;

        // Subtle heat-tempering discoloration
        r = r * (1 - heatBlue * 0.3) + heatBronze * 78 - soot * 75;
        g = g * (1 - heatBlue * 0.25) + heatBronze * 34 - soot * 76;
        b = b + heatBlue * 56 - soot * 64;

        // Painted trim accent band mid-ship (v around 0.52)
        if (!isEnemy && v > 0.495 && v < 0.525) {
          const wearFade = 0.68 + mottle * 0.32;
          r = r * (1 - wearFade) + trim.r * 255 * wearFade;
          g = g * (1 - wearFade) + trim.g * 255 * wearFade;
          b = b * (1 - wearFade) + trim.b * 255 * wearFade;
        }

        // Paint wear & chipping directly on panel edges
        const edgeDist = Math.min(px, 1 - px, py, 1 - py);
        const edgeWear =
          edgeDist < 0.045
            ? clamp01((0.045 - edgeDist) / 0.045) * Math.max(0, micro - 0.36) * 2.1
            : 0;

        // Bare chipped brushed aluminum color
        r = r * (1 - edgeWear) + 188 * edgeWear;
        g = g * (1 - edgeWear) + 194 * edgeWear;
        b = b * (1 - edgeWear) + 202 * edgeWear;

        // Subtle height bump for surface oil-canning & micro grain
        heights[idx] = clamp01(0.5 + (mottle - 0.5) * 0.24 + (micro - 0.5) * 0.16);

        albImg.data[p] = clamp255(r);
        albImg.data[p + 1] = clamp255(g);
        albImg.data[p + 2] = clamp255(b);
        albImg.data[p + 3] = 255;

        // Roughness breakup: dirty matte paint (0.76), satin painted skin (0.52), shiny worn edge (0.24), soot (0.92)
        const rough = clamp01(
          0.46 + (mottle - 0.5) * 0.26 + dirtMask * 0.32 + soot * 0.35 - edgeWear * 0.34
        );
        const rv = clamp255(rough * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;

        // Metalness: lower on dirt/soot/paint, high on exposed worn edges & heat-blued alloy
        const met = clamp01(0.44 + edgeWear * 0.52 + heatBlue * 0.25 - dirtMask * 0.3 - soot * 0.38);
        const mv = clamp255(met * 255);
        metImg.data[p] = mv;
        metImg.data[p + 1] = mv;
        metImg.data[p + 2] = mv;
        metImg.data[p + 3] = 255;
      }
    }

    albCtx.putImageData(albImg, 0, 0);
    rghCtx.putImageData(rghImg, 0, 0);
    metCtx.putImageData(metImg, 0, 0);

    // Draw crisp recessed panel lines, rivets, hatches, aft grime streaks, and directional scratches
    const step = size / 8;
    const drawSeam = (x0, y0, x1, y1, w) => {
      albCtx.strokeStyle = 'rgba(10, 14, 20, 0.72)';
      albCtx.lineWidth = w;
      albCtx.beginPath();
      albCtx.moveTo(x0, y0);
      albCtx.lineTo(x1, y1);
      albCtx.stroke();

      // Matte dark oil inside groove
      rghCtx.strokeStyle = 'rgba(235, 235, 235, 0.9)';
      rghCtx.lineWidth = w + 1;
      rghCtx.beginPath();
      rghCtx.moveTo(x0, y0);
      rghCtx.lineTo(x1, y1);
      rghCtx.stroke();

      metCtx.strokeStyle = 'rgba(40, 40, 40, 0.85)';
      metCtx.lineWidth = w;
      metCtx.beginPath();
      metCtx.moveTo(x0, y0);
      metCtx.lineTo(x1, y1);
      metCtx.stroke();
    };

    for (let i = 0; i <= 8; i++) {
      const pos = i * step;
      drawSeam(0, pos, size, pos, 2);
      drawSeam(pos, 0, pos, size, 2);

      // Carve seam depth directly into normal height buffer
      const pIdx = Math.min(size - 1, Math.round(pos));
      for (let k = 0; k < size; k++) {
        heights[pIdx * size + k] *= 0.25;
        heights[k * size + pIdx] *= 0.25;
        if (pIdx > 0) {
          heights[(pIdx - 1) * size + k] *= 0.65;
          heights[k * size + (pIdx - 1)] *= 0.65;
        }
      }
    }

    // Rivets along panel borders
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const bx = c * step;
        const by = r * step;
        for (let t = 10; t < step - 4; t += 14) {
          const rx = Math.min(size - 2, Math.round(bx + t));
          const ry = Math.min(size - 2, Math.round(by + 5));
          heights[ry * size + rx] = 0.92;
          albCtx.fillStyle = 'rgba(18, 22, 28, 0.5)';
          albCtx.fillRect(rx - 1, ry - 1, 2, 2);

          const ry2 = Math.min(size - 2, Math.round(by + t));
          const rx2 = Math.min(size - 2, Math.round(bx + 5));
          heights[ry2 * size + rx2] = 0.92;
          albCtx.fillRect(rx2 - 1, ry2 - 1, 2, 2);
        }
      }
    }

    // Aft-flowing grime / oil leak streaks from panel seams
    for (let i = 0; i < 42; i++) {
      const sx = hash2P(i, 3, 256, 77) * size;
      const sy = hash2P(i, 9, 256, 77) * size;
      const len = 18 + hash2P(i, 15, 256, 77) * 58;
      const grad = albCtx.createLinearGradient(sx, sy, sx, sy + len);
      grad.addColorStop(0, 'rgba(20, 18, 16, 0.42)');
      grad.addColorStop(1, 'rgba(20, 18, 16, 0)');
      albCtx.strokeStyle = grad;
      albCtx.lineWidth = 1.5 + hash2P(i, 21, 256, 77) * 3.0;
      albCtx.beginPath();
      albCtx.moveTo(sx, sy);
      albCtx.lineTo(sx + (hash2P(i, 25, 256, 77) - 0.5) * 4, sy + len);
      albCtx.stroke();
    }

    // Crisp Mach airflow scratches & chipped bare-alloy scrapes
    for (let i = 0; i < 95; i++) {
      const sx = hash2P(i, 1, 512, 313) * size;
      const sy = hash2P(i, 4, 512, 313) * size;
      const len = 8 + hash2P(i, 7, 512, 313) * 34;
      const ang = (hash2P(i, 11, 512, 313) - 0.5) * 0.55 + Math.PI * 0.5;
      const ex = sx + Math.cos(ang) * len;
      const ey = sy + Math.sin(ang) * len;

      albCtx.strokeStyle = 'rgba(218, 224, 232, 0.52)';
      albCtx.lineWidth = 0.8 + hash2P(i, 13, 512, 313) * 0.9;
      albCtx.beginPath();
      albCtx.moveTo(sx, sy);
      albCtx.lineTo(ex, ey);
      albCtx.stroke();

      // Shiny low-roughness exposed metal scratch
      rghCtx.strokeStyle = 'rgba(48, 48, 48, 0.9)';
      rghCtx.lineWidth = 1.2;
      rghCtx.beginPath();
      rghCtx.moveTo(sx, sy);
      rghCtx.lineTo(ex, ey);
      rghCtx.stroke();

      metCtx.strokeStyle = 'rgba(245, 245, 245, 0.92)';
      metCtx.lineWidth = 1.2;
      metCtx.beginPath();
      metCtx.moveTo(sx, sy);
      metCtx.lineTo(ex, ey);
      metCtx.stroke();
    }

    const nrmC = heightToNormalCanvas(heights, size, 3.6);
    const repeat = isEnemy ? 1.0 : 1.0;

    const maps = {
      map: canvasToTex(albC, true),
      normalMap: canvasToTex(nrmC, false),
      roughnessMap: canvasToTex(rghC, false),
      metalnessMap: canvasToTex(metC, false),
    };
    Object.values(maps).forEach((t) => {
      t.repeat.set(repeat, repeat);
    });
    return maps;
  }

  /* 5. Brushed Heat-Tempered Titanium (Nozzles, pylons, engine shrouds, ring frames) */
  function buildBrushedMetalMaps() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const heatBand = Math.sin(v * Math.PI * 2 * 1.0) * 0.5 + 0.5;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const streak = tileFbm(u * 0.25, v * 4.0, 8, 2, 1201);
        const grain = tileFbm(u, v, 16, 2, 1217);
        const h = clamp01(streak * 0.72 + grain * 0.28);
        const idx = y * size + x;
        heights[idx] = h;

        const p = idx * 4;
        // Subtle heat-blued gunmetal/bronze bands
        albImg.data[p] = clamp255(78 + streak * 32 + heatBand * 16);
        albImg.data[p + 1] = clamp255(82 + streak * 30 + (1 - heatBand) * 6);
        albImg.data[p + 2] = clamp255(94 + streak * 34 + heatBand * 24);
        albImg.data[p + 3] = 255;

        const rough = clamp01(0.28 + (1 - streak) * 0.3 + grain * 0.12);
        const rv = clamp255(rough * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    return {
      map: canvasToTex(albC, true),
      normalMap: canvasToTex(heightToNormalCanvas(heights, size, 2.8), false),
      roughnessMap: canvasToTex(rghC, false),
    };
  }

  /* 6. Deep Furrowed Conifer Bark PBR */
  function buildBarkTextures() {
    const size = 128;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const furrow = tileFbm(u * 2.5, v * 0.4, 8, 3, 1409);
        const knot = tileFbm(u, v, 12, 2, 1423);
        const h = clamp01(furrow * 0.72 + knot * 0.28);
        heights[y * size + x] = h;
        const p = (y * size + x) * 4;
        albImg.data[p] = clamp255(132 + h * 92);
        albImg.data[p + 1] = clamp255(118 + h * 78);
        albImg.data[p + 2] = clamp255(104 + h * 64);
        albImg.data[p + 3] = 255;
        const rv = clamp255((0.82 + (1 - h) * 0.16) * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    return {
      map: canvasToTex(albC, true),
      normalMap: canvasToTex(heightToNormalCanvas(heights, size, 4.2), false),
      roughnessMap: canvasToTex(rghC, false),
    };
  }

  /* 7. Clustered Pine Needle Foliage PBR (neutral brightness so InstancedMesh tints multiply cleanly) */
  function buildFoliageTextures() {
    const size = 128;
    const heights = new Float32Array(size * size);
    const albC = makeCanvas(size);
    const rghC = makeCanvas(size);
    const albImg = albC.getContext('2d').createImageData(size, size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const tuft = tileFbm(u, v, 8, 3, 1511);
        const needle = tileNoise(u, v, 32, 1543);
        const h = clamp01(tuft * 0.55 + needle * 0.45);
        heights[y * size + x] = h;
        const p = (y * size + x) * 4;
        const lum = clamp255(155 + h * 98);
        albImg.data[p] = lum;
        albImg.data[p + 1] = clamp255(lum * 1.02);
        albImg.data[p + 2] = clamp255(lum * 0.96);
        albImg.data[p + 3] = 255;
        const rv = clamp255((0.66 + (1 - h) * 0.28) * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    albC.getContext('2d').putImageData(albImg, 0, 0);
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    return {
      map: canvasToTex(albC, true),
      normalMap: canvasToTex(heightToNormalCanvas(heights, size, 3.8), false),
      roughnessMap: canvasToTex(rghC, false),
    };
  }

  /* 8. Seamless Rippled Canyon River / Ocean Water PBR */
  function buildWaterTextures() {
    const size = 256;
    const heights = new Float32Array(size * size);
    const rghC = makeCanvas(size);
    const rghImg = rghC.getContext('2d').createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const w1 = tileFbm(u, v * 2.0, 6, 3, 1709);
        const w2 = tileFbm(u * 2.0 + 0.3, v, 8, 3, 1747);
        const h = clamp01(w1 * 0.55 + w2 * 0.45);
        heights[y * size + x] = h;
        const p = (y * size + x) * 4;
        // Foam crests slightly rougher than glossy water troughs
        const rv = clamp255((0.08 + (h > 0.72 ? (h - 0.72) * 1.6 : 0.04)) * 255);
        rghImg.data[p] = rv;
        rghImg.data[p + 1] = rv;
        rghImg.data[p + 2] = rv;
        rghImg.data[p + 3] = 255;
      }
    }
    rghC.getContext('2d').putImageData(rghImg, 0, 0);
    const nTex = canvasToTex(heightToNormalCanvas(heights, size, 3.4), false);
    const rTex = canvasToTex(rghC, false);
    nTex.repeat.set(8, 16);
    rTex.repeat.set(8, 16);
    return { normalMap: nTex, roughnessMap: rTex };
  }

  /* 9. Build Triplanar Terrain MeshStandardMaterial via onBeforeCompile
   * NOTE: CHUNK_LEN = 120 is an exact multiple of 24.0 (5 exact repeats), so sampling
   * object-space position keeps textures locked rigidly to cliffs with ZERO seams & ZERO stretch! */
  function createTriplanarTerrainMaterial(rock, grass, snow) {
    const uniforms = {
      uRockAlb: { value: rock.albedo },
      uRockRgh: { value: rock.roughness },
      uRockNrm: { value: rock.normal },
      uGrassAlb: { value: grass.albedo },
      uGrassRgh: { value: grass.roughness },
      uGrassNrm: { value: grass.normal },
      uSnowAlb: { value: snow.albedo },
      uSnowRgh: { value: snow.roughness },
      uSnowNrm: { value: snow.normal },
      uNightMix: { value: 0.0 },
      uTileScale: { value: 1.0 / 24.0 },
    };

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.04,
    });

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `
          #include <common>
          varying vec3 vTriPos;
          varying vec3 vTriNormal;
          `
        )
        .replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vTriPos = position;
          vTriNormal = normalize(normal);
          `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `
          #include <common>
          uniform sampler2D uRockAlb;
          uniform sampler2D uRockRgh;
          uniform sampler2D uRockNrm;
          uniform sampler2D uGrassAlb;
          uniform sampler2D uGrassRgh;
          uniform sampler2D uGrassNrm;
          uniform sampler2D uSnowAlb;
          uniform sampler2D uSnowRgh;
          uniform sampler2D uSnowNrm;
          uniform float uNightMix;
          uniform float uTileScale;
          varying vec3 vTriPos;
          varying vec3 vTriNormal;

          vec3 triSample(sampler2D tex, vec3 p, vec3 w) {
            vec3 acc = vec3(0.0);
            if (w.x > 0.025) acc += texture2D(tex, p.zy).rgb * w.x;
            if (w.y > 0.025) acc += texture2D(tex, p.xz).rgb * w.y;
            if (w.z > 0.025) acc += texture2D(tex, p.xy).rgb * w.z;
            return acc;
          }
          `
        )
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          vec3 tN = normalize(vTriNormal);
          vec3 tBlend = pow(max(abs(tN), vec3(0.0001)), vec3(4.5));
          tBlend /= (tBlend.x + tBlend.y + tBlend.z + 0.0001);

          vec3 pRock = vTriPos * uTileScale;
          vec3 pRockMacro = vTriPos * (1.0 / 60.0) + vec3(0.37, 0.19, 0.0);
          vec3 pGrass = vTriPos * (uTileScale * 1.5);
          vec3 pSnow = vTriPos * (uTileScale * 1.25);

          float h = vTriPos.y;
          float slopeY = clamp(tN.y, 0.0, 1.0);

          vec3 rockCol = triSample(uRockAlb, pRock, tBlend);
          vec3 rockMacro = triSample(uRockAlb, pRockMacro, tBlend);
          // Blend macro octave (exact 2 repeats per 120m chunk = zero seam, zero wallpaper tiling!)
          float macroVar = clamp(0.32 + 0.42 * rockMacro.r, 0.0, 1.0);
          rockCol = mix(rockCol * (0.72 + 0.48 * macroVar), rockMacro * 1.08, 0.34);

          // Compute blend masks BEFORE sampling optional grass/snow layers
          float rockMask = smoothstep(0.84, 0.56, slopeY);
          float highRock = smoothstep(19.0, 28.5, h);
          float grassMask = (1.0 - rockMask) * (1.0 - highRock) * smoothstep(0.7, 3.2, h);
          float snowHold = smoothstep(0.46, 0.78, slopeY);
          float snowMask = smoothstep(24.5, 35.5, h + (macroVar - 0.5) * 4.5) * snowHold;

          float rockR = triSample(uRockRgh, pRock, tBlend).r;
          vec3 grassCol = vec3(0.0);
          float grassR = rockR;
          if (grassMask > 0.01) {
            grassCol = triSample(uGrassAlb, pGrass, tBlend) * mix(0.76, 1.18, macroVar);
            grassR = triSample(uGrassRgh, pGrass, tBlend).r;
          }
          vec3 snowCol = vec3(0.0);
          float snowR = rockR;
          if (snowMask > 0.01) {
            snowCol = triSample(uSnowAlb, pSnow, tBlend);
            snowR = triSample(uSnowRgh, pSnow, tBlend).r;
          }

          // Wet glossy dark slate/shingle shoreline where river laps rock (replaces flat beige clay)
          float shoreMask = 1.0 - smoothstep(-0.9, 2.4, h);
          float wetBand = 1.0 - smoothstep(-1.4, 0.25, h);
          vec3 shoreDay = rockCol * vec3(0.46, 0.43, 0.39) + vec3(0.08, 0.06, 0.04) * (1.0 - wetBand);
          vec3 shoreNight = rockCol * vec3(0.16, 0.26, 0.38);
          vec3 shoreCol = mix(shoreDay, shoreNight, uNightMix) * mix(1.0, 0.52, wetBand);

          // Night polar/basalt theme grading (slightly deeper albedo so sunlit ridges pop)
          vec3 themedRock = mix(rockCol * vec3(1.04, 0.94, 0.88), rockCol * vec3(0.32, 0.46, 0.68), uNightMix);
          vec3 themedGrass = mix(grassCol * vec3(0.92, 0.96, 0.84), grassCol * vec3(0.20, 0.46, 0.62), uNightMix);
          vec3 themedSnow = mix(snowCol * vec3(0.88, 0.93, 1.0), snowCol * vec3(0.48, 0.76, 0.98), uNightMix);

          vec3 triAlb = themedRock;
          float triRgh = rockR;

          triAlb = mix(triAlb, themedGrass, grassMask);
          triRgh = mix(triRgh, grassR, grassMask);

          triAlb = mix(triAlb, shoreCol, shoreMask * (1.0 - rockMask * 0.22));
          triRgh = mix(triRgh, mix(0.16, 0.72, smoothstep(-1.4, 1.9, h)), shoreMask);

          triAlb = mix(triAlb, themedSnow, snowMask);
          triRgh = mix(triRgh, snowR, snowMask);

          // Sculpted sedimentary strata + crevice ambient occlusion in lower valleys & cliff bases
          float strataAO = 0.78 + 0.22 * sin(h * 0.62 + macroVar * 3.14);
          float valleyAO = mix(0.68, 1.0, smoothstep(-1.5, 14.0, h));
          float slopeAO = mix(0.82, 1.0, slopeY);
          diffuseColor.rgb = triAlb * strataAO * valleyAO * slopeAO;
          `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          float roughnessFactor = roughness * clamp(triRgh, 0.16, 0.98);
          `
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          // Perturb normal via triplanar derivative micro-detail (branch-skip unused biome maps)
          vec3 nMix = triSample(uRockNrm, pRock, tBlend) * 2.0 - 1.0;
          if (grassMask > 0.01) {
            vec3 nGrass = triSample(uGrassNrm, pGrass, tBlend) * 2.0 - 1.0;
            nMix = mix(nMix, nGrass, grassMask);
          }
          if (snowMask > 0.01) {
            vec3 nSnow = triSample(uSnowNrm, pSnow, tBlend) * 2.0 - 1.0;
            nMix = mix(nMix, nSnow, snowMask);
          }
          normal = normalize(normal + nMix * (0.48 + rockMask * 0.28));
          `
        );
    };

    mat.userData.uniforms = uniforms;
    mat.userData.customKey = 'triplanar_terrain';
    if (window.JetAtmosphere) {
      window.JetAtmosphere.getAtmosphere().patchMaterial(mat);
    }
    return mat;
  }

  let cached = null;
  function initLibrary() {
    if (cached) return cached;
    const rock = buildRockTextures();
    const grass = buildGrassTextures();
    const snow = buildSnowTextures();
    const metal = buildBrushedMetalMaps();
    const bark = buildBarkTextures();
    const foliage = buildFoliageTextures();
    const water = buildWaterTextures();
    const terrainMat = createTriplanarTerrainMaterial(rock, grass, snow);

    cached = {
      rock,
      grass,
      snow,
      metal,
      bark,
      foliage,
      water,
      terrainMat,
      hullCache: {},
    };
    return cached;
  }

  function getHullMaps(key, baseHex, trimHex, isEnemy) {
    const lib = initLibrary();
    const cacheKey = `${key}_${baseHex}_${trimHex}`;
    if (!lib.hullCache[cacheKey]) {
      lib.hullCache[cacheKey] = buildAircraftHullMaps(baseHex, trimHex, isEnemy);
    }
    return lib.hullCache[cacheKey];
  }

  function setTerrainNightMix(isNight) {
    const lib = initLibrary();
    if (lib.terrainMat && lib.terrainMat.userData.uniforms) {
      lib.terrainMat.userData.uniforms.uNightMix.value = isNight ? 1.0 : 0.0;
    }
  }

  window.JetMaterials = {
    initLibrary,
    getHullMaps,
    setTerrainNightMix,
  };
})();
