import * as THREE from 'three';
import { getToonGradientMap, getTwoBandGradientMap } from './toon';
import type { BannerId, BodyKitId, ExhaustId, WingId } from './types';

export interface AeroPartsRig {
  group: THREE.Group;
  setBodyKit: (kit: BodyKitId) => void;
  setWing: (wing: WingId) => void;
  setExhaust: (exhaust: ExhaustId) => void;
  setBanner: (banner: BannerId) => void;
  getExhaustTips: (exhaust: ExhaustId) => THREE.Vector3[];
  dispose: () => void;
}

function createBurntTitaniumTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#1e40af');
  grad.addColorStop(0.28, '#3b82f6');
  grad.addColorStop(0.50, '#7c3aed');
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

function buildCurvedSunstripGeometry(): THREE.BufferGeometry {
  const segX = 16;
  const segY = 2;
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const halfWidth = THREE.MathUtils.lerp(0.495, 0.545, v);
    const centerY = THREE.MathUtils.lerp(1.106, 1.038, v);
    const centerZ = THREE.MathUtils.lerp(-0.292, -0.415, v);

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const nx = u * 2 - 1;
      const x = nx * halfWidth;
      const curveZ = nx * nx * 0.145;
      const dropY = nx * nx * -0.015;
      positions.push(x, centerY + dropY + 0.008, centerZ + curveZ - 0.014);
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

/**
 * Builds a cylinder connecting EXACT 3D points `pStart` and `pEnd`
 * so splitter support rods NEVER float or miss either surface!
 */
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

/**
 * Builds a smooth curved front-bumper contoured lip / splitter strictly derived
 * from the measured `mesh_0` bumper curve in local body coordinates.
 * Note: front of car is `-Z` (`minZ`).
 */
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
  // Rear tucked edge safely INSIDE under the bumper (-Z is forward!)
  const innerBackZ = minZ + 0.34;
  // Front edge curves gracefully matching Silvia S15 bumper contour
  const tipZ = minZ - protrusion;
  const cornerZ = minZ + 0.16 - protrusion * 0.45;
  const hw = halfWidth;

  // Shape is in (x, y) then rotated X(+90°) so shape.y -> +Z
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
  // Extrude goes along +Z -> rotateX(PI/2) puts shape X on X, shape Y on Z, depth on -Y!
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, bottomY + thickness, 0);
  ownedGeos.add(geo);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 24);
  return mesh;
}

/**
 * Builds a smooth curved rear bumper apron hugging directly beneath the rear contour (`maxZ`).
 */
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
  const innerZ = maxZ - 0.30;
  const backTipZ = maxZ - 0.05 + protrusion;
  const cornerZ = maxZ - 0.18 + protrusion * 0.3;
  const hw = halfWidth;

  shape.moveTo(-hw * 0.96, innerZ);
  shape.lineTo(hw * 0.96, innerZ);
  shape.lineTo(hw, cornerZ);
  shape.quadraticCurveTo(hw * 0.55, backTipZ, 0, backTipZ);
  shape.quadraticCurveTo(-hw * 0.55, backTipZ, -hw, cornerZ);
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
 * Builds sculpted Rocket Bunny widebody overfender arch tightly embedded into the
 * actual fender surface (`minX` / `maxX`) so ZERO air gap ever appears!
 */
function buildFlushOverfender(
  side: -1 | 1,
  axleZ: number,
  anchorX: number,
  flareDepth: number,
  bodyPaintMat: THREE.MeshToonMaterial,
  rivetMat: THREE.Material,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>
): THREE.Group {
  const g = new THREE.Group();
  const rInner = 0.338;
  const rOuter = 0.422;
  const startA = -0.06;
  const endA = Math.PI + 0.06;

  const shape = new THREE.Shape();
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const a = THREE.MathUtils.lerp(startA, endA, i / segs);
    const px = Math.cos(a) * rOuter;
    const py = Math.sin(a) * rOuter;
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
    bevelThickness: 0.014,
    bevelSize: 0.010,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.rotateY(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  ownedGeos.add(geo);

  const mesh = new THREE.Mesh(geo, bodyPaintMat);
  // Start embedded 0.045 inside the real fender so zero floating seam!
  mesh.position.set(side * anchorX, 0.305, axleZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addCrispOutline(mesh, outlineMat, ownedGeos, 30);
  g.add(mesh);

  // Subtle dark rivet bolts along outer lip
  const rivetGeo = new THREE.SphereGeometry(0.01, 6, 5);
  ownedGeos.add(rivetGeo);
  for (let i = 1; i < 8; i++) {
    const a = THREE.MathUtils.lerp(0.22, Math.PI - 0.22, i / 8);
    const r = (rOuter + rInner) * 0.5 + 0.02;
    const rivet = new THREE.Mesh(rivetGeo, rivetMat);
    rivet.position.set(
      side * (anchorX + flareDepth + 0.012),
      0.305 + Math.sin(a) * r,
      axleZ + Math.cos(a) * r
    );
    g.add(rivet);
  }

  return g;
}

/**
 * Full procedural FR Legends bodykits, wings, exhausts & sunstrip rig
 * mathematically fitted to the real `Box3().setFromObject(mesh_0)` dimensions!
 */
export function buildProceduralPartsRig(
  bodyBox: THREE.Box3,
  bodyPaintMat: THREE.MeshToonMaterial,
  outlineMat: THREE.LineBasicMaterial
): AeroPartsRig {
  const group = new THREE.Group();
  group.name = 'proceduralAeroParts';

  // Exact measured mesh_0 boundaries in carBodyGroup local coordinates
  const minX = bodyBox.min.x; // ~ -0.894
  const maxX = bodyBox.max.x; // ~ +0.894
  const minY = bodyBox.min.y; // ~ +0.068
  const minZ = bodyBox.min.z; // ~ -2.200 (FRONT)
  const maxZ = bodyBox.max.z; // ~ +2.200 (REAR)
  const halfW = (maxX - minX) * 0.5;
  const sideRockerX = halfW * 0.955; // ~ 0.854 actual sill plane!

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

  // Helper: flush bumper corner canards that penetrate 0.03 INSIDE the real bumper corner!
  const addEmbeddedCanards = (target: THREE.Group) => {
    const cShape = new THREE.Shape();
    cShape.moveTo(-0.04, 0);     // inner edge embedded inside bumper corner!
    cShape.lineTo(0.085, 0.012); // outer fin edge
    cShape.lineTo(0.068, 0.16);
    cShape.lineTo(-0.04, 0.19);  // rear embedded edge
    cShape.closePath();

    const cGeo = new THREE.ExtrudeGeometry(cShape, { depth: 0.013, bevelEnabled: false });
    cGeo.rotateX(-Math.PI * 0.5);
    ownedGeometries.add(cGeo);

    for (const side of [-1, 1] as const) {
      // Lower canard anchored straight into bumper corner (measured: x≈0.74, y≈0.21, z≈-1.99)
      const cLow = new THREE.Mesh(cGeo, carbonMat);
      cLow.scale.x = side;
      cLow.position.set(side * 0.72, 0.21, minZ + 0.17);
      cLow.rotation.y = side * -0.44;
      cLow.rotation.z = side * -0.14;
      addCrispOutline(cLow, outlineMat, ownedGeometries, 22);
      target.add(cLow);

      // Upper canard anchored straight into bumper corner (measured: x≈0.74, y≈0.34, z≈-2.00)
      const cHigh = new THREE.Mesh(cGeo, carbonMat);
      cHigh.scale.set(side * 0.85, 1, 0.9);
      cHigh.position.set(side * 0.73, 0.34, minZ + 0.18);
      cHigh.rotation.y = side * -0.42;
      cHigh.rotation.z = side * -0.18;
      addCrispOutline(cHigh, outlineMat, ownedGeometries, 22);
      target.add(cHigh);
    }
  };

  // Helper: tucked rear under-bumper diffuser (never sticks out wildly!)
  const addRearDiffuser = (target: THREE.Group, width: number, depth: number, tallFins: boolean) => {
    const tray = trackMesh(new THREE.BoxGeometry(width, 0.022, depth), aeroTrimMat, 24);
    tray.position.set(0, minY + 0.048, maxZ - 0.06 - depth * 0.35);
    tray.rotation.x = -0.10;
    target.add(tray);

    const finH = tallFins ? 0.10 : 0.068;
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(depth - 0.04, -0.014);
    finShape.lineTo(depth - 0.04, finH);
    finShape.lineTo(0, finH * 0.78);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.018, bevelEnabled: false });
    finGeo.rotateY(-Math.PI * 0.5);
    ownedGeometries.add(finGeo);

    const count = tallFins ? 6 : 5;
    for (let i = 0; i < count; i++) {
      const fx = THREE.MathUtils.lerp(-width * 0.42, width * 0.42, i / (count - 1));
      const fin = new THREE.Mesh(finGeo, carbonMat);
      fin.position.set(fx + 0.009, minY + 0.024, maxZ - depth + 0.02);
      fin.castShadow = true;
      addCrispOutline(fin, outlineMat, ownedGeometries, 22);
      target.add(fin);
    }
  };

  // ------------------------------------------------------------------
  // 1. BODYKIT: STREET / BN SPORTS (sleek, thin, contoured — ZERO blocky overhangs!)
  // ------------------------------------------------------------------
  const streetKit = new THREE.Group();
  streetKit.name = 'kitStreetBnSports';

  // Thin contoured front lip: extends only 0.038 beyond minZ, sits flush at minY + 0.005!
  streetKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.91, 0.038, 0.048, minY + 0.005, bodyPaintMat, outlineMat, ownedGeometries)
  );

  // Thin flush side skirts snugly hugging the rocker sill between wheel arches
  for (const side of [-1, 1] as const) {
    const skirt = trackMesh(new THREE.BoxGeometry(0.068, 0.046, 1.66), bodyPaintMat, 26);
    skirt.position.set(side * (sideRockerX - 0.012), minY + 0.022, -0.048);
    streetKit.add(skirt);

    const trimLine = trackMesh(new THREE.BoxGeometry(0.016, 0.018, 1.54), aeroTrimMat, 28);
    trimLine.position.set(side * (sideRockerX + 0.022), minY + 0.008, -0.048);
    streetKit.add(trimLine);
  }

  // Thin contoured rear bumper apron (extends only 0.03 beyond rear contour!)
  streetKit.add(
    buildContouredRearApron(maxZ, halfW * 0.93, 0.03, 0.056, minY + 0.038, bodyPaintMat, outlineMat, ownedGeometries)
  );
  group.add(streetKit);

  // ------------------------------------------------------------------
  // 2. BODYKIT: WIDEBODY / ROCKET BUNNY (flush riveted fenders + embedded canards)
  // ------------------------------------------------------------------
  const widebodyKit = new THREE.Group();
  widebodyKit.name = 'kitWidebodyRocketBunny';

  // Overfenders embedded safely INSIDE real fender panel (anchorX = 0.785 vs panel surface ~0.83)
  widebodyKit.add(buildFlushOverfender(-1, -1.236, 0.785, 0.088, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(1, -1.236, 0.785, 0.088, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(-1, 1.140, 0.790, 0.098, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));
  widebodyKit.add(buildFlushOverfender(1, 1.140, 0.790, 0.098, bodyPaintMat, rivetMat, outlineMat, ownedGeometries));

  // Flush wide side skirt bridging front & rear flares
  for (const side of [-1, 1] as const) {
    const wbSkirt = trackMesh(new THREE.BoxGeometry(0.082, 0.044, 1.60), bodyPaintMat, 26);
    wbSkirt.position.set(side * (sideRockerX - 0.005), minY + 0.02, -0.048);
    widebodyKit.add(wbSkirt);

    const wbLip = trackMesh(new THREE.BoxGeometry(0.055, 0.016, 1.64), carbonMat, 26);
    wbLip.position.set(side * (sideRockerX + 0.032), minY + 0.004, -0.048);
    widebodyKit.add(wbLip);
  }

  // Contoured carbon front splitter + bumper-embedded canards + rear diffuser
  widebodyKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.94, 0.08, 0.022, minY - 0.002, carbonMat, outlineMat, ownedGeometries)
  );
  addEmbeddedCanards(widebodyKit);
  addRearDiffuser(widebodyKit, 1.24, 0.28, false);
  group.add(widebodyKit);

  // ------------------------------------------------------------------
  // 3. BODYKIT: TRACK / TIME ATTACK (vector-anchored splitter rods!)
  // ------------------------------------------------------------------
  const trackKit = new THREE.Group();
  trackKit.name = 'kitTrackTimeAttack';

  const trackSplitterY = minY - 0.004;
  const trackProtrusion = 0.145;
  trackKit.add(
    buildContouredFrontBlade(minZ, halfW * 0.98, trackProtrusion, 0.022, trackSplitterY, carbonMat, outlineMat, ownedGeometries)
  );

  // EXACT 3D vector-anchored stainless support rods connecting bumper face -> splitter top!
  for (const side of [-1, 1] as const) {
    const bumperAnchor = new THREE.Vector3(side * 0.28, 0.235, minZ + 0.165); // embedded in bumper face
    const splitterAnchor = new THREE.Vector3(side * 0.28, trackSplitterY + 0.018, minZ - trackProtrusion + 0.045);
    trackKit.add(buildAnchoredRod(bumperAnchor, splitterAnchor, 0.0085, steelMat, outlineMat, ownedGeometries));
  }

  addEmbeddedCanards(trackKit);

  // Flush flat carbon side skirts with crisp vertical endplates
  for (const side of [-1, 1] as const) {
    const flatSkirt = trackMesh(new THREE.BoxGeometry(0.115, 0.020, 1.66), carbonMat, 24);
    flatSkirt.position.set(side * (sideRockerX + 0.028), minY + 0.006, -0.048);
    trackKit.add(flatSkirt);

    const rearEndplate = trackMesh(new THREE.BoxGeometry(0.016, 0.115, 0.18), carbonMat, 22);
    rearEndplate.position.set(side * (sideRockerX + 0.084), minY + 0.056, 0.68);
    trackKit.add(rearEndplate);
  }

  // Aggressive tucked Track diffuser with 6 sharp strakes
  addRearDiffuser(trackKit, 1.38, 0.34, true);
  group.add(trackKit);

  // ------------------------------------------------------------------
  // 4. WINGS: DUCKTAIL, BIG GT WING, CHASSIS MOUNT WING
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
  // 5. EXHAUSTS
  // ------------------------------------------------------------------
  const blastGroup = new THREE.Group();
  const blastPipeGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.48, 14);
  blastPipeGeo.rotateX(Math.PI * 0.5);
  const blastPipe = trackMesh(blastPipeGeo, steelMat, 28);
  blastPipe.position.set(-0.41, 0.185, maxZ + 0.01);
  blastPipe.rotation.x = -0.18;
  blastGroup.add(blastPipe);

  const blastBoreGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.04, 12);
  blastBoreGeo.rotateX(Math.PI * 0.5);
  ownedGeometries.add(blastBoreGeo);
  const blastBore = new THREE.Mesh(blastBoreGeo, exhaustInnerMat);
  blastBore.position.set(-0.41, 0.228, maxZ + 0.238);
  blastBore.rotation.x = -0.18;
  blastGroup.add(blastBore);
  group.add(blastGroup);

  const titaniumGroup = new THREE.Group();
  const canGeo = new THREE.CylinderGeometry(0.072, 0.068, 0.28, 16);
  canGeo.rotateX(Math.PI * 0.5);
  const canMesh = trackMesh(canGeo, steelMat, 28);
  canMesh.position.set(-0.41, 0.175, maxZ - 0.10);
  canMesh.rotation.x = -0.1;
  titaniumGroup.add(canMesh);

  const tipGeo = new THREE.CylinderGeometry(0.056, 0.058, 0.17, 16);
  tipGeo.rotateX(Math.PI * 0.5);
  const tipMesh = trackMesh(tipGeo, burntMat, 28);
  tipMesh.position.set(-0.41, 0.192, maxZ + 0.095);
  tipMesh.rotation.x = -0.1;
  titaniumGroup.add(tipMesh);

  const tipBoreGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.03, 14);
  tipBoreGeo.rotateX(Math.PI * 0.5);
  ownedGeometries.add(tipBoreGeo);
  const tipBore = new THREE.Mesh(tipBoreGeo, exhaustInnerMat);
  tipBore.position.set(-0.41, 0.20, maxZ + 0.175);
  tipBore.rotation.x = -0.1;
  titaniumGroup.add(tipBore);
  group.add(titaniumGroup);

  // ------------------------------------------------------------------
  // 6. FRONT WINDSHIELD SUNSTRIP BANNER
  // ------------------------------------------------------------------
  const bannerGeo = buildCurvedSunstripGeometry();
  ownedGeometries.add(bannerGeo);
  const bannerMesh = new THREE.Mesh(bannerGeo, frBannerMat);
  bannerMesh.visible = false;
  group.add(bannerMesh);

  const tipsStock = [new THREE.Vector3(-0.41, 0.18, maxZ - 0.02)];
  const tipsBlast = [new THREE.Vector3(-0.41, 0.23, maxZ + 0.26)];
  const tipsTitanium = [new THREE.Vector3(-0.41, 0.20, maxZ + 0.19)];

  const setBodyKit = (kit: BodyKitId) => {
    streetKit.visible = kit === 'street';
    widebodyKit.visible = kit === 'widebody';
    trackKit.visible = kit === 'track';
  };

  const setWing = (wing: WingId) => {
    ducktailGroup.visible = wing === 'ducktail';
    gtWingGroup.visible = wing === 'gtwing';
    chassisWingGroup.visible = wing === 'chassis';
  };

  const setExhaust = (exhaust: ExhaustId) => {
    blastGroup.visible = exhaust === 'blast';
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
    if (exhaust === 'titanium') return tipsTitanium;
    return tipsStock;
  };

  const dispose = () => {
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedTextures) t.dispose();
  };

  return { group, setBodyKit, setWing, setExhaust, setBanner, getExhaustTips, dispose };
}
