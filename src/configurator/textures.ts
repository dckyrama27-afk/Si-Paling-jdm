import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeColorTex(canvas: HTMLCanvasElement, anisotropy: number, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = rx > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = ry > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

function makeDataTex(canvas: HTMLCanvasElement, anisotropy: number, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = rx > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = ry > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/**
 * Architectural warm-gray raw poured concrete wall texture
 * (form-tie dimples, subtle panel seams, organic mottling)
 */
export function createConcreteWallTextures(anisotropy: number) {
  const size = 1024;
  const [albedoC, aCtx] = createCanvas(size, size);
  const [roughC, rCtx] = createCanvas(size, size);

  aCtx.fillStyle = '#5c5f63';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(212,212,212)';
  rCtx.fillRect(0, 0, size, size);

  let seed = 901;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Large subtle concrete pouring variation clouds
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 70 + rand() * 170;
    const shade = 72 + Math.floor(rand() * 34);
    const g = aCtx.createRadialGradient(x, y, 8, x, y, r);
    g.addColorStop(0, `rgba(${shade + 2},${shade + 1},${shade},0.22)`);
    g.addColorStop(1, 'rgba(92,95,99,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Fine mineral grain
  for (let i = 0; i < 22000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 64 + Math.floor(rand() * 48);
    aCtx.fillStyle = `rgba(${v + 2},${v + 1},${v},0.35)`;
    aCtx.fillRect(x, y, 2, 2);

    const rv = 190 + Math.floor(rand() * 45);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Architectural formwork panel seam lines (4x2 grid)
  aCtx.strokeStyle = 'rgba(38,40,43,0.48)';
  aCtx.lineWidth = 3;
  for (const x of [0, 256, 512, 768]) {
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, size);
    aCtx.stroke();
  }
  for (const y of [0, 512]) {
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();
  }

  // Signature Tadao Ando style concrete form-tie dimples
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 4; px++) {
      const x0 = px * 256;
      const y0 = py * 512;
      for (const ox of [44, 212]) {
        for (const oy of [64, 256, 448]) {
          aCtx.fillStyle = 'rgba(35,37,40,0.62)';
          aCtx.beginPath();
          aCtx.arc(x0 + ox, y0 + oy, 6, 0, Math.PI * 2);
          aCtx.fill();
          aCtx.fillStyle = 'rgba(130,132,134,0.28)';
          aCtx.beginPath();
          aCtx.arc(x0 + ox, y0 + oy + 1.5, 4, 0, Math.PI * 2);
          aCtx.fill();
        }
      }
    }
  }

  return {
    map: makeColorTex(albedoC, anisotropy, 2, 1),
    roughnessMap: makeDataTex(roughC, anisotropy, 2, 1),
  };
}

/**
 * Satin-matte epoxy studio floor texture (roughness ~ 0.35 base with subtle expansion joints)
 */
export function createEpoxyFloorTextures(anisotropy: number) {
  const size = 1024;
  const [albedoC, aCtx] = createCanvas(size, size);
  const [roughC, rCtx] = createCanvas(size, size);

  aCtx.fillStyle = '#3c4045';
  aCtx.fillRect(0, 0, size, size);

  // Target roughness ~ 0.35 (rgb ~89)
  rCtx.fillStyle = 'rgb(89,89,89)';
  rCtx.fillRect(0, 0, size, size);

  let seed = 314;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Subtle epoxy sheen clouds
  for (let i = 0; i < 40; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 80 + rand() * 190;
    const g = aCtx.createRadialGradient(x, y, 8, x, y, r);
    const v = 50 + Math.floor(rand() * 22);
    g.addColorStop(0, `rgba(${v},${v + 2},${v + 5},0.16)`);
    g.addColorStop(1, 'rgba(60,64,69,0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();

    const rg = rCtx.createRadialGradient(x, y, 8, x, y, r);
    const rv = 70 + Math.floor(rand() * 44);
    rg.addColorStop(0, `rgba(${rv},${rv},${rv},0.35)`);
    rg.addColorStop(1, 'rgba(89,89,89,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Subtle micro-speckle
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 46 + Math.floor(rand() * 28);
    aCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.3)`;
    aCtx.fillRect(x, y, 2, 2);
  }

  // Clean architectural concrete slab expansion seams
  aCtx.strokeStyle = 'rgba(26,28,31,0.52)';
  aCtx.lineWidth = 3;
  aCtx.strokeRect(2, 2, size - 4, size - 4);
  aCtx.beginPath();
  aCtx.moveTo(size * 0.5, 0);
  aCtx.lineTo(size * 0.5, size);
  aCtx.moveTo(0, size * 0.5);
  aCtx.lineTo(size, size * 0.5);
  aCtx.stroke();

  return {
    map: makeColorTex(albedoC, anisotropy, 6, 6),
    roughnessMap: makeDataTex(roughC, anisotropy, 6, 6),
  };
}

/**
 * Woven 2x2 Twill Dry Carbon Fiber texture for splitters, diffusers, canards, and GT-Wing
 */
export function createCarbonFiberTextures(anisotropy: number) {
  const size = 128;
  const [albedoC, aCtx] = createCanvas(size, size);
  const [roughC, rCtx] = createCanvas(size, size);

  aCtx.fillStyle = '#181b20';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(76,76,76)';
  rCtx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x / cell) + (y / cell)) % 4;
      const bright = diag === 0 || diag === 1;
      aCtx.fillStyle = bright ? '#2e333c' : '#14171c';
      aCtx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);

      rCtx.fillStyle = bright ? 'rgb(52,52,52)' : 'rgb(112,112,112)';
      rCtx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }

  return {
    map: makeColorTex(albedoC, anisotropy, 6, 6),
    roughnessMap: makeDataTex(roughC, anisotropy, 6, 6),
  };
}

/**
 * Cross-drilled & slotted metallic brake rotor texture
 */
export function createBrakeRotorTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#8b929a';
  ctx.fillRect(0, 0, 256, 256);

  // Brushed concentric steel turn marks
  for (let r = 48; r < 126; r += 3) {
    ctx.strokeStyle = r % 6 === 0 ? 'rgba(220,226,232,0.4)' : 'rgba(65,70,78,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark inner hat
  ctx.fillStyle = '#252930';
  ctx.beginPath();
  ctx.arc(128, 128, 52, 0, Math.PI * 2);
  ctx.fill();

  // Slotted cooling grooves + drilled holes
  ctx.strokeStyle = '#1f2328';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 62, 128 + Math.sin(a) * 62);
    ctx.lineTo(128 + Math.cos(a + 0.18) * 116, 128 + Math.sin(a + 0.18) * 116);
    ctx.stroke();

    for (const rr of [74, 94, 112]) {
      ctx.fillStyle = '#1a1d22';
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a + 0.36) * rr, 128 + Math.sin(a + 0.36) * rr, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return makeColorTex(c, anisotropy);
}

/**
 * Clean minimal architectural studio plaque for the concrete garage wall
 */
export function createStudioWallPlaqueTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(1024, 256);
  ctx.clearRect(0, 0, 1024, 256);

  ctx.fillStyle = 'rgba(242, 242, 239, 0.72)';
  ctx.font = '700 88px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ATELIER  04  ·  TOKYO', 512, 112);

  ctx.fillStyle = 'rgba(143, 170, 145, 0.85)';
  ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('AUTOMOTIVE PHOTOGRAPHY & MODIFICATION BAY', 512, 182);

  return makeColorTex(c, anisotropy);
}

export function createCivicStickerTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 128);
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(242, 242, 239, 0.86)';
  ctx.font = 'italic 700 44px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KANJO  ·  EG9 SEDAN', 256, 52);
  ctx.fillStyle = 'rgba(143, 170, 145, 0.9)';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('SHUTO EXPRESSWAY SPEC', 256, 94);
  return makeColorTex(c, anisotropy);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  g.addColorStop(0, 'rgba(0,0,0,0.88)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.58)');
  g.addColorStop(0.8, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

export function createTireShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.94)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.52)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

export function createSparkTexture(): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,190,100,0.9)');
  g.addColorStop(1, 'rgba(255,110,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
