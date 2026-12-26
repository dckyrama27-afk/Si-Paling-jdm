import * as THREE from 'three';
import { addInkEdgesOnly, addInkOutline, createToonMaterial } from './toon';

export type TunePartKind = 'body' | 'wheel' | 'wing' | 'paint';
export type DriverActionMode = 'idle' | 'drop' | 'pit' | 'walkback';

export interface DriverAnimOutput {
  carLiftY: number;
  carOffsetX: number; // world-space offset applied while carrying car into start line
  carOffsetZ: number;
  carBodyBounceY: number;
  carBodyRoll: number;
  carBodyPitch: number;
  controlsLocked: boolean;
  soundCue: 'none' | 'land' | 'ratchet' | 'click';
}

export interface FullBodyDriverRig {
  group: THREE.Group;
  mode: DriverActionMode;
  setPlacement: (x: number, z: number, baseRotY: number) => void;
  playDrop: (carX: number, carZ: number, carHeading: number) => void;
  playPit: (carX: number, carZ: number, carHeading: number) => void;
  cancel: () => void;
  update: (
    dt: number,
    elapsed: number,
    carX: number,
    carZ: number,
    throttleAmount: number,
    steerAngle: number,
    driftSlip: number
  ) => DriverAnimOutput;
  dispose: () => void;
}

export interface WorkbenchMechanicOutput {
  carBodyBounceY: number;
  carBodyRoll: number;
  carBodyPitch: number;
  soundCue: 'none' | 'ratchet' | 'click';
}

export interface WorkbenchMechanicRig {
  group: THREE.Group;
  mode: 'idle' | 'tune';
  playTune: (part: TunePartKind) => void;
  cancel: () => void;
  update: (dt: number) => WorkbenchMechanicOutput;
  dispose: () => void;
}

/**
 * Exact 1 unit = 1 meter RC Silvia S15 (3:10 scale) contact landmarks in car local space:
 * (Local -Z = front, +Z = rear, +X = right, -X = left)
 */
const CAR_RC = {
  bodyHalfW: 0.255,
  bodyGripY: 0.260,
  wheelOuterX: 0.252,
  wheelHubY: 0.092,
  frontAxleZ: -0.371,
  rearAxleZ: 0.342,
  trunkY: 0.252,
  trunkZ: 0.576,
  frontBumperX: 0.220,
  frontBumperY: 0.110,
  frontBumperZ: -0.580,
  roofY: 0.386,
} as const;

// Reusable scratch vectors (ZERO GC in render loop!)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPerp = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vKnee = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _DOWN = new THREE.Vector3(0, -1, 0);

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function easeInCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c;
}

function createRadioScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0e1918';
  ctx.fillRect(0, 0, 64, 48);
  ctx.fillStyle = '#6ee08e';
  ctx.fillRect(6, 8, 52, 8);
  ctx.fillRect(6, 22, 34, 6);
  ctx.fillStyle = '#f5c842';
  ctx.fillRect(6, 34, 44, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWatchFaceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = '#6ee08e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, 32);
  ctx.lineTo(32, 16);
  ctx.moveTo(32, 32);
  ctx.lineTo(44, 38);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Exact 2-bone analytical IK solver in a parent joint frame.
 * Guarantees upper segment (length L1) connects root -> joint, and lower segment (L2)
 * connects joint -> target with ZERO gaps or floating segments!
 */
interface TwoBoneLimb {
  root: THREE.Group;   // positioned at shoulder / hip socket
  upper: THREE.Mesh;   // cylinder oriented along -Y, height = L1, pivot at top
  joint: THREE.Group;  // positioned at exact elbow / knee end of upper
  lower: THREE.Mesh;   // cylinder oriented along -Y, height = L2, pivot at top
  end: THREE.Group;    // positioned at exact wrist / ankle end of lower
  L1: number;
  L2: number;
}

function solveTwoBone(
  limb: TwoBoneLimb,
  targetInRootParent: THREE.Vector3,
  poleHintInRootParent: THREE.Vector3
) {
  _vTarget.subVectors(targetInRootParent, limb.root.position);
  let dist = _vTarget.length();
  const maxReach = (limb.L1 + limb.L2) * 0.992;
  const minReach = Math.abs(limb.L1 - limb.L2) + 0.02;
  if (dist < 1e-4) {
    _vDir.set(0, -1, 0);
    dist = minReach;
  } else {
    _vDir.copy(_vTarget).divideScalar(dist);
    dist = Math.max(minReach, Math.min(maxReach, dist));
  }

  // Cosine law for shoulder/hip offset angle
  const cosA = THREE.MathUtils.clamp(
    (limb.L1 * limb.L1 + dist * dist - limb.L2 * limb.L2) / (2 * limb.L1 * dist),
    -1,
    1
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Project pole vector perpendicular to target direction
  _vPole.copy(poleHintInRootParent);
  const dot = _vPole.dot(_vDir);
  _vPerp.copy(_vPole).addScaledVector(_vDir, -dot);
  if (_vPerp.lengthSq() < 1e-6) {
    _vPerp.set(0, 0, 1);
    const d2 = _vPerp.dot(_vDir);
    _vPerp.addScaledVector(_vDir, -d2);
    if (_vPerp.lengthSq() < 1e-6) _vPerp.set(1, 0, 0);
  }
  _vPerp.normalize();

  // Joint (elbow/knee) position relative to root socket
  _vKnee.copy(_vDir).multiplyScalar(cosA * limb.L1).addScaledVector(_vPerp, sinA * limb.L1);
  // Clamped end target relative to root socket
  _vA.copy(_vDir).multiplyScalar(dist);

  // Align upper bone from root -> joint
  _vB.copy(_vKnee).normalize();
  limb.upper.quaternion.setFromUnitVectors(_DOWN, _vB);
  limb.joint.position.copy(_vKnee);

  // Align lower bone from joint -> target
  _vB.subVectors(_vA, _vKnee);
  const lowerLen = _vB.length();
  if (lowerLen > 1e-4) _vB.divideScalar(lowerLen);
  else _vB.set(0, -1, 0);
  limb.lower.quaternion.setFromUnitVectors(_DOWN, _vB);
  limb.end.position.copy(_vA);
}

function buildMiniTool(
  kind: 'hex' | 'screw' | 'brush',
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  handleMat: THREE.Material,
  metalMat: THREE.Material,
  accentMat: THREE.Material,
  bristleMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  // Exact 0.18 m total length (handle 0.09 m Ø0.025 m + shaft 0.09 m)
  const hGeo = trackGeo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.090, 10));
  const grip = new THREE.Mesh(hGeo, handleMat);
  grip.castShadow = true;
  addInkOutline(grip, 0.0022, 32);
  g.add(grip);

  const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.013, 0.011, 0.014, 10)), accentMat);
  collar.position.y = -0.044;
  g.add(collar);

  const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0032, 0.0028, 0.088, 6)), metalMat);
  shaft.position.y = -0.090;
  g.add(shaft);

  if (kind === 'hex') {
    const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.016, 6)), accentMat);
    tip.position.y = -0.130;
    g.add(tip);
    // Point hex tip along -X so it aligns straight into wheel hubs
    g.rotation.z = -Math.PI * 0.5;
  } else if (kind === 'screw') {
    const tip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.014, 0.0025)), metalMat);
    tip.position.y = -0.132;
    g.add(tip);
  } else {
    const ferrule = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.008, 0.022, 8)), metalMat);
    ferrule.position.y = -0.092;
    const bristles = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.011, 0.036, 8)), bristleMat);
    bristles.rotation.x = Math.PI;
    bristles.position.y = -0.120;
    g.add(ferrule, bristles);
  }

  return g;
}

function buildRealisticHandMesh(
  side: -1 | 1,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  skinMat: THREE.Material,
  cuffMat: THREE.Material
): { group: THREE.Group; fingerPivot: THREE.Group } {
  // Real human scale: palm 0.105 + fingers 0.085 = 0.190 m, width 0.090 m, wrist Ø0.060 m
  const group = new THREE.Group();
  const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.033, 0.030, 0.034, 10)), cuffMat);
  cuff.position.y = 0.012;
  addInkOutline(cuff, 0.0022, 34);
  group.add(cuff);

  const palm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.102, 0.088)), skinMat);
  palm.position.set(0, -0.052, 0);
  palm.castShadow = true;
  addInkOutline(palm, 0.0024, 30);
  group.add(palm);

  const fingerPivot = new THREE.Group();
  fingerPivot.position.set(0, -0.100, 0);
  group.add(fingerPivot);
  for (let i = 0; i < 4; i++) {
    const fz = -0.032 + i * 0.021;
    const flen = i === 1 || i === 2 ? 0.082 : i === 0 ? 0.072 : 0.062;
    const f = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, flen, 0.017)), skinMat);
    f.position.set(0, -flen * 0.5, fz);
    addInkEdgesOnly(f, 30);
    fingerPivot.add(f);
  }

  const thumb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.020, 0.058, 0.020)), skinMat);
  thumb.position.set(side * -0.008, -0.062, -0.048);
  thumb.rotation.x = 0.35;
  addInkEdgesOnly(thumb, 30);
  group.add(thumb);

  return { group, fingerPivot };
}

/**
 * Full-body articulated cel-shaded RC Driver (EXACT standing height 1.70 m).
 * All limbs use exact 2-bone IK from hip/shoulder sockets so ZERO parts ever detach or float!
 * Handles:
 *  - Standing idle at driver stand with animated RC pistol-grip transmitter
 *  - `playDrop()`: walks to Start line, crouches down with connected arms gripping S15,
 *    lowers car flush onto y = 0, releases, stands up, and walks smoothly back!
 *  - `playPit()`: walks right beside the car, crouches, steadies roof with left hand,
 *    tightens front & rear wheel hubs with a 0.18 m hex driver in right hand, walks back!
 */
export function buildFullBodyDriverRig(): FullBodyDriverRig {
  const group = new THREE.Group();
  group.name = 'rcFullBodyDriver';

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>();
  const ownedTex = new Set<THREE.Texture>();
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.add(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.add(m); return m; };
  const trackTex = <T extends THREE.Texture>(t: T): T => { ownedTex.add(t); return t; };

  const skinMat = trackMat(createToonMaterial(0xf0c29e, { twoBand: true }));
  const hairMat = trackMat(createToonMaterial(0x1f222a, { twoBand: true }));
  const hoodieMat = trackMat(createToonMaterial(0x283649, { twoBand: true }));
  const hoodieAccentMat = trackMat(createToonMaterial(0x6ee08e, { twoBand: true }));
  const whiteMat = trackMat(createToonMaterial(0xf4f6f8, { twoBand: true }));
  const pantsMat = trackMat(createToonMaterial(0x1f2632, { twoBand: true }));
  const cuffMat = trackMat(createToonMaterial(0x151922, { twoBand: true }));
  const sneakerRedMat = trackMat(createToonMaterial(0xd93838, { twoBand: true }));
  const capMat = trackMat(createToonMaterial(0x1b2029, { twoBand: true }));
  const eyeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x111317 }));
  const radioBodyMat = trackMat(createToonMaterial(0x1c2028, { twoBand: true }));
  const radioMetalMat = trackMat(createToonMaterial(0x9ca6b5, { twoBand: true }));
  const radioLedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff4757 }));
  const toolRedMat = trackMat(createToonMaterial(0xd93838, { twoBand: true }));
  const watchTex = trackTex(createWatchFaceTexture());
  const radioScreenTex = trackTex(createRadioScreenTexture());
  const radioScreenMat = trackMat(new THREE.MeshBasicMaterial({ map: radioScreenTex }));

  const shadow = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.32, 18)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x111317, transparent: true, opacity: 0.34, depthWrite: false }))
  );
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = 0.004;
  group.add(shadow);

  // Pelvis root positioned in driver local space (`y = 0.90 m` standing!)
  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.set(0, 0.90, 0);
  group.add(pelvisPivot);

  const pelvisMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.31, 0.13, 0.18)), pantsMat);
  pelvisMesh.position.set(0, 0.015, 0);
  pelvisMesh.castShadow = true;
  addInkOutline(pelvisMesh, 0.0045, 30);
  pelvisPivot.add(pelvisMesh);

  const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.325, 0.036, 0.195)), cuffMat);
  belt.position.set(0, 0.062, 0);
  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.038, 0.018)), hoodieAccentMat);
  buckle.position.set(0, 0.062, 0.098);
  pelvisPivot.add(belt, buckle);

  // Create connected 2-bone IK leg (thigh 0.44 + calf 0.37 + ankle->sole 0.09 = 0.90 m exact!)
  const makeLeg = (side: -1 | 1): TwoBoneLimb => {
    const L1 = 0.44;
    const L2 = 0.37;
    const root = new THREE.Group();
    root.position.set(side * 0.115, 0, 0);
    group.add(root);

    const upperGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.072, L1, 10));
    upperGeo.translate(0, -L1 * 0.5, 0);
    const upper = new THREE.Mesh(upperGeo, pantsMat);
    upper.castShadow = true;
    addInkOutline(upper, 0.004, 34);
    root.add(upper);

    const joint = new THREE.Group();
    const kneeCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 10, 8)), pantsMat);
    addInkOutline(kneeCap, 0.0035, 34);
    joint.add(kneeCap);
    root.add(joint);

    const lowerGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.054, L2, 10));
    lowerGeo.translate(0, -L2 * 0.5, 0);
    const lower = new THREE.Mesh(lowerGeo, pantsMat);
    lower.castShadow = true;
    addInkOutline(lower, 0.004, 34);
    joint.add(lower);

    const end = new THREE.Group();
    root.add(end);
    // Sneaker sole bottom lies EXACTLY at y = -0.09 inside ankle `end` group
    const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.056, 0.052, 0.048, 10)), cuffMat);
    cuff.position.y = 0.014;
    const upperShoe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.105, 0.064, 0.20)), sneakerRedMat);
    upperShoe.position.set(0, -0.026, 0.022);
    upperShoe.castShadow = true;
    addInkOutline(upperShoe, 0.0035, 30);
    const toe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.106, 0.040, 0.072)), whiteMat);
    toe.position.set(0, -0.040, 0.128);
    const sole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.114, 0.032, 0.255)), whiteMat);
    sole.position.set(0, -0.074, 0.040);
    sole.castShadow = true;
    addInkOutline(sole, 0.0035, 30);
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.110, 0.016, 0.11)), hoodieAccentMat);
    stripe.position.set(0, -0.026, 0.018);
    end.add(cuff, upperShoe, toe, sole, stripe);

    return { root, upper, joint, lower, end, L1, L2 };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Torso (anchored directly on pelvisPivot!)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.07, 0);
  pelvisPivot.add(torsoPivot);

  const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.41, 0.21)), hoodieMat);
  chest.position.set(0, 0.205, 0);
  chest.castShadow = true;
  addInkOutline(chest, 0.005, 30);
  torsoPivot.add(chest);

  const chestBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.368, 0.055, 0.216)), hoodieAccentMat);
  chestBand.position.set(0, 0.25, 0);
  const zipper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.39, 0.014)), whiteMat);
  zipper.position.set(0, 0.20, 0.108);
  const hoodFold = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.09, 0.12)), hoodieMat);
  hoodFold.position.set(0, 0.39, -0.095);
  addInkEdgesOnly(hoodFold, 32);
  torsoPivot.add(chestBand, zipper, hoodFold);

  // Create connected 2-bone IK arms (anchored directly inside torsoPivot shoulders!)
  // Adult human arm: upper 0.30 m + forearm 0.27 m = 0.57 m shoulder-to-wrist!
  const makeArm = (side: -1 | 1): { limb: TwoBoneLimb; hand: THREE.Group; fingerPivot: THREE.Group; watch?: THREE.Group } => {
    const L1 = 0.30;
    const L2 = 0.27;
    const root = new THREE.Group();
    root.position.set(side * 0.215, 0.355, 0);
    torsoPivot.add(root);

    const shoulderCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 10, 8)), hoodieMat);
    shoulderCap.castShadow = true;
    addInkOutline(shoulderCap, 0.0035, 34);
    root.add(shoulderCap);

    const upperGeo = trackGeo(new THREE.CylinderGeometry(0.058, 0.048, L1, 10));
    upperGeo.translate(0, -L1 * 0.5, 0);
    const upper = new THREE.Mesh(upperGeo, hoodieMat);
    upper.castShadow = true;
    addInkOutline(upper, 0.0035, 34);
    root.add(upper);

    const joint = new THREE.Group();
    const elbowCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.048, 10, 8)), hoodieMat);
    addInkOutline(elbowCap, 0.003, 34);
    joint.add(elbowCap);
    root.add(joint);

    const lowerGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.036, L2, 10));
    lowerGeo.translate(0, -L2 * 0.5, 0);
    const lower = new THREE.Mesh(lowerGeo, hoodieMat);
    lower.castShadow = true;
    addInkOutline(lower, 0.0032, 34);
    joint.add(lower);

    const end = new THREE.Group();
    root.add(end);

    const builtHand = buildRealisticHandMesh(side, trackGeo, skinMat, whiteMat);
    end.add(builtHand.group);

    let watch: THREE.Group | undefined;
    if (side === -1) {
      watch = new THREE.Group();
      const strap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.018, 12)), cuffMat);
      const face = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 12)),
        trackMat(new THREE.MeshBasicMaterial({ map: watchTex }))
      );
      face.rotation.z = Math.PI * 0.5;
      face.position.set(-0.034, 0, 0);
      watch.position.y = 0.045;
      watch.add(strap, face);
      end.add(watch);
    }

    return {
      limb: { root, upper, joint, lower, end, L1, L2 },
      hand: builtHand.group,
      fingerPivot: builtHand.fingerPivot,
      watch,
    };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Hex driver held in right hand during `pit` repair (0.18 m exact!)
  const pitHexTool = buildMiniTool('hex', trackGeo, toolRedMat, radioMetalMat, hoodieAccentMat, whiteMat);
  pitHexTool.position.set(0, -0.085, 0.018);
  pitHexTool.visible = false;
  rightArm.hand.add(pitHexTool);

  // Pistol-grip RC Transmitter (always attached either in front hands OR clipped to belt hip!)
  const radioPivot = new THREE.Group();
  const txBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.044, 0.14)), radioBodyMat);
  txBase.position.set(0, -0.05, 0.01);
  addInkOutline(txBase, 0.003, 30);
  const txGrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.125, 0.055)), radioBodyMat);
  txGrip.position.set(0, 0.01, -0.01);
  txGrip.rotation.x = -0.15;
  addInkEdgesOnly(txGrip, 30);
  const txTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.085, 0.155)), radioBodyMat);
  txTop.position.set(0, 0.095, 0.02);
  txTop.castShadow = true;
  addInkOutline(txTop, 0.003, 30);
  const txScreen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.062, 0.045)), radioScreenMat);
  txScreen.rotation.x = -Math.PI * 0.36;
  txScreen.position.set(0, 0.132, -0.022);
  const txLed = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.008, 8, 8)), radioLedMat);
  txLed.position.set(0.028, 0.142, 0.05);
  const txStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.094, 0.016, 0.08)), hoodieAccentMat);
  txStrip.position.set(0, 0.095, 0.045);
  const antenna = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.004, 0.007, 0.24, 6)), radioMetalMat);
  antenna.position.set(0, 0.245, 0.065);
  antenna.rotation.x = 0.14;
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0.058, 0.088, 0.03);
  const steerWheel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 14)), cuffMat);
  steerWheel.rotation.z = Math.PI * 0.5;
  const wheelSpoke = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.056, 0.012)), hoodieAccentMat);
  wheelPivot.add(steerWheel, wheelSpoke);
  const triggerPivot = new THREE.Group();
  triggerPivot.position.set(0, 0.045, 0.032);
  const trigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.028, 0.012)), radioLedMat);
  trigger.position.set(0, -0.014, 0.008);
  triggerPivot.add(trigger);
  radioPivot.add(txBase, txGrip, txTop, txScreen, txLed, txStrip, antenna, wheelPivot, triggerPivot);
  radioPivot.position.set(0, 0.16, 0.30);
  torsoPivot.add(radioPivot);

  // Head + Anime Hair + Cap (top of cap hits EXACT 1.70 m standing!)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.41, 0);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.085, 10)), skinMat);
  neck.position.set(0, 0.04, 0);
  headPivot.add(neck);
  const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.20, 0.21, 0.20)), skinMat);
  head.position.set(0, 0.175, 0);
  head.castShadow = true;
  addInkOutline(head, 0.005, 28);
  headPivot.add(head);

  for (const sx of [-0.046, 0.046]) {
    const eye = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.024, 0.034, 0.01)), eyeMat);
    eye.position.set(sx, 0.175, 0.102);
    const brow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.01, 0.01)), hairMat);
    brow.position.set(sx, 0.204, 0.103);
    const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.048, 0.034)), skinMat);
    ear.position.set(sx * 2.42, 0.168, -0.008);
    headPivot.add(eye, brow, ear);
  }
  const hairBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.214, 0.15, 0.095)), hairMat);
  hairBack.position.set(0, 0.185, -0.068);
  const hairLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.12, 0.16)), hairMat);
  hairLeft.position.set(-0.102, 0.20, -0.018);
  const hairRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.12, 0.16)), hairMat);
  hairRight.position.set(0.102, 0.20, -0.018);
  const capCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.222, 0.095, 0.224)), capMat);
  capCrown.position.set(0, 0.272, 0);
  capCrown.castShadow = true;
  addInkOutline(capCrown, 0.0045, 28);
  const capBadge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.038, 0.012)), hoodieAccentMat);
  capBadge.position.set(0, 0.268, 0.114);
  const capVisor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.204, 0.018, 0.135)), capMat);
  capVisor.position.set(0, 0.232, 0.145);
  capVisor.rotation.x = 0.12;
  addInkEdgesOnly(capVisor, 30);
  headPivot.add(hairBack, hairLeft, hairRight, capCrown, capBadge, capVisor);

  // IK target scratch vectors in `group` and `torsoPivot` local space
  const footL = new THREE.Vector3(-0.115, 0.09, 0);
  const footR = new THREE.Vector3(0.115, 0.09, 0);
  const poleKnee = new THREE.Vector3(0, 0, 1);
  const poleElbowL = new THREE.Vector3(-0.8, -0.4, -0.6);
  const poleElbowR = new THREE.Vector3(0.8, -0.4, -0.6);
  const handTargetL = new THREE.Vector3();
  const handTargetR = new THREE.Vector3();

  // State
  let mode: DriverActionMode = 'idle';
  let timer = 0;
  let duration = 1;
  let landCueFired = false;
  let ratchetIdx = 0;
  let bounceY = 0;
  let bounceVel = 0;

  let standX = 5.0;
  let standZ = 2.4;
  let standRotY = 1.48;
  let actionCarX = 8.4;
  let actionCarZ = 2.8;
  let actionCarHeading = 0;
  let walkStartX = 5.0;
  let walkStartZ = 2.4;
  let walkPhase = 0;

  let torsoYaw = 0;
  let headYaw = 0;
  let leanRoll = 0;
  let radioPitch = 0;

  const setPlacement = (x: number, z: number, rotY: number) => {
    standX = x;
    standZ = z;
    standRotY = rotY;
    if (mode === 'idle') {
      group.position.set(x, 0, z);
      group.rotation.y = rotY;
    }
  };

  const applyStandingLegPose = (pelvisY: number, leftZ: number, rightZ: number, liftL = 0, liftR = 0) => {
    leftLeg.root.position.set(-0.115, pelvisY, 0);
    rightLeg.root.position.set(0.115, pelvisY, 0);
    footL.set(-0.115, 0.09 + liftL, leftZ);
    footR.set(0.115, 0.09 + liftR, rightZ);
    solveTwoBone(leftLeg, footL, poleKnee);
    solveTwoBone(rightLeg, footR, poleKnee);
    leftLeg.end.rotation.set(0, 0, 0);
    rightLeg.end.rotation.set(0, 0, 0);
  };

  const playDrop = (carX: number, carZ: number, carHeading: number) => {
    mode = 'drop';
    timer = 0;
    duration = 2.25;
    landCueFired = false;
    bounceY = 0;
    bounceVel = 0;
    actionCarX = carX;
    actionCarZ = carZ;
    actionCarHeading = carHeading;
    pitHexTool.visible = false;
    // Clip RC radio to hip belt while carrying car with both hands!
    radioPivot.position.set(-0.19, 0.06, 0.06);
    radioPivot.rotation.set(0.25, -0.5, 0.15);
    radioPivot.scale.setScalar(0.82);
  };

  const playPit = (carX: number, carZ: number, carHeading: number) => {
    mode = 'pit';
    timer = 0;
    duration = 1.95;
    ratchetIdx = 0;
    bounceY = 0;
    bounceVel = 0;
    actionCarX = carX;
    actionCarZ = carZ;
    actionCarHeading = carHeading;
    pitHexTool.visible = true;
    radioPivot.position.set(-0.19, 0.06, 0.06);
    radioPivot.rotation.set(0.25, -0.5, 0.15);
    radioPivot.scale.setScalar(0.82);
  };

  const cancel = () => {
    mode = 'idle';
    bounceY = 0;
    bounceVel = 0;
    pitHexTool.visible = false;
    radioPivot.position.set(0, 0.16, 0.30);
    radioPivot.rotation.set(0, 0, 0);
    radioPivot.scale.setScalar(1);
    group.position.set(standX, 0, standZ);
    group.rotation.y = standRotY;
    torsoPivot.rotation.set(0, 0, 0);
    headPivot.rotation.set(0, 0, 0);
    pelvisPivot.position.set(0, 0.90, 0);
  };

  const restoreRadioToHands = () => {
    pitHexTool.visible = false;
    radioPivot.position.set(0, 0.16, 0.30);
    radioPivot.rotation.set(0, 0, 0);
    radioPivot.scale.setScalar(1);
  };

  // Helper: map car-local coordinates into `torsoPivot` local space (so IK arms lock flush onto car!)
  const carLocalToDriverTorso = (
    cx: number,
    cy: number,
    cz: number,
    driverLocalX: number,
    pelvisY: number,
    torsoPitch: number,
    out: THREE.Vector3
  ) => {
    // When driver stands at car-local (driverLocalX, 0, 0) facing +X (drop) or -X (pit):
    const facingPlusX = driverLocalX < 0;
    const dx = cx - driverLocalX;
    const dz = cz;
    // In driver `group` space (driver faces +Z):
    const gz = facingPlusX ? dx : -dx;
    const gx = facingPlusX ? -dz : dz;
    const gy = cy;
    // Convert `group` space into `torsoPivot` local space (offset `(0, pelvisY + 0.07, 0)`, rotated around X by `torsoPitch`)
    const ty = gy - (pelvisY + 0.07);
    const tz = gz;
    const cp = Math.cos(-torsoPitch);
    const sp = Math.sin(-torsoPitch);
    out.set(gx, ty * cp - tz * sp, ty * sp + tz * cp);
  };

  const update = (
    dt: number,
    elapsed: number,
    carX: number,
    carZ: number,
    throttleAmount: number,
    steerAngle: number,
    driftSlip: number
  ): DriverAnimOutput => {
    const out: DriverAnimOutput = {
      carLiftY: 0,
      carOffsetX: 0,
      carOffsetZ: 0,
      carBodyBounceY: 0,
      carBodyRoll: 0,
      carBodyPitch: 0,
      controlsLocked: false,
      soundCue: 'none',
    };

    // Real-meter spring-damper suspension bounce
    bounceVel += (-bounceY * 140 - bounceVel * 11) * dt;
    bounceY += bounceVel * dt;
    if (Math.abs(bounceY) < 0.0005 && Math.abs(bounceVel) < 0.005) {
      bounceY = 0;
      bounceVel = 0;
    }
    out.carBodyBounceY = bounceY;

    const rightX = Math.cos(actionCarHeading);
    const rightZ = -Math.sin(actionCarHeading);

    if (mode === 'drop') {
      timer += dt;
      const p = Math.min(1, timer / duration);
      out.controlsLocked = p < 0.78;

      let localX = -0.48;
      let pelvisY = 0.88;
      let torsoPitch = 0.14;
      let stride = 0;
      let facingRotY = actionCarHeading + Math.PI * 0.5;

      if (p < 0.24) {
        // Phase 1: Walk in from left side carrying S15 against waist/hip!
        const w = easeOutCubic(p / 0.24);
        localX = THREE.MathUtils.lerp(-1.26, -0.48, w);
        const carryOffset = localX + 0.48;
        out.carOffsetX = rightX * carryOffset;
        out.carOffsetZ = rightZ * carryOffset;
        out.carLiftY = 0.40;
        pelvisY = 0.86 + Math.abs(Math.sin(p * Math.PI * 12)) * 0.025;
        torsoPitch = THREE.MathUtils.lerp(0.18, 0.56, w);
        stride = Math.sin(p * Math.PI * 12) * 0.22;
      } else if (p < 0.54) {
        // Phase 2: Crouch smoothly down & place S15 flush on y = 0!
        const c = easeInOutQuad((p - 0.24) / 0.30);
        localX = -0.48;
        out.carLiftY = THREE.MathUtils.lerp(0.40, 0.0, c);
        pelvisY = THREE.MathUtils.lerp(0.84, 0.44, c);
        torsoPitch = THREE.MathUtils.lerp(0.56, 1.02, c);
      } else if (p < 0.68) {
        // Phase 3: Touchdown bounce & release hands off the car body
        if (!landCueFired) {
          landCueFired = true;
          bounceVel = -0.34;
          out.soundCue = 'land';
        }
        const r = easeInOutQuad((p - 0.54) / 0.14);
        localX = -0.48;
        pelvisY = THREE.MathUtils.lerp(0.44, 0.56, r);
        torsoPitch = THREE.MathUtils.lerp(1.02, 0.72, r);
      } else {
        // Phase 4: Stand up & step back cleanly out of the driving lane!
        const u = easeInCubic((p - 0.68) / 0.32);
        localX = THREE.MathUtils.lerp(-0.48, -1.35, u);
        pelvisY = THREE.MathUtils.lerp(0.56, 0.90, Math.min(1, u * 1.4));
        torsoPitch = THREE.MathUtils.lerp(0.72, 0.08, Math.min(1, u * 1.4));
        stride = Math.sin((p - 0.68) * Math.PI * 10) * 0.20 * (1 - u * 0.5);
        facingRotY = THREE.MathUtils.lerp(
          actionCarHeading + Math.PI * 0.5,
          actionCarHeading - Math.PI * 0.5,
          Math.min(1, u * 1.2)
        );
        if (p > 0.88) {
          restoreRadioToHands();
        }
      }

      group.position.set(actionCarX + rightX * localX, 0, actionCarZ + rightZ * localX);
      group.rotation.y = facingRotY;
      pelvisPivot.position.set(0, pelvisY, 0);
      torsoPivot.rotation.set(torsoPitch, 0, 0);
      headPivot.rotation.set(0.35 - torsoPitch * 0.45, 0, 0);
      applyStandingLegPose(pelvisY, stride, -stride, Math.max(0, stride * 0.18), Math.max(0, -stride * 0.18));

      // Solve connected shoulders → elbows → hands touching S15 sides!
      if (p < 0.68) {
        const lift = p < 0.54 ? out.carLiftY : easeInOutQuad((p - 0.54) / 0.14) * 0.14;
        const spread = p < 0.54 ? 0 : easeInOutQuad((p - 0.54) / 0.14) * 0.08;
        carLocalToDriverTorso(-0.20 - spread, CAR_RC.bodyGripY + lift, -0.24, localX, pelvisY, torsoPitch, handTargetL);
        carLocalToDriverTorso(-0.20 - spread, CAR_RC.bodyGripY + lift, 0.24, localX, pelvisY, torsoPitch, handTargetR);
        leftArm.fingerPivot.rotation.z = p < 0.54 ? -0.25 : 0.2;
        rightArm.fingerPivot.rotation.z = p < 0.54 ? 0.25 : -0.2;
      } else {
        handTargetL.set(-0.22, 0.10, 0.14);
        handTargetR.set(0.22, 0.10, 0.14);
        leftArm.fingerPivot.rotation.z = 0;
        rightArm.fingerPivot.rotation.z = 0;
      }
      solveTwoBone(leftArm.limb, handTargetL, poleElbowL);
      solveTwoBone(rightArm.limb, handTargetR, poleElbowR);

      if (p >= 1) {
        restoreRadioToHands();
        walkStartX = group.position.x;
        walkStartZ = group.position.z;
        walkPhase = 0;
        mode = 'walkback';
      }
      return out;
    }

    if (mode === 'pit') {
      timer += dt;
      const p = Math.min(1, timer / duration);
      out.controlsLocked = p < 0.88;

      let localX = 0.48;
      let pelvisY = 0.88;
      let torsoPitch = 0.16;
      let stride = 0;
      const workWave = Math.sin(timer * 24);

      if (p < 0.18) {
        const w = easeOutCubic(p / 0.18);
        localX = THREE.MathUtils.lerp(1.22, 0.48, w);
        pelvisY = THREE.MathUtils.lerp(0.88, 0.45, w);
        torsoPitch = THREE.MathUtils.lerp(0.18, 0.94, w);
        stride = Math.sin(p * Math.PI * 14) * 0.18 * (1 - w);
      } else if (p < 0.80) {
        localX = 0.48;
        pelvisY = 0.45;
        torsoPitch = 0.94;
        if (Math.floor((p - 0.18) * 10) > ratchetIdx) {
          ratchetIdx = Math.floor((p - 0.18) * 10);
          out.soundCue = 'ratchet';
        }
        out.carBodyRoll = workWave * 0.015;
        out.carBodyPitch = Math.sin(timer * 16) * 0.010;
      } else {
        if (!landCueFired) {
          landCueFired = true;
          bounceVel = -0.24;
          out.soundCue = 'click';
        }
        const u = easeInCubic((p - 0.80) / 0.20);
        localX = THREE.MathUtils.lerp(0.48, 1.25, u);
        pelvisY = THREE.MathUtils.lerp(0.45, 0.90, u);
        torsoPitch = THREE.MathUtils.lerp(0.94, 0.08, u);
        stride = Math.sin((p - 0.80) * Math.PI * 12) * 0.18;
      }

      group.position.set(actionCarX + rightX * localX, 0, actionCarZ + rightZ * localX);
      group.rotation.y = actionCarHeading - Math.PI * 0.5;
      pelvisPivot.position.set(0, pelvisY, 0);
      torsoPivot.rotation.set(torsoPitch, 0, 0);
      headPivot.rotation.set(0.32 - torsoPitch * 0.38, 0, 0);
      applyStandingLegPose(pelvisY, stride, -stride, Math.max(0, stride * 0.18), Math.max(0, -stride * 0.18));

      // Left hand steadies the S15 roof/door frame; right hand holds 0.18 m hex driver onto wheel hubs!
      const wheelZ =
        p < 0.50
          ? THREE.MathUtils.lerp(CAR_RC.frontAxleZ, CAR_RC.rearAxleZ, easeInOutQuad(Math.max(0, (p - 0.20) / 0.30)))
          : CAR_RC.rearAxleZ;
      carLocalToDriverTorso(0.18, 0.32, 0.05, localX, pelvisY, torsoPitch, handTargetL);
      carLocalToDriverTorso(CAR_RC.wheelOuterX + 0.11, CAR_RC.wheelHubY + 0.04, wheelZ, localX, pelvisY, torsoPitch, handTargetR);
      solveTwoBone(leftArm.limb, handTargetL, poleElbowL);
      solveTwoBone(rightArm.limb, handTargetR, poleElbowR);
      pitHexTool.rotation.x = workWave * 1.4;

      if (p >= 1) {
        restoreRadioToHands();
        walkStartX = group.position.x;
        walkStartZ = group.position.z;
        walkPhase = 0;
        mode = 'walkback';
      }
      return out;
    }

    if (mode === 'walkback') {
      // Smoothly walk back to the designated driver stand spot with ZERO teleport pop!
      walkPhase += dt * 1.25;
      const w = easeInOutQuad(Math.min(1, walkPhase));
      const curX = THREE.MathUtils.lerp(walkStartX, standX, w);
      const curZ = THREE.MathUtils.lerp(walkStartZ, standZ, w);
      group.position.set(curX, 0, curZ);
      const moveAngle = Math.atan2(standX - walkStartX, standZ - walkStartZ);
      group.rotation.y = w < 0.8 ? moveAngle : THREE.MathUtils.lerp(moveAngle, standRotY, (w - 0.8) / 0.2);

      const stride = Math.sin(walkPhase * Math.PI * 5) * 0.20 * (1 - w * 0.6);
      pelvisPivot.position.set(0, 0.88 + Math.abs(stride) * 0.08, 0);
      torsoPivot.rotation.set(0.06, 0, 0);
      applyStandingLegPose(0.88 + Math.abs(stride) * 0.08, stride, -stride, Math.max(0, stride * 0.15), Math.max(0, -stride * 0.15));

      handTargetL.set(-0.085, 0.17, 0.30);
      handTargetR.set(0.085, 0.17, 0.30);
      solveTwoBone(leftArm.limb, handTargetL, poleElbowL);
      solveTwoBone(rightArm.limb, handTargetR, poleElbowR);

      if (walkPhase >= 1) {
        mode = 'idle';
        landCueFired = false;
        group.position.set(standX, 0, standZ);
        group.rotation.y = standRotY;
      }
      return out;
    }

    // IDLE: Standing at the driver stand holding animated RC transmitter & tracking the car!
    const angleToCar = Math.atan2(carX - standX, carZ - standZ);
    let relAngle = angleToCar - standRotY;
    while (relAngle > Math.PI) relAngle -= Math.PI * 2;
    while (relAngle < -Math.PI) relAngle += Math.PI * 2;

    const targetTorsoYaw = Math.max(-0.58, Math.min(0.58, relAngle * 0.58));
    const targetHeadYaw = Math.max(-0.72, Math.min(0.72, relAngle - targetTorsoYaw));

    torsoYaw += (targetTorsoYaw - torsoYaw) * (1 - Math.exp(-5.0 * dt));
    headYaw += (targetHeadYaw - headYaw) * (1 - Math.exp(-7.5 * dt));

    const dist = Math.hypot(carX - standX, carZ - standZ);
    const targetLookDown = Math.max(0.10, Math.min(0.46, Math.atan2(1.42, Math.max(1.2, dist))));
    const targetLean = -steerAngle * 0.095 - Math.sign(steerAngle) * driftSlip * 0.045;
    leanRoll += (targetLean - leanRoll) * (1 - Math.exp(-6.5 * dt));

    const sway = Math.sin(elapsed * 1.25) * 0.008;
    const pelvisY = 0.90 + Math.sin(elapsed * 2.1) * 0.006;
    pelvisPivot.position.set(sway, pelvisY, 0);
    torsoPivot.rotation.set(0, torsoYaw, leanRoll);
    headPivot.rotation.set(targetLookDown, headYaw, 0);

    const tapCycle = Math.max(0, Math.sin(elapsed * 2.9));
    const tap = tapCycle > 0.78 ? (tapCycle - 0.78) / 0.22 : 0;
    applyStandingLegPose(pelvisY, 0, tap * 0.02, 0, tap * 0.02);

    // Hands locked onto RC transmitter grip & wheel
    const targetRadioPitch = -throttleAmount * 0.09 + Math.sin(elapsed * 2.6) * 0.015;
    radioPitch += (targetRadioPitch - radioPitch) * (1 - Math.exp(-10 * dt));
    radioPivot.rotation.set(radioPitch, 0, -steerAngle * 0.14);
    wheelPivot.rotation.x = steerAngle * 1.9;
    triggerPivot.rotation.x = -throttleAmount * 0.55;

    handTargetL.set(-0.075, 0.175 + Math.sin(elapsed * 2.1) * 0.004, 0.30);
    handTargetR.set(0.075, 0.175 + steerAngle * 0.012, 0.30);
    solveTwoBone(leftArm.limb, handTargetL, poleElbowL);
    solveTwoBone(rightArm.limb, handTargetR, poleElbowR);

    return out;
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
  };

  return {
    group,
    get mode() { return mode; },
    setPlacement,
    playDrop,
    playPit,
    cancel,
    update,
    dispose,
  };
}

/**
 * Connected upper-body Hobbyist / Mechanic rig leaning in from the front edge (`+Z`)
 * of the Cutting Mat workbench (`1 unit = 1 meter`, ZERO floating hands!).
 * All upper arms (0.30 m), elbows, forearms (0.27 m), wrists, hands (0.19 m), and tools (0.18 m)
 * remain physically joined to a real hoodie torso & shoulders!
 *
 * Workbench S15 orientation (`carRotY = +Math.PI/2`):
 *   - Front-Left Wheel Hub:  world (-0.371, 0.092, +0.252)
 *   - Rear-Left Wheel Hub:   world (+0.342, 0.092, +0.252)
 *   - Trunk / Wing Mount:    world (+0.576, 0.252,  0.000)
 *   - Front Bumper Corner:   world (-0.580, 0.110, +0.220)
 *   - Roof Center:           world ( 0.000, 0.386,  0.000)
 */
export function buildWorkbenchMechanicRig(): WorkbenchMechanicRig {
  const group = new THREE.Group();
  group.name = 'workbenchMechanicRig';
  group.visible = false;

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>();
  const ownedTex = new Set<THREE.Texture>();
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.add(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.add(m); return m; };
  const trackTex = <T extends THREE.Texture>(t: T): T => { ownedTex.add(t); return t; };

  const skinMat = trackMat(createToonMaterial(0xf0c29e, { twoBand: true }));
  const hoodieMat = trackMat(createToonMaterial(0x283649, { twoBand: true }));
  const hoodieAccentMat = trackMat(createToonMaterial(0x6ee08e, { twoBand: true }));
  const whiteMat = trackMat(createToonMaterial(0xf4f6f8, { twoBand: true }));
  const cuffMat = trackMat(createToonMaterial(0x151922, { twoBand: true }));
  const metalMat = trackMat(createToonMaterial(0xbec6d2, { twoBand: true }));
  const redMat = trackMat(createToonMaterial(0xd93838, { twoBand: true }));
  const blueMat = trackMat(createToonMaterial(0x2e6bd9, { twoBand: true }));
  const bristleMat = trackMat(createToonMaterial(0xf5c842, { twoBand: true }));
  const watchTex = trackTex(createWatchFaceTexture());

  // Torso anchor sitting behind the front edge of the workbench (+Z facing -Z)
  const torsoPivot = new THREE.Group();
  group.add(torsoPivot);

  const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.42, 0.22)), hoodieMat);
  chest.position.set(0, -0.02, 0);
  chest.castShadow = true;
  addInkOutline(chest, 0.005, 30);
  torsoPivot.add(chest);

  const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.388, 0.055, 0.226)), hoodieAccentMat);
  stripe.position.set(0, 0.06, 0);
  const collar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.07, 12)), skinMat);
  collar.position.set(0, 0.21, 0);
  torsoPivot.add(stripe, collar);

  // Connected 2-bone arms attached directly to torsoPivot shoulders!
  const makeWbArm = (side: -1 | 1) => {
    const L1 = 0.32;
    const L2 = 0.28;
    const root = new THREE.Group();
    root.position.set(side * 0.22, 0.14, -0.03);
    torsoPivot.add(root);

    const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 10, 8)), hoodieMat);
    cap.castShadow = true;
    addInkOutline(cap, 0.0035, 34);
    root.add(cap);

    const upperGeo = trackGeo(new THREE.CylinderGeometry(0.060, 0.048, L1, 10));
    upperGeo.translate(0, -L1 * 0.5, 0);
    const upper = new THREE.Mesh(upperGeo, hoodieMat);
    upper.castShadow = true;
    addInkOutline(upper, 0.0035, 34);
    root.add(upper);

    const joint = new THREE.Group();
    const elbowCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.048, 10, 8)), hoodieMat);
    addInkOutline(elbowCap, 0.003, 34);
    joint.add(elbowCap);
    root.add(joint);

    const lowerGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.036, L2, 10));
    lowerGeo.translate(0, -L2 * 0.5, 0);
    const lower = new THREE.Mesh(lowerGeo, hoodieMat);
    lower.castShadow = true;
    addInkOutline(lower, 0.0032, 34);
    joint.add(lower);

    const end = new THREE.Group();
    root.add(end);

    const builtHand = buildRealisticHandMesh(side, trackGeo, skinMat, whiteMat);
    end.add(builtHand.group);

    if (side === -1) {
      const watch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.018, 12)), cuffMat);
      watch.position.y = 0.045;
      const face = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 12)),
        trackMat(new THREE.MeshBasicMaterial({ map: watchTex }))
      );
      face.rotation.z = Math.PI * 0.5;
      face.position.set(-0.034, 0.045, 0);
      end.add(watch, face);
    }

    return {
      limb: { root, upper, joint, lower, end, L1, L2 } as TwoBoneLimb,
      hand: builtHand.group,
    };
  };

  const leftArm = makeWbArm(-1);
  const rightArm = makeWbArm(1);

  // Tools attached to right hand (0.18 m exact!)
  const hexHolder = new THREE.Group();
  hexHolder.rotation.set(-Math.PI * 0.5, 0, 0); // maps -Y tool tip -> -Z straight into wheel hub!
  hexHolder.position.set(0, -0.075, -0.02);
  const hexTool = buildMiniTool('hex', trackGeo, redMat, metalMat, hoodieAccentMat, bristleMat);
  hexTool.rotation.set(0, 0, 0); // undo -X offset from buildMiniTool
  hexHolder.add(hexTool);
  const screwTool = buildMiniTool('screw', trackGeo, blueMat, metalMat, hoodieAccentMat, bristleMat);
  screwTool.position.set(0, -0.065, -0.02);
  const brushTool = buildMiniTool('brush', trackGeo, hoodieAccentMat, metalMat, cuffMat, bristleMat);
  brushTool.position.set(0, -0.065, -0.02);
  rightArm.hand.add(hexHolder, screwTool, brushTool);

  const showTool = (kind: 'hex' | 'screw' | 'brush') => {
    hexHolder.visible = kind === 'hex';
    screwTool.visible = kind === 'screw';
    brushTool.visible = kind === 'brush';
  };

  const poleL = new THREE.Vector3(-0.7, 0.3, 0.7);
  const poleR = new THREE.Vector3(0.7, 0.3, 0.7);
  const tgtL = new THREE.Vector3();
  const tgtR = new THREE.Vector3();

  let mode: 'idle' | 'tune' = 'idle';
  let tuneKind: TunePartKind = 'wheel';
  let timer = 0;
  let duration = 0.92;
  let ratchetIdx = 0;

  const playTune = (part: TunePartKind) => {
    mode = 'tune';
    tuneKind = part;
    timer = 0;
    duration = 0.92;
    ratchetIdx = 0;
    showTool(part === 'wheel' ? 'hex' : part === 'paint' ? 'brush' : 'screw');
    group.visible = true;
  };

  const cancel = () => {
    mode = 'idle';
    group.visible = false;
  };

  const update = (dt: number): WorkbenchMechanicOutput => {
    const out: WorkbenchMechanicOutput = {
      carBodyBounceY: 0,
      carBodyRoll: 0,
      carBodyPitch: 0,
      soundCue: 'none',
    };
    if (mode === 'idle') return out;

    timer += dt;
    const p = Math.min(1, timer / duration);
    const inOut =
      p < 0.24 ? easeOutCubic(p / 0.24) : p > 0.72 ? 1 - easeInCubic((p - 0.72) / 0.28) : 1;
    const workWave = Math.sin(timer * 24);

    if (p > 0.22 && p < 0.70 && Math.floor((p - 0.22) * 8) > ratchetIdx) {
      ratchetIdx = Math.floor((p - 0.22) * 8);
      out.soundCue = tuneKind === 'paint' ? 'click' : 'ratchet';
    }

    // Target X on front edge (`+Z`), keeping chest cleanly outside the wood desk edge (`z >= 0.70`)
    let anchorX = -0.34;
    let bodyZ = THREE.MathUtils.lerp(1.22, 0.74, inOut);
    let bodyY = THREE.MathUtils.lerp(0.18, 0.36, inOut);
    let leanX = -0.38;

    if (tuneKind === 'wheel') {
      anchorX = -0.36;
      leanX = -0.36;
      // Right hand hex driver touches exact front-left wheel hub (-0.371, 0.092, +0.252)
      tgtL.set(-0.22, -0.02, -0.44);
      tgtR.set(-0.02, -0.10, -0.38);
      hexTool.rotation.y = workWave * 1.45;
      out.carBodyRoll = inOut * workWave * 0.014;
    } else if (tuneKind === 'wing') {
      anchorX = 0.56;
      leanX = -0.58;
      // Right hand screwdriver reaches trunk deck (+0.576, 0.252, 0)
      tgtL.set(-0.20, 0.04, -0.46);
      tgtR.set(0.02, 0.08, -0.52);
      screwTool.rotation.y = workWave * 1.3;
      out.carBodyPitch = inOut * workWave * 0.012;
    } else if (tuneKind === 'paint') {
      anchorX = 0.0;
      leanX = -0.60;
      bodyY = THREE.MathUtils.lerp(0.18, 0.42, inOut);
      // Brush sweeps cleanly over S15 roof (0, 0.386, 0)
      const sweepX = Math.sin((p - 0.1) * Math.PI * 2.2) * 0.18;
      tgtL.set(-0.24, 0.06, -0.42);
      tgtR.set(sweepX, 0.14, -0.52);
      brushTool.rotation.z = Math.sin(timer * 16) * 0.35;
    } else {
      anchorX = -0.54;
      leanX = -0.36;
      // Bodykit/hood/exhaust: screwdriver touches front bumper corner (-0.580, 0.110, +0.220)
      tgtL.set(0.18, -0.02, -0.44);
      tgtR.set(-0.04, -0.04, -0.44);
      screwTool.rotation.y = workWave * 1.35;
      out.carBodyRoll = inOut * workWave * 0.012;
      out.carBodyPitch = inOut * Math.cos(timer * 18) * 0.008;
    }

    group.position.set(anchorX, bodyY, bodyZ);
    torsoPivot.rotation.set(leanX, 0, 0);
    solveTwoBone(leftArm.limb, tgtL, poleL);
    solveTwoBone(rightArm.limb, tgtR, poleR);

    if (p >= 1) {
      mode = 'idle';
      group.visible = false;
    }
    return out;
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
  };

  return { group, get mode() { return mode; }, playTune, cancel, update, dispose };
}
