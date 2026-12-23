import * as THREE from 'three';
import { getToonGradientMap, getTwoBandGradientMap } from './toon';
import type { RimId } from './types';

export interface ProceduralWheelRimRig {
  group: THREE.Group;
  setDesign: (design: RimId) => void;
  dispose: () => void;
}

const RIM_RADIUS = 0.228;
const RIM_WIDTH = 0.256;

function addRimOutline(
  mesh: THREE.Mesh,
  outlineMat: THREE.LineBasicMaterial,
  ownedGeos: Set<THREE.BufferGeometry>,
  thresholdDeg = 28
) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdDeg);
  const lines = new THREE.LineSegments(edges, outlineMat);
  mesh.add(lines);
  ownedGeos.add(edges);
}

/**
 * Builds all 4 procedural FR Legends cel-shaded rim designs for a single wheel corner.
 * The wheel sits centered at (0, 0, 0) in spinGroup-local space, rotating around the X axis.
 * `side = -1` (Left wheels, face outward toward -X), `side = +1` (Right wheels, face outward toward +X).
 */
export function buildWheelRimDesigns(
  side: -1 | 1,
  wheelRimMat: THREE.MeshToonMaterial,
  outlineMat: THREE.LineBasicMaterial
): ProceduralWheelRimRig {
  const group = new THREE.Group();
  group.name = 'proceduralRimGroup';

  const grad3 = getToonGradientMap();
  const grad2 = getTwoBandGradientMap();

  const polishMat = new THREE.MeshToonMaterial({
    color: 0xd9dfe6,
    gradientMap: grad3,
    side: THREE.DoubleSide,
  });
  const darkInnerMat = new THREE.MeshToonMaterial({
    color: 0x1e222a,
    gradientMap: grad2,
    side: THREE.DoubleSide,
  });
  const goldAccentMat = new THREE.MeshToonMaterial({
    color: 0xcfa23e,
    gradientMap: grad3,
    side: THREE.DoubleSide,
  });

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>([polishMat, darkInnerMat, goldAccentMat]);

  const mkMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    outlineDeg = 28
  ): THREE.Mesh => {
    ownedGeos.add(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    if (outlineDeg > 0) addRimOutline(m, outlineMat, ownedGeos, outlineDeg);
    return m;
  };

  // Orient every wheel cleanly so local +X points OUTWARD from car center
  const faceGroup = new THREE.Group();
  if (side < 0) {
    faceGroup.rotation.y = Math.PI;
  }
  group.add(faceGroup);

  const halfW = RIM_WIDTH * 0.5;
  const outerFaceX = halfW - 0.008;

  // Shared inner dark wheel barrel so zero empty see-through gap inside tire
  const buildBarrel = (lipMat: THREE.Material, lipDepth: number): THREE.Group => {
    const bg = new THREE.Group();
    const barrelGeo = new THREE.CylinderGeometry(RIM_RADIUS * 0.99, RIM_RADIUS * 0.99, RIM_WIDTH, 24, 1, true);
    barrelGeo.rotateZ(Math.PI * 0.5);
    bg.add(mkMesh(barrelGeo, darkInnerMat, 45));

    // Outer lip ring
    const lipGeo = new THREE.TorusGeometry(RIM_RADIUS * 0.935, 0.017, 8, 28);
    lipGeo.rotateY(Math.PI * 0.5);
    const lip = mkMesh(lipGeo, lipMat, 36);
    lip.position.x = outerFaceX;
    bg.add(lip);

    // Stepped deep dish sleeve
    const stepGeo = new THREE.CylinderGeometry(RIM_RADIUS * 0.89, RIM_RADIUS * 0.87, lipDepth, 24, 1, true);
    stepGeo.rotateZ(Math.PI * 0.5);
    const step = mkMesh(stepGeo, lipMat, 48);
    step.position.x = outerFaceX - lipDepth * 0.5;
    bg.add(step);

    // Inner back wall behind spokes
    const backGeo = new THREE.CircleGeometry(RIM_RADIUS * 0.87, 20);
    backGeo.rotateY(Math.PI * 0.5);
    const back = mkMesh(backGeo, darkInnerMat, 0);
    back.position.x = -halfW * 0.45;
    bg.add(back);

    return bg;
  };

  // Shared center hub + 5 lug nuts
  const buildCenterHub = (
    hubX: number,
    capMat: THREE.Material,
    lugColor = true
  ): THREE.Group => {
    const hg = new THREE.Group();
    const hubGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.048, 12);
    hubGeo.rotateZ(Math.PI * 0.5);
    const hub = mkMesh(hubGeo, capMat, 28);
    hub.position.x = hubX;
    hg.add(hub);

    if (lugColor) {
      const lugGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.022, 6);
      lugGeo.rotateZ(Math.PI * 0.5);
      ownedGeos.add(lugGeo);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const lug = new THREE.Mesh(lugGeo, polishMat);
        lug.position.set(hubX + 0.02, Math.cos(a) * 0.038, Math.sin(a) * 0.038);
        hg.add(lug);
      }
    }
    return hg;
  };

  // ------------------------------------------------------------------
  // 1. TE37 6-SPOKE (thick concave forged 6-spoke + concave lip)
  // ------------------------------------------------------------------
  const te37Group = new THREE.Group();
  te37Group.add(buildBarrel(wheelRimMat, 0.065));
  te37Group.add(buildCenterHub(outerFaceX - 0.055, wheelRimMat, true));

  const teSpokeGeo = new THREE.BoxGeometry(0.028, RIM_RADIUS * 0.72, 0.058);
  ownedGeos.add(teSpokeGeo);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.x = angle;
    const spoke = new THREE.Mesh(teSpokeGeo, wheelRimMat);
    // Concave angle from center hub outward to barrel lip
    spoke.position.set(outerFaceX - 0.032, RIM_RADIUS * 0.52, 0);
    spoke.rotation.z = -0.18;
    spoke.castShadow = true;
    addRimOutline(spoke, outlineMat, ownedGeos, 24);
    holder.add(spoke);
    te37Group.add(holder);
  }
  faceGroup.add(te37Group);

  // ------------------------------------------------------------------
  // 2. BBS MESH (classic Y-mesh multi-spoke + polished lip + gold hex cap)
  // ------------------------------------------------------------------
  const bbsGroup = new THREE.Group();
  bbsGroup.add(buildBarrel(polishMat, 0.072));

  // Mesh center face backing ring
  const bbsCenterGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.032, 16);
  bbsCenterGeo.rotateZ(Math.PI * 0.5);
  const bbsCenter = mkMesh(bbsCenterGeo, wheelRimMat, 28);
  bbsCenter.position.x = outerFaceX - 0.055;
  bbsGroup.add(bbsCenter);

  // Hex center cap
  const hexCapGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.034, 6);
  hexCapGeo.rotateZ(Math.PI * 0.5);
  const hexCap = mkMesh(hexCapGeo, goldAccentMat, 24);
  hexCap.position.x = outerFaceX - 0.032;
  bbsGroup.add(hexCap);

  const ySpokeGeo = new THREE.BoxGeometry(0.02, RIM_RADIUS * 0.64, 0.017);
  ownedGeos.add(ySpokeGeo);
  for (let i = 0; i < 8; i++) {
    const baseAngle = (i / 8) * Math.PI * 2;
    for (const sgn of [-1, 1] as const) {
      const holder = new THREE.Group();
      holder.rotation.x = baseAngle;
      const spoke = new THREE.Mesh(ySpokeGeo, wheelRimMat);
      spoke.position.set(outerFaceX - 0.048, RIM_RADIUS * 0.52, sgn * 0.032);
      spoke.rotation.x = sgn * 0.24;
      spoke.rotation.z = -0.06;
      addRimOutline(spoke, outlineMat, ownedGeos, 32);
      holder.add(spoke);
      bbsGroup.add(holder);
    }
  }
  faceGroup.add(bbsGroup);

  // ------------------------------------------------------------------
  // 3. WORK MEISTER 5-SPOKE (chunky 5-spoke deep-dish drift rim!)
  // ------------------------------------------------------------------
  const meisterGroup = new THREE.Group();
  meisterGroup.add(buildBarrel(polishMat, 0.115)); // extra wide deep dish lip!
  meisterGroup.add(buildCenterHub(outerFaceX - 0.088, wheelRimMat, true));

  const mSpokeGeo = new THREE.BoxGeometry(0.034, RIM_RADIUS * 0.68, 0.068);
  ownedGeos.add(mSpokeGeo);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.x = angle;
    const spoke = new THREE.Mesh(mSpokeGeo, wheelRimMat);
    spoke.position.set(outerFaceX - 0.075, RIM_RADIUS * 0.49, 0);
    spoke.rotation.z = -0.08;
    spoke.castShadow = true;
    addRimOutline(spoke, outlineMat, ownedGeos, 24);
    holder.add(spoke);
    meisterGroup.add(holder);
  }

  // Exposed dish bolts around the perimeter
  const boltGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.015, 5);
  boltGeo.rotateZ(Math.PI * 0.5);
  ownedGeos.add(boltGeo);
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2;
    const bolt = new THREE.Mesh(boltGeo, polishMat);
    bolt.position.set(outerFaceX - 0.06, Math.cos(a) * (RIM_RADIUS * 0.83), Math.sin(a) * (RIM_RADIUS * 0.83));
    meisterGroup.add(bolt);
  }
  faceGroup.add(meisterGroup);

  // ------------------------------------------------------------------
  // 4. TURBOFAN (flat retro aerodynamic disc cover + cooling vanes + centerlock)
  // ------------------------------------------------------------------
  const turboGroup = new THREE.Group();
  turboGroup.add(buildBarrel(wheelRimMat, 0.04));

  const discGeo = new THREE.CylinderGeometry(RIM_RADIUS * 0.90, RIM_RADIUS * 0.94, 0.036, 24);
  discGeo.rotateZ(Math.PI * 0.5);
  const disc = mkMesh(discGeo, wheelRimMat, 30);
  disc.position.x = outerFaceX - 0.005;
  turboGroup.add(disc);

  // Center raised turbofan ring
  const ringGeo = new THREE.TorusGeometry(RIM_RADIUS * 0.56, 0.014, 8, 24);
  ringGeo.rotateY(Math.PI * 0.5);
  const ring = mkMesh(ringGeo, darkInnerMat, 36);
  ring.position.x = outerFaceX + 0.014;
  turboGroup.add(ring);

  // Radial cooling vane fin slots
  const vaneGeo = new THREE.BoxGeometry(0.018, RIM_RADIUS * 0.28, 0.024);
  ownedGeos.add(vaneGeo);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.x = a;
    const vane = new THREE.Mesh(vaneGeo, darkInnerMat);
    vane.position.set(outerFaceX + 0.016, RIM_RADIUS * 0.72, 0);
    vane.rotation.x = 0.28;
    turboGroup.add(vane);
    turboGroup.add(holder);
  }

  // Centerlock nut
  const lockGeo = new THREE.CylinderGeometry(0.032, 0.04, 0.042, 6);
  lockGeo.rotateZ(Math.PI * 0.5);
  const lock = mkMesh(lockGeo, goldAccentMat, 22);
  lock.position.x = outerFaceX + 0.022;
  turboGroup.add(lock);

  faceGroup.add(turboGroup);

  const setDesign = (design: RimId) => {
    group.visible = design !== 'stock';
    te37Group.visible = design === 'te37';
    bbsGroup.visible = design === 'bbs';
    meisterGroup.visible = design === 'meister';
    turboGroup.visible = design === 'turbofan';
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
  };

  return { group, setDesign, dispose };
}
