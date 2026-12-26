import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildProceduralPartsRig, type AeroPartsRig } from './parts';
import { buildWheelRimDesigns, type ProceduralWheelRimRig } from './rims';
import {
  getToonGradientMap,
  getTwoBandGradientMap,
} from './toon';
import { RC_CAR_LENGTH, type BuildConfig } from './types';

export interface CornerWheelRig {
  pivot: THREE.Group;
  steerGroup: THREE.Group;
  spinGroup: THREE.Group;
  stockRimMeshes: THREE.Mesh[];
  customRim: ProceduralWheelRimRig;
  baseX: number;
  baseZ: number;
  tireRadius: number;
  side: -1 | 1;
  isFront: boolean;
}

export interface PermanentGlbCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelCount: number;
  rcScale: number;
  exhaustTipPositions: THREE.Vector3[];
  rearTireLocalPositions: THREE.Vector3[];
  applyColor: (hex: string) => void;
  applyWheelColor: (hex: string) => void;
  applyParts: (cfg: BuildConfig) => void;
  applyFitment: (cfg: BuildConfig) => void;
  setScaleMode: (mode: 'garage' | 'rc') => void;
  setRevVibration: (amount: number, timeSec: number) => void;
  setDriveMotion: (steerAngle: number, wheelSpin: number, pitch: number, roll: number) => void;
  dispose: () => void;
}

export const PERMANENT_GLB_URL = '/models/R0JJ9OLK2RFGAJSBV0XC3JIAA.glb';

const GLASS_RE = /window_glass|glass|window|windshield|windscreen|kaca|glazing|visor/i;
const LIGHT_GLASS_RE = /lights_glass|headlight_glass|lamp_glass/i;
const BODY_PAINT_RE = /car_body_paint|carpaint|body.?paint|body_number_paint/i;
const TIRE_RE = /tyre|tire|rubber|tread|\bban\b/i;
const UNDERCARRIAGE_RE = /undercarriage|suspension|underbody|floor|chassis/i;
const WHEEL_PART_MAT_RE = /tarmac_tyre|tarmac_wheel|tyre|tire|wheel|rim|\bdisc\b|discs|caliper/i;
const NON_OUTLINE_RE = /tyre_tread|tire_tread|tread/i;

function stripAndDisposeOriginalMaps(mat: THREE.Material | undefined) {
  if (!mat) return;
  const std = mat as THREE.MeshStandardMaterial & {
    aoMap?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
    bumpMap?: THREE.Texture | null;
  };
  const maps: Array<THREE.Texture | null | undefined> = [
    std.map, std.normalMap, std.roughnessMap, std.metalnessMap,
    std.emissiveMap, std.aoMap, std.alphaMap, std.bumpMap,
  ];
  for (const tex of maps) {
    if (tex) tex.dispose();
  }
  std.map = null; std.normalMap = null; std.roughnessMap = null; std.metalnessMap = null;
  std.emissiveMap = null; std.aoMap = null; std.alphaMap = null; std.bumpMap = null;
  std.needsUpdate = true;
}

function getMatName(mat: THREE.Material | undefined): string {
  return (mat?.name || '').toLowerCase();
}

function getMeshCombinedName(mesh: THREE.Mesh, mat: THREE.Material | undefined): string {
  return `${mesh.name || ''} ${mesh.parent?.name || ''} ${getMatName(mat)}`.toLowerCase();
}

function getTriangleCount(geo: THREE.BufferGeometry): number {
  if (geo.index) return geo.index.count / 3;
  return geo.attributes.position ? geo.attributes.position.count / 3 : 0;
}

function splitStockWingGeometry(
  mesh: THREE.Mesh,
  rootInverse: THREE.Matrix4
): { mainGeo: THREE.BufferGeometry | null; wingGeo: THREE.BufferGeometry | null } {
  const geo = mesh.geometry;
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const posAttr = nonIdx.attributes.position;
  const normAttr = nonIdx.attributes.normal;

  const matToRoot = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
  const normalMat = new THREE.Matrix3().getNormalMatrix(matToRoot);

  const mainPos: number[] = [];
  const mainNorm: number[] = [];
  const wingPos: number[] = [];
  const wingNorm: number[] = [];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i += 3) {
    v0.fromBufferAttribute(posAttr, i).applyMatrix4(matToRoot);
    v1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(matToRoot);
    v2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(matToRoot);

    // Exact GLB measurement: trunk deck maxY=0.839 at z>1.78, wing uprights begin at y>0.842
    const avgY = (v0.y + v1.y + v2.y) / 3;
    const avgZ = (v0.z + v1.z + v2.z) / 3;
    const avgX = Math.abs((v0.x + v1.x + v2.x) / 3);
    const isWing = avgY > 0.842 && avgZ > 1.785 && avgX < 0.79;
    const pArr = isWing ? wingPos : mainPos;
    const nArr = isWing ? wingNorm : mainNorm;

    pArr.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    if (normAttr) {
      n0.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
      n1.fromBufferAttribute(normAttr, i + 1).applyMatrix3(normalMat).normalize();
      n2.fromBufferAttribute(normAttr, i + 2).applyMatrix3(normalMat).normalize();
      nArr.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
    }
  }

  if (nonIdx !== geo) nonIdx.dispose();

  const buildGeo = (pos: number[], norm: number[]): THREE.BufferGeometry | null => {
    if (pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    else g.computeVertexNormals();
    return g;
  };

  return {
    mainGeo: buildGeo(mainPos, mainNorm),
    wingGeo: buildGeo(wingPos, wingNorm),
  };
}

function splitGeometryByWheelQuadrant(
  mesh: THREE.Mesh,
  rootInverse: THREE.Matrix4
): Array<THREE.BufferGeometry | null> {
  const geo = mesh.geometry;
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const posAttr = nonIdx.attributes.position;
  const normAttr = nonIdx.attributes.normal;

  const matToRoot = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
  const buckets: Array<{ pos: number[]; norm: number[] }> = [
    { pos: [], norm: [] },
    { pos: [], norm: [] },
    { pos: [], norm: [] },
    { pos: [], norm: [] },
  ];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const normalMat = new THREE.Matrix3().getNormalMatrix(matToRoot);

  for (let i = 0; i < posAttr.count; i += 3) {
    v0.fromBufferAttribute(posAttr, i).applyMatrix4(matToRoot);
    v1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(matToRoot);
    v2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(matToRoot);

    const q = ((v0.z + v1.z + v2.z) / 3 >= 0 ? 2 : 0) + ((v0.x + v1.x + v2.x) / 3 >= 0 ? 1 : 0);
    const b = buckets[q];
    b.pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);

    if (normAttr) {
      n0.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
      n1.fromBufferAttribute(normAttr, i + 1).applyMatrix3(normalMat).normalize();
      n2.fromBufferAttribute(normAttr, i + 2).applyMatrix3(normalMat).normalize();
      b.norm.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
    }
  }

  if (nonIdx !== geo) nonIdx.dispose();

  return buckets.map((b) => {
    if (b.pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    if (b.norm.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    else g.computeVertexNormals();
    return g;
  });
}

export function loadPermanentGlbCar(
  url: string,
  initialConfig: BuildConfig,
  onProgress?: (percent: number) => void
): Promise<PermanentGlbCarRig> {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        try {
          const rig = buildPermanentRig(gltf.scene, initialConfig);
          resolve(rig);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Gagal memproses model .GLB.'));
        }
      },
      (event) => {
        if (onProgress && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      },
      (error) => {
        console.error('GLTFLoader load error:', error);
        reject(new Error('Gagal memuat file model .GLB dari server.'));
      }
    );
  });
}

function buildPermanentRig(rawScene: THREE.Group, initialConfig: BuildConfig): PermanentGlbCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const grad3 = getToonGradientMap();
  const grad2 = getTwoBandGradientMap();
  const outlineMat = new THREE.LineBasicMaterial({ color: 0x111111 });

  const windowGlassMat = new THREE.MeshToonMaterial({
    color: 0x1c2128,
    gradientMap: grad2,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const lightGlassMat = new THREE.MeshBasicMaterial({
    color: 0xe6ecf2,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // mesh_0 (Main Body Paint)
  const bodyPaintMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(initialConfig.color),
    gradientMap: grad3,
    side: THREE.DoubleSide,
  });

  // mesh_14 & procedural rims
  const wheelRimMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(initialConfig.wheelColor),
    gradientMap: grad3,
    side: THREE.DoubleSide,
  });

  // mesh_12 & mesh_13 tires locked matte black #1c1c1e
  const tireMat = new THREE.MeshToonMaterial({
    color: 0x1c1c1e,
    gradientMap: grad2,
    side: THREE.DoubleSide,
  });

  const ownedMaterials = new Set<THREE.Material>([
    outlineMat,
    windowGlassMat,
    lightGlassMat,
    bodyPaintMat,
    wheelRimMat,
    tireMat,
  ]);
  const ownedGeometries = new Set<THREE.BufferGeometry>();

  // 1. Box3 Auto-Orient, Auto-Scale (~4.4 units) & Auto-Ground (y = 0)
  rawScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(rawScene);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  if (rawSize.x > rawSize.z * 1.15) {
    rawScene.rotation.y = Math.PI * 0.5;
  }

  rawScene.updateMatrixWorld(true);
  const orientBox = new THREE.Box3().setFromObject(rawScene);
  const orientSize = orientBox.getSize(new THREE.Vector3());
  const scaleFactor = 4.4 / Math.max(orientSize.z, orientSize.x, 0.001);

  rawScene.scale.multiplyScalar(scaleFactor);
  rawScene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(rawScene);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  const scaledSize = scaledBox.getSize(new THREE.Vector3());

  rawScene.position.x -= scaledCenter.x;
  rawScene.position.z -= scaledCenter.z;
  rawScene.position.y -= scaledBox.min.y;
  bodyGroup.add(rawScene);
  root.updateMatrixWorld(true);

  // 2. Contact shadow beneath car
  const carShadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 28),
    new THREE.MeshBasicMaterial({
      color: 0x161920,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  );
  carShadow.rotation.x = -Math.PI * 0.5;
  carShadow.scale.set(scaledSize.x * 0.56, scaledSize.z * 0.53, 1);
  carShadow.position.y = 0.015;
  root.add(carShadow);
  ownedGeometries.add(carShadow.geometry);
  ownedMaterials.add(carShadow.material as THREE.Material);

  // 3. Collect meshes & process materials/splits
  const allMeshes: THREE.Mesh[] = [];
  rawScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) allMeshes.push(obj);
  });

  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const stockWingMeshes: THREE.Mesh[] = [];
  let mainBodyMeshRef: THREE.Mesh | null = null;

  interface WheelItem {
    geo: THREE.BufferGeometry;
    mat: THREE.Material;
    outline: boolean;
    kind: 'tire' | 'rim' | 'disc' | 'caliper';
  }
  const wheelBucketMeshes: WheelItem[][] = [[], [], [], []];
  const tireContactShadows: THREE.Mesh[] = [];

  for (const mesh of allMeshes) {
    const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const origMat = origMats[0];
    const matName = getMatName(origMat);
    const combined = getMeshCombinedName(mesh, origMat);

    for (const m of origMats) stripAndDisposeOriginalMaps(m);

    if (LIGHT_GLASS_RE.test(combined)) {
      mesh.material = lightGlassMat;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      continue;
    }

    if (GLASS_RE.test(combined)) {
      mesh.material = windowGlassMat;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      continue;
    }

    if (BODY_PAINT_RE.test(combined)) {
      if (matName.includes('car_body_paint')) {
        const { mainGeo, wingGeo } = splitStockWingGeometry(mesh, rootInverse);
        if (mainGeo && wingGeo) {
          ownedGeometries.add(mainGeo);
          ownedGeometries.add(wingGeo);

          const mainMesh = new THREE.Mesh(mainGeo, bodyPaintMat);
          mainMesh.castShadow = true;
          mainMesh.receiveShadow = true;
          const mainEdges = new THREE.EdgesGeometry(mainGeo, 26);
          mainMesh.add(new THREE.LineSegments(mainEdges, outlineMat));
          ownedGeometries.add(mainEdges);
          bodyGroup.add(mainMesh);
          mainBodyMeshRef = mainMesh;

          const wingMesh = new THREE.Mesh(wingGeo, bodyPaintMat);
          wingMesh.castShadow = true;
          wingMesh.receiveShadow = true;
          const wingEdges = new THREE.EdgesGeometry(wingGeo, 26);
          wingMesh.add(new THREE.LineSegments(wingEdges, outlineMat));
          ownedGeometries.add(wingEdges);
          bodyGroup.add(wingMesh);
          stockWingMeshes.push(wingMesh);

          mesh.visible = false;
          continue;
        }
      }

      mesh.material = bodyPaintMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (getTriangleCount(mesh.geometry) <= 65000) {
        const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
        mesh.add(new THREE.LineSegments(edgesGeo, outlineMat));
        ownedGeometries.add(edgesGeo);
      }
      continue;
    }

    if (WHEEL_PART_MAT_RE.test(matName) || WHEEL_PART_MAT_RE.test(mesh.name || '')) {
      let targetMat: THREE.Material;
      let kind: WheelItem['kind'];

      if (TIRE_RE.test(combined) || mesh.name === 'mesh_12' || mesh.name === 'mesh_13') {
        targetMat = tireMat;
        kind = 'tire';
      } else if (/caliper/i.test(combined)) {
        targetMat = new THREE.MeshToonMaterial({ color: 0xd93838, gradientMap: grad2, side: THREE.DoubleSide });
        ownedMaterials.add(targetMat);
        kind = 'caliper';
      } else if (/disc/i.test(combined)) {
        targetMat = new THREE.MeshToonMaterial({ color: 0x6b7380, gradientMap: grad2, side: THREE.DoubleSide });
        ownedMaterials.add(targetMat);
        kind = 'disc';
      } else {
        targetMat = wheelRimMat;
        kind = 'rim';
      }

      const parts = splitGeometryByWheelQuadrant(mesh, rootInverse);
      const shouldOutline = !NON_OUTLINE_RE.test(combined);
      parts.forEach((g, qi) => {
        if (g) {
          wheelBucketMeshes[qi].push({ geo: g, mat: targetMat, outline: shouldOutline, kind });
          ownedGeometries.add(g);
        }
      });

      mesh.visible = false;
      continue;
    }

    let convertedMat: THREE.Material;
    if (/lights_satin/i.test(matName)) {
      convertedMat = new THREE.MeshToonMaterial({ color: 0xcf2f34, gradientMap: grad2, side: THREE.DoubleSide });
    } else if (/lights_pod/i.test(matName)) {
      convertedMat = new THREE.MeshToonMaterial({ color: 0x353b45, gradientMap: grad2, side: THREE.DoubleSide });
    } else if (/shiny_metal/i.test(matName)) {
      convertedMat = new THREE.MeshToonMaterial({ color: 0x9aa3af, gradientMap: grad3, side: THREE.DoubleSide });
    } else if (UNDERCARRIAGE_RE.test(combined) || /matt|grills|cabin/i.test(matName)) {
      convertedMat = new THREE.MeshToonMaterial({ color: 0x20242b, gradientMap: grad2, side: THREE.DoubleSide });
    } else {
      convertedMat = new THREE.MeshToonMaterial({ color: 0x2a2f38, gradientMap: grad3, side: THREE.DoubleSide });
    }
    ownedMaterials.add(convertedMat);

    if (matName === 'matt') {
      const { mainGeo, wingGeo } = splitStockWingGeometry(mesh, rootInverse);
      if (mainGeo && wingGeo) {
        ownedGeometries.add(mainGeo);
        ownedGeometries.add(wingGeo);

        const mainMesh = new THREE.Mesh(mainGeo, convertedMat);
        mainMesh.castShadow = true;
        mainMesh.receiveShadow = true;
        const mainEdges = new THREE.EdgesGeometry(mainGeo, 26);
        mainMesh.add(new THREE.LineSegments(mainEdges, outlineMat));
        ownedGeometries.add(mainEdges);
        bodyGroup.add(mainMesh);

        const wingMesh = new THREE.Mesh(wingGeo, convertedMat);
        wingMesh.castShadow = true;
        wingMesh.receiveShadow = true;
        const wingEdges = new THREE.EdgesGeometry(wingGeo, 26);
        wingMesh.add(new THREE.LineSegments(wingEdges, outlineMat));
        ownedGeometries.add(wingEdges);
        bodyGroup.add(wingMesh);
        stockWingMeshes.push(wingMesh);

        mesh.visible = false;
        continue;
      }
    }

    mesh.material = convertedMat;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const triCount = getTriangleCount(mesh.geometry);
    if (triCount > 0 && triCount <= 25000 && !/cabin/i.test(matName)) {
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
      mesh.add(new THREE.LineSegments(edgesGeo, outlineMat));
      ownedGeometries.add(edgesGeo);
    }
  }

  // 4. Build 4 hierarchical wheel rigs: pivot (camber/offset) -> steerGroup (FL/FR steer + caliper) -> spinGroup (spin + tire + rim)
  const cornerWheels: CornerWheelRig[] = [];
  const rearTireLocalPositions: THREE.Vector3[] = [];
  const tireShadowMat = new THREE.MeshBasicMaterial({
    color: 0x111317,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  ownedMaterials.add(tireShadowMat);

  wheelBucketMeshes.forEach((items, qi) => {
    if (items.length === 0) return;

    const qBox = new THREE.Box3();
    for (const it of items) {
      it.geo.computeBoundingBox();
      if (it.geo.boundingBox) qBox.union(it.geo.boundingBox);
    }
    const qCenter = qBox.getCenter(new THREE.Vector3());
    const qSize = qBox.getSize(new THREE.Vector3());
    const tireRadius = qCenter.y > 0.15 ? qCenter.y : 0.308;
    const side: -1 | 1 = qi % 2 === 0 ? -1 : 1;
    const isFront = qi < 2;

    const pivot = new THREE.Group();
    pivot.position.set(qCenter.x, 0, qCenter.z);
    root.add(pivot);

    // Steer group sits at wheel hub center (0, tireRadius, 0)
    const steerGroup = new THREE.Group();
    steerGroup.position.set(0, tireRadius, 0);
    pivot.add(steerGroup);

    // Spin group rotates around local X axis!
    const spinGroup = new THREE.Group();
    steerGroup.add(spinGroup);

    const stockRimMeshes: THREE.Mesh[] = [];

    for (const it of items) {
      // Shift geometry into hub-local coordinates so spinning rotates strictly around wheel center!
      it.geo.translate(-qCenter.x, -tireRadius, -qCenter.z);
      const m = new THREE.Mesh(it.geo, it.mat);
      m.castShadow = true;
      m.receiveShadow = true;
      if (it.outline && getTriangleCount(it.geo) <= 12000) {
        const edgesGeo = new THREE.EdgesGeometry(it.geo, 30);
        m.add(new THREE.LineSegments(edgesGeo, outlineMat));
        ownedGeometries.add(edgesGeo);
      }

      if (it.kind === 'caliper') {
        steerGroup.add(m); // Brake calipers never spin!
      } else {
        spinGroup.add(m);
        if (it.kind === 'rim') stockRimMeshes.push(m);
      }
    }

    // Procedural custom rim designs (TE37, BBS Mesh, Work Meister 5-Spoke, Turbofan)
    const customRim = buildWheelRimDesigns(side, wheelRimMat, outlineMat);
    spinGroup.add(customRim.group);

    const tShadow = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(0.24, qSize.z * 0.38), 16),
      tireShadowMat
    );
    tShadow.rotation.x = -Math.PI * 0.5;
    tShadow.position.set(qCenter.x, 0.017, qCenter.z);
    root.add(tShadow);
    tireContactShadows.push(tShadow);
    ownedGeometries.add(tShadow.geometry);

    if (!isFront) {
      rearTireLocalPositions.push(new THREE.Vector3(qCenter.x, 0.08, qCenter.z));
    }

    cornerWheels.push({
      pivot,
      steerGroup,
      spinGroup,
      stockRimMeshes,
      customRim,
      baseX: qCenter.x,
      baseZ: qCenter.z,
      tireRadius,
      side,
      isFront,
    });
  });

  // 5. Measure exact Box3().setFromObject(mesh_0) in bodyGroup local space
  //    so every bodykit lip, skirt, overfender, canard & rod anchors flush!
  bodyGroup.updateMatrixWorld(true);
  const bodyBox = mainBodyMeshRef
    ? new THREE.Box3().setFromObject(mainBodyMeshRef)
    : scaledBox.clone();
  const aeroRig: AeroPartsRig = buildProceduralPartsRig(bodyBox, bodyPaintMat, outlineMat);
  bodyGroup.add(aeroRig.group);

  let exhaustTipPositions = aeroRig.getExhaustTips(initialConfig.exhaust);

  const applyColor = (hex: string) => {
    bodyPaintMat.color.set(hex);
    bodyPaintMat.needsUpdate = true;
  };

  const applyWheelColor = (hex: string) => {
    wheelRimMat.color.set(hex);
    wheelRimMat.needsUpdate = true;
  };

  const applyParts = (cfg: BuildConfig) => {
    // Stock wing shows ONLY when wing === 'stock'
    const showStockWing = cfg.wing === 'stock';
    stockWingMeshes.forEach((m) => {
      m.visible = showStockWing;
    });

    aeroRig.setBodyKit(cfg.bodyKit);
    aeroRig.setHood(cfg.hood);
    aeroRig.setRoofSpoiler(cfg.roofSpoiler);
    aeroRig.setWing(cfg.wing);
    aeroRig.setExhaust(cfg.exhaust);
    aeroRig.setBanner(cfg.banner);
    exhaustTipPositions = aeroRig.getExhaustTips(cfg.exhaust);

    // Swap wheel rim designs cleanly (stock mesh_14 vs procedural TE37 / BBS / Meister / Turbofan)
    const isStockRim = cfg.rimDesign === 'stock';
    cornerWheels.forEach((cw) => {
      cw.stockRimMeshes.forEach((rm) => {
        rm.visible = isStockRim;
      });
      cw.customRim.setDesign(cfg.rimDesign);
    });
  };

  const applyFitment = (cfg: BuildConfig) => {
    bodyGroup.position.y = cfg.rideHeightMm / 1000;
    const camberRad = THREE.MathUtils.degToRad(Math.abs(cfg.camberDeg));
    const offsetMeters = cfg.wheelOffsetMm / 1000;

    cornerWheels.forEach((cw, i) => {
      const nextX = cw.baseX + cw.side * offsetMeters;
      cw.pivot.position.x = nextX;
      cw.pivot.rotation.z = cw.side < 0 ? -camberRad : camberRad;
      if (tireContactShadows[i]) {
        tireContactShadows[i].position.x = nextX;
      }
    });
  };

  const setRevVibration = (amount: number, timeSec: number) => {
    bodyGroup.position.x = Math.sin(timeSec * 85) * amount * 0.011;
    bodyGroup.rotation.z = Math.sin(timeSec * 62) * amount * 0.012;
    bodyGroup.rotation.x = Math.cos(timeSec * 48) * amount * 0.007;
  };

  const setDriveMotion = (steerAngle: number, wheelSpin: number, pitch: number, roll: number) => {
    bodyGroup.rotation.x = pitch;
    bodyGroup.rotation.z = roll;
    cornerWheels.forEach((cw) => {
      cw.spinGroup.rotation.x = wheelSpin;
      if (cw.isFront) {
        cw.steerGroup.rotation.y = steerAngle;
      }
    });
  };

  applyParts(initialConfig);

  // Exact Box3 auto-scaling measurement for 3:10 RC Arena (length = 1.334 unit, ground y = 0)
  root.updateMatrixWorld(true);
  const fullCarBox = new THREE.Box3().setFromObject(root);
  const fullCarSize = fullCarBox.getSize(new THREE.Vector3());
  const rcScale = RC_CAR_LENGTH / Math.max(fullCarSize.z, fullCarSize.x, 0.001);

  const setScaleMode = (scaleMode: 'garage' | 'rc') => {
    root.scale.setScalar(scaleMode === 'rc' ? rcScale : 1);
  };

  const dispose = () => {
    aeroRig.dispose();
    cornerWheels.forEach((cw) => cw.customRim.dispose());
    root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
      }
    });
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
  };

  return {
    root,
    bodyGroup,
    wheelCount: cornerWheels.length,
    rcScale,
    get exhaustTipPositions() {
      return exhaustTipPositions;
    },
    rearTireLocalPositions,
    applyColor,
    applyWheelColor,
    applyParts,
    applyFitment,
    setScaleMode,
    setRevVibration,
    setDriveMotion,
    dispose,
  };
}
