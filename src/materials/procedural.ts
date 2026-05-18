import * as THREE from 'three';

export type ProcTexOpts = {
  scale?: number; // overall tiling scale
  colorA?: string;
  colorB?: string;
  lineColor?: string;
  anisotropy?: number;
};

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function toTexture(canvas: HTMLCanvasElement, anisotropy = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  return tex;
}

// Simple brick albedo
export function createBrickTexture(opts: ProcTexOpts = {}) {
  const W = 512, H = 256;
  const { canvas, ctx } = makeCanvas(W, H);
  const ca = opts.colorA ?? '#b45a3c';
  const cb = opts.colorB ?? '#c56a46';
  const lc = opts.lineColor ?? '#333333';
  // background gradient
  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, ca); g.addColorStop(1, cb);
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);

  const rows = 8, cols = 16; // typical bricks
  const mortar = 4; // px
  ctx.strokeStyle = lc;
  ctx.lineWidth = mortar;
  for (let r=0; r<=rows; r++) {
    const y = Math.round(r*H/rows)+0.5;
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();
  }
  for (let r=0; r<rows; r++) {
    const offset = (r%2)*(W/(cols*2));
    for (let c=0; c<=cols; c++) {
      const x = Math.round(offset + c*W/cols)+0.5;
      ctx.beginPath(); ctx.moveTo(x, r*H/rows); ctx.lineTo(x, (r+1)*H/rows); ctx.stroke();
    }
  }
  return toTexture(canvas, opts.anisotropy);
}

// Simple roof tiles (gables) albedo
export function createRoofTileTexture(opts: ProcTexOpts = {}) {
  const W = 512, H = 512;
  const { canvas, ctx } = makeCanvas(W, H);
  const ca = opts.colorA ?? '#8a0f0f';
  const cb = opts.colorB ?? '#a11b1b';
  const lc = opts.lineColor ?? 'rgba(0,0,0,0.3)';
  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, ca); g.addColorStop(1, cb);
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);

  const rows = 12, cols = 16;
  ctx.strokeStyle = lc;
  ctx.lineWidth = 2;
  for (let r=0; r<=rows; r++) {
    const y = Math.round(r*H/rows)+0.5;
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();
  }
  for (let c=0; c<=cols; c++) {
    const x = Math.round(c*W/cols)+0.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  return toTexture(canvas, opts.anisotropy);
}

// Simple asphalt albedo
export function createAsphaltTexture(opts: ProcTexOpts = {}) {
  const W = 512, H = 512;
  const { canvas, ctx } = makeCanvas(W, H);
  const ca = opts.colorA ?? '#4a4a4a';
  const cb = opts.colorB ?? '#3c3c3c';
  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, ca); g.addColorStop(1, cb);
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  // noise speckles
  const density = 1200;
  for (let i=0;i<density;i++){
    const x = Math.random()*W, y = Math.random()*H;
    const r = Math.random()*1.5; const alpha = Math.random()*0.3;
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  }
  return toTexture(canvas, opts.anisotropy);
}

// Simple sidewalk/pavement albedo (square tiles)
export function createPavementTexture(opts: ProcTexOpts = {}) {
  const W = 512, H = 512;
  const { canvas, ctx } = makeCanvas(W, H);
  const ca = opts.colorA ?? '#bdbdbd';
  const cb = opts.colorB ?? '#a9a9a9';
  const lc = opts.lineColor ?? 'rgba(0,0,0,0.18)';

  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, ca); g.addColorStop(1, cb);
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);

  // subtle speckles
  const density = 900;
  for (let i=0;i<density;i++){
    const x = Math.random()*W, y = Math.random()*H;
    const r = Math.random()*1.2; const alpha = Math.random()*0.15;
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  }

  // tile grid
  const tile = 64; // px
  ctx.strokeStyle = lc;
  ctx.lineWidth = 2;
  for (let y=0; y<=H; y+=tile) {
    const yy = y + 0.5;
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke();
  }
  for (let x=0; x<=W; x+=tile) {
    const xx = x + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, 0); ctx.lineTo(xx, H); ctx.stroke();
  }

  return toTexture(canvas, opts.anisotropy);
}

// Procedural facade with windows and a door on ground floor
export function createFacadeTexture(widthMeters: number, heightMeters: number, opts?: {
  levels?: number; // floors
  levelH?: number; // floor height meters
  moduleW?: number; // window bay width meters
  wallColor?: string;
  windowColor?: string;
  frameColor?: string;
  doorColor?: string;
  wwr?: number; // window-to-wall ratio (height-wise)
  style?: 'curtain' | 'residential';
  anisotropy?: number;
}) {
  const levelH = opts?.levelH ?? 3.2;
  let levels = Math.max(1, Math.floor((opts?.levels ?? Math.floor(heightMeters / levelH))));
  const moduleW = Math.max(1.5, opts?.moduleW ?? 3.0);
  const bays = Math.max(2, Math.floor(widthMeters / moduleW));

  const aspect = Math.max(0.25, Math.min(4, widthMeters / heightMeters));
  const H = 1024;
  const W = Math.round(H * aspect);
  const { canvas, ctx } = makeCanvas(W, H);

  const wall = opts?.wallColor ?? '#d9d7d2';
  const frame = opts?.frameColor ?? '#444';
  // windowColor 可以从 opts 直接传入
  const win = opts?.windowColor ?? '#7aa7d9';
  const door = opts?.doorColor ?? '#6b4f2a';

  // wall base
  ctx.fillStyle = wall; ctx.fillRect(0,0,W,H);

  const gutter = 0.08; // margin ratio
  const inset = 0.1; // inner inset of window frame

  const padX = gutter * W, padY = gutter * H;
  const innerW = W - padX*2, innerH = H - padY*2;
  const cellW = innerW / bays;
  const cellH = innerH / levels;

  const style = opts?.style ?? 'residential';
  const wwr = Math.max(0.2, Math.min(0.9, opts?.wwr ?? 0.5));

  // draw grid
  for (let r=0;r<levels;r++){
    for(let c=0;c<bays;c++){
      const x0 = padX + c*cellW;
      const y0 = padY + (levels-1-r)*cellH; // ground at bottom
      const x1 = x0 + cellW, y1 = y0 + cellH;
      const isDoor = (r===0) && (c===Math.floor(bays/2));

      ctx.fillStyle = frame; // frame/structure color as base
      ctx.fillRect(x0, y0, cellW, cellH);

      if (style === 'curtain') {
        const frameInset = isDoor ? cellW*0.1 : cellW*inset;
        const frameInsetY = isDoor ? cellH*0.02 : cellH*inset;
        ctx.fillStyle = isDoor ? door : win;
        ctx.fillRect(x0+frameInset, y0+frameInsetY, cellW-2*frameInset, cellH-2*frameInsetY*(isDoor?0.6:1));
        if (isDoor) {
          ctx.fillStyle = '#d7bf7f';
          ctx.beginPath(); ctx.arc(x0 + cellW*0.8, y0 + cellH*0.5, Math.max(2, cellW*0.02), 0, Math.PI*2); ctx.fill();
        }
      } else {
        // residential: smaller window with sill and lintel
        const vMargin = (1 - wwr);
        const sill = vMargin * 0.6; // bottom wall bigger
        const head = vMargin - sill; // top wall
        const side = 0.18; // side margin ratio
        const wx0 = x0 + side*cellW;
        const wx1 = x1 - side*cellW;
        const wy0 = y0 + sill*cellH;
        const wy1 = y1 - head*cellH;
        // inner window
        ctx.fillStyle = isDoor ? door : win;
        if (isDoor) {
          const dw = (wx1-wx0)*0.7; const dx0 = (x0+x1 - dw)/2; const dy0 = y0 + cellH*0.05;
          ctx.fillRect(dx0, dy0, dw, (wy1 - dy0));
          ctx.fillStyle = '#d7bf7f';
          ctx.beginPath(); ctx.arc(dx0 + dw*0.8, dy0 + (wy1-dy0)*0.5, Math.max(2, cellW*0.02), 0, Math.PI*2); ctx.fill();
        } else {
          ctx.fillRect(wx0, wy0, wx1-wx0, wy1-wy0);
          // mullions (2x2 grid)
          ctx.strokeStyle = frame;
          ctx.lineWidth = Math.max(1, cellW*0.02);
          ctx.beginPath();
          ctx.moveTo((wx0+wx1)/2, wy0); ctx.lineTo((wx0+wx1)/2, wy1);
          ctx.moveTo(wx0, (wy0+wy1)/2); ctx.lineTo(wx1, (wy0+wy1)/2);
          ctx.stroke();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; // 允许重复铺贴用于瓷砖化
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts?.anisotropy ?? 1;
  tex.generateMipmaps = true;
  return tex;
}
