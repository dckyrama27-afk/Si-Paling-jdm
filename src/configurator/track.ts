import * as THREE from 'three';
import { addInkEdgesOnly, addInkOutline, createToonMaterial } from './toon';

export interface DriftTrackRig {
  group: THREE.Group;
  dispose: () => void;
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#4c525c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tile grid lines for crisp speed perception on the huge straightaway
  ctx.strokeStyle = 'rgba(28, 32, 38, 0.24)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(30, 34, 42, 0.14)';
  for (let i = 0; i < 120; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    ctx.fillRect(x, y, 6 + (i % 6), 4 + (i % 4));
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(160, 160);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(text: string, accent = '#6ee08e'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 80, 512, 16);
  ctx.font = '800 48px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 256, 42);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMarkerTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#151921';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#f5c842';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.font = '800 66px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(label, 128, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Massive FR Legends cel-shaded Test Drive Arena & Top-Speed Highway:
 * - Total asphalt map: 1,280 × 1,280 units (±640m)
 * - Main Drag / Top Speed Straightaway: 900m (z = +80 .. -820), width 26m, 100m distance markers (100M..800M)
 * - Huge open Drift Skidpads (radius 42m & 54m) & wide Street/Legal Circuit outer loop
 * - Distant concrete perimeter guardrails at ±600m — zero cramped walls!
 */
export function buildTestDriveTrack(): DriftTrackRig {
  const group = new THREE.Group();
  group.name = 'testDriveTrack';

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>();
  const ownedTex = new Set<THREE.Texture>();

  const trackMat = (m: THREE.Material) => { ownedMats.add(m); return m; };
  const trackGeo = (g: THREE.BufferGeometry) => { ownedGeos.add(g); return g; };
  const trackTex = (t: THREE.CanvasTexture) => { ownedTex.add(t); return t; };

  // 1. Massive 1,280 × 1,280 unit asphalt plane
  const asphaltTex = trackTex(createAsphaltTexture());
  const asphaltGeo = trackGeo(new THREE.PlaneGeometry(1280, 1280));
  asphaltGeo.rotateX(-Math.PI * 0.5);
  const floor = new THREE.Mesh(
    asphaltGeo,
    trackMat(createToonMaterial(0xffffff, { map: asphaltTex, twoBand: true }))
  );
  floor.receiveShadow = true;
  group.add(floor);

  // Outer grass apron extending to horizon
  const grassGeo = trackGeo(new THREE.PlaneGeometry(2400, 2400));
  grassGeo.rotateX(-Math.PI * 0.5);
  const grass = new THREE.Mesh(grassGeo, trackMat(createToonMaterial(0x70b86b, { twoBand: true })));
  grass.position.y = -0.06;
  group.add(grass);

  const whitePaint = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f6f8 }));
  const yellowPaint = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4c430 }));
  const redCurb = trackMat(new THREE.MeshBasicMaterial({ color: 0xe04242 }));
  const darkRoadMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3b4048 }));

  // 2. MAIN DRAG RACE / TOP SPEED STRAIGHTAWAY (z = +80 to z = -540? Let's run z = +300 to z = -560 = 860m inside ±600!)
  //    Center spawn at (0, 0, 0): straight extends 560m forward AND 300m behind — total 860m runway!
  const runwayZMin = -560;
  const runwayZMax = 300;
  const runwayLen = runwayZMax - runwayZMin; // 860 units!
  const runwayCenterZ = (runwayZMin + runwayZMax) * 0.5;
  const runwayWidth = 26;

  // Slightly darker tarmac strip for drag/top-speed clarity
  const stripGeo = trackGeo(new THREE.PlaneGeometry(runwayWidth, runwayLen));
  stripGeo.rotateX(-Math.PI * 0.5);
  const strip = new THREE.Mesh(stripGeo, darkRoadMat);
  strip.position.set(0, 0.012, runwayCenterZ);
  group.add(strip);

  // Outer white boundary lines (26m wide straightaway)
  const edgeLineGeo = trackGeo(new THREE.PlaneGeometry(0.45, runwayLen));
  edgeLineGeo.rotateX(-Math.PI * 0.5);
  for (const x of [-runwayWidth * 0.5, runwayWidth * 0.5]) {
    const line = new THREE.Mesh(edgeLineGeo, whitePaint);
    line.position.set(x, 0.02, runwayCenterZ);
    group.add(line);
  }

  // Dashed yellow center lane stripes (all along the 860m straight)
  const dashGeo = trackGeo(new THREE.PlaneGeometry(0.32, 5.5));
  dashGeo.rotateX(-Math.PI * 0.5);
  for (let z = runwayZMax - 12; z >= runwayZMin + 12; z -= 14) {
    const dash = new THREE.Mesh(dashGeo, yellowPaint);
    dash.position.set(0, 0.022, z);
    group.add(dash);
  }

  // Start line right ahead of spawn
  const sfGeo = trackGeo(new THREE.PlaneGeometry(runwayWidth, 0.8));
  sfGeo.rotateX(-Math.PI * 0.5);
  const sf = new THREE.Mesh(sfGeo, whitePaint);
  sf.position.set(0, 0.024, -4);
  group.add(sf);

  // Start / Finish Gantry Arch
  const postMat = trackMat(createToonMaterial(0x22262e, { twoBand: true }));
  const postGeo = trackGeo(new THREE.BoxGeometry(0.75, 7.2, 0.75));
  const beamGeo = trackGeo(new THREE.BoxGeometry(runwayWidth + 2.2, 1.8, 0.8));
  const startBannerTex = trackTex(createBannerTexture('SI PALING JDM  //  860M DRAG & DRIFT'));
  const startBannerMat = trackMat(new THREE.MeshBasicMaterial({ map: startBannerTex }));
  for (const ax of [-runwayWidth * 0.5 - 0.8, runwayWidth * 0.5 + 0.8]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(ax, 3.6, -12);
    post.castShadow = true;
    addInkEdgesOnly(post, 28);
    group.add(post);
  }
  const beam = new THREE.Mesh(beamGeo, startBannerMat);
  beam.position.set(0, 6.8, -12);
  addInkEdgesOnly(beam, 25);
  group.add(beam);

  // Distance Markers every 100M (100M, 200M, 300M, 400M, 500M forward + 100M/200M behind, plus braking strip!)
  const boardGeo = trackGeo(new THREE.BoxGeometry(4.8, 2.4, 0.32));
  const mPostGeo = trackGeo(new THREE.BoxGeometry(0.28, 3.4, 0.28));
  const tickLineGeo = trackGeo(new THREE.PlaneGeometry(runwayWidth, 0.5));
  tickLineGeo.rotateX(-Math.PI * 0.5);

  const markers: Array<{ z: number; label: string }> = [
    { z: -104, label: '100M' },
    { z: -204, label: '200M' },
    { z: -304, label: '300M' },
    { z: -404, label: '400M' },
    { z: -504, label: '500M' },
    { z: 96, label: '-100M' },
    { z: 196, label: '-200M' },
  ];

  markers.forEach((mk) => {
    const tick = new THREE.Mesh(tickLineGeo, yellowPaint);
    tick.position.set(0, 0.023, mk.z);
    group.add(tick);

    const bTex = trackTex(createMarkerTexture(mk.label));
    const bMat = trackMat(new THREE.MeshBasicMaterial({ map: bTex }));
    for (const side of [-1, 1] as const) {
      const mp = new THREE.Mesh(mPostGeo, postMat);
      mp.position.set(side * (runwayWidth * 0.5 + 3.2), 1.7, mk.z);
      group.add(mp);
      const board = new THREE.Mesh(boardGeo, bMat);
      board.position.set(side * (runwayWidth * 0.5 + 3.2), 3.6, mk.z);
      addInkEdgesOnly(board, 25);
      group.add(board);
    }
  });

  // 3. HUGE OPEN DRIFT SKIDPADS (left & right of the main straightaway)
  const skidpads = [
    { x: 110, z: -90, rOuter: 58, rInner: 24 },
    { x: -115, z: -110, rOuter: 50, rInner: 20 },
    { x: 130, z: -310, rOuter: 48, rInner: 18 },
    { x: -135, z: -320, rOuter: 54, rInner: 22 },
  ];
  skidpads.forEach((sp) => {
    const outerRing = trackGeo(new THREE.RingGeometry(sp.rOuter - 0.65, sp.rOuter + 0.65, 64));
    outerRing.rotateX(-Math.PI * 0.5);
    const orMesh = new THREE.Mesh(outerRing, whitePaint);
    orMesh.position.set(sp.x, 0.018, sp.z);
    group.add(orMesh);

    const innerRing = trackGeo(new THREE.RingGeometry(sp.rInner - 0.5, sp.rInner + 0.5, 48));
    innerRing.rotateX(-Math.PI * 0.5);
    const irMesh = new THREE.Mesh(innerRing, yellowPaint);
    irMesh.position.set(sp.x, 0.018, sp.z);
    group.add(irMesh);

    const apexGeo = trackGeo(new THREE.CylinderGeometry(3.2, 3.6, 0.28, 16));
    const apex = new THREE.Mesh(apexGeo, redCurb);
    apex.position.set(sp.x, 0.14, sp.z);
    addInkOutline(apex, 0.02, 32);
    group.add(apex);
  });

  // 4. WIDE STREET / LEGAL CIRCUIT OUTER LOOP (24m wide sweeping circuit!)
  const circuitRadiusX = 280;
  const circuitRadiusZ = 340;
  const circuitCenterZ = -120;
  const circuitInner = trackGeo(new THREE.RingGeometry(circuitRadiusX - 13, circuitRadiusX + 13, 84));
  circuitInner.rotateX(-Math.PI * 0.5);
  circuitInner.scale(1, 1, circuitRadiusZ / circuitRadiusX);
  const circuitMesh = new THREE.Mesh(circuitInner, darkRoadMat);
  circuitMesh.position.set(0, 0.01, circuitCenterZ);
  group.add(circuitMesh);

  // Red/white painted apex curbs along outer circuit curve
  const curbGeo = trackGeo(new THREE.BoxGeometry(8, 0.14, 1.8));
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const cx = Math.cos(a) * (circuitRadiusX + 14);
    const cz = circuitCenterZ + Math.sin(a) * (circuitRadiusZ + 14);
    const curb = new THREE.Mesh(curbGeo, i % 2 === 0 ? redCurb : whitePaint);
    curb.position.set(cx, 0.07, cz);
    curb.rotation.y = -a + Math.PI * 0.5;
    group.add(curb);
  }

  // 5. Well-spaced orange drift cones (never blocking straightaway center!)
  const coneGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.72, 8));
  const coneBaseGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.07, 0.64));
  const coneMat = trackMat(createToonMaterial(0xff6b2b, { twoBand: true }));
  const stripeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const stripeGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.14, 8));

  const addCone = (x: number, z: number) => {
    const cg = new THREE.Group();
    const base = new THREE.Mesh(coneBaseGeo, coneMat);
    base.position.y = 0.035;
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 0.38;
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.y = 0.42;
    cg.add(base, cone, stripe);
    cg.position.set(x, 0, z);
    group.add(cg);
  };
  for (let z = -40; z >= -520; z -= 60) {
    addCone(-runwayWidth * 0.5 - 1.5, z);
    addCone(runwayWidth * 0.5 + 1.5, z);
  }

  // 6. Distant Concrete Perimeter Guardrails at ±600m (far out of the way!)
  const wallMat = trackMat(createToonMaterial(0xd5dbe3, { twoBand: true }));
  const wallStripeMat = trackMat(createToonMaterial(0xf5c842, { twoBand: true }));
  const wallHGeo = trackGeo(new THREE.BoxGeometry(1210, 2.2, 2.4));
  const wallVGeo = trackGeo(new THREE.BoxGeometry(2.4, 2.2, 1210));
  const wallTopHGeo = trackGeo(new THREE.BoxGeometry(1210, 0.45, 2.5));
  const wallTopVGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.45, 1210));

  for (const z of [-605, 605]) {
    const w = new THREE.Mesh(wallHGeo, wallMat);
    w.position.set(0, 1.1, z);
    const s = new THREE.Mesh(wallTopHGeo, wallStripeMat);
    s.position.set(0, 2.0, z);
    group.add(w, s);
  }
  for (const x of [-605, 605]) {
    const w = new THREE.Mesh(wallVGeo, wallMat);
    w.position.set(x, 1.1, 0);
    const s = new THREE.Mesh(wallTopVGeo, wallStripeMat);
    s.position.set(x, 2.0, 0);
    group.add(w, s);
  }

  // 7. Distant Stylized Pine & Sakura Trees around outer horizon
  const trunkMat = trackMat(createToonMaterial(0x6b4f3a, { twoBand: true }));
  const pineMat = trackMat(createToonMaterial(0x3e8c58, { twoBand: true }));
  const sakuraMat = trackMat(createToonMaterial(0xf2a7bd, { twoBand: true }));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.9, 1.3, 8, 6));
  const pineGeo = trackGeo(new THREE.ConeGeometry(7.2, 15, 7));
  const sakuraGeo = trackGeo(new THREE.DodecahedronGeometry(7.6, 0));

  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    const dist = 635 + (i % 3) * 35;
    const isSakura = i % 3 === 0;
    const tg = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 4;
    const crown = new THREE.Mesh(isSakura ? sakuraGeo : pineGeo, isSakura ? sakuraMat : pineMat);
    crown.position.y = isSakura ? 11.5 : 13.5;
    tg.add(trunk, crown);
    tg.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
    tg.scale.setScalar(0.85 + (i % 4) * 0.25);
    group.add(tg);
  }

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
  };

  return { group, dispose };
}
