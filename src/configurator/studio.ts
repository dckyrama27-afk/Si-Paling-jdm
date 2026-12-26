import * as THREE from 'three';
import { addInkEdgesOnly, addInkOutline, createToonMaterial, INK_COLOR } from './toon';

export interface StudioRig {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Procedural 1.80 × 1.00 m green hobby Cutting Mat texture with crisp cm/mm ruler grid,
 * protractor markings, corner crosshairs, and subtle hobby knife wear.
 */
function createCuttingMatTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 1800;
  const h = 1000;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Deep classic Olfa/Tamiya cutting mat green
  ctx.fillStyle = '#1e5b44';
  ctx.fillRect(0, 0, w, h);

  // Subtle matte surface speckling
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 600; i++) {
    const x = (i * 197 + 31) % w;
    const y = (i * 311 + 17) % h;
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint diagonal hobby blade score marks in center
  ctx.strokeStyle = 'rgba(13, 38, 28, 0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 18; i++) {
    const x1 = 360 + ((i * 137) % 1080);
    const y1 = 180 + ((i * 89) % 640);
    const ang = ((i * 47) % 180) * (Math.PI / 180);
    const len = 45 + (i % 5) * 28;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    ctx.stroke();
  }

  const pad = 46;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const cm = 10; // 10 px = 1 cm (1800 px = 1.80 m!)

  // 1 cm faint sub-grid
  ctx.strokeStyle = 'rgba(215, 248, 232, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = pad; x <= w - pad; x += cm) {
    ctx.moveTo(x, pad);
    ctx.lineTo(x, h - pad);
  }
  for (let y = pad; y <= h - pad; y += cm) {
    ctx.moveTo(pad, y);
    ctx.lineTo(w - pad, y);
  }
  ctx.stroke();

  // 5 cm crisp secondary grid
  ctx.strokeStyle = 'rgba(225, 252, 238, 0.36)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let x = pad; x <= w - pad; x += cm * 5) {
    ctx.moveTo(x, pad);
    ctx.lineTo(x, h - pad);
  }
  for (let y = pad; y <= h - pad; y += cm * 5) {
    ctx.moveTo(pad, y);
    ctx.lineTo(w - pad, y);
  }
  ctx.stroke();

  // 10 cm bold primary grid
  ctx.strokeStyle = 'rgba(235, 255, 245, 0.68)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let x = pad; x <= w - pad; x += cm * 10) {
    ctx.moveTo(x, pad);
    ctx.lineTo(x, h - pad);
  }
  for (let y = pad; y <= h - pad; y += cm * 10) {
    ctx.moveTo(pad, y);
    ctx.lineTo(w - pad, y);
  }
  ctx.stroke();

  // Bold outer border frame
  ctx.strokeStyle = 'rgba(240, 255, 248, 0.90)';
  ctx.lineWidth = 4;
  ctx.strokeRect(pad, pad, innerW, innerH);

  // Subtle millimeter tick ruler along top & bottom edges
  ctx.strokeStyle = 'rgba(240, 255, 248, 0.78)';
  ctx.lineWidth = 1.5;
  for (let x = pad; x <= w - pad; x += 5) {
    const isMajor = (x - pad) % 50 === 0;
    const isMed = (x - pad) % 10 === 0;
    const tickH = isMajor ? 18 : isMed ? 11 : 6;
    ctx.beginPath();
    ctx.moveTo(x, pad);
    ctx.lineTo(x, pad - tickH);
    ctx.moveTo(x, h - pad);
    ctx.lineTo(x, h - pad + tickH);
    ctx.stroke();
  }
  for (let y = pad; y <= h - pad; y += 5) {
    const isMajor = (y - pad) % 50 === 0;
    const isMed = (y - pad) % 10 === 0;
    const tickW = isMajor ? 18 : isMed ? 11 : 6;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(pad - tickW, y);
    ctx.moveTo(w - pad, y);
    ctx.lineTo(w - pad + tickW, y);
    ctx.stroke();
  }

  // Ruler numbers (cm)
  ctx.fillStyle = 'rgba(242, 255, 249, 0.88)';
  ctx.font = '700 20px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let cmVal = 0; cmVal <= 170; cmVal += 10) {
    const x = pad + cmVal * cm;
    if (x <= w - pad + 4) {
      ctx.fillText(String(cmVal), x, h - 18);
      ctx.fillText(String(cmVal), x, 18);
    }
  }
  for (let cmVal = 0; cmVal <= 90; cmVal += 10) {
    const y = h - pad - cmVal * cm;
    if (y >= pad - 4) {
      ctx.fillText(String(cmVal), 20, y);
      ctx.fillText(String(cmVal), w - 20, y);
    }
  }

  // Center wheel-alignment dashed crosshair & subtle parking guide for 1.334 × 0.509 m RC S15
  ctx.save();
  ctx.strokeStyle = 'rgba(110, 224, 142, 0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.strokeRect((w - 1334) * 0.5, (h - 509) * 0.5, 1334, 509);
  ctx.restore();

  // Diagonal 30° / 45° / 60° angle guide lines in front-right corner
  const ox = pad + 100;
  const oy = h - pad - 100;
  ctx.strokeStyle = 'rgba(235, 255, 245, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ox, oy, 140, -Math.PI * 0.5, 0);
  ctx.stroke();
  for (const deg of [30, 45, 60]) {
    const rad = (-deg * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(rad) * 148, oy + Math.sin(rad) * 148);
    ctx.stroke();
  }

  // Mat title print on front-left & back-right margins
  ctx.fillStyle = 'rgba(240, 255, 248, 0.85)';
  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SI PALING JDM  ·  RC WORK MAT  180×100 CM', pad + 18, pad + 30);

  ctx.textAlign = 'right';
  ctx.font = '700 24px "Barlow Condensed", sans-serif';
  ctx.fillStyle = 'rgba(110, 224, 142, 0.90)';
  ctx.fillText('SCALE 3:10  //  SILVIA S15 SPEC', w - pad - 18, h - pad - 24);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(maxAniso, 8));
  tex.needsUpdate = true;
  return tex;
}

function createWoodDeskTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#c49668';
  ctx.fillRect(0, 0, 1024, 512);

  // Clean stylized horizontal butcher-block wood strips
  const stripH = 64;
  const tones = ['#c89b6e', '#be8f61', '#cfa478', '#b98a5b', '#c6996b'];
  for (let row = 0; row < 8; row++) {
    ctx.fillStyle = tones[row % tones.length];
    ctx.fillRect(0, row * stripH, 1024, stripH);
    ctx.fillStyle = 'rgba(72, 46, 26, 0.24)';
    ctx.fillRect(0, row * stripH, 1024, 2);
    // Subtle grain streaks
    ctx.fillStyle = 'rgba(84, 52, 28, 0.14)';
    for (let k = 0; k < 10; k++) {
      const gx = ((row * 211 + k * 149) % 980);
      const gy = row * stripH + 10 + ((k * 17) % 44);
      ctx.fillRect(gx, gy, 70 + (k % 3) * 45, 3);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(maxAniso, 8));
  tex.needsUpdate = true;
  return tex;
}

function createPegboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#252b34';
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle recessed border frame
  ctx.strokeStyle = '#14181f';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 1010, 498);

  // Crisp evenly spaced peg holes
  ctx.fillStyle = '#101318';
  for (let y = 36; y <= 476; y += 36) {
    for (let x = 36; x <= 988; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createS15BlueprintPoster(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#153152';
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = 'rgba(180, 224, 255, 0.25)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#e8f5ff';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 236);

  // Stylized coupe silhouette line art
  ctx.strokeStyle = '#9be0ff';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(76, 178);
  ctx.lineTo(76, 152);
  ctx.lineTo(156, 132);
  ctx.lineTo(222, 92);
  ctx.lineTo(342, 92);
  ctx.lineTo(400, 134);
  ctx.lineTo(436, 146);
  ctx.lineTo(436, 178);
  ctx.closePath();
  ctx.stroke();
  // Wheels
  ctx.beginPath();
  ctx.arc(146, 180, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(366, 180, 24, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#6ee08e';
  ctx.font = '800 28px "Barlow Condensed", sans-serif';
  ctx.fillText('SILVIA S15  ·  3:10 SPEC', 28, 44);
  ctx.fillStyle = '#cbe8ff';
  ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('L: 1.334m  W: 0.509m  H: 0.386m', 28, 224);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRoomWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ebe4d6';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle lower wood wainscot tone
  ctx.fillStyle = '#d8ccb8';
  ctx.fillRect(0, 380, 512, 132);
  ctx.fillStyle = '#735a42';
  ctx.fillRect(0, 374, 512, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function createBoxLabelTexture(title: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8a070';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#181d26';
  ctx.fillRect(14, 18, 228, 92);
  ctx.fillStyle = accent;
  ctx.fillRect(14, 18, 12, 92);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.fillText(title, 38, 62);
  ctx.fillStyle = accent;
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('RC 3:10 SPEC PART', 38, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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

/**
 * Real-scale (`1 unit = 1 meter`) Cel-Shaded RC Hobby Workbench / Meja Kerja.
 * Top of the 1.80 × 1.00 m green Cutting Mat sits EXACTLY at `y = 0.000`
 * so the 1.334 × 0.509 m Nissan Silvia S15 rests flush on the grid lines!
 */
export function buildToonGarage(maxAniso = 4): StudioRig {
  const group = new THREE.Group();
  group.name = 'rcHobbyWorkbench';

  const ownedGeos = new Set<THREE.BufferGeometry>();
  const ownedMats = new Set<THREE.Material>();
  const ownedTex = new Set<THREE.Texture>();
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.add(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.add(m); return m; };
  const trackTex = <T extends THREE.Texture>(t: T): T => { ownedTex.add(t); return t; };

  // Materials
  const cuttingMatTex = trackTex(createCuttingMatTexture(maxAniso));
  const woodTex = trackTex(createWoodDeskTexture(maxAniso));
  const pegTex = trackTex(createPegboardTexture());
  const posterTex = trackTex(createS15BlueprintPoster());
  const wallTex = trackTex(createRoomWallTexture());
  const radioScreenTex = trackTex(createRadioScreenTexture());
  const boxTexA = trackTex(createBoxLabelTexture('WORK RIMS', '#6ee08e'));
  const boxTexB = trackTex(createBoxLabelTexture('AERO KIT', '#f5c842'));

  const woodMat = trackMat(createToonMaterial(0xffffff, { map: woodTex, twoBand: true }));
  const matEdgeGreen = trackMat(createToonMaterial(0x164433, { twoBand: true }));
  const cuttingMatTopMat = trackMat(createToonMaterial(0xffffff, { map: cuttingMatTex, twoBand: true }));
  const steelMat = trackMat(createToonMaterial(0x282e38, { twoBand: true }));
  const chromeMat = trackMat(createToonMaterial(0xbec6d2, { twoBand: true }));
  const darkGripMat = trackMat(createToonMaterial(0x1a1e26, { twoBand: true }));
  const redMat = trackMat(createToonMaterial(0xd93838, { twoBand: true }));
  const blueMat = trackMat(createToonMaterial(0x2e6bd9, { twoBand: true }));
  const mintMat = trackMat(createToonMaterial(0x6ee08e, { twoBand: true }));
  const whiteMat = trackMat(createToonMaterial(0xf5f7fa, { twoBand: true }));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffeaa8 }));
  const wallMat = trackMat(new THREE.MeshBasicMaterial({ map: wallTex }));
  const floorMat = trackMat(createToonMaterial(0x705843, { twoBand: true }));
  const shelfWoodMat = trackMat(createToonMaterial(0xba8b5e, { twoBand: true }));
  const cartonMat = trackMat(createToonMaterial(0xc8a070, { twoBand: true }));
  const tireMat = trackMat(createToonMaterial(0x23272f, { twoBand: true }));
  const ceramicMat = trackMat(createToonMaterial(0xeef1f5, { twoBand: true }));

  // =========================================================================
  // 1. CUTTING MAT (1.80 × 1.00 m, exact top surface y = 0.000!)
  // =========================================================================
  const matSlab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.80, 0.008, 1.00)),
    [matEdgeGreen, matEdgeGreen, cuttingMatTopMat, matEdgeGreen, matEdgeGreen, matEdgeGreen]
  );
  matSlab.position.set(0, -0.004, 0);
  matSlab.receiveShadow = true;
  addInkEdgesOnly(matSlab, 30);
  group.add(matSlab);

  // =========================================================================
  // 2. SOLID WOOD WORKBENCH TOP (2.48 × 0.055 × 1.40 m) & STEEL LEGS (0.75 m tall)
  // =========================================================================
  const deskW = 2.48;
  const deskD = 1.40;
  const deskThick = 0.055;
  const deskTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deskW, deskThick, deskD)), woodMat);
  deskTop.position.set(0, -0.008 - deskThick * 0.5, -0.02);
  deskTop.receiveShadow = true;
  deskTop.castShadow = true;
  addInkOutline(deskTop, 0.005, 30);
  group.add(deskTop);

  // Steel desk legs going down to room floor at y = -0.75
  const legH = 0.69;
  const legGeo = trackGeo(new THREE.BoxGeometry(0.055, legH, 0.055));
  for (const lx of [-1.14, 1.14]) {
    for (const lz of [-0.62, 0.58]) {
      const leg = new THREE.Mesh(legGeo, steelMat);
      leg.position.set(lx, -0.063 - legH * 0.5, lz);
      addInkEdgesOnly(leg, 30);
      group.add(leg);
    }
  }
  const crossBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.045, 0.045)), steelMat);
  crossBar.position.set(0, -0.58, -0.62);
  group.add(crossBar);

  // Cozy Bedroom / Studio Floor & Walls
  const roomFloor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10, 8)), floorMat);
  roomFloor.rotation.x = -Math.PI * 0.5;
  roomFloor.position.set(0, -0.75, 1.2);
  group.add(roomFloor);

  const backWall = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10, 4.2)), wallMat);
  backWall.position.set(0, 1.35, -0.76);
  group.add(backWall);

  const leftWall = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8, 4.2)), wallMat);
  leftWall.position.set(-4.0, 1.35, 1.8);
  leftWall.rotation.y = Math.PI * 0.5;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8, 4.2)), wallMat);
  rightWall.position.set(4.0, 1.35, 1.8);
  rightWall.rotation.y = -Math.PI * 0.5;
  group.add(rightWall);

  // =========================================================================
  // 3. PEGBOARD WALL + HANGING TOOLS + S15 BLUEPRINT + UPPER SHELF
  // =========================================================================
  const pegFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.98, 0.72, 0.032)),
    trackMat(createToonMaterial(0xffffff, { map: pegTex, twoBand: true }))
  );
  pegFrame.position.set(0.06, 0.50, -0.738);
  addInkOutline(pegFrame, 0.004, 30);
  group.add(pegFrame);

  // Hanging wrenches on pegboard
  for (let i = 0; i < 4; i++) {
    const wrench = new THREE.Group();
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.14 + i * 0.025, 0.008)), chromeMat);
    const head = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8)), chromeMat);
    head.rotation.x = Math.PI * 0.5;
    head.position.y = (0.14 + i * 0.025) * 0.5;
    wrench.add(shaft, head);
    wrench.position.set(-0.68 + i * 0.07, 0.58 - i * 0.012, -0.708);
    group.add(wrench);
  }
  // Hanging lexan scissors & hex drivers on pegboard
  const scissorRed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.18, 0.01)), chromeMat);
  scissorRed.position.set(-0.22, 0.52, -0.708);
  const loopL = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.02, 0.005, 6, 12)), redMat);
  loopL.position.set(-0.238, 0.62, -0.708);
  const loopR = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.02, 0.005, 6, 12)), redMat);
  loopR.position.set(-0.202, 0.62, -0.708);
  group.add(scissorRed, loopL, loopR);

  for (let i = 0; i < 3; i++) {
    const driver = new THREE.Group();
    const hdl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.09, 8)), i === 0 ? mintMat : i === 1 ? redMat : blueMat);
    hdl.position.y = 0.045;
    const tip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.003, 0.003, 0.09, 6)), chromeMat);
    tip.position.y = -0.045;
    driver.add(hdl, tip);
    driver.position.set(0.68 + i * 0.06, 0.58, -0.705);
    group.add(driver);
  }

  // S15 Blueprint Poster centered cleanly on the pegboard
  const poster = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.68, 0.34)),
    trackMat(new THREE.MeshBasicMaterial({ map: posterTex }))
  );
  poster.position.set(0.18, 0.54, -0.716);
  group.add(poster);

  // Upper floating shelf above pegboard
  const shelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.036, 0.24)), shelfWoodMat);
  shelf.position.set(0.06, 0.96, -0.635);
  shelf.castShadow = true;
  shelf.receiveShadow = true;
  addInkOutline(shelf, 0.004, 30);
  group.add(shelf);

  // Shelf brackets
  for (const bx of [-0.76, 0.88]) {
    const brk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.14, 0.18)), steelMat);
    brk.position.set(bx, 0.88, -0.665);
    group.add(brk);
  }

  // Spare RC wheel stacks on upper shelf (right side)
  const addMiniWheel = (x: number, y: number, z: number, rimColor: number) => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.092, 0.092, 0.068, 16)), tireMat);
    tire.castShadow = true;
    addInkOutline(tire, 0.003, 32);
    const rim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.072, 12)),
      trackMat(createToonMaterial(rimColor, { twoBand: true }))
    );
    wg.add(tire, rim);
    wg.position.set(x, y, z);
    group.add(wg);
  };
  addMiniWheel(0.72, 1.012, -0.63, 0xe8edf2);
  addMiniWheel(0.73, 1.080, -0.63, 0xe8edf2);
  addMiniWheel(0.51, 1.012, -0.63, 0xd8b14c);
  addMiniWheel(0.50, 1.080, -0.63, 0xd8b14c);

  // Spray paint cans on upper shelf (left-center)
  const addSprayCan = (x: number, y: number, z: number, capColorMat: THREE.Material) => {
    const cg = new THREE.Group();
    const body = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.125, 12)), whiteMat);
    body.position.y = 0.0625;
    body.castShadow = true;
    addInkOutline(body, 0.0025, 34);
    const band = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.029, 0.029, 0.042, 12)), capColorMat);
    band.position.y = 0.068;
    const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.027, 0.027, 0.032, 12)), capColorMat);
    cap.position.y = 0.141;
    addInkOutline(cap, 0.002, 34);
    cg.add(body, band, cap);
    cg.position.set(x, y, z);
    group.add(cg);
  };
  addSprayCan(-0.56, 0.978, -0.62, mintMat);
  addSprayCan(-0.48, 0.978, -0.64, redMat);
  addSprayCan(-0.40, 0.978, -0.61, blueMat);

  // Cute small hobby kit box on upper shelf
  const shelfBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.11, 0.18)),
    trackMat(createToonMaterial(0xffffff, { map: boxTexB, twoBand: true }))
  );
  shelfBox.position.set(0.08, 1.033, -0.635);
  addInkOutline(shelfBox, 0.003, 30);
  group.add(shelfBox);

  // =========================================================================
  // 4. ARTICULATED DESK LAMP (Lampu Belajar — left-back corner shining on S15)
  // =========================================================================
  const lamp = new THREE.Group();
  lamp.position.set(-1.02, -0.008, -0.46);
  const lampBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.125, 0.032, 16)), steelMat);
  lampBase.position.y = 0.016;
  lampBase.castShadow = true;
  addInkOutline(lampBase, 0.0035, 30);
  lamp.add(lampBase);

  const arm1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.44, 0.022)), darkGripMat);
  arm1.position.set(0.06, 0.22, 0.02);
  arm1.rotation.z = -0.28;
  arm1.rotation.x = 0.08;
  addInkEdgesOnly(arm1, 30);
  lamp.add(arm1);

  const elbowKnob = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 10, 8)), chromeMat);
  elbowKnob.position.set(0.12, 0.42, 0.04);
  lamp.add(elbowKnob);

  const arm2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.020, 0.48, 0.020)), darkGripMat);
  arm2.position.set(0.28, 0.59, 0.14);
  arm2.rotation.z = -0.82;
  arm2.rotation.x = 0.44;
  addInkEdgesOnly(arm2, 30);
  lamp.add(arm2);

  const shadeGroup = new THREE.Group();
  shadeGroup.position.set(0.46, 0.72, 0.24);
  shadeGroup.rotation.set(0.32, 0, -0.58);
  const shadeOuter = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.135, 0.15, 16, 1, false)), steelMat);
  shadeOuter.castShadow = true;
  addInkOutline(shadeOuter, 0.0035, 32);
  const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.042, 10, 8)), bulbMat);
  bulb.position.y = -0.055;
  shadeGroup.add(shadeOuter, bulb);
  lamp.add(shadeGroup);
  group.add(lamp);

  // =========================================================================
  // 5. PROPORTIONAL DESK-EDGE PROPS (outside cutting mat car zone!)
  // =========================================================================
  // A) RC Part Cardboard Boxes stacked at back-left desk edge
  const box1 = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.13, 0.22)),
    trackMat(createToonMaterial(0xffffff, { map: boxTexA, twoBand: true }))
  );
  box1.position.set(-0.98, 0.057, -0.54);
  box1.rotation.y = 0.18;
  box1.castShadow = true;
  addInkOutline(box1, 0.0035, 30);
  group.add(box1);

  const box2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.10, 0.18)), cartonMat);
  box2.position.set(-0.95, 0.172, -0.55);
  box2.rotation.y = -0.22;
  box2.castShadow = true;
  addInkOutline(box2, 0.003, 30);
  group.add(box2);

  // B) Ceramic Cup with paint brushes & mini screwdrivers on left desk edge
  const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.038, 0.095, 12)), ceramicMat);
  cup.position.set(-1.04, 0.0395, -0.10);
  cup.castShadow = true;
  addInkOutline(cup, 0.0028, 32);
  group.add(cup);
  for (let i = 0; i < 4; i++) {
    const brush = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.004, 0.005, 0.18, 6)),
      i === 0 ? redMat : i === 1 ? blueMat : mintMat
    );
    brush.position.set(-1.04 + (i - 1.5) * 0.012, 0.10, -0.10 + ((i % 2) - 0.5) * 0.014);
    brush.rotation.z = (i - 1.5) * 0.14;
    group.add(brush);
  }

  // C) Flush wire cutters (tang potong) on front-left desk edge
  const cutter = new THREE.Group();
  for (const s of [-1, 1]) {
    const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.014, 0.105)), blueMat);
    grip.position.set(s * 0.022, 0.007, 0.045);
    grip.rotation.y = s * -0.18;
    addInkEdgesOnly(grip, 30);
    const jaw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.010, 0.042)), chromeMat);
    jaw.position.set(s * 0.008, 0.007, -0.024);
    jaw.rotation.y = s * 0.22;
    cutter.add(grip, jaw);
  }
  cutter.position.set(-1.02, -0.008, 0.22);
  cutter.rotation.y = 0.52;
  group.add(cutter);

  // D) Ceramic coffee mug on front-left wood corner
  const mug = new THREE.Group();
  const mugBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.040, 0.095, 14)), mintMat);
  mugBody.position.y = 0.0475;
  mugBody.castShadow = true;
  addInkOutline(mugBody, 0.0028, 32);
  const mugHandle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.022, 0.006, 6, 12, Math.PI)), mintMat);
  mugHandle.rotation.z = -Math.PI * 0.5;
  mugHandle.position.set(0.042, 0.048, 0);
  mug.add(mugBody, mugHandle);
  mug.position.set(-1.05, -0.008, 0.44);
  group.add(mug);

  // E) Spray paint cans clustered on back-right wood corner
  addSprayCan(0.98, -0.008, -0.44, redMat);
  addSprayCan(1.07, -0.008, -0.49, mintMat);
  addSprayCan(1.06, -0.008, -0.37, blueMat);

  // F) Magnetic Screw Tray (Wadah Baut Magnetik) on front-right desk edge
  const tray = new THREE.Group();
  const dish = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.058, 0.018, 16)), chromeMat);
  dish.position.y = 0.009;
  dish.castShadow = true;
  addInkOutline(dish, 0.0025, 32);
  tray.add(dish);
  const innerRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.054, 0.019, 14)), steelMat);
  innerRim.position.y = 0.010;
  tray.add(innerRim);
  // Tiny bolts inside magnetic tray
  for (let i = 0; i < 6; i++) {
    const bolt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.004, 0.004, 0.010, 6)), chromeMat);
    const a = (i / 6) * Math.PI * 2;
    bolt.position.set(Math.cos(a) * 0.026, 0.016, Math.sin(a) * 0.026);
    bolt.rotation.z = Math.PI * 0.4;
    tray.add(bolt);
  }
  tray.position.set(1.02, -0.008, 0.34);
  group.add(tray);

  // G) Mini Hex Drivers resting cleanly on the right edge
  for (let i = 0; i < 2; i++) {
    const drv = new THREE.Group();
    const hdl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.09, 10)), i === 0 ? redMat : mintMat);
    hdl.rotation.z = Math.PI * 0.5;
    const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.003, 0.003, 0.09, 6)), chromeMat);
    shaft.rotation.z = Math.PI * 0.5;
    shaft.position.x = -0.09;
    drv.add(hdl, shaft);
    drv.position.set(1.04, 0.0045, -0.18 + i * 0.042);
    drv.rotation.y = 0.22 - i * 0.14;
    group.add(drv);
  }

  // H) Parked Pistol-Grip RC Transmitter resting on the right desk corner
  const tx = new THREE.Group();
  const txBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.088, 0.044, 0.14)), darkGripMat);
  txBase.position.y = 0.022;
  txBase.castShadow = true;
  addInkOutline(txBase, 0.003, 30);
  const txGrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.12, 0.054)), darkGripMat);
  txGrip.position.set(0, 0.082, -0.01);
  txGrip.rotation.x = -0.15;
  addInkEdgesOnly(txGrip, 30);
  const txHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.084, 0.155)), darkGripMat);
  txHead.position.set(0, 0.165, 0.02);
  txHead.castShadow = true;
  addInkOutline(txHead, 0.003, 30);
  const txScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.062, 0.045)),
    trackMat(new THREE.MeshBasicMaterial({ map: radioScreenTex }))
  );
  txScreen.rotation.x = -Math.PI * 0.36;
  txScreen.position.set(0, 0.204, -0.022);
  const txStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.094, 0.016, 0.08)), mintMat);
  txStrip.position.set(0, 0.165, 0.044);
  const txWheel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 14)), steelMat);
  txWheel.rotation.z = Math.PI * 0.5;
  txWheel.position.set(0.056, 0.16, 0.03);
  const txAnt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.004, 0.007, 0.22, 6)), chromeMat);
  txAnt.position.set(0, 0.30, 0.06);
  txAnt.rotation.x = 0.14;
  tx.add(txBase, txGrip, txHead, txScreen, txStrip, txWheel, txAnt);
  tx.position.set(1.03, -0.008, 0.08);
  tx.rotation.y = -0.68;
  group.add(tx);

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
  };

  return { group, dispose };
}
