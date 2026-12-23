import * as THREE from 'three';
import { addInkEdgesOnly, addInkOutline, createToonMaterial, INK_COLOR } from './toon';

export interface StudioRig {
  group: THREE.Group;
  dispose: () => void;
}

function createGarageFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d')!;

  // Clean light-gray anime garage concrete
  ctx.fillStyle = '#cfd4da';
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle flat tile grid seams (thin crisp dark gray)
  ctx.strokeStyle = 'rgba(26, 30, 36, 0.22)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 1024; i += 256) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 1024);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(1024, i);
    ctx.stroke();
  }

  // Faint comic floor scuff speckle accents
  ctx.fillStyle = 'rgba(130, 138, 148, 0.16)';
  for (let i = 0; i < 40; i++) {
    const x = (i * 197) % 980;
    const y = (i * 313) % 980;
    ctx.fillRect(x, y, 22 + (i % 14), 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createGarageWallSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 256);

  // Crisp comic rectangle banner with ink border
  ctx.fillStyle = '#181c24';
  ctx.fillRect(48, 34, 928, 188);
  ctx.strokeStyle = '#0e1014';
  ctx.lineWidth = 10;
  ctx.strokeRect(48, 34, 928, 188);

  // Mint green accent bar
  ctx.fillStyle = '#6ee08e';
  ctx.fillRect(68, 54, 16, 148);

  ctx.fillStyle = '#f5f7fa';
  ctx.font = '800 92px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SI PALING JDM', 112, 108);

  ctx.fillStyle = '#6ee08e';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('トウキョウ  ·  DRIFT & TUNING SPEC', 116, 174);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGarageWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Clean off-white / light-gray anime wall
  ctx.fillStyle = '#e7eaee';
  ctx.fillRect(0, 0, 1024, 512);

  // Lower dark-gray wainscot dado stripe
  ctx.fillStyle = '#bec5ce';
  ctx.fillRect(0, 360, 1024, 152);

  // Crisp black architectural accent stripe
  ctx.fillStyle = '#1b2029';
  ctx.fillRect(0, 352, 1024, 10);

  // Thin mint stripe above dado
  ctx.fillStyle = '#6ee08e';
  ctx.fillRect(0, 342, 1024, 6);

  // Vertical crisp black panel divider lines
  ctx.strokeStyle = 'rgba(20, 23, 28, 0.55)';
  ctx.lineWidth = 4;
  for (let x = 0; x <= 1024; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  tex.needsUpdate = true;
  return tex;
}

function buildTireStack(pos: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pos);
  const tireMat = createToonMaterial(0x282d35, { twoBand: true });
  const stripeMat = createToonMaterial(0xf0f2f4, { twoBand: true });

  for (let i = 0; i < 4; i++) {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14), tireMat);
    tire.position.set(i === 3 ? 0.05 : i === 2 ? -0.04 : 0, 0.12 + i * 0.242, i === 3 ? -0.03 : 0);
    tire.castShadow = true;
    tire.receiveShadow = true;
    addInkOutline(tire, 0.015, 32);

    // Inner dark hole disc
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.246, 12),
      new THREE.MeshBasicMaterial({ color: 0x16191f })
    );
    tire.add(hole);

    // Subtle white sidewall stripe on top tire
    if (i === 3) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.016, 6, 16), stripeMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = 0.123;
      tire.add(band);
    }

    g.add(tire);
  }
  return g;
}

function buildWheelRack(pos: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pos);
  g.rotation.y = -0.35;

  const rackMat = createToonMaterial(0x3a424d, { twoBand: true });
  for (const sx of [-0.95, 0.95]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.55, 0.08), rackMat);
    post.position.set(sx, 0.775, 0);
    post.castShadow = true;
    addInkOutline(post, 0.012, 30);
    g.add(post);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.56), rackMat);
    foot.position.set(sx, 0.03, 0);
    addInkOutline(foot, 0.012, 30);
    g.add(foot);
  }

  for (const sy of [0.58, 1.2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.06), rackMat);
    bar.position.set(0, sy, 0.12);
    addInkOutline(bar, 0.01, 30);
    g.add(bar);
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.06), rackMat);
    bar2.position.set(0, sy, -0.12);
    addInkOutline(bar2, 0.01, 30);
    g.add(bar2);
  }

  // Cute spare open-face colorful rims on the rack
  const rimColors = [0xa87c44, 0xd8b14c, 0xdde3e8, 0x6ee08e];
  const tireMat = createToonMaterial(0x282d35, { twoBand: true });
  rimColors.forEach((col, i) => {
    const wx = -0.6 + i * 0.4;
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 14), tireMat);
    wheel.rotation.z = Math.PI * 0.5;
    wheel.position.set(wx, 0.86, 0);
    wheel.castShadow = true;
    addInkOutline(wheel, 0.014, 34);

    const face = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.21, 0.23, 12),
      createToonMaterial(col, { twoBand: true })
    );
    wheel.add(face);

    const center = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8),
      new THREE.MeshBasicMaterial({ color: INK_COLOR })
    );
    wheel.add(center);

    g.add(wheel);
  });

  return g;
}

function buildToolCart(pos: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pos);
  g.rotation.y = 0.28;

  const redMat = createToonMaterial(0xcf363c, { twoBand: true });
  const darkMat = createToonMaterial(0x262b33, { twoBand: true });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.58), redMat);
  body.position.y = 0.54;
  body.castShadow = true;
  addInkOutline(body, 0.015, 28);
  g.add(body);

  // Drawer stripes
  for (let i = 0; i < 4; i++) {
    const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.14, 0.03), darkMat);
    drawer.position.set(0, 0.25 + i * 0.19, 0.295);
    addInkEdgesOnly(drawer, 25);
    g.add(drawer);

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.025, 0.045),
      createToonMaterial(0xe5e9ee, { twoBand: true })
    );
    handle.position.set(0, 0.28 + i * 0.19, 0.315);
    g.add(handle);
  }

  // Wheels
  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-0.2, 0.2]) {
      const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10), darkMat);
      caster.rotation.z = Math.PI * 0.5;
      caster.position.set(sx, 0.065, sz);
      addInkOutline(caster, 0.008, 35);
      g.add(caster);
    }
  }

  return g;
}

function buildCone(pos: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  g.position.copy(pos);

  const orangeMat = createToonMaterial(0xf06d24, { twoBand: true });
  const whiteMat = createToonMaterial(0xf5f7fa, { twoBand: true });

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.32), orangeMat);
  base.position.y = 0.02;
  addInkOutline(base, 0.01, 30);
  g.add(base);

  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.48, 10), orangeMat);
  cone.position.y = 0.27;
  cone.castShadow = true;
  addInkOutline(cone, 0.012, 32);
  g.add(cone);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.088, 0.1, 10), whiteMat);
  band.position.y = 0.27;
  g.add(band);

  return g;
}

export function buildToonGarage(): StudioRig {
  const group = new THREE.Group();
  const texturesToDispose: THREE.Texture[] = [];

  const W = 20;
  const D = 18;
  const H = 6.2;

  // 1. Clean light-gray concrete floor with sharp toon shadows
  const floorTex = createGarageFloorTexture();
  texturesToDispose.push(floorTex);
  const floorMat = createToonMaterial(0xffffff, { map: floorTex, twoBand: true });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI * 0.5;
  floor.receiveShadow = true;
  group.add(floor);

  // Crisp white FR Legends parking bay outline box on floor
  const bayW = 3.2;
  const bayL = 5.4;
  const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const inkLineMat = new THREE.MeshBasicMaterial({ color: INK_COLOR });

  const addFloorLine = (w: number, l: number, x: number, z: number) => {
    const border = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.045, l + 0.045), inkLineMat);
    border.rotation.x = -Math.PI * 0.5;
    border.position.set(x, 0.005, z);
    group.add(border);

    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, l), whiteLineMat);
    fill.rotation.x = -Math.PI * 0.5;
    fill.position.set(x, 0.008, z);
    group.add(fill);
  };

  addFloorLine(0.11, bayL, -bayW * 0.5, 0);
  addFloorLine(0.11, bayL, bayW * 0.5, 0);
  addFloorLine(bayW + 0.11, 0.11, 0, -bayL * 0.5);
  addFloorLine(bayW + 0.11, 0.11, 0, bayL * 0.5);

  // 2. Clean white/light-gray garage walls with crisp black panel seams
  const wallTex = createGarageWallTexture();
  texturesToDispose.push(wallTex);
  const wallMat = new THREE.MeshBasicMaterial({ map: wallTex });

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  backWall.position.set(0, H * 0.5, -D * 0.5);
  group.add(backWall);

  const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  frontWall.position.set(0, H * 0.5, D * 0.5);
  frontWall.rotation.y = Math.PI;
  group.add(frontWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  leftWall.position.set(-W * 0.5, H * 0.5, 0);
  leftWall.rotation.y = Math.PI * 0.5;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  rightWall.position.set(W * 0.5, H * 0.5, 0);
  rightWall.rotation.y = -Math.PI * 0.5;
  group.add(rightWall);

  // Crisp bright ceiling
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshBasicMaterial({ color: 0xdfe4ea })
  );
  ceiling.position.y = H;
  ceiling.rotation.x = Math.PI * 0.5;
  group.add(ceiling);

  // Bold ceiling truss beams with black outline lines
  const beamMat = createToonMaterial(0x98a2b0, { twoBand: true });
  for (const bz of [-5, 0, 5]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W, 0.28, 0.28), beamMat);
    beam.position.set(0, H - 0.14, bz);
    addInkEdgesOnly(beam, 25);
    group.add(beam);
  }

  // Stylized Garage Sign ("FR GARAGE 04") on back wall
  const signTex = createGarageWallSignTexture();
  texturesToDispose.push(signTex);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 1.6),
    new THREE.MeshBasicMaterial({ map: signTex, transparent: true })
  );
  sign.position.set(0, 3.65, -D * 0.5 + 0.05);
  group.add(sign);

  // Cartoon rolling shutter door on right wall
  const shutterMat = createToonMaterial(0xc4cbd4, { twoBand: true });
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.6, 5.2), shutterMat);
  shutter.position.set(W * 0.5 - 0.07, 1.8, -1.0);
  addInkOutline(shutter, 0.014, 25);
  for (let i = 1; i < 8; i++) {
    const slat = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.03, 5.16),
      new THREE.MeshBasicMaterial({ color: INK_COLOR })
    );
    slat.position.set(W * 0.5 - 0.07, i * 0.44, -1.0);
    group.add(slat);
  }
  group.add(shutter);

  // Minimalist garage corner props (cel-shaded + bold ink outlines)
  group.add(buildTireStack(new THREE.Vector3(-5.2, 0, -5.6)));
  group.add(buildTireStack(new THREE.Vector3(-4.35, 0, -5.9)));
  group.add(buildWheelRack(new THREE.Vector3(4.8, 0, -5.4)));
  group.add(buildToolCart(new THREE.Vector3(-5.4, 0, 1.2)));
  group.add(buildCone(new THREE.Vector3(3.3, 0, 3.6)));
  group.add(buildCone(new THREE.Vector3(3.75, 0, 3.25)));

  const dispose = () => {
    for (const t of texturesToDispose) t.dispose();
    group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m.name === '') m.dispose();
        }
      }
    });
  };

  return { group, dispose };
}
