import * as THREE from 'three';
import { getToonGradientMap, getTwoBandGradientMap } from './toon';
import type {
  BannerId,
  BodyKitId,
  ExhaustId,
  HoodId,
  RoofSpoilerId,
  WingId,
} from './types';

export interface AeroPartsRig {
  group: THREE.Group;
  setBodyKit: (kit: BodyKitId) => void;
  setHood: (hood: HoodId) => void;
  setRoofSpoiler: (roof: RoofSpoilerId) => void;
  setWing: (wing: WingId) => void;
  setExhaust: (exhaust: ExhaustId) => void;
  setBanner: (banner: BannerId) => void;
  getExhaustTips: (exhaust: ExhaustId) => THREE.Vector3[];
  dispose: () => void;
}

// Measured Silvia S15 GLB constants (scaleFactor = 1.76, facing -Z)
const S15 = {
  frontAxleZ: -1.236,
  rearAxleZ: 1.14,
  hubY: 0.308,
  frontInnerArchR: 0.352, // measured mesh_0 innerArchR = 0.349
  rearInnerArchR: 0.322,  // measured mesh_0 innerArchR = 0.317
  frontAnchorX: 0.800,    // panel x = 0.852 (embedded 0.052m flush)
  rearAnchorX: 0.798,     // panel x = 0.855 (embedded 0.057m flush)
  skirtStartZ: -0.84,     // clear arch-to-arch bay
  skirtEndZ: 0.78,
  skirtLen: 1.62,
  skirtCenterZ: -0.030,
  skirtOuterX: 0.842,     // measured rocker sill x = 0.833..0.861
  rearApronBaseY: 0.112,  // tucks cleanly into bumper bottom (0.110..0.161)
  rearApronHeight: 0.062,
  exhaustX: 0.42,         // exact mesh_5 dual bumper cutouts (±0.42)
  exhaustY: 0.215,        // cutout y = [0.171, 0.299]
  exhaustCutoutMaxZ: 2.142,
  hoodSlopePitch: -0.158, // raises +Z toward cabin, lowers -Z toward nose (~9°)
} as const;

function createBurntTitaniumTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#1e40af');
  grad.addColorStop(0.28, '#3b82f6');
  grad.addColorStop(0.5, '#7c3aed');
  grad.addColorStop(0.72, '#d99b38');
  grad.addColorStop(1.0, '#9aa3af');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSunstripTexture(variant: Exclude<BannerId, 'none'>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;

  if (variant === 'frgarage') {
    ctx.fillStyle = '#0e1116';
    ctx.fillRect(0, 0, 512, 112);
    ctx.fillStyle = '#6ee08e';
    ctx.fillRect(0, 96, 512, 16);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(52, 0); ctx.lineTo(28, 96); ctx.lineTo(0, 96);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(512, 0); ctx.lineTo(460, 0); ctx.lineTo(484, 96); ctx.lineTo(512, 96);
    ctx.closePath(); ctx.fill();
    ctx.font = '800 48px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('SI PALING', 202, 50);
    ctx.fillStyle = '#6ee08e';
    ctx.fillText('JDM', 368, 50);
  } else {
    ctx.fillStyle = '#11101d';
    ctx.fillRect(0, 0, 512, 112);
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#7c3aed');
    grad.addColorStop(0.5, '#38bdf8');
    grad.addColorStop(1, '#7c3aed');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 94, 512, 18);
    ctx.font = '800 44px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('MIDNIGHT DRIFT', 256, 40);
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('ミッドナイト・ドリフト // S15', 256, 74);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Curved windshield sunstrip fitted strictly to measured `mesh_15` glass profile:
 * z=-0.25 -> centerY=1.106, edgeY=1.014, maxX=0.664
 * z=-0.35 -> maxX=0.694, edgeY=0.989
 */
function buildCurvedSunstripGeometry(): THREE.BufferGeometry {
  const segX = 18;
  const segY = 2;
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const halfWidth = THREE.MathUtils.lerp(0.56, 0.61, v);
    const centerY = THREE.MathUtils.lerp(1.114, 1.042, v);
    const centerZ = THREE.MathUtils.lerp(-0.255, -0.390, v);

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const nx = u * 2 - 1;
      const x = nx * halfWidth;
      const curveZ = nx * nx * 0.125;
      const dropY = nx * nx * -0.092;
      positions.push(x, centerY + dropY + 0.006, centerZ + curveZ - 0.011);
      uvs.push(1 - u, 1 - v);
    }
  }

  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved roof spoiler fitted to measured `mesh_0` rear roof trailing edge:
 * |x|=0 -> z=0.859, y=1.138; |x|=0.42 -> z=0.868, y=1.103; |x|=0.50 -> z=0.890, y=1.092
 */
function buildRoofVisorGeometry(): THREE.BufferGeometry {
  const segX = 18;
  const halfW = 0.51;
  const depth = 0.145;
  const thick = 0.022;

  const positions: number[] = [];
  const indices: number[] = [];

  // 4 cross-section vertices per column: top-front, top-rear, bot-rear, bot-front
  for (let i = 0; i <= segX; i++) {
    const nx = (i / segX) * 2 - 1;
    const x = nx * halfW;
    const baseZ = 0.858 + nx * nx * 0.032;
    const baseY = 1.138 - nx * nx * 0.046;
    const kick = (1 - Math.abs(nx) * 0.25) * 0.026;

    // 0: top-front (tucked flush into roof edge)
    positions.push(x, baseY + 0.006, baseZ - 0.03);
    // 1: top-rear (kicked lip extending behind roof)
    positions.push(x, baseY + kick, baseZ + depth);
    // 2: bot-rear
    positions.push(x, baseY + kick - thick, baseZ + depth - 0.008);
    // 3: bot-front
    positions.push(x, baseY - 0.012, baseZ - 0.03);
  }

  for (let i = 0; i < segX; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // Top, Rear, Bottom, Front faces
    indices.push(a + 0, b + 0, a + 1, b + 0, b + 1, a + 1);
    indices.push(a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
    indices.push(a + 2, b + 2, a + 3, b + 2, b + 3, a + 3);
    indices.push(a + 3, b + 3, a + 0, b + 3, b + 0, a + 0);
  }

  // Side caps
  indices.push(0, 1, 2, 0, 2, 3);
  const last = segX * 4;
  indices.push(last + 0, last + 2, last + 1, last + 0, last + 3, last + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addCrispOutline(
  mesh: THREE.Mesh,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>,
  thresholdDeg = 26
): THREE.Mesh {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdDeg);
  const lines = new THREE.LineSegments(edges, outlineMat);
  lines.name = 'partOutline';
  mesh.add(lines);
  ownedGeos.add(edges);
  return mesh;
}

function buildAnchoredRod(
  pStart: THREE.Vector3,
  pEnd: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(pEnd, pStart);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 8);
  ownedGeos.add(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(pStart).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 38);
  return mesh;
}

function buildContouredFrontBlade(
  minZ: number,
  halfWidth: number,
  protrusion: number,
  thickness: number,
  bottomY: number,
  mat: THREE.Material,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>
): THREE.Mesh {
  const shape = new THREE.Shape();
  const innerBackZ = minZ + 0.34;
  const tipZ = minZ - protrusion;
  const cornerZ = minZ + 0.17 - protrusion * 0.45;
  const hw = halfWidth;

  shape.moveTo(-hw * 0.94, innerBackZ);
  shape.lineTo(hw * 0.94, innerBackZ);
  shape.lineTo(hw, cornerZ);
  shape.quadraticCurveTo(hw * 0.52, tipZ + 0.03, 0, tipZ);
  shape.quadraticCurveTo(-hw * 0.52, tipZ + 0.03, -hw, cornerZ);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 16,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, bottomY + thickness, 0);
  ownedGeos.add(geo);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 24);
  return mesh;
}

function buildContouredRearApron(
  maxZ: number,
  halfWidth: number,
  protrusion: number,
  height: number,
  baseY: number,
  mat: THREE.Material,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>
): THREE.Mesh {
  const shape = new THREE.Shape();
  const innerZ = maxZ - 0.32;
  const backTipZ = maxZ - 0.06 + protrusion;
  const cornerZ = maxZ - 0.21 + protrusion * 0.35;
  const hw = halfWidth;

  shape.moveTo(-hw * 0.96, innerZ);
  shape.lineTo(hw * 0.96, innerZ);
  shape.lineTo(hw, cornerZ);
  shape.quadraticCurveTo(hw * 0.56, backTipZ, 0, backTipZ);
  shape.quadraticCurveTo(-hw * 0.56, backTipZ, -hw, cornerZ);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 14,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, baseY + height, 0);
  ownedGeos.add(geo);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 26);
  return mesh;
}

/**
 * Flush riveted overfender using exact measured per-axle radii (front 0.352 / rear 0.322).
 */
function buildFlushOverfender(
  side: -1 | 1,
  axleZ: number,
  anchorX: number,
  rInner: number,
  archWidth: number,
  flareDepth: number,
  bodyPaintMat: THREE.MeshToonMaterial,
  rivetMat: THREE.Material,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>,
  boxyGT = false
): THREE.Group {
  const g = new THREE.Group();
  const rOuter = rInner + archWidth;
  const startA = boxyGT ? -0.10 : -0.05;
  const endA = boxyGT ? Math.PI + 0.10 : Math.PI + 0.05;

  const shape = new THREE.Shape();
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const a = THREE.MathUtils.lerp(startA, endA, i / segs);
    let r = rOuter;
    if (boxyGT) {
      // Flattened squared GT crown with crisp shoulder
      const shoulder = Math.pow(Math.abs(Math.sin(a * 2)), 0.7) * 0.018;
      r = rOuter + shoulder;
    }
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = segs; i >= 0; i--) {
    const a = THREE.MathUtils.lerp(startA, endA, i / segs);
    shape.lineTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: flareDepth,
    bevelEnabled: true,
    bevelThickness: boxyGT ? 0.018 : 0.014,
    bevelSize: boxyGT ? 0.014 : 0.010,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  ownedGeos.add(geo);

  const mesh = new THREE.Mesh(geo, bodyPaintMat);
  mesh.position.set(side * anchorX, S15.hubY, axleZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 30);
  g.add(mesh);

  // Dark rivet bolts along outer lip
  const rivetGeo = new THREE.SphereGeometry(0.0095, 6, 5);
  ownedGeos.add(rivetGeo);
  const rivetCount = boxyGT ? 9 : 7;
  for (let i = 1; i <= rivetCount; i++) {
    const a = THREE.MathUtils.lerp(0.20, Math.PI - 0.20, i / (rivetCount + 1));
    const r = (rOuter + rInner) * 0.5 + 0.022;
    const rivet = new THREE.Mesh(rivetGeo, rivetMat);
    rivet.position.set(
      side * (anchorX + flareDepth + (boxyGT ? 0.016 : 0.012)),
      S15.hubY + Math.sin(a) * r,
      axleZ + Math.cos(a) * r
    );
    g.add(rivet);
  }

  return g;
}

/**
 * Full procedural Si Paling JDM bodykits, hoods, roof spoiler, wings, exhausts & sunstrip rig
 * mathematically fitted to the analyzed Silvia S15 `.glb` geometry.
 */
export function buildProceduralPartsRig(
  bodyBox: THREE.Box3,
  bodyPaintMat: THREE.MeshToonMaterial,
  outlineMat: THREE.LineBasicMaterial
): AeroPartsRig {
  const group = new THREE.Group();
  group.name = 'proceduralAeroParts';

  const minX = bodyBox.min.x; // ~ -0.894
  const maxX = bodyBox.max.x; // ~ +0.894
  const minY = bodyBox.min.y; // ~ +0.067
  const minZ = bodyBox.min.z; // ~ -2.200 (FRONT)
  const maxZ = bodyBox.max.z; // ~ +2.200 (REAR)
  const halfW = (maxX - minX) * 0.5;

  const grad3 = getToonGradientMap();
  const grad2 = getTwoBandGradientMap();

  const carbonMat = new THREE.MeshToonMaterial({ color: 0x1a1e25, gradientMap: grad2, side: THREE.DoubleSide });
  const aeroTrimMat = new THREE.MeshToonMaterial({ color: 0x1c2028, gradientMap: grad2, side: THREE.DoubleSide });
  const steelMat = new THREE.MeshToonMaterial({ color: 0xb6bec8, gradientMap: grad3, side: THREE.DoubleSide });
  const rivetMat = new THREE.MeshBasicMaterial({ color: 0x15181d });
  const exhaustInnerMat = new THREE.MeshBasicMaterial({ color: 0x0b0d11 });

  const burntTex = createBurntTitaniumTexture();
  const burntMat = new THREE.MeshToonMaterial({ color: 0xffffff, map: burntTex, gradientMap: grad3, side: THREE.DoubleSide });
  const frTex = createSunstripTexture('frgarage');
  const frBannerMat = new THREE.MeshBasicMaterial({ map: frTex, side: THREE.DoubleSide });
  const midTex = createSunstripTexture('midnight');
  const midBannerMat = new THREE.MeshBasicMaterial({ map: midTex, side: THREE.DoubleSide });

  const ownedMaterials = new Set<THREE.Material>([
    carbonMat, aeroTrimMat, steelMat, rivetMat, exhaustInnerMat,
    burntMat, frBannerMat, midBannerMat,
  ]);
  const ownedGeometries = new Set<THREE.BufferGeometry>();
  const ownedTextures = new Set<THREE.Texture>([burntTex, frTex, midTex]);

  const trackMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, deg = 24): THREE.Mesh => {
    ownedGeometries.add(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (deg > 0) addCrispOutline(mesh, outlineMat, ownedGeometries, deg);
    return mesh;
  };

  // Canards placed STRICTLY below measured headlights (headlight bottom = y 0.334!)
  const addEmbeddedCanards = (target: THREE.Group, scale = 1.0) => {
    const cShape = new THREE.Shape();
    cShape.moveTo(-0.045, 0);
    cShape.lineTo(0.082 * scale, 0.012);
    cShape.lineTo(0.064 * scale, 0.145 * scale);
    cShape.lineTo(-0.045, 0.175 * scale);
    cShape.closePath();

    const cGeo = new THREE.ExtrudeGeometry(cShape, { depth: 0.013, bevelEnabled: false });
    cGeo.rotateX(-Math.PI * 0.5);
    ownedGeometries.add(cGeo);

    for (const side of [-1, 1] as const) {
      // Lower canard (y = 0.17) anchored inside bumper corner
      const cLow = new THREE.Mesh(cGeo, carbonMat);
      cLow.scale.x = side;
      cLow.position.set(side * 0.725, 0.17, minZ + 0.19);
      cLow.rotation.y = side * -0.44;
      cLow.rotation.z = side * -0.14;
      addCrispOutline(cLow, outlineMat, ownedGeometries, 22);
      target.add(cLow);

      // Upper canard (y = 0.27 — safely 6.4cm clear below headlight bottom 0.334!)
      const cHigh = new THREE.Mesh(cGeo, carbonMat);
      cHigh.scale.set(side * 0.86, 1, 0.88);
      cHigh.position.set(side * 0.735, 0.27, minZ + 0.205);
      cHigh.rotation.y = side * -0.42;
      cHigh.rotation.z = side * -0.18;
      addCrispOutline(cHigh, outlineMat, ownedGeometries, 22);
      target.add(cHigh);
    }
  };

  // Tucked rear under-bumper diffuser leaving clear space for ±0.42 exhaust cutouts
  const addRearDiffuser = (
    target: THREE.Group,
    width: number,
    depth: number,
    finCount: number,
    tallFins: boolean,
    boxedSides = false
  ) => {
    const tray = trackMesh(new THREE.BoxGeometry(width, 0.022, depth), aeroTrimMat, 24);
    tray.position.set(0, minY + 0.056, maxZ - 0.08 - depth * 0.35);
    tray.rotation.x = -0.10;
    target.add(tray);

    const finH = tallFins ? 0.095 : 0.068;
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(depth - 0.04, -0.012);
    finShape.lineTo(depth - 0.04, finH);
    finShape.lineTo(0, finH * 0.76);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.017, bevelEnabled: false });
    finGeo.rotateY(-Math.PI * 0.5);
    ownedGeometries.add(finGeo);

    for (let i = 0; i < finCount; i++) {
      const fx = THREE.MathUtils.lerp(-width * 0.43, width * 0.43, i / (finCount - 1));
      // Leave measured ±0.42 exhaust cutout lanes completely unobstructed
      if (Math.abs(Math.abs(fx) - S15.exhaustX) < 0.082) continue;
      const fin = new THREE.Mesh(finGeo, carbonMat);
      fin.position.set(fx + 0.0085, minY + 0.032, maxZ - depth + 0.02);
      fin.castShadow = true;
      addCrispOutline(fin, outlineMat, ownedGeometries, 22);
      target.add(fin);
    }

    if (boxedSides) {
      for (const side of [-1, 1] as const) {
        const wall = trackMesh(new THREE.BoxGeometry(0.022, 0.115, depth + 0.02), carbonMat, 24);
        wall.position.set(side * (width * 0.5 + 0.006), minY + 0.085, maxZ - 0.07 - depth * 0.36);
        target.add(wall);
      }
    }
  };

  // Helper: symmetric contoured rear corner spats wrapping rear bumper (z = 1.80..2.10)
  const addRearCornerSpats = (target: THREE.Group, mat: THREE.Material, height = 0.072, flare = 0.036) => {
    for (const side of [-1, 1] as const) {
      const innerX = side * 0.56;
      const outerFrontX = side * (0.855 + flare);
      const outerRearX = side * (0.80 + flare * 0.7);
      const shape = new THREE.Shape();
      // Shape in (x, z) rotated X(+PI/2) so shape.y -> +Z, extrude depth -> -Y
      if (side > 0) {
        shape.moveTo(innerX, 1.98);
        shape.lineTo(innerX, 2.115);
        shape.lineTo(outerRearX, 2.04);
        shape.lineTo(outerFrontX, 1.81);
        shape.lineTo(side * 0.76, 1.79);
      } else {
        shape.moveTo(innerX, 1.98);
        shape.lineTo(side * 0.76, 1.79);
        shape.lineTo(outerFrontX, 1.81);
        shape.lineTo(outerRearX, 2.04);
        shape.lineTo(innerX, 2.115);
      }
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.005,
        bevelSegments: 1,
      });
      geo.rotateX(Math.PI * 0.5);
      geo.translate(0, S15.rearApronBaseY + height + 0.004, 0);
      ownedGeometries.add(geo);

      const spat = new THREE.Mesh(geo, mat);
      spat.castShadow = true;
      spat.receiveShadow = true;
      addCrispOutline(spat, outlineMat, ownedGeometries, 24);
      target.add(spat);
    }
  };

  // ------------------------------------------------------------------
  // 1. BODYKIT: STREET / BN SPORTS
  // ------------------------------------------------------------------
  const streetKit = new THREE.Group();
  streetKit.name = 'kitStreetBnSports';

  streetKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.91, 0.038, 0.048, minY + 0.006, bodyPaintMat, outlineMat, ownedGeometries)
  );
  for (const side of [-1, 1] as const) {
    const skirt = trackMesh(new THREE.BoxGeometry(0.064, 0.046, S15.skirtLen), bodyPaintMat, 26);
    skirt.position.set(side * (S15.skirtOuterX - 0.008), minY + 0.024, S15.skirtCenterZ);
    streetKit.add(skirt);

    const trimLine = trackMesh(new THREE.BoxGeometry(0.016, 0.016, S15.skirtLen - 0.08), aeroTrimMat, 28);
    trimLine.position.set(side * (S15.skirtOuterX + 0.024), minY + 0.009, S15.skirtCenterZ);
    streetKit.add(trimLine);
  }
  streetKit.add(
    buildContouredRearApron(maxZ, halfW * 0.92, 0.030, S15.rearApronHeight, S15.rearApronBaseY, bodyPaintMat, outlineMat, ownedGeometries)
  );
  group.add(streetKit);

  // ------------------------------------------------------------------
  // 2. BODYKIT: VERTEX RIDGE (stepped lip + winglet skirts + rear corner spats)
  // ------------------------------------------------------------------
  const vertexKit = new THREE.Group();
  vertexKit.name = 'kitVertexRidge';

  // Upper body-colored aero chin + lower stepped carbon lip
  vertexKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.92, 0.042, 0.052, minY + 0.028, bodyPaintMat, outlineMat, ownedGeometries)
  );
  vertexKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.945, 0.072, 0.024, minY + 0.004, aeroTrimMat, outlineMat, ownedGeometries)
  );

  // Sculpted side skirts with crisp rear vertical winglets inside clear bay
  for (const side of [-1, 1] as const) {
    const vSkirt = trackMesh(new THREE.BoxGeometry(0.078, 0.050, S15.skirtLen), bodyPaintMat, 26);
    vSkirt.position.set(side * (S15.skirtOuterX + 0.002), minY + 0.024, S15.skirtCenterZ);
    vertexKit.add(vSkirt);

    const vBlade = trackMesh(new THREE.BoxGeometry(0.048, 0.016, S15.skirtLen), aeroTrimMat, 26);
    vBlade.position.set(side * (S15.skirtOuterX + 0.038), minY + 0.007, S15.skirtCenterZ);
    vertexKit.add(vBlade);

    // Sleek winglet just ahead of rear arch
    const winglet = trackMesh(new THREE.BoxGeometry(0.018, 0.095, 0.14), bodyPaintMat, 22);
    winglet.position.set(side * (S15.skirtOuterX + 0.055), minY + 0.052, S15.skirtEndZ - 0.08);
    winglet.rotation.x = -0.18;
    vertexKit.add(winglet);
  }

  vertexKit.add(
    buildContouredRearApron(maxZ, halfW * 0.93, 0.036, S15.rearApronHeight, S15.rearApronBaseY, bodyPaintMat, outlineMat, ownedGeometries)
  );
  addRearCornerSpats(vertexKit, bodyPaintMat, 0.068, 0.028);
  group.add(vertexKit);

  // ------------------------------------------------------------------
  // 3. BODYKIT: WIDEBODY / ROCKET BUNNY (exact per-axle arch radii!)
  // ------------------------------------------------------------------
  const widebodyKit = new THREE.Group();
  widebodyKit.name = 'kitWidebodyRocketBunny';

  widebodyKit.add(buildFlushOverfender(-1, S15.frontAxleZ, S15.frontAnchorX, S15.frontInnerArchR, 0.082, 0.086, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(1, S15.frontAxleZ, S15.frontAnchorX, S15.frontInnerArchR, 0.082, 0.086, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(-1, S15.rearAxleZ, S15.rearAnchorX, S15.rearInnerArchR, 0.092, 0.098, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(1, S15.rearAxleZ, S15.rearAnchorX, S15.rearInnerArchR, 0.092, 0.098, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));

  for (const side of [-1, 1] as const) {
    const wbSkirt = trackMesh(new THREE.BoxGeometry(0.084, 0.044, S15.skirtLen), bodyPaintMat, 26);
    wbSkirt.position.set(side * (S15.skirtOuterX + 0.002), minY + 0.022, S15.skirtCenterZ);
    widebodyKit.add(wbSkirt);

    const wbLip = trackMesh(new THREE.BoxGeometry(0.056, 0.016, S15.skirtLen), carbonMat, 26);
    wbLip.position.set(side * (S15.skirtOuterX + 0.038), minY + 0.005, S15.skirtCenterZ);
    widebodyKit.add(wbLip);
  }

  widebodyKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.94, 0.080, 0.022, minY - 0.002, carbonMat, outlineMat, ownedGeometries)
  );
  addEmbeddedCanards(widebodyKit, 1.0);
  addRearDiffuser(widebodyKit, 1.24, 0.28, 5, false, false);
  group.add(widebodyKit);

  // ------------------------------------------------------------------
  // 4. BODYKIT: PANDEM / STREET BOSS (deep boxy GT fenders + vents + double splitter)
  // ------------------------------------------------------------------
  const pandemKit = new THREE.Group();
  pandemKit.name = 'kitPandemStreetBoss';

  pandemKit.add(buildFlushOverfender(-1, S15.frontAxleZ, S15.frontAnchorX, S15.frontInnerArchR, 0.096, 0.118, bodyPaintMat, rivetMat, outlineMat, ownedGeometries, true));
  pandemKit.add(buildFlushOverfender(1, S15.frontAxleZ, S15.frontAnchorX, S15.frontInnerArchR, 0.096, 0.118, bodyPaintMat, rivetMat, outlineMat, ownedGeometries, true));
  pandemKit.add(buildFlushOverfender(-1, S15.rearAxleZ, S15.rearAnchorX, S15.rearInnerArchR, 0.106, 0.132, bodyPaintMat, rivetMat, outlineMat, ownedGeometries, true));
  pandemKit.add(buildFlushOverfender(1, S15.rearAxleZ, S15.rearAnchorX, S15.rearInnerArchR, 0.106, 0.132, bodyPaintMat, rivetMat, outlineMat, ownedGeometries, true));

  // Front arch trailing fender vents & extended GT side blades
  for (const side of [-1, 1] as const) {
    const ventBlock = trackMesh(new THREE.BoxGeometry(0.068, 0.22, 0.095), aeroTrimMat, 24);
    ventBlock.position.set(side * (S15.frontAnchorX + 0.095), 0.34, S15.frontAxleZ + 0.39);
    pandemKit.add(ventBlock);

    for (let s = 0; s < 3; s++) {
      const slat = trackMesh(new THREE.BoxGeometry(0.075, 0.014, 0.068), bodyPaintMat, 26);
      slat.position.set(side * (S15.frontAnchorX + 0.098), 0.28 + s * 0.06, S15.frontAxleZ + 0.40);
      pandemKit.add(slat);
    }

    const pSkirt = trackMesh(new THREE.BoxGeometry(0.112, 0.044, S15.skirtLen), bodyPaintMat, 26);
    pSkirt.position.set(side * (S15.skirtOuterX + 0.016), minY + 0.022, S15.skirtCenterZ);
    pandemKit.add(pSkirt);

    const pBlade = trackMesh(new THREE.BoxGeometry(0.078, 0.016, S15.skirtLen), carbonMat, 24);
    pBlade.position.set(side * (S15.skirtOuterX + 0.062), minY + 0.005, S15.skirtCenterZ);
    pandemKit.add(pBlade);

    const pRearFin = trackMesh(new THREE.BoxGeometry(0.018, 0.125, 0.19), carbonMat, 22);
    pRearFin.position.set(side * (S15.skirtOuterX + 0.096), minY + 0.064, S15.skirtEndZ - 0.10);
    pandemKit.add(pRearFin);
  }

  // Double-tier front splitter + GT canards + wide rear spats + boxed diffuser
  pandemKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.96, 0.065, 0.026, minY + 0.032, bodyPaintMat, outlineMat, ownedGeometries)
  );
  pandemKit.add(
    buildContouredFrontBlade(minZ, halfW * 1.00, 0.118, 0.022, minY - 0.003, carbonMat, outlineMat, ownedGeometries)
  );
  addEmbeddedCanards(pandemKit, 1.12);
  addRearCornerSpats(pandemKit, bodyPaintMat, 0.088, 0.058);
  addRearDiffuser(pandemKit, 1.38, 0.34, 6, true, true);
  group.add(pandemKit);

  // ------------------------------------------------------------------
  // 5. BODYKIT: TRACK / TIME ATTACK
  // ------------------------------------------------------------------
  const trackKit = new THREE.Group();
  trackKit.name = 'kitTrackTimeAttack';

  const trackSplitterY = minY - 0.004;
  const trackProtrusion = 0.145;
  trackKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.98, trackProtrusion, 0.022, trackSplitterY, carbonMat, outlineMat, ownedGeometries)
  );

  for (const side of [-1, 1] as const) {
    const bumperAnchor = new THREE.Vector3(side * 0.28, 0.235, minZ + 0.165);
    const splitterAnchor = new THREE.Vector3(side * 0.28, trackSplitterY + 0.018, minZ - trackProtrusion + 0.045);
    trackKit.add(buildAnchoredRod(bumperAnchor, splitterAnchor, 0.0085, steelMat, outlineMat, ownedGeometries));
  }

  addEmbeddedCanards(trackKit, 1.05);

  for (const side of [-1, 1] as const) {
    const flatSkirt = trackMesh(new THREE.BoxGeometry(0.112, 0.020, S15.skirtLen), carbonMat, 24);
    flatSkirt.position.set(side * (S15.skirtOuterX + 0.032), minY + 0.006, S15.skirtCenterZ);
    trackKit.add(flatSkirt);

    const rearEndplate = trackMesh(new THREE.BoxGeometry(0.016, 0.115, 0.18), carbonMat, 22);
    rearEndplate.position.set(side * (S15.skirtOuterX + 0.086), minY + 0.056, S15.skirtEndZ - 0.09);
    trackKit.add(rearEndplate);
  }

  addRearDiffuser(trackKit, 1.36, 0.34, 6, true, true);
  group.add(trackKit);

  // ------------------------------------------------------------------
  // 6. HOOD MODS (fitted along exact S15 hood slope pitch = -0.158 rad)
  // ------------------------------------------------------------------
  const hoodVentedGroup = new THREE.Group();
  hoodVentedGroup.name = 'hoodVentedCarbon';

  // Center heat extractor recessed louvers (z = -1.62..-1.14, y = 0.725..0.805)
  const ventBase = trackMesh(new THREE.BoxGeometry(0.68, 0.018, 0.44), carbonMat, 24);
  ventBase.position.set(0, 0.768, -1.36);
  ventBase.rotation.x = S15.hoodSlopePitch;
  hoodVentedGroup.add(ventBase);

  for (let i = 0; i < 4; i++) {
    const t = i - 1.5;
    const louver = trackMesh(new THREE.BoxGeometry(0.58, 0.012, 0.052), aeroTrimMat, 26);
    louver.position.set(0, 0.782 + t * 0.014, -1.36 + t * 0.092);
    louver.rotation.x = S15.hoodSlopePitch + 0.28;
    hoodVentedGroup.add(louver);
  }

  // Twin side carbon cooling ducts
  for (const side of [-1, 1] as const) {
    const sideVent = trackMesh(new THREE.BoxGeometry(0.20, 0.016, 0.32), carbonMat, 24);
    sideVent.position.set(side * 0.48, 0.752, -1.28);
    sideVent.rotation.x = S15.hoodSlopePitch;
    sideVent.rotation.z = side * -0.06;
    hoodVentedGroup.add(sideVent);
  }
  group.add(hoodVentedGroup);

  const hoodScoopGroup = new THREE.Group();
  hoodScoopGroup.name = 'hoodIntakeScoop';

  const scoopShape = new THREE.Shape();
  scoopShape.moveTo(-0.22, 0);
  scoopShape.lineTo(0.22, 0);
  scoopShape.lineTo(0.20, 0.068);
  scoopShape.lineTo(0.16, 0.072);
  scoopShape.lineTo(-0.16, 0.072);
  scoopShape.lineTo(-0.20, 0.068);
  scoopShape.closePath();

  const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
    depth: 0.48,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.010,
    bevelSegments: 2,
  });
  scoopGeo.translate(0, -0.012, -0.24);
  const scoopOuter = trackMesh(scoopGeo, carbonMat, 24);
  scoopOuter.position.set(0, 0.786, -1.26);
  scoopOuter.rotation.x = S15.hoodSlopePitch;
  hoodScoopGroup.add(scoopOuter);

  // Dark front intake opening mouth facing -Z
  const intakeHole = trackMesh(new THREE.BoxGeometry(0.35, 0.048, 0.04), exhaustInnerMat, 0);
  intakeHole.position.set(0, 0.764, -1.495);
  intakeHole.rotation.x = S15.hoodSlopePitch;
  hoodScoopGroup.add(intakeHole);
  group.add(hoodScoopGroup);

  // ------------------------------------------------------------------
  // 7. ROOF SPOILER / REAR WINDOW VISOR (exact roof trailing edge curve)
  // ------------------------------------------------------------------
  const roofVisorGroup = new THREE.Group();
  roofVisorGroup.name = 'roofWindowVisor';
  const visorGeo = buildRoofVisorGeometry();
  const visorMesh = trackMesh(visorGeo, carbonMat, 24);
  roofVisorGroup.add(visorMesh);
  group.add(roofVisorGroup);

  // ------------------------------------------------------------------
  // 8. WINGS: DUCKTAIL, BIG GT WING, CHASSIS MOUNT WING
  // ------------------------------------------------------------------
  const ducktailGroup = new THREE.Group();
  const dtShape = new THREE.Shape();
  dtShape.moveTo(0, 0);
  dtShape.lineTo(0.24, 0.015);
  dtShape.quadraticCurveTo(0.29, 0.10, 0.27, 0.175);
  dtShape.lineTo(0.22, 0.165);
  dtShape.quadraticCurveTo(0.11, 0.085, 0, 0.032);
  dtShape.closePath();

  const duckWidth = 1.46;
  const dtGeo = new THREE.ExtrudeGeometry(dtShape, {
    depth: duckWidth,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 10,
  });
  dtGeo.rotateY(-Math.PI * 0.5);
  dtGeo.translate(duckWidth * 0.5, 0.785, 1.93);
  ducktailGroup.add(trackMesh(dtGeo, bodyPaintMat, 26));
  group.add(ducktailGroup);

  const buildAirfoilWing = (
    span: number,
    heightY: number,
    posZ: number,
    epScale: number,
    chassisMount: boolean
  ) => {
    const wg = new THREE.Group();
    const wingShape = new THREE.Shape();
    wingShape.moveTo(-0.155, 0.004);
    wingShape.quadraticCurveTo(-0.02, 0.032, 0.165, 0.044);
    wingShape.lineTo(0.165, 0.020);
    wingShape.quadraticCurveTo(-0.02, -0.005, -0.155, -0.01);
    wingShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: span,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.005,
      bevelSegments: 1,
      curveSegments: 8,
    });
    bladeGeo.rotateY(-Math.PI * 0.5);
    bladeGeo.translate(span * 0.5, heightY, posZ);
    wg.add(trackMesh(bladeGeo, carbonMat, 24));

    const epShape = new THREE.Shape();
    epShape.moveTo(-0.20 * epScale, -0.10 * epScale);
    epShape.lineTo(0.19 * epScale, -0.068 * epScale);
    epShape.lineTo(0.23 * epScale, 0.13 * epScale);
    epShape.lineTo(-0.16 * epScale, 0.08 * epScale);
    epShape.closePath();
    const epGeo = new THREE.ExtrudeGeometry(epShape, { depth: 0.018, bevelEnabled: false });
    epGeo.rotateY(-Math.PI * 0.5);
    ownedGeometries.add(epGeo);

    for (const side of [-1, 1] as const) {
      const ep = new THREE.Mesh(epGeo, carbonMat);
      ep.position.set(side * (span * 0.5 + 0.008) + 0.009, heightY + 0.02, posZ + 0.01);
      ep.castShadow = true;
      addCrispOutline(ep, outlineMat, ownedGeometries, 22);
      wg.add(ep);
    }

    if (chassisMount) {
      const cmShape = new THREE.Shape();
      cmShape.moveTo(0.08, 0.24);
      cmShape.lineTo(0.18, 0.24);
      cmShape.lineTo(0.24, 0.62);
      cmShape.lineTo(0.14, 0.96);
      cmShape.lineTo(0.20, heightY);
      cmShape.lineTo(0.08, heightY);
      cmShape.lineTo(0.02, 0.92);
      cmShape.lineTo(0.12, 0.60);
      cmShape.closePath();

      const cmGeo = new THREE.ExtrudeGeometry(cmShape, { depth: 0.024, bevelEnabled: false });
      cmGeo.rotateY(-Math.PI * 0.5);
      ownedGeometries.add(cmGeo);

      for (const side of [-1, 1] as const) {
        const bracket = new THREE.Mesh(cmGeo, aeroTrimMat);
        bracket.position.set(side * 0.42 + 0.012, 0, posZ - 0.14);
        bracket.castShadow = true;
        addCrispOutline(bracket, outlineMat, ownedGeometries, 24);
        wg.add(bracket);

        const crossRod = trackMesh(new THREE.BoxGeometry(0.06, 0.04, 0.16), steelMat, 26);
        crossRod.position.set(side * 0.42, 0.28, maxZ - 0.08);
        wg.add(crossRod);
      }
    } else {
      const sShape = new THREE.Shape();
      sShape.moveTo(-0.09, 0);
      sShape.lineTo(0.08, 0);
      sShape.lineTo(0.16, heightY - 0.785);
      sShape.lineTo(0.06, heightY - 0.785);
      sShape.closePath();
      const sGeo = new THREE.ExtrudeGeometry(sShape, { depth: 0.022, bevelEnabled: false });
      sGeo.rotateY(-Math.PI * 0.5);
      ownedGeometries.add(sGeo);

      for (const side of [-1, 1] as const) {
        const strut = new THREE.Mesh(sGeo, steelMat);
        strut.position.set(side * 0.37 + 0.011, 0.782, 1.98);
        strut.castShadow = true;
        addCrispOutline(strut, outlineMat, ownedGeometries, 24);
        wg.add(strut);

        const foot = trackMesh(new THREE.BoxGeometry(0.08, 0.022, 0.21), aeroTrimMat, 22);
        foot.position.set(side * 0.37, 0.793, 1.995);
        wg.add(foot);
      }
    }
    return wg;
  };

  const gtWingGroup = buildAirfoilWing(1.78, 1.24, 2.09, 1.0, false);
  group.add(gtWingGroup);

  const chassisWingGroup = buildAirfoilWing(1.94, 1.38, 2.26, 1.25, true);
  group.add(chassisWingGroup);

  // ------------------------------------------------------------------
  // 9. EXHAUSTS aligned to exact `mesh_5` dual cutouts (±0.42, y=0.215, z=2.02..2.32)
  // ------------------------------------------------------------------
  const makeBlastPipe = (x: number): THREE.Group => {
    const pg = new THREE.Group();
    const pipeLen = 0.34;
    const pipeGeo = new THREE.CylinderGeometry(0.041, 0.041, pipeLen, 14);
    pipeGeo.rotateX(Math.PI * 0.5);
    const pipe = trackMesh(pipeGeo, steelMat, 28);
    pipe.position.set(x, S15.exhaustY + 0.008, 2.165);
    pipe.rotation.x = -0.14;
    pg.add(pipe);

    const boreGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.035, 12);
    boreGeo.rotateX(Math.PI * 0.5);
    ownedGeometries.add(boreGeo);
    const bore = new THREE.Mesh(boreGeo, exhaustInnerMat);
    bore.position.set(x, S15.exhaustY + 0.032, 2.326);
    bore.rotation.x = -0.14;
    pg.add(bore);
    return pg;
  };

  const blastGroup = new THREE.Group();
  blastGroup.add(makeBlastPipe(-S15.exhaustX));
  group.add(blastGroup);

  const dualBlastGroup = new THREE.Group();
  dualBlastGroup.add(makeBlastPipe(-S15.exhaustX));
  dualBlastGroup.add(makeBlastPipe(S15.exhaustX));
  group.add(dualBlastGroup);

  const titaniumGroup = new THREE.Group();
  const canGeo = new THREE.CylinderGeometry(0.068, 0.064, 0.24, 16);
  canGeo.rotateX(Math.PI * 0.5);
  const canMesh = trackMesh(canGeo, steelMat, 28);
  canMesh.position.set(-S15.exhaustX, S15.exhaustY - 0.004, 2.04);
  canMesh.rotation.x = -0.09;
  titaniumGroup.add(canMesh);

  const tipGeo = new THREE.CylinderGeometry(0.054, 0.056, 0.16, 16);
  tipGeo.rotateX(Math.PI * 0.5);
  const tipMesh = trackMesh(tipGeo, burntMat, 28);
  tipMesh.position.set(-S15.exhaustX, S15.exhaustY + 0.012, 2.215);
  tipMesh.rotation.x = -0.09;
  titaniumGroup.add(tipMesh);

  const tipBoreGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.03, 14);
  tipBoreGeo.rotateX(Math.PI * 0.5);
  ownedGeometries.add(tipBoreGeo);
  const tipBore = new THREE.Mesh(tipBoreGeo, exhaustInnerMat);
  tipBore.position.set(-S15.exhaustX, S15.exhaustY + 0.020, 2.288);
  tipBore.rotation.x = -0.09;
  titaniumGroup.add(tipBore);
  group.add(titaniumGroup);

  // ------------------------------------------------------------------
  // 10. FRONT WINDSHIELD SUNSTRIP BANNER
  // ------------------------------------------------------------------
  const bannerGeo = buildCurvedSunstripGeometry();
  ownedGeometries.add(bannerGeo);
  const bannerMesh = new THREE.Mesh(bannerGeo, frBannerMat);
  bannerMesh.visible = false;
  group.add(bannerMesh);

  const tipsStock = [
    new THREE.Vector3(-S15.exhaustX, S15.exhaustY, S15.exhaustCutoutMaxZ),
    new THREE.Vector3(S15.exhaustX, S15.exhaustY, S15.exhaustCutoutMaxZ),
  ];
  const tipsBlast = [new THREE.Vector3(-S15.exhaustX, S15.exhaustY + 0.032, 2.345)];
  const tipsDualBlast = [
    new THREE.Vector3(-S15.exhaustX, S15.exhaustY + 0.032, 2.345),
    new THREE.Vector3(S15.exhaustX, S15.exhaustY + 0.032, 2.345),
  ];
  const tipsTitanium = [new THREE.Vector3(-S15.exhaustX, S15.exhaustY + 0.020, 2.305)];

  const setBodyKit = (kit: BodyKitId) => {
    streetKit.visible = kit === 'street';
    vertexKit.visible = kit === 'vertex';
    widebodyKit.visible = kit === 'widebody';
    pandemKit.visible = kit === 'pandem';
    trackKit.visible = kit === 'track';
  };

  const setHood = (hood: HoodId) => {
    hoodVentedGroup.visible = hood === 'vented';
    hoodScoopGroup.visible = hood === 'scoop';
  };

  const setRoofSpoiler = (roof: RoofSpoilerId) => {
    roofVisorGroup.visible = roof === 'visor';
  };

  const setWing = (wing: WingId) => {
    ducktailGroup.visible = wing === 'ducktail';
    gtWingGroup.visible = wing === 'gtwing';
    chassisWingGroup.visible = wing === 'chassis';
  };

  const setExhaust = (exhaust: ExhaustId) => {
    blastGroup.visible = exhaust === 'blast';
    dualBlastGroup.visible = exhaust === 'dualblast';
    titaniumGroup.visible = exhaust === 'titanium';
  };

  const setBanner = (banner: BannerId) => {
    if (banner === 'none') {
      bannerMesh.visible = false;
      return;
    }
    bannerMesh.material = banner === 'frgarage' ? frBannerMat : midBannerMat;
    bannerMesh.visible = true;
  };

  const getExhaustTips = (exhaust: ExhaustId): THREE.Vector3[] => {
    if (exhaust === 'blast') return tipsBlast;
    if (exhaust === 'dualblast') return tipsDualBlast;
    if (exhaust === 'titanium') return tipsTitanium;
    return tipsStock;
  };

  const dispose = () => {
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedTextures) t.dispose();
  };

  return {
    group,
    setBodyKit,
    setHood,
    setRoofSpoiler,
    setWing,
    setExhaust,
    setBanner,
    getExhaustTips,
    dispose,
  };
}
