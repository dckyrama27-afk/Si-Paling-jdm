import * as THREE from 'three';

export const INK_COLOR = 0x111317;

let cachedGradientMap: THREE.DataTexture | null = null;
let cachedTwoBandMap: THREE.DataTexture | null = null;
let cachedInkBackMat: THREE.MeshBasicMaterial | null = null;
let cachedInkLineMat: THREE.LineBasicMaterial | null = null;

/**
 * 3-step sharp anime cel-shading gradient map (NearestFilter, zero smooth blend).
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (!cachedGradientMap) {
    // 3 sharp levels: crisp shadow (108), midtone (192), bright highlight (255)
    const data = new Uint8Array([
      110, 110, 110, 255,
      192, 192, 192, 255,
      255, 255, 255, 255,
    ]);
    const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    cachedGradientMap = tex;
  }
  return cachedGradientMap;
}

/**
 * 2-step ultra-crisp cel gradient map for small props / tires / decals.
 */
export function getTwoBandGradientMap(): THREE.DataTexture {
  if (!cachedTwoBandMap) {
    const data = new Uint8Array([
      128, 128, 128, 255,
      255, 255, 255, 255,
    ]);
    const tex = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    cachedTwoBandMap = tex;
  }
  return cachedTwoBandMap;
}

export function getInkBackMaterial(): THREE.MeshBasicMaterial {
  if (!cachedInkBackMat) {
    cachedInkBackMat = new THREE.MeshBasicMaterial({
      color: INK_COLOR,
      side: THREE.BackSide,
    });
  }
  return cachedInkBackMat;
}

export function getInkLineMaterial(): THREE.LineBasicMaterial {
  if (!cachedInkLineMat) {
    cachedInkLineMat = new THREE.LineBasicMaterial({
      color: INK_COLOR,
    });
  }
  return cachedInkLineMat;
}

export function createToonMaterial(
  color: THREE.ColorRepresentation,
  options: {
    map?: THREE.Texture | null;
    twoBand?: boolean;
    side?: THREE.Side;
    transparent?: boolean;
    opacity?: number;
    polygonOffset?: boolean;
  } = {}
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: options.twoBand ? getTwoBandGradientMap() : getToonGradientMap(),
    map: options.map ?? null,
    side: options.side ?? THREE.FrontSide,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    polygonOffset: options.polygonOffset ?? false,
    polygonOffsetFactor: options.polygonOffset ? -1 : 0,
    polygonOffsetUnits: options.polygonOffset ? -1 : 0,
  });
}

/**
 * Expands a cloned BufferGeometry slightly along averaged smooth vertex normals
 * to create a razor-clean inverted-hull ink outline without split seam gaps.
 */
function buildExpandedHullGeometry(source: THREE.BufferGeometry, thickness: number): THREE.BufferGeometry {
  const geo = source.clone();
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const pos = geo.attributes.position;
  // Average normals by quantized position so sharp box edges extrude seamlessly
  const avg = new Map<string, THREE.Vector3>();
  const norm = geo.attributes.normal;
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 2000)}_${Math.round(pos.getY(i) * 2000)}_${Math.round(pos.getZ(i) * 2000)}`;

  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let v = avg.get(k);
    if (!v) {
      v = new THREE.Vector3();
      avg.set(k, v);
    }
    v.x += norm.getX(i);
    v.y += norm.getY(i);
    v.z += norm.getZ(i);
  }
  for (const v of avg.values()) {
    if (v.lengthSq() > 1e-8) v.normalize();
  }
  for (let i = 0; i < pos.count; i++) {
    const v = avg.get(key(i))!;
    pos.setXYZ(
      i,
      pos.getX(i) + v.x * thickness,
      pos.getY(i) + v.y * thickness,
      pos.getZ(i) + v.z * thickness
    );
  }
  pos.needsUpdate = true;
  return geo;
}

/**
 * Adds FR Legends style bold black ink outline (inverted hull + optional crisp crease edges)
 * directly as children of the mesh so transforms always stay synced.
 */
export function addInkOutline(
  mesh: THREE.Mesh,
  thickness = 0.016,
  edgeThresholdDeg = 28
): THREE.Mesh {
  if (thickness > 0) {
    const hullGeo = buildExpandedHullGeometry(mesh.geometry, thickness);
    const hull = new THREE.Mesh(hullGeo, getInkBackMaterial());
    hull.name = 'inkHull';
    hull.castShadow = false;
    hull.receiveShadow = false;
    mesh.add(hull);
  }

  if (edgeThresholdDeg > 0 && edgeThresholdDeg < 180) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, edgeThresholdDeg);
    const lines = new THREE.LineSegments(edges, getInkLineMaterial());
    lines.name = 'inkLines';
    mesh.add(lines);
  }

  return mesh;
}

/**
 * Adds only crisp crease edge lines (useful for flat planes or garage walls/tiles).
 */
export function addInkEdgesOnly(mesh: THREE.Mesh, edgeThresholdDeg = 25): THREE.Mesh {
  const edges = new THREE.EdgesGeometry(mesh.geometry, edgeThresholdDeg);
  const lines = new THREE.LineSegments(edges, getInkLineMaterial());
  lines.name = 'inkLines';
  mesh.add(lines);
  return mesh;
}

/**
 * Creates a clean matte dark cartoon window texture with iconic diagonal white glare stripes.
 */
export function createAnimeWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  // Matte dark blue-slate glass base
  ctx.fillStyle = '#242d3a';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle darker upper tint band
  ctx.fillStyle = '#1b222c';
  ctx.fillRect(0, 0, 256, 36);

  // Iconic FR Legends diagonal solid white glare slashes
  ctx.fillStyle = 'rgba(244, 248, 252, 0.72)';
  ctx.beginPath();
  ctx.moveTo(34, 128);
  ctx.lineTo(82, 0);
  ctx.lineTo(106, 0);
  ctx.lineTo(58, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(244, 248, 252, 0.55)';
  ctx.beginPath();
  ctx.moveTo(74, 128);
  ctx.lineTo(122, 0);
  ctx.lineTo(132, 0);
  ctx.lineTo(84, 128);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a crisp Japanese street banner texture for the rear window.
 */
export function createRearBannerTexture(text: string, sub: string, accentHex = '#6ee08e'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 112);

  // Solid angled sticker tape strip with bold black ink outline
  ctx.fillStyle = '#111317';
  ctx.fillRect(18, 12, 476, 88);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 18, 464, 76);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 42px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 48);

  ctx.fillStyle = accentHex;
  ctx.font = '700 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(sub, 256, 80);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
