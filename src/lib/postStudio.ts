// Estúdio da Jesse: tratamento cinematográfico + diagramação de posts (feed 4:5 e story 9:16),
// tudo feito no próprio aparelho com canvas — sem enviar a foto para nenhum servidor.
import type { PostLook } from '../store/types';

export const FORMATS = {
  feed: { w: 1080, h: 1350 },
  story: { w: 1080, h: 1920 },
} as const;

export interface RenderOptions {
  format: 'feed' | 'story';
  look: PostLook;
  headline: string;
  subline: string;
  handle: string;
  accent: string;
}

export const LOOKS: { id: PostLook; name: string; hint: string }[] = [
  { id: 'cinema', name: 'Cinema', hint: 'Teal & orange, grão de filme' },
  { id: 'editorial', name: 'Editorial', hint: 'Moldura de revista' },
  { id: 'golden', name: 'Golden hour', hint: 'Luz quente e acolhedora' },
  { id: 'noir', name: 'Noir', hint: 'Preto e branco dramático' },
  { id: 'clean', name: 'Clean', hint: 'Natural, claro e nítido' },
];

const SERIF = '"Playfair Display", "Cormorant Garamond", Georgia, "Times New Roman", serif';
const SANS = 'Inter, "Helvetica Neue", Arial, sans-serif';

async function ensureFonts() {
  try {
    await Promise.all([
      document.fonts.load(`700 80px "Playfair Display"`),
      document.fonts.load(`italic 500 80px "Playfair Display"`),
      document.fonts.load(`600 28px Inter`),
    ]);
  } catch { /* usa fontes do sistema */ }
}

export async function loadBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(blob);
  }
}

export function drawCover(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number, zoom = 1.0) {
  const r = Math.max(w / img.width, h / img.height) * zoom;
  const sw = w / r;
  const sh = h / r;
  // foco levemente acima do centro (rostos e objetos costumam estar no terço superior)
  const sx = (img.width - sw) / 2;
  const sy = Math.max(0, Math.min(img.height - sh, (img.height - sh) * 0.42));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function curveLUT(contrast: number, lift: number, gamma = 1) {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    let x = i / 255;
    x = Math.pow(x, gamma);
    // curva em S suave
    const s = x < 0.5 ? 0.5 * Math.pow(2 * x, contrast) : 1 - 0.5 * Math.pow(2 * (1 - x), contrast);
    lut[i] = clamp((lift + s * (1 - lift)) * 255);
  }
  return lut;
}

export function grade(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, look: PostLook) {
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  const cfg = {
    // tratamentos leves: a foto continua parecendo de verdade (sem amarelar, sem "sujar" os brancos)
    cinema: { contrast: 1.18, lift: 0.025, gamma: 1.0, sat: 1.02, teal: 10, orange: 8, warm: 0, mono: false },
    editorial: { contrast: 1.08, lift: 0.03, gamma: 0.98, sat: 0.95, teal: 3, orange: 4, warm: 1, mono: false },
    golden: { contrast: 1.08, lift: 0.015, gamma: 0.97, sat: 1.03, teal: 0, orange: 9, warm: 3, mono: false },
    noir: { contrast: 1.4, lift: 0.02, gamma: 1.03, sat: 0, teal: 0, orange: 0, warm: 0, mono: true },
    clean: { contrast: 1.05, lift: 0.0, gamma: 0.95, sat: 1.04, teal: 0, orange: 0, warm: 0, mono: false },
  }[look];
  const lut = curveLUT(cfg.contrast, cfg.lift, cfg.gamma);
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (cfg.mono) {
      r = g = b = l;
    } else {
      const t = l / 255;
      const sh = (1 - t) * (1 - t);
      // brancos ficam brancos: o tom quente some perto do branco (prato, parede, dente, roupa clara)
      const hi = t * t * (t > 0.8 ? Math.max(0, 1 - (t - 0.8) / 0.2) : 1);
      r += -cfg.teal * sh * 0.8 + cfg.orange * hi + cfg.warm;
      g += cfg.teal * sh * 0.25 + cfg.orange * hi * 0.45 + cfg.warm * 0.4;
      b += cfg.teal * sh - cfg.orange * hi * 0.9 - cfg.warm;
      r = l + (r - l) * cfg.sat;
      g = l + (g - l) * cfg.sat;
      b = l + (b - l) * cfg.sat;
    }
    d[i] = clamp(r);
    d[i + 1] = clamp(g);
    d[i + 2] = clamp(b);
  }
  ctx.putImageData(img, x, y);
}

export function vignette(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, strength: number) {
  const g = ctx.createRadialGradient(x + w / 2, y + h * 0.45, Math.min(w, h) * 0.35, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

let grainCanvas: HTMLCanvasElement | null = null;
export function grain(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha: number) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = grainCanvas.height = 256;
    const g = grainCanvas.getContext('2d')!;
    const id = g.createImageData(256, 256);
    for (let i = 0; i < id.data.length; i += 4) {
      const v = Math.random() * 255;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
      id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = ctx.createPattern(grainCanvas, 'repeat')!;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${px}px`;
}

function fitHeadline(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number, start: number, min: number, style = '700') {
  let size = start;
  let lines: string[] = [];
  while (size >= min) {
    ctx.font = `${style} ${size}px ${SERIF}`;
    lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines) break;
    size -= 4;
  }
  return { size, lines };
}

export async function renderPost(source: Blob, o: RenderOptions): Promise<Blob> {
  await ensureFonts();
  const img = await loadBitmap(source);
  const { w: W, h: H } = FORMATS[o.format];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const story = o.format === 'story';
  const headline = o.headline.trim();
  const subline = o.subline.trim().toUpperCase();
  const handle = o.handle.trim() ? (o.handle.startsWith('@') ? o.handle.trim() : `@${o.handle.trim()}`) : '';

  if (o.look === 'editorial') {
    ctx.fillStyle = '#F4F1EA';
    ctx.fillRect(0, 0, W, H);
    const m = 64;
    const photoH = story ? Math.round(H * 0.6) : Math.round(H * 0.68);
    const top = story ? 240 : m;
    drawCover(ctx, img, m, top, W - m * 2, photoH);
    grade(ctx, m, top, W - m * 2, photoH, 'editorial');
    grain(ctx, m, top, W - m * 2, photoH, 0.05);
    // texto na área de papel
    ctx.fillStyle = '#16130F';
    ctx.textAlign = 'center';
    let y = top + photoH + (story ? 110 : 96);
    if (subline) {
      ctx.font = `600 24px ${SANS}`;
      setSpacing(ctx, 6);
      ctx.fillStyle = o.accent;
      ctx.fillText(subline, W / 2, y - (headline ? 46 : 0));
      setSpacing(ctx, 0);
    }
    if (headline) {
      ctx.fillStyle = '#16130F';
      const f = fitHeadline(ctx, headline, W - 200, 2, story ? 92 : 76, 44, 'italic 500');
      f.lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 24 + i * f.size * 1.08));
      y += f.lines.length * f.size * 1.08;
    }
    if (handle) {
      ctx.font = `500 22px ${SANS}`;
      setSpacing(ctx, 3);
      ctx.fillStyle = '#6B645A';
      ctx.fillText(handle.toUpperCase(), W / 2, story ? H - 300 : H - 44);
      setSpacing(ctx, 0);
    }
  } else {
    drawCover(ctx, img, 0, 0, W, H, 1.02);
    grade(ctx, 0, 0, W, H, o.look);
    vignette(ctx, 0, 0, W, H, o.look === 'clean' ? 0.18 : o.look === 'noir' ? 0.55 : 0.42);
    grain(ctx, 0, 0, W, H, o.look === 'clean' ? 0.025 : o.look === 'noir' ? 0.09 : 0.06);
    // degradê inferior para leitura do texto
    const gradTop = story ? H * 0.5 : H * 0.5;
    const g = ctx.createLinearGradient(0, gradTop, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, o.look === 'clean' ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.72)');
    ctx.fillStyle = g;
    ctx.fillRect(0, gradTop, W, H - gradTop);
    if (o.look === 'cinema') {
      // faixas widescreen discretas
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      const bar = story ? 0 : 54;
      if (bar) {
        ctx.fillRect(0, 0, W, bar);
        ctx.fillRect(0, H - bar, W, bar);
      }
    }
    const left = 84;
    const bottom = story ? H - 380 : H - (o.look === 'cinema' ? 130 : 96);
    ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 18;
    let lines: string[] = [];
    let size = 0;
    if (headline) {
      const f = fitHeadline(ctx, headline, W - left * 2, 3, story ? 110 : 96, 52);
      lines = f.lines;
      size = f.size;
    }
    const blockH = lines.length * size * 1.05;
    let y = bottom - blockH;
    if (subline) {
      ctx.font = `600 24px ${SANS}`;
      setSpacing(ctx, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      // linha de acento
      ctx.shadowBlur = 0;
      ctx.fillStyle = o.accent;
      ctx.fillRect(left, y - 46, 56, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.shadowBlur = 12;
      ctx.fillText(subline, left + 76, y - 36);
      setSpacing(ctx, 0);
      y += 20;
    }
    if (headline) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${size}px ${SERIF}`;
      lines.forEach((ln, i) => ctx.fillText(ln, left, y + size * 0.85 + i * size * 1.05));
    }
    ctx.shadowBlur = 0;
    if (handle) {
      ctx.font = `600 22px ${SANS}`;
      setSpacing(ctx, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.textAlign = 'right';
      const hy = story ? 240 : o.look === 'cinema' ? 34 + 8 : 64;
      ctx.fillText(handle.toUpperCase(), W - left, story ? hy : o.look === 'cinema' ? hy : hy);
      setSpacing(ctx, 0);
    }
  }
  img.close?.();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao gerar a arte.'))), 'image/jpeg', 0.92),
  );
}

/** Reduz a foto para enviar à IA (economiza dados e tokens). */
export async function downscaleForAI(blob: Blob, max = 1280): Promise<string> {
  const img = await loadBitmap(blob);
  const r = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * r));
  c.height = Math.max(1, Math.round(img.height * r));
  const x = c.getContext('2d')!; x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); // fundo transparente viraria preto
  x.drawImage(img, 0, 0, c.width, c.height);
  const data = c.toDataURL('image/jpeg', 0.85);
  return data.split(',')[1];
}
