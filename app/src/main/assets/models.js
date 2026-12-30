/* Procedural Three.js geometry builders with smooth lofted silhouettes, lathed nozzles, and instanced tree assets */
(function () {
  const JET_PALETTES = {
    falcon: {
      hull: 0x3f546c,
      upper: 0x566e89,
      trim: 0x00e5ff,
      dark: 0x16212e,
      canopy: 0x22d3ee,
      flameInner: 0xfff8df,
      flameOuter: 0x00d9ff,
      wingSpan: 1.0,
    },
    thunder: {
      hull: 0x4b4e58,
      upper: 0x626673,
      trim: 0xffb300,
      dark: 0x1d2028,
      canopy: 0xffca28,
      flameInner: 0xfff4cc,
      flameOuter: 0xff6d00,
      wingSpan: 1.12,
    },
    phantom: {
      hull: 0x212733,
      upper: 0x313a4c,
      trim: 0xff3b5c,
      dark: 0x0f131b,
      canopy: 0xff5a76,
      flameInner: 0xffeef0,
      flameOuter: 0xff1744,
      wingSpan: 0.96,
    },
  };

  /* Smooth parametric loft from station array: { z, rx, ryTop, ryBot, yOff, chine } */
  function buildLoftedHull(stations, radialSegs) {
    const segs = radialSegs || 20;
    const rings = stations.length;
    const stride = segs + 1;
    const positions = new Float32Array(rings * stride * 3);
    const uvs = new Float32Array(rings * stride * 2);
    const indices = [];

    for (let r = 0; r < rings; r++) {
      const s = stations[r];
      const chine = s.chine || 0;
      const yOff = s.yOff || 0;
      const rx = Math.max(0.004, s.rx);
      const ryTop = Math.max(0.004, s.ryTop);
      const ryBot = Math.max(0.004, s.ryBot);

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = u * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);

        // Chined stealth fuselage cross-section pinching sharp lateral chines
        const xScale = 1.0 + chine * Math.pow(Math.abs(ca), 3.0) * 0.28;
        const yPinch = 1.0 - chine * Math.pow(Math.abs(ca), 4.0) * 0.36;
        const ry = sa >= 0 ? ryTop : ryBot;

        const x = ca * rx * xScale;
        const y = yOff + sa * ry * yPinch;
        const idx = (r * stride + i) * 3;
        positions[idx] = x;
        positions[idx + 1] = y;
        positions[idx + 2] = s.z;

        const uvIdx = (r * stride + i) * 2;
        uvs[uvIdx] = u;
        uvs[uvIdx + 1] = r / (rings - 1);
      }
    }

    for (let r = 0; r < rings - 1; r++) {
      for (let i = 0; i < segs; i++) {
        const a = r * stride + i;
        const b = a + stride;
        const c = b + 1;
        const d = a + 1;
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function makeWingShape(points) {
    const s = new THREE.Shape();
    s.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      s.lineTo(points[i][0], points[i][1]);
    }
    s.closePath();
    return s;
  }

  function scaleUv(geo, sx, sy) {
    const uv = geo.attributes.uv;
    if (!uv) return geo;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    }
    uv.needsUpdate = true;
    return geo;
  }

  function makeAirfoilMesh(points, thickness, mat, bevel) {
    const bv = bevel !== undefined ? bevel : 0.04;
    const geo = new THREE.ExtrudeGeometry(makeWingShape(points), {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: bv,
      bevelSize: bv * 1.15,
      bevelSegments: 2,
      curveSegments: 8,
    });
    geo.rotateX(Math.PI / 2);
    scaleUv(geo, 0.28, 0.28);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  }

  /* Lathe-turned smooth air-to-air missile with ogive nose + 4 cruciform fins */
  function createAirMissileGroup(bodyMat, finMat, accentMat) {
    const g = new THREE.Group();
    const pts = [
      new THREE.Vector2(0.001, -0.78),
      new THREE.Vector2(0.055, -0.58),
      new THREE.Vector2(0.072, -0.35),
      new THREE.Vector2(0.072, 0.58),
      new THREE.Vector2(0.055, 0.72),
      new THREE.Vector2(0.001, 0.72),
    ];
    const bodyGeo = new THREE.LatheGeometry(pts, 10);
    bodyGeo.rotateX(Math.PI / 2);
    g.add(new THREE.Mesh(bodyGeo, bodyMat));

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 10), accentMat);
    band.rotation.x = Math.PI / 2;
    band.position.z = -0.18;
    g.add(band);

    const finGeo = new THREE.BufferGeometry();
    const fv = new Float32Array([
      0, 0, 0.34, 0, 0.22, 0.66, 0, 0, 0.68,
      0, 0, 0.34, 0, 0, 0.68, 0, 0.22, 0.66,
    ]);
    finGeo.setAttribute('position', new THREE.BufferAttribute(fv, 3));
    finGeo.computeVertexNormals();
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(finGeo, finMat);
      f.rotation.z = (i * Math.PI) / 2;
      g.add(f);
    }
    return g;
  }

  /* Lathe-turned metallic variable exhaust nozzle + dual-layer smooth plasma plume */
  function createAfterburnerNozzle(darkMat, trimMat, innerColor, outerColor) {
    const g = new THREE.Group();

    const nozzlePts = [
      new THREE.Vector2(0.28, -0.25),
      new THREE.Vector2(0.32, -0.08),
      new THREE.Vector2(0.285, 0.24),
      new THREE.Vector2(0.22, 0.34),
      new THREE.Vector2(0.18, 0.28),
      new THREE.Vector2(0.2, -0.18),
    ];
    const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 16);
    nozzleGeo.rotateX(Math.PI / 2);
    nozzleGeo.computeVertexNormals();
    g.add(new THREE.Mesh(nozzleGeo, darkMat));

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.028, 8, 18), trimMat);
    ring.position.z = 0.25;
    g.add(ring);

    const coreDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.195, 16),
      new THREE.MeshBasicMaterial({ color: innerColor, toneMapped: false })
    );
    coreDisc.position.z = 0.26;
    g.add(coreDisc);

    // Smooth teardrop plasma plumes via LatheGeometry (HDR linear boost > 1.0 triggers clean soft bloom!)
    const flameGroup = new THREE.Group();
    flameGroup.position.z = 0.28;

    const outerPts = [
      new THREE.Vector2(0.01, 2.55),
      new THREE.Vector2(0.09, 1.92),
      new THREE.Vector2(0.19, 1.18),
      new THREE.Vector2(0.23, 0.5),
      new THREE.Vector2(0.20, 0.0),
    ];
    const outerGeo = new THREE.LatheGeometry(outerPts, 14);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.computeVertexNormals();
    const oCol = new THREE.Color(outerColor).multiplyScalar(1.35);
    flameGroup.add(
      new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: oCol,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      )
    );

    const innerPts = [
      new THREE.Vector2(0.01, 1.62),
      new THREE.Vector2(0.07, 1.08),
      new THREE.Vector2(0.13, 0.48),
      new THREE.Vector2(0.135, 0.0),
    ];
    const innerGeo = new THREE.LatheGeometry(innerPts, 12);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.computeVertexNormals();
    const iCol = new THREE.Color(innerColor).multiplyScalar(1.85);
    flameGroup.add(
      new THREE.Mesh(
        innerGeo,
        new THREE.MeshBasicMaterial({
          color: iCol,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      )
    );

    g.add(flameGroup);
    return { group: g, flameGroup, coreDisc };
  }

  function createPlayerJet(jetClass) {
    const p = JET_PALETTES[jetClass] || JET_PALETTES.falcon;
    const root = new THREE.Group();
    const lib = window.JetMaterials.initLibrary();
    const hullMaps = window.JetMaterials.getHullMaps(jetClass + '_hull', p.hull, p.trim, false);
    const upperMaps = window.JetMaterials.getHullMaps(jetClass + '_upper', p.upper, p.trim, false);

    // Full PBR weathered painted fuselage (panel lines, rivets, scratches, grime, heat staining)
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hullMaps.map,
      normalMap: hullMaps.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: hullMaps.roughnessMap,
      roughness: 1.0,
      metalnessMap: hullMaps.metalnessMap,
      metalness: 1.0,
    });
    const upperMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: upperMaps.map,
      normalMap: upperMaps.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: upperMaps.roughnessMap,
      roughness: 1.0,
      metalnessMap: upperMaps.metalnessMap,
      metalness: 1.0,
    });
    // Heat-blued brushed titanium for intakes, rails, nozzles, and cockpit rim
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x6c7482,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: lib.metal.roughnessMap,
      roughness: 1.0,
      metalness: 0.88,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: p.trim,
      emissive: p.trim,
      emissiveIntensity: 0.95,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 0.55,
      metalness: 0.65,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: p.canopy,
      emissive: p.canopy,
      emissiveIntensity: 0.28,
      normalMap: lib.metal.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      metalness: 0.94,
      roughness: 0.09,
      transparent: true,
      opacity: 0.88,
    });
    if (window.JetAtmosphere) {
      const atmo = window.JetAtmosphere.getAtmosphere();
      atmo.patchMaterial(hullMat);
      atmo.patchMaterial(upperMat);
      atmo.patchMaterial(darkMat);
    }

    // 1. Smooth lofted stealth fuselage (-Z forward)
    const fuselageGeo = buildLoftedHull(
      [
        { z: -4.2, rx: 0.025, ryTop: 0.025, ryBot: 0.025, yOff: -0.02, chine: 0 },
        { z: -3.45, rx: 0.26, ryTop: 0.19, ryBot: 0.16, yOff: -0.01, chine: 0.25 },
        { z: -2.45, rx: 0.56, ryTop: 0.32, ryBot: 0.27, yOff: 0.01, chine: 0.65 },
        { z: -1.45, rx: 0.82, ryTop: 0.42, ryBot: 0.34, yOff: 0.02, chine: 0.85 },
        { z: -0.35, rx: 1.18, ryTop: 0.46, ryBot: 0.35, yOff: 0.0, chine: 0.9 },
        { z: 0.85, rx: 1.16, ryTop: 0.42, ryBot: 0.34, yOff: 0.0, chine: 0.85 },
        { z: 1.68, rx: 0.98, ryTop: 0.34, ryBot: 0.28, yOff: 0.0, chine: 0.6 },
        { z: 1.98, rx: 0.68, ryTop: 0.24, ryBot: 0.2, yOff: 0.0, chine: 0.2 },
      ],
      24
    );
    root.add(new THREE.Mesh(fuselageGeo, hullMat));

    // Smooth dorsal avionics spine fairing
    const spineGeo = buildLoftedHull(
      [
        { z: -0.95, rx: 0.28, ryTop: 0.28, ryBot: 0.05, yOff: 0.28, chine: 0.2 },
        { z: -0.1, rx: 0.36, ryTop: 0.24, ryBot: 0.05, yOff: 0.32, chine: 0.35 },
        { z: 1.05, rx: 0.28, ryTop: 0.16, ryBot: 0.05, yOff: 0.26, chine: 0.3 },
        { z: 1.85, rx: 0.14, ryTop: 0.08, ryBot: 0.04, yOff: 0.16, chine: 0.1 },
      ],
      14
    );
    root.add(new THREE.Mesh(spineGeo, upperMat));

    // 2. Sculpted bubble canopy + cockpit frame + pilot headrest
    const canopyGeo = buildLoftedHull(
      [
        { z: -2.28, rx: 0.04, ryTop: 0.04, ryBot: 0.02, yOff: 0.24, chine: 0 },
        { z: -1.78, rx: 0.28, ryTop: 0.33, ryBot: 0.04, yOff: 0.27, chine: 0 },
        { z: -1.12, rx: 0.34, ryTop: 0.42, ryBot: 0.04, yOff: 0.29, chine: 0 },
        { z: -0.45, rx: 0.29, ryTop: 0.26, ryBot: 0.04, yOff: 0.28, chine: 0 },
        { z: -0.15, rx: 0.08, ryTop: 0.08, ryBot: 0.02, yOff: 0.28, chine: 0 },
      ],
      18
    );
    root.add(new THREE.Mesh(canopyGeo, canopyMat));

    const cockpitRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.032, 8, 22),
      darkMat
    );
    cockpitRim.rotation.x = Math.PI / 2;
    cockpitRim.scale.set(1.06, 2.9, 1.0);
    cockpitRim.position.set(0, 0.29, -1.2);
    root.add(cockpitRim);

    const headrest = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), darkMat);
    headrest.scale.set(0.85, 1.25, 0.75);
    headrest.position.set(0, 0.42, -1.05);
    root.add(headrest);

    // 3. Sculpted side engine intake nacelles (lofted supersonic cowlings)
    [-1, 1].forEach((side) => {
      const intakeGeo = buildLoftedHull(
        [
          { z: -1.48, rx: 0.26, ryTop: 0.21, ryBot: 0.22, yOff: -0.02, chine: 0.45 },
          { z: -0.65, rx: 0.36, ryTop: 0.26, ryBot: 0.26, yOff: -0.02, chine: 0.55 },
          { z: 0.85, rx: 0.38, ryTop: 0.27, ryBot: 0.25, yOff: -0.01, chine: 0.45 },
          { z: 1.85, rx: 0.31, ryTop: 0.25, ryBot: 0.24, yOff: 0.0, chine: 0.1 },
        ],
        16
      );
      const intake = new THREE.Mesh(intakeGeo, darkMat);
      intake.position.set(side * 0.64, -0.02, 0);
      root.add(intake);

      // Glowing supersonic splitter lip trim
      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.025, 8, 12, Math.PI * 1.4),
        trimMat
      );
      lip.position.set(side * 0.64, 0.0, -1.48);
      lip.rotation.z = side > 0 ? -0.45 : Math.PI - 0.95;
      root.add(lip);
    });

    // 4. Swept beveled airfoil main wings (distinct silhouette per jet class!)
    const wingPts =
      jetClass === 'phantom'
        ? [
            [0.45, -1.55],
            [3.35 * p.wingSpan, 1.15],
            [3.05 * p.wingSpan, 1.72],
            [1.65 * p.wingSpan, 1.25],
            [0.5, 1.68],
          ]
        : jetClass === 'thunder'
        ? [
            [0.48, -1.05],
            [1.55 * p.wingSpan, -0.35],
            [3.65 * p.wingSpan, 0.55],
            [3.42 * p.wingSpan, 1.28],
            [0.5, 1.48],
          ]
        : [
            [0.45, -1.25],
            [3.48 * p.wingSpan, 0.88],
            [3.22 * p.wingSpan, 1.46],
            [0.5, 1.42],
          ];

    const rWing = makeAirfoilMesh(wingPts, 0.095, hullMat, 0.038);
    rWing.position.set(0, 0.04, 0.1);
    root.add(rWing);

    const lWing = makeAirfoilMesh(wingPts, 0.095, hullMat, 0.038);
    lWing.scale.x = -1;
    lWing.position.set(0, 0.04, 0.1);
    root.add(lWing);

    // Leading-edge wing stripes, wingtip rails, real finned missiles & nav lights
    [-1, 1].forEach((side) => {
      const tipX = side * 3.16 * p.wingSpan;
      const stripePts = [
        [0.85, -0.78],
        [2.98 * p.wingSpan, 0.72],
        [2.85 * p.wingSpan, 0.84],
        [0.85, -0.6],
      ];
      const stripe = makeAirfoilMesh(stripePts, 0.02, trimMat, 0.01);
      if (side < 0) stripe.scale.x = -1;
      stripe.position.set(0, 0.09, 0.1);
      root.add(stripe);

      // Wingtip missile rail
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 1.35, 10),
        darkMat
      );
      rail.rotation.x = Math.PI / 2;
      rail.position.set(tipX, 0.0, 1.05);
      root.add(rail);

      // Real finned air-to-air missile slung under rail
      const msl = createAirMissileGroup(upperMat, darkMat, trimMat);
      msl.position.set(side * 2.15 * p.wingSpan, -0.16, 0.52);
      root.add(msl);

      const navColor = side < 0 ? 0xff2b4a : 0x00ff99;
      const nav = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 8, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(navColor).multiplyScalar(1.6), toneMapped: false })
      );
      nav.position.set(side * 3.22 * p.wingSpan, 0.04, 1.12);
      root.add(nav);
      const navHalo = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({
          color: navColor,
          transparent: true,
          opacity: 0.34,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      navHalo.position.copy(nav.position);
      root.add(navHalo);
    });

    // Forward beveled canards for Falcon & Phantom
    if (jetClass !== 'thunder') {
      const cPts = [
        [0.32, -0.32],
        [1.38, 0.34],
        [1.22, 0.6],
        [0.32, 0.42],
      ];
      const rc = makeAirfoilMesh(cPts, 0.045, trimMat, 0.018);
      rc.position.set(0, 0.05, -1.78);
      root.add(rc);
      const lc = makeAirfoilMesh(cPts, 0.045, trimMat, 0.018);
      lc.scale.x = -1;
      lc.position.set(0, 0.05, -1.78);
      root.add(lc);
    }

    // Tapered beveled horizontal tailplanes
    const tPts = [
      [0.45, -0.38],
      [1.82, 0.46],
      [1.62, 0.92],
      [0.42, 0.68],
    ];
    const rt = makeAirfoilMesh(tPts, 0.058, darkMat, 0.02);
    rt.position.set(0, 0.03, 1.38);
    root.add(rt);
    const lt = makeAirfoilMesh(tPts, 0.058, darkMat, 0.02);
    lt.scale.x = -1;
    lt.position.set(0, 0.03, 1.38);
    root.add(lt);

    // Twin canted smooth beveled vertical stabilizers
    const finShape = makeWingShape([
      [0, 0],
      [1.18, 0],
      [1.68, 1.24],
      [1.02, 1.24],
    ]);
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    finGeo.rotateY(-Math.PI / 2);
    finGeo.computeVertexNormals();
    [-0.58, 0.58].forEach((x, idx) => {
      const fin = new THREE.Mesh(finGeo, upperMat);
      fin.position.set(x, 0.16, 0.92);
      fin.rotation.z = idx === 0 ? 0.34 : -0.34;
      root.add(fin);
    });

    // Twin Lathe-turned afterburner nozzles & teardrop plasma plumes
    const flames = [];
    const glowDiscs = [];
    [-0.45, 0.45].forEach((x) => {
      const nz = createAfterburnerNozzle(darkMat, trimMat, p.flameInner, p.flameOuter);
      nz.group.position.set(x, 0.0, 2.02);
      root.add(nz.group);
      flames.push(nz.flameGroup);
      glowDiscs.push(nz.coreDisc);
    });

    // Protective shield hex bubble flash
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      wireframe: true,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shieldMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(3.4, 1), shieldMat);
    shieldMesh.scale.set(1.12, 0.45, 1.05);
    root.add(shieldMesh);

    root.traverse((child) => {
      if (child.isMesh && child.material !== shieldMat && !child.material.transparent) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    root.userData = {
      flames,
      glowDiscs,
      shieldMesh,
      shieldMat,
      wingTipX: 3.22 * p.wingSpan,
      trimColor: p.trim,
      flameOuter: p.flameOuter,
    };
    return root;
  }

  function createEnemyJet(type) {
    const root = new THREE.Group();
    const lib = window.JetMaterials.initLibrary();

    if (type === 'drone') {
      const dMaps = window.JetMaterials.getHullMaps('drone_hull', 0x2c3342, 0xff6d00, true);
      const armorMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: dMaps.map,
        normalMap: dMaps.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: dMaps.roughnessMap,
        roughness: 1.0,
        metalnessMap: dMaps.metalnessMap,
        metalness: 1.0,
      });
      const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b4f).multiplyScalar(1.7), toneMapped: false });
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0xff6d00,
        emissive: 0xff3d00,
        emissiveIntensity: 0.9,
      });
      if (window.JetAtmosphere) {
        const atmo = window.JetAtmosphere.getAtmosphere();
        atmo.patchMaterial(armorMat);
        atmo.patchMaterial(trimMat);
      }

      // Smooth Lathe saucer armor hull
      const hullPts = [
        new THREE.Vector2(0.01, 0.95),
        new THREE.Vector2(0.68, 0.78),
        new THREE.Vector2(1.52, 0.26),
        new THREE.Vector2(1.68, 0.0),
        new THREE.Vector2(1.48, -0.32),
        new THREE.Vector2(0.62, -0.78),
        new THREE.Vector2(0.01, -0.88),
      ];
      const hullGeo = new THREE.LatheGeometry(hullPts, 18);
      hullGeo.computeVertexNormals();
      root.add(new THREE.Mesh(hullGeo, armorMat));

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.58, 14, 12), eyeMat);
      eye.scale.set(1.0, 0.72, 0.85);
      eye.position.set(0, 0.05, 1.32);
      root.add(eye);

      // Orbiting tilted stabilizer gyro ring with 4 fins
      const ring = new THREE.Group();
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.14, 10, 24), trimMat));
      for (let i = 0; i < 4; i++) {
        const blade = makeAirfoilMesh(
          [
            [0, -0.15],
            [0.52, 0.05],
            [0.45, 0.25],
            [0, 0.15],
          ],
          0.08,
          armorMat,
          0.02
        );
        blade.position.x = 2.15;
        const holder = new THREE.Group();
        holder.rotation.y = (i * Math.PI) / 2;
        holder.add(blade);
        ring.add(holder);
      }
      ring.rotation.x = Math.PI / 2;
      root.add(ring);
      root.traverse((child) => {
        if (child.isMesh && child.material !== eyeMat) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      root.userData.ring = ring;
      return root;
    }

    if (type === 'boss') {
      const bHullMaps = window.JetMaterials.getHullMaps('boss_hull', 0x232938, 0xffb300, true);
      const bArmorMaps = window.JetMaterials.getHullMaps('boss_armor', 0x941b35, 0xffb300, true);
      const hullMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: bHullMaps.map,
        normalMap: bHullMaps.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: bHullMaps.roughnessMap,
        roughness: 1.0,
        metalnessMap: bHullMaps.metalnessMap,
        metalness: 1.0,
      });
      const armorMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: bArmorMaps.map,
        normalMap: bArmorMaps.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: bArmorMaps.roughnessMap,
        roughness: 1.0,
        metalnessMap: bArmorMaps.metalnessMap,
        metalness: 1.0,
      });
      if (window.JetAtmosphere) {
        const atmo = window.JetAtmosphere.getAtmosphere();
        atmo.patchMaterial(hullMat);
        atmo.patchMaterial(armorMat);
      }
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c });
      const amberMat = new THREE.MeshBasicMaterial({ color: 0xffb300 });

      // Massive sculpted flying-wing central lofted hull
      const coreGeo = buildLoftedHull(
        [
          { z: -4.2, rx: 1.6, ryTop: 0.55, ryBot: 0.48, chine: 0.5 },
          { z: -2.0, rx: 2.8, ryTop: 1.15, ryBot: 0.9, chine: 0.75 },
          { z: 0.5, rx: 3.3, ryTop: 1.35, ryBot: 1.0, chine: 0.85 },
          { z: 2.8, rx: 2.5, ryTop: 0.95, ryBot: 0.75, chine: 0.7 },
          { z: 4.1, rx: 0.95, ryTop: 0.45, ryBot: 0.38, chine: 0.2 },
        ],
        24
      );
      root.add(new THREE.Mesh(coreGeo, hullMat));

      // Swept cathedral main armor wings
      const wingPts = [
        [1.8, -2.5],
        [7.4, 0.3],
        [6.8, 2.3],
        [4.2, 2.9],
        [1.8, 1.9],
      ];
      const rw = makeAirfoilMesh(wingPts, 0.52, armorMat, 0.14);
      rw.position.y = 0.08;
      root.add(rw);
      const lw = makeAirfoilMesh(wingPts, 0.52, armorMat, 0.14);
      lw.scale.x = -1;
      lw.position.y = 0.08;
      root.add(lw);

      // Sculpted dorsal command bridge
      const bridgeGeo = buildLoftedHull(
        [
          { z: -1.4, rx: 0.75, ryTop: 0.65, ryBot: 0.1, yOff: 1.15, chine: 0.3 },
          { z: 0.2, rx: 1.25, ryTop: 0.88, ryBot: 0.1, yOff: 1.18, chine: 0.6 },
          { z: 1.4, rx: 0.9, ryTop: 0.55, ryBot: 0.1, yOff: 1.15, chine: 0.4 },
        ],
        16
      );
      root.add(new THREE.Mesh(bridgeGeo, armorMat));
      const visor = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.09, 8, 14, Math.PI), amberMat);
      visor.rotation.x = Math.PI / 2;
      visor.position.set(0, 1.62, 0.68);
      root.add(visor);

      // Heavy wing cannon pods + Lathe ducted-fan engine turbines
      const turbines = [];
      [-5.1, 5.1].forEach((x) => {
        const podGeo = buildLoftedHull(
          [
            { z: -1.9, rx: 0.75, ryTop: 0.55, ryBot: 0.55, chine: 0.4 },
            { z: 0.2, rx: 1.1, ryTop: 0.72, ryBot: 0.68, chine: 0.55 },
            { z: 2.3, rx: 0.85, ryTop: 0.58, ryBot: 0.55, chine: 0.4 },
          ],
          14
        );
        const pod = new THREE.Mesh(podGeo, hullMat);
        pod.position.set(x, -0.05, 0.2);
        root.add(pod);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.3, 12), hullMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(x, -0.15, 3.25);
        root.add(barrel);
        const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), glowMat);
        muzzle.position.set(x, -0.15, 4.3);
        root.add(muzzle);
      });

      [-2.85, 2.85].forEach((x) => {
        const shroud = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.2, 10, 20), amberMat);
        shroud.rotation.x = Math.PI / 2;
        shroud.position.set(x, -0.68, 0.75);
        root.add(shroud);
        const rotor = new THREE.Group();
        rotor.position.set(x, -0.68, 0.75);
        for (let b = 0; b < 6; b++) {
          const blade = makeAirfoilMesh(
            [
              [0.08, -0.09],
              [0.98, -0.05],
              [0.94, 0.14],
              [0.08, 0.11],
            ],
            0.05,
            hullMat,
            0.015
          );
          blade.rotation.y = (b * Math.PI) / 3;
          blade.rotation.x = 0.22;
          rotor.add(blade);
        }
        root.add(rotor);
        turbines.push(rotor);
      });

      // Front core reactor sphere (HDR glow)
      const reactor = new THREE.Mesh(
        new THREE.SphereGeometry(0.88, 16, 12),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b4f).multiplyScalar(1.8), toneMapped: false })
      );
      reactor.scale.set(1.2, 0.85, 0.7);
      reactor.position.set(0, 0.08, 3.65);
      root.add(reactor);

      root.traverse((child) => {
        if (child.isMesh && child.material !== glowMat && child.material !== amberMat && child.material !== reactor.material) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      root.userData.turbines = turbines;
      return root;
    }

    // Scout or Ace enemy interceptor (faces +Z toward player!)
    const isAce = type === 'ace';
    const eMaps = window.JetMaterials.getHullMaps(
      isAce ? 'enemy_ace' : 'enemy_scout',
      isAce ? 0x35223e : 0x6c1f30,
      isAce ? 0xffb300 : 0xff3b5c,
      true
    );
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: eMaps.map,
      normalMap: eMaps.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: eMaps.roughnessMap,
      roughness: 1.0,
      metalnessMap: eMaps.metalnessMap,
      metalness: 1.0,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x6c7482,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 1.0,
      metalness: 0.85,
    });
    if (window.JetAtmosphere) {
      const atmo = window.JetAtmosphere.getAtmosphere();
      atmo.patchMaterial(bodyMat);
      atmo.patchMaterial(darkMat);
    }
    const accentMat = new THREE.MeshStandardMaterial({
      color: isAce ? 0xffb300 : 0xff3b5c,
      emissive: isAce ? 0xff6d00 : 0xff1744,
      emissiveIntensity: 0.65,
    });
    const scale = isAce ? 1.26 : 1.0;

    // Lofted aggressive forward-pointing hull (+Z nose)
    const fGeo = buildLoftedHull(
      [
        { z: -2.15, rx: 0.32, ryTop: 0.24, ryBot: 0.22, chine: 0.3 },
        { z: -1.1, rx: 0.62, ryTop: 0.36, ryBot: 0.3, chine: 0.7 },
        { z: 0.35, rx: 0.78, ryTop: 0.38, ryBot: 0.28, chine: 0.85 },
        { z: 1.85, rx: 0.42, ryTop: 0.24, ryBot: 0.19, chine: 0.55 },
        { z: 3.15, rx: 0.025, ryTop: 0.025, ryBot: 0.025, chine: 0 },
      ],
      18
    );
    root.add(new THREE.Mesh(fGeo, bodyMat));

    // Smooth canopy
    const canopyGeo = buildLoftedHull(
      [
        { z: -0.15, rx: 0.14, ryTop: 0.12, ryBot: 0.03, yOff: 0.24 },
        { z: 0.55, rx: 0.27, ryTop: 0.3, ryBot: 0.03, yOff: 0.26 },
        { z: 1.35, rx: 0.18, ryTop: 0.16, ryBot: 0.03, yOff: 0.23 },
        { z: 1.65, rx: 0.04, ryTop: 0.04, ryBot: 0.02, yOff: 0.2 },
      ],
      14
    );
    root.add(new THREE.Mesh(canopyGeo, accentMat));

    // Swept beveled wings (forward-swept for Ace!)
    const wingPts = isAce
      ? [
          [0.42, -1.2],
          [3.15, 0.35],
          [2.75, 1.05],
          [0.42, 0.75],
        ]
      : [
          [0.38, -1.1],
          [2.88, 0.75],
          [2.52, 1.38],
          [0.38, 0.82],
        ];
    const rw = makeAirfoilMesh(wingPts, 0.08, bodyMat, 0.028);
    rw.rotation.y = Math.PI;
    rw.position.z = -0.1;
    root.add(rw);
    const lw = makeAirfoilMesh(wingPts, 0.08, bodyMat, 0.028);
    lw.rotation.y = Math.PI;
    lw.scale.x = -1;
    lw.position.z = -0.1;
    root.add(lw);

    // Twin canted tail fins
    const finGeo = new THREE.ExtrudeGeometry(
      makeWingShape([
        [0, 0],
        [0.85, 0],
        [1.15, 0.95],
        [0.58, 0.95],
      ]),
      { depth: 0.06, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }
    );
    finGeo.rotateY(Math.PI / 2);
    finGeo.computeVertexNormals();
    const finXs = isAce ? [-0.62, 0.62] : [0];
    finXs.forEach((x, idx) => {
      const fin = new THREE.Mesh(finGeo, isAce ? darkMat : accentMat);
      fin.position.set(x, 0.18, -0.95);
      if (isAce) fin.rotation.z = idx === 0 ? 0.28 : -0.28;
      root.add(fin);
    });

    // Rear Lathe tapered HDR plasma exhaust plume (facing -Z away from player!)
    const eNz = createAfterburnerNozzle(
      darkMat,
      accentMat,
      0xfff0cc,
      isAce ? 0xffa000 : 0xff3b4f
    );
    eNz.group.position.set(0, 0, -2.18);
    eNz.group.rotation.y = Math.PI;
    eNz.group.scale.setScalar(isAce ? 1.1 : 0.92);
    root.add(eNz.group);

    root.traverse((child) => {
      if (child.isMesh && !child.material.transparent && child.material.toneMapped !== false) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    root.userData.flames = [eNz.flameGroup];
    root.scale.setScalar(scale);
    return root;
  }

  /* Real multi-tiered conifer tree geometries for InstancedMesh scattering */
  function createTreeGeometries() {
    // Tapered trunk with slight buttress flare at base
    const trunkPts = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.36, 0.0),
      new THREE.Vector2(0.24, 0.55),
      new THREE.Vector2(0.16, 2.2),
      new THREE.Vector2(0.08, 3.6),
    ];
    const trunkGeo = new THREE.LatheGeometry(trunkPts, 7);
    trunkGeo.computeVertexNormals();

    // Layered 3-tier sculpted evergreen crown merged into one clean indexed geometry
    const tiers = [
      { rBottom: 2.05, rTop: 0.35, y0: 1.55, y1: 4.15 },
      { rBottom: 1.62, rTop: 0.25, y0: 3.15, y1: 5.85 },
      { rBottom: 1.12, rTop: 0.03, y0: 4.75, y1: 7.45 },
    ];
    const segs = 7;
    const pos = [];
    const uvs = [];
    const idx = [];
    let offset = 0;

    tiers.forEach((t, ti) => {
      const ringCount = segs + 1;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = u * Math.PI * 2 + ti * 0.45;
        // Organic scalloped pine bough waviness
        const wave = 0.86 + 0.22 * Math.sin(i * 3.0 + ti * 1.9);
        pos.push(Math.cos(a) * t.rBottom * wave, t.y0 + (i % 2) * 0.12, Math.sin(a) * t.rBottom * wave);
        uvs.push(u * 2.0, 0.0);
      }
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = u * Math.PI * 2 + ti * 0.45;
        pos.push(Math.cos(a) * t.rTop, t.y1, Math.sin(a) * t.rTop);
        uvs.push(u * 2.0, 1.0);
      }
      for (let i = 0; i < segs; i++) {
        const b0 = offset + i;
        const b1 = b0 + 1;
        const u0 = offset + ringCount + i;
        const u1 = u0 + 1;
        idx.push(b0, u0, b1);
        idx.push(u0, u1, b1);
      }
      offset += ringCount * 2;
    });

    const crownGeo = new THREE.BufferGeometry();
    crownGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    crownGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    crownGeo.setIndex(idx);
    crownGeo.computeVertexNormals();
    return { trunkGeo, crownGeo };
  }

  function createEnergyRing(theme) {
    const group = new THREE.Group();
    const lib = window.JetMaterials.initLibrary();
    const color = theme === 'night' ? 0x00e5ff : 0xffb74d;
    const accent = theme === 'night' ? 0xff3b4f : 0x00e5ff;

    const outer = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x3b4656,
      map: lib.metal.map,
      normalMap: lib.metal.normalMap,
      roughnessMap: lib.metal.roughnessMap,
      roughness: 1.0,
      metalness: 0.85,
    });
    if (window.JetAtmosphere) {
      window.JetAtmosphere.getAtmosphere().patchMaterial(frameMat);
    }
    outer.add(new THREE.Mesh(new THREE.TorusGeometry(6.85, 0.28, 10, 28), frameMat));

    // 6 structural titanium pylon brackets with subtle HDR emitter strips
    const bracketGeo = new THREE.CylinderGeometry(0.24, 0.36, 1.15, 6);
    const emitterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(1.65),
      toneMapped: false,
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const b = new THREE.Mesh(bracketGeo, frameMat);
      b.position.set(Math.cos(a) * 7.2, Math.sin(a) * 7.2, 0);
      b.rotation.z = a - Math.PI / 2;
      outer.add(b);

      const led = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), emitterMat);
      led.position.set(Math.cos(a) * 6.55, Math.sin(a) * 6.55, 0);
      outer.add(led);
    }
    group.add(outer);

    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(5.9, 0.09, 8, 24),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(accent).multiplyScalar(1.5),
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    group.add(inner);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(6.1, 24),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    group.add(disc);
    group.userData = { outer, inner };
    return group;
  }

  function createPickup(kind) {
    const group = new THREE.Group();
    const color = kind === 'repair' ? 0x00e676 : 0x00e5ff;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.8,
      metalness: 0.5,
      roughness: 0.2,
    });

    let core;
    if (kind === 'repair') {
      // Beveled 3D cross medallion
      const cross = new THREE.Shape();
      const w = 0.48;
      const l = 1.25;
      cross.moveTo(-w, l);
      cross.lineTo(w, l);
      cross.lineTo(w, w);
      cross.lineTo(l, w);
      cross.lineTo(l, -w);
      cross.lineTo(w, -w);
      cross.lineTo(w, -l);
      cross.lineTo(-w, -l);
      cross.lineTo(-w, -w);
      cross.lineTo(-l, -w);
      cross.lineTo(-l, w);
      cross.lineTo(-w, w);
      cross.closePath();
      const geo = new THREE.ExtrudeGeometry(cross, {
        depth: 0.45,
        bevelEnabled: true,
        bevelSize: 0.1,
        bevelThickness: 0.1,
        bevelSegments: 2,
      });
      geo.center();
      core = new THREE.Mesh(geo, mat);
    } else {
      core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 1), mat);
    }
    group.add(core);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(2.05, 0.1, 8, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78 })
    );
    group.add(halo);
    group.userData = { core, halo, kind };
    return group;
  }

  function createSkyDome(theme) {
    const isNight = theme === 'night';
    const uniforms = {
      topColor: { value: new THREE.Color(isNight ? 0x04091a : 0x0d468a) },
      midColor: { value: new THREE.Color(isNight ? 0x0d2144 : 0x3b8ed0) },
      horizonColor: { value: new THREE.Color(isNight ? 0x164a78 : 0xf4b678) },
      sunDir: { value: new THREE.Vector3(0.0, isNight ? 0.28 : 0.2, -1.0).normalize() },
      sunColor: { value: new THREE.Color(isNight ? 0x7be8ff : 0xfff0c0) },
      sunGlow: { value: new THREE.Color(isNight ? 0x00d9ff : 0xff8a3d) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform vec3 sunGlow;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.34, h));
          col = mix(col, topColor, smoothstep(0.32, 0.88, h));
          float s = max(dot(normalize(vWorldDir), sunDir), 0.0001);
          col += sunGlow * pow(s, 14.0) * 0.55;
          col += sunColor * pow(s, 160.0) * 1.15;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(520, 24, 16), mat);
    dome.userData.uniforms = uniforms;
    return dome;
  }

  function applySkyTheme(dome, theme) {
    if (!dome || !dome.userData.uniforms) return;
    const isNight = theme === 'night';
    const u = dome.userData.uniforms;
    u.topColor.value.setHex(isNight ? 0x04091a : 0x0d468a);
    u.midColor.value.setHex(isNight ? 0x0d2144 : 0x3b8ed0);
    u.horizonColor.value.setHex(isNight ? 0x164a78 : 0xf4b678);
    u.sunDir.value.set(0.0, isNight ? 0.28 : 0.2, -1.0).normalize();
    u.sunColor.value.setHex(isNight ? 0x7be8ff : 0xfff0c0);
    u.sunGlow.value.setHex(isNight ? 0x00d9ff : 0xff8a3d);
  }

  /* Procedural stratified river rock boulder geometry for instanced shore & cliff grounding */
  function createBoulderGeometry() {
    const geo = new THREE.IcosahedronGeometry(1.0, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const n =
        0.78 +
        0.22 * Math.sin(x * 3.1 + z * 2.4) +
        0.16 * Math.cos(y * 4.2 - x * 2.7) +
        0.10 * Math.sin((x + y + z) * 5.8);
      // Flatten base slightly so boulders plant firmly into riverbanks
      const flatY = y < 0 ? y * 0.52 : y * 0.88;
      p.setXYZ(i, x * n * 1.15, flatY * n, z * n * 1.05);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* Panoramic distant mountain range silhouette ring (1 low-cost draw call framing the horizon) */
  function createDistantMountainRange(atmosphere) {
    const segs = 96;
    const radius = 495;
    const pos = [];
    const idx = [];
    const noise = window.JetNoise;

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const cx = Math.cos(a) * radius;
      const cz = Math.sin(a) * radius;
      // Leave low atmospheric gap straight ahead along the river valley vista
      const valleyDip = Math.max(0.22, 1.0 - Math.exp(-Math.pow((cx) / 95.0, 2.0)) * (cz < 0 ? 0.72 : 0.0));
      const ridge = noise ? noise.ridged2D(cx * 0.0065 + 4.2, cz * 0.0065 - 1.8, 4) : 0.5;
      const peakH = (26.0 + ridge * 92.0) * valleyDip;

      pos.push(cx, -8.0, cz);
      pos.push(cx, peakH, cz);
    }
    for (let i = 0; i < segs; i++) {
      const b0 = i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      idx.push(b0, b1, t0);
      idx.push(t0, b1, t1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      uniforms: atmosphere.uniforms,
      side: THREE.DoubleSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        ${window.JetAtmosphere.GLSL_SCATTER_PARS}
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          vec3 skyCol = computeScatterSky(vec3(dir.x, max(dir.y, 0.0), dir.z), false);
          float h = clamp((vWorldPos.y + 8.0) / 100.0, 0.0, 1.0);
          // Silhouetted blue-violet ridge peaks melting warmly toward sun horizon
          vec3 rockTint = mix(uAtmoRayleigh * 0.22, uAtmoZenith * 0.42, 0.5);
          vec3 ridgeCol = mix(skyCol * 0.88, rockTint + skyCol * 0.48, smoothstep(0.08, 0.85, h));
          float mu = max(dot(dir, normalize(uAtmoSunDir)), 0.0001);
          ridgeCol += uAtmoMieColor * pow(mu, 6.0) * 0.22 * (1.0 - h * 0.5);
          gl_FragColor = vec4(ridgeCol, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -8;
    return mesh;
  }

  window.JetModels = {
    createPlayerJet,
    createEnemyJet,
    createAirMissileGroup,
    createTreeGeometries,
    createBoulderGeometry,
    createDistantMountainRange,
    createEnergyRing,
    createPickup,
    createSkyDome,
    applySkyTheme,
    JET_PALETTES,
  };
})();
