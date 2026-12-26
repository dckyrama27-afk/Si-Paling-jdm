import * as THREE from 'three';
import { addInkEdgesOnly, addInkOutline, createToonMaterial } from './toon';
import type { RcArenaId } from './types';

export interface ArenaCollider {
  kind: 'circle' | 'box';
  x: number;
  z: number;
  r?: number;
  hx?: number;
  hz?: number;
  label?: string;
}

export interface ClippingZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface CheckpointGate {
  x: number;
  z: number;
  radius: number;
}

export interface RcArenaData {
  id: RcArenaId;
  spawn: { x: number; z: number; heading: number };
  driverPos: { x: number; z: number; rotY: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  standCamPos: THREE.Vector3;
  standCamLookAt: THREE.Vector3;
  standCamFov: number;
  bgColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  ambientIntensity: number;
  dirIntensity: number;
  dustColor: number;
  colliders: ArenaCollider[];
  clippingZones: ClippingZone[];
  checkpoints: CheckpointGate[];
  finishLine: { x: number; z: number; halfWidth: number };
}

export interface DriftTrackRig {
  group: THREE.Group;
  setArena: (id: RcArenaId) => RcArenaData;
  getArenaData: (id: RcArenaId) => RcArenaData;
  setClippingHighlight: (zoneIndex: number) => void;
  dispose: () => void;
}

/**
 * Exact 1 unit = 1 meter RC Drift Circuit (tuned for 3:10 Silvia S15 = 1.334m × 0.509m × 0.386m).
 * Lane width = 4.10m (half-width 2.05m), generous for 45°–65° sideways drifts!
 * Finish straight sits along x = +8.4, heading -Z across z = 0.
 */
const TRACK_CONTROL_POINTS = [
  new THREE.Vector3(8.4, 0, 4.4),
  new THREE.Vector3(8.4, 0, -2.8),
  new THREE.Vector3(6.6, 0, -7.8),
  new THREE.Vector3(1.2, 0, -9.0),
  new THREE.Vector3(-5.8, 0, -8.2),
  new THREE.Vector3(-9.0, 0, -3.4),
  new THREE.Vector3(-3.0, 0, 0.0),   // juicy inner switchback (manji transition!)
  new THREE.Vector3(-8.6, 0, 4.8),
  new THREE.Vector3(-5.0, 0, 8.8),
  new THREE.Vector3(3.0, 0, 9.0),
  new THREE.Vector3(7.6, 0, 7.6),
];

const TRACK_HALF_WIDTH = 2.05; // 4.10 m wide lane
const HAZARD_TAPE_WIDTH = 0.05; // exact 5 cm hazard tape
const FLOOR_W = 30; // 30 m wide room
const FLOOR_D = 26; // 26 m deep room

function createCeramicTileTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Warm cream living-room ceramic tiles (2×2 tiles per repeat = 1.20m × 1.20m → 0.60m × 0.60m per tile!)
  ctx.fillStyle = '#efe7d8';
  ctx.fillRect(0, 0, 512, 512);

  const tile = 256;
  const shades = ['#f2ebdd', '#ebe2d1', '#ece3d3', '#f4ede0'];
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 2; col++) {
      ctx.fillStyle = shades[r * 2 + col];
      ctx.fillRect(col * tile + 4, r * tile + 4, tile - 8, tile - 8);

      // Glossy diagonal cel highlight slash
      ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
      ctx.beginPath();
      ctx.moveTo(col * tile + 18, r * tile + 12);
      ctx.lineTo(col * tile + 66, r * tile + 12);
      ctx.lineTo(col * tile + 14, r * tile + 110);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Crisp grout grid lines
  ctx.strokeStyle = '#9c8f7d';
  ctx.lineWidth = 7;
  ctx.strokeRect(0, 0, 512, 512);
  ctx.beginPath();
  ctx.moveTo(256, 0); ctx.lineTo(256, 512);
  ctx.moveTo(0, 256); ctx.lineTo(512, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // Exact 0.60 m × 0.60 m per ceramic tile! (2 tiles per texture tile = 1.20 m)
  tex.repeat.set(FLOOR_W / 1.2, FLOOR_D / 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createCarpetTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#333a44';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle low-pile RC drift carpet weave grid
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < 512; y += 8) {
    ctx.fillRect(0, y, 512, 2);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let x = 0; x < 512; x += 8) {
    ctx.fillRect(x, 0, 2, 512);
  }
  // Subtle 1m carpet seam grid
  ctx.strokeStyle = 'rgba(20, 24, 30, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(FLOOR_W / 1.2, FLOOR_D / 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createTapeTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8f8f6';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#df3232';
  for (let x = -64; x < 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 32, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 24, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(140, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(title: string, subtitle: string, accent = '#6ee08e'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111419';
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 94, 512, 18);
  ctx.font = '800 44px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, 256, 40);
  ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, 256, 76);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCheckeredTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const sz = 16;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#111317' : '#f4f6f8';
      ctx.fillRect(x * sz, y * sz, sz, sz);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createCardboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c49664';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(130, 86, 42, 0.16)';
  for (let y = 0; y < 256; y += 8) ctx.fillRect(0, y, 256, 2);
  ctx.fillStyle = '#d9bf91';
  ctx.fillRect(0, 108, 256, 40);
  ctx.strokeStyle = '#3b2814';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 96, 52);
  ctx.fillStyle = '#3b2814';
  ctx.font = '800 22px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RC 3:10', 72, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCanLabelTexture(baseHex: string, label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 40, 256, 48);
  ctx.fillStyle = baseHex;
  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 65);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a flat ribbon BufferGeometry along a closed CatmullRomCurve3 on the XZ plane.
 * Winding (a, b, c, b, d, c) ensures normals face +Y.
 */
function buildTrackRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  offsetInner: number,
  offsetOuter: number,
  y: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t % 1, pt);
    curve.getTangentAt(t % 1, tan);
    right.crossVectors(tan, up).normalize();

    const ix = pt.x + right.x * offsetInner;
    const iz = pt.z + right.z * offsetInner;
    const ox = pt.x + right.x * offsetOuter;
    const oz = pt.z + right.z * offsetOuter;

    positions.push(ix, y, iz, ox, y, oz);
    uvs.push(t, 0, t, 1);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the 2 cel-shaded RC Drift Arenas strictly at real-world scale (`1 unit = 1 meter`):
 * - Human player: 1.70 m
 * - Silvia S15 RC (3:10): 1.334 m × 0.509 m × 0.386 m
 * - Ceramic tiles: 0.60 × 0.60 m | Hazard tape: 0.05 m | Cones: 0.15–0.20 m
 * - Soda cans: 0.12 m tall, Ø0.066 m | Bottles: 0.22–0.28 m tall, Ø0.070 m
 * - Cardboard boxes: 0.40–0.80 m | Table top: 0.75 m | Chair seat: 0.45 m
 */
export function buildTestDriveTrack(maxAnisotropy = 4): DriftTrackRig {
  const group = new THREE.Group();
  group.name = 'rcArenaRoot';

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>();
  const ownedTex = new Set<THREE.Texture>();

  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.add(m); return m; };
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.add(g); return g; };
  const trackTex = <T extends THREE.Texture>(t: T): T => { ownedTex.add(t); return t; };

  const curve = new THREE.CatmullRomCurve3(TRACK_CONTROL_POINTS, true, 'centripetal', 0.5);

  const clippingZones: ClippingZone[] = [
    { id: 0, x: 7.4, z: -8.6, radius: 1.95, color: '#6ee08e' },   // Turn 1 outer sweep
    { id: 1, x: -7.2, z: -8.8, radius: 1.95, color: '#f5c842' },  // Turn 2 outer hairpin
    { id: 2, x: -2.9, z: -0.2, radius: 1.85, color: '#6ee08e' },  // Inner switchback apex
    { id: 3, x: -9.2, z: 5.0, radius: 2.0, color: '#f5c842' },    // Turn 4 long drift sweep
  ];

  const checkpoints: CheckpointGate[] = [
    { x: 1.2, z: -9.0, radius: 3.8 },
    { x: -3.0, z: 0.0, radius: 3.8 },
    { x: 3.0, z: 9.0, radius: 3.8 },
  ];

  const sharedFinishLine = { x: 8.4, z: 0, halfWidth: TRACK_HALF_WIDTH + 0.2 };
  const sharedSpawn = { x: 8.4, z: 2.8, heading: 0 };
  const sharedBounds = { minX: -14.2, maxX: 14.2, minZ: -12.2, maxZ: 12.2 };

  // Full-body 1.70m player standing safely beside the start straight (outside lane edge 6.35m)
  const sharedDriverPos = { x: 5.0, z: 2.4, rotY: 1.48 };

  const indoorColliders: ArenaCollider[] = [];
  const carpetColliders: ArenaCollider[] = [];

  // Shared collision entry for the standing 1.70m player
  const driverCollider: ArenaCollider = {
    kind: 'circle',
    x: sharedDriverPos.x,
    z: sharedDriverPos.z,
    r: 0.34,
    label: 'driver',
  };
  indoorColliders.push(driverCollider);
  carpetColliders.push(driverCollider);

  // Reusable materials
  const whitePaint = trackMat(new THREE.MeshBasicMaterial({ color: 0xf4f6f8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const redCurbMat = trackMat(createToonMaterial(0xe03d3d, { twoBand: true }));
  const whiteCurbMat = trackMat(createToonMaterial(0xf5f6f8, { twoBand: true }));
  const coneOrangeMat = trackMat(createToonMaterial(0xff6b24, { twoBand: true }));
  const coneBaseMat = trackMat(createToonMaterial(0x1f242c, { twoBand: true }));
  const checkTex = trackTex(createCheckeredTexture(maxAnisotropy));
  const checkMat = trackMat(new THREE.MeshBasicMaterial({ map: checkTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));

  // Shared mini traffic cone builder (exact 0.15–0.20 m height)
  const coneBaseGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.018, 0.12));
  const coneBodyGeo = trackGeo(new THREE.ConeGeometry(0.048, 0.165, 10));
  const coneBandGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.036, 0.032, 10));

  const addMiniCone = (
    parent: THREE.Group,
    colliders: ArenaCollider[],
    x: number,
    z: number,
    heightScale = 1.0
  ) => {
    const cg = new THREE.Group();
    const base = new THREE.Mesh(coneBaseGeo, coneBaseMat);
    base.position.y = 0.009;
    const body = new THREE.Mesh(coneBodyGeo, coneOrangeMat);
    body.position.y = 0.018 + 0.0825 * heightScale;
    body.scale.set(1, heightScale, 1);
    body.castShadow = true;
    addInkOutline(body, 0.005, 36);
    const band = new THREE.Mesh(coneBandGeo, whiteCurbMat);
    band.position.y = 0.018 + 0.072 * heightScale;
    cg.add(base, body, band);
    cg.position.set(x, 0, z);
    parent.add(cg);
    colliders.push({ kind: 'circle', x, z, r: 0.08, label: 'cone' });
  };

  // Clip zone visual rings
  const clipMeshesByArena: Record<RcArenaId, THREE.Mesh[]> = {
    indoor: [],
    carpet: [],
  };

  const buildClippingZoneVisuals = (parent: THREE.Group, arenaId: RcArenaId, y: number) => {
    clippingZones.forEach((cz) => {
      const discGeo = trackGeo(new THREE.RingGeometry(cz.radius * 0.44, cz.radius, 28));
      discGeo.rotateX(-Math.PI * 0.5);
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(cz.color),
          transparent: true,
          opacity: 0.36,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      const mesh = new THREE.Mesh(discGeo, mat);
      mesh.position.set(cz.x, y, cz.z);
      parent.add(mesh);

      const borderGeo = trackGeo(new THREE.RingGeometry(cz.radius - 0.08, cz.radius + 0.02, 28));
      borderGeo.rotateX(-Math.PI * 0.5);
      const border = new THREE.Mesh(borderGeo, whitePaint);
      border.position.set(cz.x, y + 0.002, cz.z);
      parent.add(border);

      clipMeshesByArena[arenaId].push(mesh);
    });
  };

  // =========================================================================
  // ARENA 1: INDOOR (Lantai Keramik 0.60 × 0.60 m, 1 unit = 1 meter)
  // =========================================================================
  const indoorGroup = new THREE.Group();
  indoorGroup.name = 'rcArenaIndoor';

  const tileTex = trackTex(createCeramicTileTexture(maxAnisotropy));
  const floorGeo = trackGeo(new THREE.PlaneGeometry(FLOOR_W, FLOOR_D));
  floorGeo.rotateX(-Math.PI * 0.5);
  const indoorFloor = new THREE.Mesh(
    floorGeo,
    trackMat(createToonMaterial(0xffffff, { map: tileTex, twoBand: true }))
  );
  indoorFloor.receiveShadow = true;
  indoorGroup.add(indoorFloor);

  // Subtle living-room woven rug on center island (3.8 × 2.8 m)
  const rugGeo = trackGeo(new THREE.PlaneGeometry(3.8, 2.8));
  rugGeo.rotateX(-Math.PI * 0.5);
  const rug = new THREE.Mesh(
    rugGeo,
    trackMat(createToonMaterial(0x7ca2a6, { twoBand: true, polygonOffset: true }))
  );
  rug.position.set(1.6, 0.006, -1.6);
  rug.receiveShadow = true;
  indoorGroup.add(rug);

  // Red/white hazard tape ribbon borders (exact 0.05 m = 5 cm width!)
  const tapeTex = trackTex(createTapeTexture(maxAnisotropy));
  const tapeMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: tapeTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const tapeInnerGeo = trackGeo(
    buildTrackRibbonGeometry(curve, 160, -TRACK_HALF_WIDTH - HAZARD_TAPE_WIDTH, -TRACK_HALF_WIDTH, 0.008)
  );
  const tapeOuterGeo = trackGeo(
    buildTrackRibbonGeometry(curve, 160, TRACK_HALF_WIDTH, TRACK_HALF_WIDTH + HAZARD_TAPE_WIDTH, 0.008)
  );
  indoorGroup.add(new THREE.Mesh(tapeInnerGeo, tapeMat));
  indoorGroup.add(new THREE.Mesh(tapeOuterGeo, tapeMat));

  // Start / Finish checkered strip
  const startStripGeo = trackGeo(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2, 0.52));
  startStripGeo.rotateX(-Math.PI * 0.5);
  const indoorStart = new THREE.Mesh(startStripGeo, checkMat);
  indoorStart.position.set(sharedFinishLine.x, 0.01, sharedFinishLine.z);
  indoorGroup.add(indoorStart);

  buildClippingZoneVisuals(indoorGroup, 'indoor', 0.012);

  // Living room enclosing walls (realistic ceiling height 3.4 m!)
  const wallMat = trackMat(createToonMaterial(0xf2e4cf, { twoBand: true }));
  const baseboardMat = trackMat(createToonMaterial(0x7d5a3b, { twoBand: true }));
  const addRoomWall = (x: number, z: number, w: number, d: number) => {
    const wg = trackGeo(new THREE.BoxGeometry(w, 3.4, d));
    const wall = new THREE.Mesh(wg, wallMat);
    wall.position.set(x, 1.7, z);
    indoorGroup.add(wall);
    const bg = trackGeo(new THREE.BoxGeometry(w + 0.04, 0.14, d + 0.04));
    const base = new THREE.Mesh(bg, baseboardMat);
    base.position.set(x, 0.07, z);
    addInkEdgesOnly(base, 30);
    indoorGroup.add(base);
  };
  addRoomWall(0, -FLOOR_D * 0.5, FLOOR_W + 0.4, 0.25);
  addRoomWall(-FLOOR_W * 0.5, 0, 0.25, FLOOR_D + 0.4);
  addRoomWall(FLOOR_W * 0.5, 0, 0.25, FLOOR_D + 0.4);
  addRoomWall(0, FLOOR_D * 0.5, FLOOR_W + 0.4, 0.25);

  // Bright window frames on back wall (y = 0.95 .. 2.45 m)
  const windowFrameMat = trackMat(createToonMaterial(0x524033, { twoBand: true }));
  const windowGlassMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xb9e3ff }));
  for (const wx of [-6.2, 5.8]) {
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.5, 0.08)), windowFrameMat);
    frame.position.set(wx, 1.75, -FLOOR_D * 0.5 + 0.14);
    const glass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.9, 1.25)), windowGlassMat);
    glass.position.set(wx, 1.75, -FLOOR_D * 0.5 + 0.20);
    indoorGroup.add(frame, glass);
  }

  // Real-scale wooden DINING TABLE (surface height = 0.75 m!)
  const woodMat = trackMat(createToonMaterial(0x8c5d37, { twoBand: true }));
  const woodDarkMat = trackMat(createToonMaterial(0x633f22, { twoBand: true }));
  const buildTable = (tx: number, tz: number, tw: number, td: number, topY = 0.75) => {
    const tg = new THREE.Group();
    const topThick = 0.045;
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tw, topThick, td)), woodMat);
    top.position.y = topY - topThick * 0.5;
    top.castShadow = true;
    top.receiveShadow = true;
    addInkOutline(top, 0.012, 30);
    tg.add(top);

    const apron = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(tw - 0.16, 0.09, td - 0.16)),
      woodDarkMat
    );
    apron.position.y = topY - topThick - 0.045;
    tg.add(apron);

    const legH = topY - topThick;
    const legGeo = trackGeo(new THREE.BoxGeometry(0.07, legH, 0.07));
    for (const lx of [-tw * 0.5 + 0.1, tw * 0.5 - 0.1]) {
      for (const lz of [-td * 0.5 + 0.1, td * 0.5 - 0.1]) {
        const leg = new THREE.Mesh(legGeo, woodDarkMat);
        leg.position.set(lx, legH * 0.5, lz);
        leg.castShadow = true;
        addInkEdgesOnly(leg, 30);
        tg.add(leg);
        indoorColliders.push({
          kind: 'circle',
          x: tx + lx,
          z: tz + lz,
          r: 0.055,
          label: 'tableLeg',
        });
      }
    }
    tg.position.set(tx, 0, tz);
    indoorGroup.add(tg);
  };

  // Real-scale DINING CHAIR (seat height = 0.45 m!)
  const buildChair = (cx: number, cz: number, rotY: number) => {
    const cg = new THREE.Group();
    const seatY = 0.45;
    const seatThick = 0.04;
    const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, seatThick, 0.46)), woodMat);
    seat.position.y = seatY - seatThick * 0.5;
    seat.castShadow = true;
    addInkOutline(seat, 0.01, 30);
    cg.add(seat);

    const legH = seatY - seatThick;
    const legGeo = trackGeo(new THREE.BoxGeometry(0.045, legH, 0.045));
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (const lx of [-0.19, 0.19]) {
      for (const lz of [-0.19, 0.19]) {
        const leg = new THREE.Mesh(legGeo, woodDarkMat);
        leg.position.set(lx, legH * 0.5, lz);
        leg.castShadow = true;
        cg.add(leg);
        indoorColliders.push({
          kind: 'circle',
          x: cx + lx * cos + lz * sin,
          z: cz - lx * sin + lz * cos,
          r: 0.04,
          label: 'chairLeg',
        });
      }
    }

    const postGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.46, 0.042));
    for (const lx of [-0.19, 0.19]) {
      const post = new THREE.Mesh(postGeo, woodDarkMat);
      post.position.set(lx, seatY + 0.23, -0.19);
      cg.add(post);
    }
    for (const sy of [seatY + 0.18, seatY + 0.31, seatY + 0.43]) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.055, 0.03)), woodMat);
      slat.position.set(0, sy, -0.19);
      addInkEdgesOnly(slat, 30);
      cg.add(slat);
    }

    cg.position.set(cx, 0, cz);
    cg.rotation.y = rotY;
    indoorGroup.add(cg);
  };

  // Place real 0.75 m table & 0.45 m chairs right on center island & outer corner (dramatic true scale!)
  buildTable(1.6, -1.6, 1.50, 0.90, 0.75);
  buildChair(1.6, -2.32, 0.05);
  buildChair(0.65, -1.6, Math.PI * 0.52);
  buildTable(-12.2, -9.8, 1.80, 1.00, 0.75);
  buildChair(-12.2, -9.0, Math.PI);
  buildChair(12.2, 1.8, -Math.PI * 0.5);

  // Stacked cardboard boxes (exact 0.40 – 0.80 m!)
  const cardTex = trackTex(createCardboardTexture());
  const cardMat = trackMat(createToonMaterial(0xffffff, { map: cardTex, twoBand: true }));
  const addCardboardBox = (x: number, z: number, w: number, h: number, d: number, rotY = 0, stackTop = false) => {
    const bg = new THREE.Group();
    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), cardMat);
    box.position.y = h * 0.5;
    box.castShadow = true;
    box.receiveShadow = true;
    addInkOutline(box, 0.01, 28);
    bg.add(box);
    if (stackTop) {
      const tw = Math.max(0.40, w * 0.72);
      const th = Math.max(0.40, h * 0.72);
      const td = Math.max(0.40, d * 0.72);
      const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(tw, th, td)), cardMat);
      top.position.set(0.04, h + th * 0.5, -0.03);
      top.rotation.y = 0.22;
      top.castShadow = true;
      addInkOutline(top, 0.01, 28);
      bg.add(top);
    }
    bg.position.set(x, 0, z);
    bg.rotation.y = rotY;
    indoorGroup.add(bg);
    indoorColliders.push({ kind: 'box', x, z, hx: w * 0.5 + 0.02, hz: d * 0.5 + 0.02, label: 'cardboard' });
  };

  addCardboardBox(2.2, 3.8, 0.65, 0.48, 0.52, 0.14, true);
  addCardboardBox(0.8, 3.4, 0.54, 0.42, 0.46, -0.25, false);
  addCardboardBox(2.8, -4.6, 0.76, 0.54, 0.60, 0.08, true);
  addCardboardBox(-12.4, 4.2, 0.80, 0.62, 0.64, 0.3, true);
  addCardboardBox(11.8, -4.4, 0.70, 0.50, 0.58, -0.18, true);
  addCardboardBox(11.4, 9.2, 0.78, 0.56, 0.66, 0.24, false);
  addCardboardBox(-1.2, -11.6, 0.74, 0.52, 0.56, 0.1, true);

  // Real-scale SODA CANS (exact h = 0.12 m, Ø = 0.066 m -> r = 0.033 m!)
  const rimMetalMat = trackMat(createToonMaterial(0xd0d6de, { twoBand: true }));
  const bottleMat = trackMat(createToonMaterial(0x7cc8f8, { transparent: true, opacity: 0.82, twoBand: true }));
  const capMat = trackMat(createToonMaterial(0x1f6fd4, { twoBand: true }));
  const sodaTexRed = trackTex(createCanLabelTexture('#d93030', 'JDM COLA'));
  const sodaTexMint = trackTex(createCanLabelTexture('#219653', 'MATCHA'));
  const sodaTexBlue = trackTex(createCanLabelTexture('#2962d4', 'TURBO'));
  const sodaMats = [
    trackMat(createToonMaterial(0xffffff, { map: sodaTexRed, twoBand: true })),
    trackMat(createToonMaterial(0xffffff, { map: sodaTexMint, twoBand: true })),
    trackMat(createToonMaterial(0xffffff, { map: sodaTexBlue, twoBand: true })),
  ];

  const canBodyGeo = trackGeo(new THREE.CylinderGeometry(0.033, 0.033, 0.106, 12));
  const canTopGeo = trackGeo(new THREE.CylinderGeometry(0.029, 0.033, 0.008, 12));
  const canBotGeo = trackGeo(new THREE.CylinderGeometry(0.033, 0.028, 0.006, 12));
  const addSodaCan = (x: number, z: number, colorIdx: number) => {
    const cg = new THREE.Group();
    const body = new THREE.Mesh(canBodyGeo, sodaMats[colorIdx % 3]);
    body.position.y = 0.059;
    body.castShadow = true;
    addInkOutline(body, 0.004, 34);
    const topRim = new THREE.Mesh(canTopGeo, rimMetalMat);
    topRim.position.y = 0.116;
    const botRim = new THREE.Mesh(canBotGeo, rimMetalMat);
    botRim.position.y = 0.003;
    cg.add(body, topRim, botRim);
    cg.position.set(x, 0, z);
    indoorGroup.add(cg);
    indoorColliders.push({ kind: 'circle', x, z, r: 0.045, label: 'can' });
  };

  // Real-scale WATER BOTTLES (exact h = 0.22–0.28 m, Ø = 0.070 m -> r = 0.035 m!)
  const addWaterBottle = (x: number, z: number, totalHeight = 0.25) => {
    const bodyH = totalHeight * 0.72;
    const shoulderH = totalHeight * 0.20;
    const capH = totalHeight * 0.08;
    const bg = new THREE.Group();
    const lower = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035, 0.035, bodyH, 12)), bottleMat);
    lower.position.y = bodyH * 0.5;
    lower.castShadow = true;
    const shoulder = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.035, shoulderH, 12)), bottleMat);
    shoulder.position.y = bodyH + shoulderH * 0.5;
    const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.016, capH, 10)), capMat);
    cap.position.y = bodyH + shoulderH + capH * 0.5;
    addInkEdgesOnly(lower, 38);
    bg.add(lower, shoulder, cap);
    bg.position.set(x, 0, z);
    indoorGroup.add(bg);
    indoorColliders.push({ kind: 'circle', x, z, r: 0.05, label: 'bottle' });
  };

  // Place cans (0.12m) & bottles (0.22–0.28m) clearly near the track & inner island
  addSodaCan(5.9, 1.4, 0);
  addSodaCan(5.7, 0.6, 1);
  addSodaCan(6.0, -3.2, 2);
  addSodaCan(-5.2, -5.2, 1);
  addSodaCan(0.4, 6.2, 2);
  addSodaCan(-5.6, 5.6, 0);
  addWaterBottle(5.8, -0.4, 0.24);
  addWaterBottle(5.6, -4.6, 0.27);
  addWaterBottle(-0.2, -4.4, 0.22);
  addWaterBottle(3.8, 5.8, 0.28);

  // Mini traffic cones (0.16–0.19 m tall) lining apexes & start straight edge
  const conePositions: Array<[number, number, number]> = [
    [6.1, 4.0, 1.0], [6.1, 2.0, 1.0], [6.1, -1.8, 0.95], [5.4, -5.4, 1.05],
    [1.6, -6.6, 0.95], [-4.8, -5.8, 1.0], [-6.6, -2.6, 1.05], [-0.8, 0.0, 1.0],
    [-6.2, 4.6, 0.95], [-3.8, 6.6, 1.0], [3.2, 6.6, 1.05], [10.6, -2.8, 1.0],
    [10.6, 3.2, 1.0], [8.8, -8.4, 1.1],
  ];
  conePositions.forEach(([cx, cz, hs]) => addMiniCone(indoorGroup, indoorColliders, cx, cz, hs));

  group.add(indoorGroup);

  // =========================================================================
  // ARENA 2: CARPET (Sirkuit Karpet Drift RC Resmi, 1 unit = 1 meter)
  // =========================================================================
  const carpetGroup = new THREE.Group();
  carpetGroup.name = 'rcArenaCarpet';

  const carpetTex = trackTex(createCarpetTexture(maxAnisotropy));
  const carpetFloor = new THREE.Mesh(
    floorGeo,
    trackMat(createToonMaterial(0xffffff, { map: carpetTex, twoBand: true }))
  );
  carpetFloor.receiveShadow = true;
  carpetGroup.add(carpetFloor);

  // Darker asphalt-carpet driving ribbon
  const laneGeo = trackGeo(buildTrackRibbonGeometry(curve, 160, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.008));
  const laneMat = trackMat(createToonMaterial(0x232830, { twoBand: true, polygonOffset: true }));
  const laneMesh = new THREE.Mesh(laneGeo, laneMat);
  laneMesh.receiveShadow = true;
  carpetGroup.add(laneMesh);

  // Crisp white painted outer edge lines (0.05 m wide)
  const whiteInnerGeo = trackGeo(
    buildTrackRibbonGeometry(curve, 160, -TRACK_HALF_WIDTH - HAZARD_TAPE_WIDTH, -TRACK_HALF_WIDTH, 0.011)
  );
  const whiteOuterGeo = trackGeo(
    buildTrackRibbonGeometry(curve, 160, TRACK_HALF_WIDTH, TRACK_HALF_WIDTH + HAZARD_TAPE_WIDTH, 0.011)
  );
  carpetGroup.add(new THREE.Mesh(whiteInnerGeo, whitePaint));
  carpetGroup.add(new THREE.Mesh(whiteOuterGeo, whitePaint));

  // Alternating miniature red-white curbs along outer perimeter
  const curbGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.045, 0.16));
  const samplePt = new THREE.Vector3();
  const sampleTan = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const sampleRight = new THREE.Vector3();

  for (let i = 0; i < 84; i++) {
    const t = i / 84;
    curve.getPointAt(t, samplePt);
    curve.getTangentAt(t, sampleTan);
    sampleRight.crossVectors(sampleTan, up).normalize();
    const ang = Math.atan2(sampleTan.x, sampleTan.z);

    const cx = samplePt.x + sampleRight.x * (TRACK_HALF_WIDTH + 0.16);
    const cz = samplePt.z + sampleRight.z * (TRACK_HALF_WIDTH + 0.16);
    const curb = new THREE.Mesh(curbGeo, i % 2 === 0 ? redCurbMat : whiteCurbMat);
    curb.position.set(cx, 0.0225, cz);
    curb.rotation.y = ang + Math.PI * 0.5;
    addInkEdgesOnly(curb, 35);
    carpetGroup.add(curb);
  }

  // Start / Finish checkered strip + realistic RC Gantry Arch (1.45 m tall)
  const carpetStart = new THREE.Mesh(startStripGeo, checkMat);
  carpetStart.position.set(sharedFinishLine.x, 0.012, sharedFinishLine.z);
  carpetGroup.add(carpetStart);

  const postMat = trackMat(createToonMaterial(0x1f242d, { twoBand: true }));
  const gantryPostGeo = trackGeo(new THREE.BoxGeometry(0.14, 1.55, 0.14));
  const gantryBeamGeo = trackGeo(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 0.65, 0.34, 0.16));
  const gantryTex = trackTex(createBannerTexture('SI PALING JDM', 'RC 3:10 DRIFT ARENA // CARPET SPEC', '#6ee08e'));
  const gantryMat = trackMat(new THREE.MeshBasicMaterial({ map: gantryTex }));

  for (const dx of [-(TRACK_HALF_WIDTH + 0.25), TRACK_HALF_WIDTH + 0.25]) {
    const post = new THREE.Mesh(gantryPostGeo, postMat);
    post.position.set(sharedFinishLine.x + dx, 0.775, sharedFinishLine.z);
    post.castShadow = true;
    addInkEdgesOnly(post, 28);
    carpetGroup.add(post);
    carpetColliders.push({
      kind: 'circle',
      x: sharedFinishLine.x + dx,
      z: sharedFinishLine.z,
      r: 0.12,
      label: 'gantry',
    });
  }
  const beam = new THREE.Mesh(gantryBeamGeo, gantryMat);
  beam.position.set(sharedFinishLine.x, 1.48, sharedFinishLine.z);
  addInkEdgesOnly(beam, 25);
  carpetGroup.add(beam);

  buildClippingZoneVisuals(carpetGroup, 'carpet', 0.013);

  // Mini stacked tire barriers (r = 0.18 m, h = 0.12 m per tire)
  const tireBlackMat = trackMat(createToonMaterial(0x191c22, { twoBand: true }));
  const tireGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12));
  const tireCoords: Array<[number, number, number]> = [
    [4.4, -4.6, 3], [4.2, -1.8, 2], [4.2, 4.8, 3], [1.8, 5.4, 2],
    [-0.4, -5.8, 2], [-0.4, 5.4, 2], [-5.2, -4.8, 3], [-5.4, 5.0, 3],
    [11.4, -4.8, 3], [10.4, -10.2, 3], [3.6, -11.4, 2], [-4.2, -11.4, 3],
    [-10.2, -10.4, 3], [-12.0, -3.6, 3], [-12.0, 4.6, 3], [-9.4, 11.2, 3],
    [0.0, 11.6, 2], [8.6, 10.6, 3], [11.6, 6.4, 3],
  ];
  tireCoords.forEach(([tx, tz, count], idx) => {
    const stack = new THREE.Group();
    for (let k = 0; k < count; k++) {
      const m = k === count - 1 ? (idx % 2 === 0 ? redCurbMat : whiteCurbMat) : tireBlackMat;
      const t = new THREE.Mesh(tireGeo, m);
      t.position.y = 0.06 + k * 0.122;
      t.castShadow = true;
      addInkOutline(t, 0.006, 36);
      stack.add(t);
    }
    stack.position.set(tx, 0, tz);
    carpetGroup.add(stack);
    carpetColliders.push({ kind: 'circle', x: tx, z: tz, r: 0.21, label: 'tireStack' });
  });

  // Mini cones (0.16–0.19 m) around apexes
  conePositions.forEach(([cx, cz, hs]) => addMiniCone(carpetGroup, carpetColliders, cx, cz, hs));

  // RC venue walls (2.8 m tall with mint stripe at 0.85 m)
  const venueWallMat = trackMat(createToonMaterial(0x28313e, { twoBand: true }));
  const stripeAccentMat = trackMat(createToonMaterial(0x6ee08e, { twoBand: true }));
  const addVenueWall = (x: number, z: number, w: number, d: number) => {
    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 2.8, d)), venueWallMat);
    wall.position.set(x, 1.4, z);
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.04, 0.22, d + 0.04)), stripeAccentMat);
    stripe.position.set(x, 0.85, z);
    carpetGroup.add(wall, stripe);
  };
  addVenueWall(0, -FLOOR_D * 0.5, FLOOR_W + 0.4, 0.25);
  addVenueWall(-FLOOR_W * 0.5, 0, 0.25, FLOOR_D + 0.4);
  addVenueWall(FLOOR_W * 0.5, 0, 0.25, FLOOR_D + 0.4);
  addVenueWall(0, FLOOR_D * 0.5, FLOOR_W + 0.4, 0.25);

  // Real-scale Pit Table (0.75 m tall!) in center island with toolboxes & spare battery
  const pitTable = new THREE.Group();
  const ptTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.60, 0.05, 0.72)), whiteCurbMat);
  ptTop.position.y = 0.725;
  ptTop.castShadow = true;
  addInkOutline(ptTop, 0.01, 30);
  pitTable.add(ptTop);
  const ptLegGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.70, 0.05));
  for (const lx of [-0.70, 0.70]) {
    for (const lz of [-0.28, 0.28]) {
      const l = new THREE.Mesh(ptLegGeo, postMat);
      l.position.set(lx, 0.35, lz);
      pitTable.add(l);
    }
  }
  const boxA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.40, 0.22, 0.28)), redCurbMat);
  boxA.position.set(-0.42, 0.86, 0);
  addInkOutline(boxA, 0.008, 30);
  const boxB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.16, 0.24)), coneOrangeMat);
  boxB.position.set(0.36, 0.83, 0.04);
  const boxC = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.12, 0.20)), stripeAccentMat);
  boxC.position.set(0.02, 0.81, -0.06);
  pitTable.add(boxA, boxB, boxC);
  pitTable.position.set(1.6, 0, -1.6);
  carpetGroup.add(pitTable);
  carpetColliders.push({ kind: 'box', x: 1.6, z: -1.6, hx: 0.82, hz: 0.38, label: 'pitTable' });

  carpetGroup.visible = false;
  group.add(carpetGroup);

  const arenaConfigs: Record<RcArenaId, RcArenaData> = {
    indoor: {
      id: 'indoor',
      spawn: sharedSpawn,
      driverPos: sharedDriverPos,
      bounds: sharedBounds,
      standCamPos: new THREE.Vector3(1.8, 5.2, 12.2),
      standCamLookAt: new THREE.Vector3(3.6, 0.55, 0.4),
      standCamFov: 52,
      bgColor: 0xe8d9c4,
      fogColor: 0xe8d9c4,
      fogNear: 24,
      fogFar: 58,
      ambientIntensity: 0.78,
      dirIntensity: 0.92,
      dustColor: 0xeae5db,
      colliders: indoorColliders,
      clippingZones,
      checkpoints,
      finishLine: sharedFinishLine,
    },
    carpet: {
      id: 'carpet',
      spawn: sharedSpawn,
      driverPos: sharedDriverPos,
      bounds: sharedBounds,
      standCamPos: new THREE.Vector3(1.8, 5.0, 12.2),
      standCamLookAt: new THREE.Vector3(3.6, 0.55, 0.4),
      standCamFov: 52,
      bgColor: 0x202833,
      fogColor: 0x202833,
      fogNear: 24,
      fogFar: 56,
      ambientIntensity: 0.80,
      dirIntensity: 0.95,
      dustColor: 0xc8d2de,
      colliders: carpetColliders,
      clippingZones,
      checkpoints,
      finishLine: sharedFinishLine,
    },
  };

  let activeArena: RcArenaId = 'indoor';

  const setArena = (id: RcArenaId): RcArenaData => {
    activeArena = id;
    indoorGroup.visible = id === 'indoor';
    carpetGroup.visible = id === 'carpet';
    return arenaConfigs[id];
  };

  const setClippingHighlight = (zoneIndex: number) => {
    const meshes = clipMeshesByArena[activeArena];
    meshes.forEach((m, i) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = i === zoneIndex ? 0.82 : 0.34;
    });
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
  };

  return {
    group,
    setArena,
    getArenaData: (id: RcArenaId) => arenaConfigs[id],
    setClippingHighlight,
    dispose,
  };
}
