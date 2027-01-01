// Compositor da Jesse: monta a peça final no próprio aparelho (canvas), com a tipografia desenhada por código
// — assim o texto sai sempre correto, com acentos, mesmo quando a imagem vem de um gerador que erra letras.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/playfair-display/latin-500.css';
import '@fontsource/playfair-display/latin-700.css';
import '@fontsource/playfair-display/latin-500-italic.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/anton/latin-400.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-700.css';
import '@fontsource/dm-serif-display/latin-400.css';
import type { PostLook } from '../store/types';
import { grade, grain, loadBitmap, setSpacing, vignette, wrap } from '../lib/postStudio';
import { FORMATOS, type FormatoId } from './roteador';
import { desenharVitrine, VITRINES } from './vitrine';
import { carregarIlustra } from './ilustras';

export type LayoutId = 'foto-cheia' | 'editorial' | 'dividido' | 'minimal' | 'tipografico' | 'impacto' | 'luxo' | 'revista' | 'vitrine' | 'cartaz' | 'arco';
export type ParId = 'editorial' | 'luxo' | 'impacto' | 'moderna' | 'classica' | 'humanista';

export const LAYOUTS: { id: LayoutId; nome: string; precisaFoto: boolean }[] = [
  { id: 'vitrine', nome: 'Vitrine (cor forte)', precisaFoto: false },
  { id: 'cartaz', nome: 'Cartaz', precisaFoto: false },
  { id: 'arco', nome: 'Arco', precisaFoto: false },
  { id: 'foto-cheia', nome: 'Foto inteira', precisaFoto: true },
  { id: 'editorial', nome: 'Editorial (moldura)', precisaFoto: true },
  { id: 'dividido', nome: 'Foto + painel', precisaFoto: true },
  { id: 'minimal', nome: 'Minimalista', precisaFoto: false },
  { id: 'tipografico', nome: 'Tipográfico', precisaFoto: false },
  { id: 'impacto', nome: 'Impacto', precisaFoto: true },
  { id: 'luxo', nome: 'Luxo', precisaFoto: false },
  { id: 'revista', nome: 'Capa de revista', precisaFoto: true },
];

export interface Par { titulo: string; peso: string; italico?: boolean; apoio: string; caixaAlta?: boolean; tracking: number; entrelinha: number }
export const PARES: Record<ParId, Par & { nome: string }> = {
  editorial: { nome: 'Playfair Display + Inter', titulo: '"Playfair Display"', peso: '700', apoio: 'Inter', tracking: -0.01, entrelinha: 1.05 },
  luxo: { nome: 'Cormorant Garamond + Montserrat', titulo: '"Cormorant Garamond"', peso: '500', apoio: 'Montserrat', caixaAlta: true, tracking: 0.1, entrelinha: 1.1 },
  impacto: { nome: 'Anton + Inter', titulo: 'Anton', peso: '400', apoio: 'Inter', caixaAlta: true, tracking: 0.01, entrelinha: 1.1 },
  moderna: { nome: 'Montserrat + Inter', titulo: 'Montserrat', peso: '700', apoio: 'Inter', tracking: -0.02, entrelinha: 1.04 },
  classica: { nome: 'DM Serif Display + Inter', titulo: '"DM Serif Display"', peso: '400', apoio: 'Inter', tracking: -0.005, entrelinha: 1.04 },
  humanista: { nome: 'Inter Extra Bold', titulo: 'Inter', peso: '800', apoio: 'Inter', tracking: -0.03, entrelinha: 1.02 },
};

const FALLBACK_SERIF = 'Georgia, "Times New Roman", serif';
const FALLBACK_SANS = '"Helvetica Neue", Arial, sans-serif';
export const fam = (f: string) => `${f}, ${/Playfair|Cormorant|Serif/.test(f) ? FALLBACK_SERIF : FALLBACK_SANS}`;

export interface Paleta { fundo: string; texto: string; acento: string }

export interface ArteOpts {
  formato: FormatoId;
  layout: LayoutId;
  fontes: ParId;
  paleta: Paleta;
  titulo: string;
  apoio: string;
  chamada: string;
  selo: string;
  handle: string;
  look: PostLook;
  /** ponto de interesse da foto (0–1); o reenquadramento mantém ele dentro do quadro */
  foco: { x: number; y: number };
  posicaoTexto: 'base' | 'topo' | 'centro';
  /** foto principal; sem foto, a peça é tipográfica sobre as cores da marca */
  foto?: Blob | null;
  logo?: Blob | null;
  /** nome da marca (capa de revista usa como título-logo) */
  marca?: string;
  /** ilustração usada quando não há foto (modelos de vitrine) */
  ilustra?: string;
  /** reforço de legibilidade pedido pela revisão (0 = normal) */
  reforco?: number;
}

export interface Medidas {
  w: number; h: number;
  /** menor contraste medido entre o texto e o que está atrás dele (WCAG) */
  contraste: number;
  /** quanto a foto precisou ser ampliada (1 = sem ampliar) */
  ampliacao: number;
  /** o título precisou ser cortado porque não coube */
  tituloCortado: boolean;
  /** menor tamanho de letra usado (px) */
  menorFonte: number;
  textos: string[];
}

import { contraste, hexRgb, lumHex, luminancia, misturar } from './cores';
export { contraste, hexRgb, lumHex, luminancia, misturar };

/** Luminância "pior caso" de uma área: a parte mais clara (texto claro) ou mais escura (texto escuro). */
function lumArea(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, textoClaro: boolean): number {
  const X = Math.max(0, Math.floor(x)), Y = Math.max(0, Math.floor(y));
  const W = Math.max(1, Math.min(ctx.canvas.width - X, Math.ceil(w))), H = Math.max(1, Math.min(ctx.canvas.height - Y, Math.ceil(h)));
  const d = ctx.getImageData(X, Y, W, H).data;
  const passo = Math.max(1, Math.floor((W * H) / 4000)) * 4;
  const ls: number[] = [];
  for (let i = 0; i < d.length; i += passo) ls.push(luminancia(d[i], d[i + 1], d[i + 2]));
  ls.sort((a, b) => a - b);
  return textoClaro ? ls[Math.floor(ls.length * 0.9)] ?? 0 : ls[Math.floor(ls.length * 0.1)] ?? 1;
}

// ---------- foto ----------
export function cobrir(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number, foco: { x: number; y: number }): number {
  const r = Math.max(w / img.width, h / img.height);
  const sw = w / r, sh = h / r;
  const sx = Math.max(0, Math.min(img.width - sw, foco.x * img.width - sw / 2));
  const sy = Math.max(0, Math.min(img.height - sh, foco.y * img.height - sh / 2));
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  return r; // > 1 = ampliou
}

export async function carregarFontes(par: Par) {
  try {
    await Promise.all([
      document.fonts.load(`${par.italico ? 'italic ' : ''}${par.peso} 80px ${par.titulo}`, 'ÁÉçãõ'),
      document.fonts.load(`600 28px ${par.apoio}`, 'ÁÉçãõ'),
      document.fonts.load(`500 28px ${par.apoio}`, 'ÁÉçãõ'),
    ]);
  } catch { /* usa as fontes do sistema */ }
}

interface Bloco { linhas: string[]; tam: number; alt: number; cortado: boolean }

/**
 * Divide as palavras em exatamente n linhas minimizando a linha mais larga (e evitando terminar com uma palavra só).
 * Devolve null se não couber em n linhas.
 */
export function equilibrar(ctx: CanvasRenderingContext2D, palavras: string[], n: number, maxW: number): string[] | null {
  const k = palavras.length;
  if (n <= 1 || k <= n) return null;
  const larg = (i: number, j: number) => ctx.measureText(palavras.slice(i, j).join(' ')).width;
  // custo[i][l] = melhor "linha mais larga" para palavras[i..] em l linhas; penaliza última linha muito curta
  const memo = new Map<string, { c: number; cortes: number[] } | null>();
  const resolver = (i: number, l: number): { c: number; cortes: number[] } | null => {
    const chave = `${i}|${l}`;
    if (memo.has(chave)) return memo.get(chave)!;
    let melhor: { c: number; cortes: number[] } | null = null;
    if (l === 1) {
      const w = larg(i, k);
      const sozinha = k - i === 1 && k > 2;
      melhor = w <= maxW ? { c: w + (sozinha ? maxW * 0.35 : 0), cortes: [] } : null;
    } else {
      for (let j = i + 1; j <= k - (l - 1); j++) {
        const w = larg(i, j);
        if (w > maxW) break;
        const resto = resolver(j, l - 1);
        if (!resto) continue;
        const c = Math.max(w, resto.c);
        if (!melhor || c < melhor.c - 0.5) melhor = { c, cortes: [j, ...resto.cortes] };
      }
    }
    memo.set(chave, melhor);
    return melhor;
  };
  const r = resolver(0, n);
  if (!r) return null;
  const out: string[] = [];
  let ini = 0;
  for (const c of [...r.cortes, k]) { out.push(palavras.slice(ini, c).join(' ')); ini = c; }
  return out;
}

export function medirTitulo(ctx: CanvasRenderingContext2D, par: Par, texto: string, maxW: number, maxLinhas: number, inicio: number, minimo: number): Bloco {
  const t = par.caixaAlta ? texto.toLocaleUpperCase('pt-BR') : texto;
  let tam = inicio;
  let linhas: string[] = [];
  for (; tam >= minimo; tam -= 4) {
    ctx.font = `${par.italico ? 'italic ' : ''}${par.peso} ${tam}px ${fam(par.titulo)}`;
    setSpacing(ctx, tam * par.tracking);
    linhas = wrap(ctx, t, maxW);
    if (linhas.length <= maxLinhas && linhas.every((l) => ctx.measureText(l).width <= maxW)) break;
  }
  if (tam < minimo) tam = minimo;
  let cortado = false;
  if (linhas.length > maxLinhas) {
    cortado = true;
    linhas = linhas.slice(0, maxLinhas);
    linhas[maxLinhas - 1] = linhas[maxLinhas - 1].replace(/\s+\S*$/, '') + '…';
  }
  // linhas equilibradas (sem palavra sozinha na última linha): mesma quantidade de linhas, a mais larga o mais estreita possível
  if (!cortado && linhas.length >= 2) linhas = equilibrar(ctx, linhas.join(' ').split(/\s+/), linhas.length, maxW) ?? linhas;
  return { linhas, tam, alt: linhas.length * tam * par.entrelinha, cortado };
}

export function desenharTitulo(ctx: CanvasRenderingContext2D, par: Par, b: Bloco, x: number, yTopo: number, cor: string, alinhar: CanvasTextAlign) {
  ctx.font = `${par.italico ? 'italic ' : ''}${par.peso} ${b.tam}px ${fam(par.titulo)}`;
  setSpacing(ctx, b.tam * par.tracking);
  ctx.fillStyle = cor;
  ctx.textAlign = alinhar;
  ctx.textBaseline = 'alphabetic';
  b.linhas.forEach((l, i) => ctx.fillText(l, x, yTopo + b.tam * 0.86 + i * b.tam * par.entrelinha));
  setSpacing(ctx, 0);
}

export function rotulo(ctx: CanvasRenderingContext2D, par: Par, texto: string, x: number, y: number, tam: number, cor: string, alinhar: CanvasTextAlign, maxW: number): number {
  if (!texto) return 0;
  ctx.font = `600 ${tam}px ${fam(par.apoio)}`;
  setSpacing(ctx, tam * 0.16);
  let t = texto.toLocaleUpperCase('pt-BR');
  // primeiro diminui um pouco a letra (até 72%); só corta se mesmo assim não couber — e corta com reticências
  let tf = tam;
  while (ctx.measureText(t).width > maxW && tf > tam * 0.72) { tf -= 1; ctx.font = `600 ${tf}px ${fam(par.apoio)}`; setSpacing(ctx, tf * 0.16); }
  if (ctx.measureText(t).width > maxW) {
    while (ctx.measureText(t + '…').width > maxW && t.lastIndexOf(' ') > 0) t = t.slice(0, t.lastIndexOf(' ')).replace(/[,;:]$/, '');
    t += '…';
  }
  ctx.fillStyle = cor;
  ctx.textAlign = alinhar;
  ctx.fillText(t, x, y);
  setSpacing(ctx, 0);
  return tam;
}

function pilula(ctx: CanvasRenderingContext2D, par: Par, texto: string, x: number, y: number, tam: number, fundo: string, cor: string, alinhar: 'left' | 'center' | 'right') {
  if (!texto) return;
  ctx.font = `600 ${tam}px ${fam(par.apoio)}`;
  setSpacing(ctx, tam * 0.04);
  const w = ctx.measureText(texto).width + tam * 2.2;
  const h = tam * 2.3;
  const x0 = alinhar === 'center' ? x - w / 2 : alinhar === 'right' ? x - w : x;
  ctx.fillStyle = fundo;
  ctx.beginPath();
  ctx.roundRect(x0, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = cor;
  ctx.textAlign = 'center';
  ctx.fillText(texto, x0 + w / 2, y + h * 0.66);
  setSpacing(ctx, 0);
}

export async function desenharLogo(ctx: CanvasRenderingContext2D, logo: Blob | null | undefined, x: number, y: number, maxW: number, maxH: number, alinhar: 'left' | 'right' | 'center') {
  if (!logo) return;
  try {
    const img = await loadBitmap(logo);
    const r = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * r, h = img.height * r;
    const x0 = alinhar === 'right' ? x - w : alinhar === 'center' ? x - w / 2 : x;
    ctx.drawImage(img, x0, y, w, h);
    img.close?.();
  } catch { /* logo ilegível: segue sem */ }
}

function fundoMarca(ctx: CanvasRenderingContext2D, W: number, H: number, p: Paleta) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, p.fundo);
  g.addColorStop(1, misturar(p.fundo, lumHex(p.fundo) > 0.4 ? '#000000' : '#ffffff', 0.08));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // textura de papel muito sutil
  grain(ctx, 0, 0, W, H, 0.035);
}

/** Escurece (ou clareia) atrás do texto até o contraste passar de 4,5:1 — degradê suave, sem faixa nem "sujeira". */
function vedarAteLer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, textoClaro: boolean, reforco: number, direcao: 'base' | 'topo' | 'centro'): number {
  const corTexto = textoClaro ? 1 : 0;
  let c = contraste(corTexto, lumArea(ctx, x, y, w, h, textoClaro));
  // tom quase preto levemente quente (fica natural em foto) ou branco quente
  const tom = textoClaro ? '14,11,9' : '252,250,246';
  const W = ctx.canvas.width, H = ctx.canvas.height;
  let forca = 0.5 + Math.max(0, reforco) * 0.08;
  for (let passo = 0; passo < 6 && (c < 4.6 || passo === 0); passo++) {
    if (direcao === 'centro') {
      const cx = x + w / 2, cy = y + h / 2;
      const g = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.15, cx, cy, Math.max(w, h) * 0.9);
      g.addColorStop(0, `rgba(${tom},${(forca * 0.7).toFixed(3)})`);
      g.addColorStop(1, `rgba(${tom},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else {
      // começa bem antes do texto e vai "fechando" com curva suave (ease-in), como fazem os diretores de arte
      const alcance = Math.min(H, h * 1.6 + H * 0.22);
      const ini = direcao === 'base' ? Math.max(0, y - alcance * 0.55) : Math.min(H, y + h + alcance * 0.55);
      const fim = direcao === 'base' ? H : 0;
      const g = ctx.createLinearGradient(0, ini, 0, fim);
      // até o começo do texto sobe suave (ease-in); da linha do texto em diante já está forte
      const tt = Math.min(0.9, Math.max(0.1, direcao === 'base' ? (y - ini) / (fim - ini) : (ini - (y + h)) / (ini - fim)));
      for (let i = 0; i <= 6; i++) { const t = (i / 6) * tt; g.addColorStop(t, `rgba(${tom},${(forca * 0.8 * Math.pow(t / tt, 1.8)).toFixed(3)})`); }
      g.addColorStop(1, `rgba(${tom},${forca.toFixed(3)})`);
      ctx.fillStyle = g;
      if (direcao === 'base') ctx.fillRect(0, ini, W, H - ini); else ctx.fillRect(0, 0, W, ini);
    }
    c = contraste(corTexto, lumArea(ctx, x, y, w, h, textoClaro));
    forca = Math.min(0.9, forca * 0.8); // as próximas camadas somam menos (evita escurecer demais)
  }
  return c;
}

/** Leve escurecido no topo para o @ e o selo lerem bem sobre a foto. */
function vedarTopo(ctx: CanvasRenderingContext2D, ate: number) {
  const g = ctx.createLinearGradient(0, 0, 0, ate);
  g.addColorStop(0, 'rgba(14,11,9,0.34)');
  g.addColorStop(1, 'rgba(14,11,9,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ctx.canvas.width, ate);
}

// ---------- montagem ----------
export async function comporArte(o: ArteOpts, tipo: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<{ blob: Blob; medidas: Medidas }> {
  const { w: W, h: H } = FORMATOS[o.formato];
  const par = PARES[o.fontes] ?? PARES.editorial;
  await carregarFontes(par);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const img = o.foto ? await loadBitmap(o.foto) : null;
  const horizontal = W > H * 1.15;
  const base = Math.min(W, H);
  const m = Math.round(base * 0.078); // margem
  const seguroTopo = o.formato === 'story' || o.formato === 'tiktok' ? 250 : m;
  const seguroBase = o.formato === 'story' || o.formato === 'tiktok' ? 340 : m;
  const handle = o.handle.trim() ? (o.handle.trim().startsWith('@') ? o.handle.trim() : `@${o.handle.trim()}`) : '';
  const titulo = o.titulo.trim();
  const apoio = o.apoio.trim();
  const reforco = o.reforco ?? 0;
  let ampliacao = 1;
  let menorFonte = 999;
  let piorContraste = 21;
  let tituloCortado = false;
  const anotar = (c: number) => { piorContraste = Math.min(piorContraste, c); };
  const fonte = (t: number) => { menorFonte = Math.min(menorFonte, t); return t; };
  const layout: LayoutId = !img && LAYOUTS.find((l) => l.id === o.layout)?.precisaFoto ? 'tipografico' : o.layout;
  const corTextoMarca = o.paleta.texto;
  const titMax = horizontal ? 3 : 4;
  // story/vertical alto: letras maiores (a tela do celular mostra a peça inteira, sem legenda)
  const alto = H / W > 1.5 ? 1.2 : 1;
  const tamTit = Math.round(base * (horizontal ? 0.1 : 0.088) * alto);
  const tamMin = Math.round(base * 0.045 * alto);
  const tamRot = fonte(Math.max(20, Math.round(base * 0.024 * alto)));

  const fotoCheia = (lk: PostLook) => {
    ampliacao = cobrir(ctx, img!, 0, 0, W, H, o.foco);
    grade(ctx, 0, 0, W, H, lk);
    vignette(ctx, 0, 0, W, H, lk === 'clean' ? 0.1 : 0.22);
    grain(ctx, 0, 0, W, H, lk === 'clean' ? 0.015 : 0.03);
  };

  if (VITRINES.includes(layout)) {
    await Promise.all(['400 60px Anton', '800 30px Inter'].map((f) => document.fonts.load(f, 'ÁÉçãõ$%').catch(() => undefined)));
    const r = await desenharVitrine({
      ctx, W, H, topo: seguroTopo, base: seguroBase, m, un: base, alto, par, paleta: o.paleta, titulo, apoio, chamada: o.chamada, selo: o.selo, handle, marca: o.marca ?? '', logo: o.logo,
      arte: img ?? await carregarIlustra(o.ilustra, base), ehFoto: !!img, foco: o.foco,
    }, layout);
    piorContraste = r.contraste; menorFonte = r.menorFonte; tituloCortado = r.cortado; ampliacao = r.ampliacao;
  } else if (layout === 'foto-cheia' || layout === 'impacto' || (layout === 'luxo' && img) || layout === 'revista') {
    fotoCheia(layout === 'luxo' ? (o.look === 'clean' ? 'editorial' : o.look) : o.look);
    if (layout === 'impacto') { ctx.fillStyle = 'rgba(14,11,9,0.16)'; ctx.fillRect(0, 0, W, H); }
    const parT = layout === 'impacto' ? PARES.impacto : layout === 'luxo' ? PARES.luxo : par;
    const larg = W - m * 2;
    const b = titulo ? medirTitulo(ctx, parT, titulo, horizontal ? larg * 0.62 : larg, titMax, layout === 'impacto' ? Math.round(tamTit * 1.35) : layout === 'luxo' ? Math.round(tamTit * 0.8) : tamTit, tamMin) : null;
    if (b) { tituloCortado = b.cortado; fonte(b.tam); }
    const alinhar: CanvasTextAlign = layout === 'luxo' ? 'center' : 'left';
    const xT = alinhar === 'center' ? W / 2 : m;
    const blocoH = (b?.alt ?? 0) + (apoio ? tamRot * 2.4 : 0) + (o.chamada ? tamRot * 3.6 : 0);
    // texto nunca no meio da foto (em cima do assunto): vai para baixo, ou para cima se o assunto estiver embaixo
    const pos: 'base' | 'topo' = o.posicaoTexto === 'topo' || (o.posicaoTexto === 'centro' && o.foco.y > 0.58) ? 'topo' : 'base';
    let yT: number;
    if (layout === 'revista') yT = H - seguroBase - blocoH;
    else if (pos === 'topo') yT = seguroTopo + base * 0.06 + (o.logo || handle ? base * 0.08 : 0);
    else yT = H - seguroBase - blocoH - base * 0.02;
    const areaX = alinhar === 'center' ? m : m, areaW = larg;
    piorContraste = vedarAteLer(ctx, areaX, yT, areaW, blocoH, true, reforco, pos);
    if (layout === 'revista') {
      // título-logo no topo
      const nome = (o.marca || titulo).toLocaleUpperCase('pt-BR');
      const bl = medirTitulo(ctx, PARES.classica, nome, W - m * 2, 1, Math.round(base * 0.2), Math.round(base * 0.07));
      anotar(vedarAteLer(ctx, m, seguroTopo, W - m * 2, bl.alt, true, reforco, 'topo'));
      desenharTitulo(ctx, PARES.classica, bl, W / 2, seguroTopo, '#FFFFFF', 'center');
    }
    let y = yT;
    if (apoio) {
      if (alinhar === 'left') { ctx.fillStyle = o.paleta.acento; ctx.fillRect(m, y + tamRot * 0.1, base * 0.05, Math.max(3, base * 0.004)); }
      rotulo(ctx, parT, apoio, alinhar === 'left' ? m + base * 0.07 : W / 2, y + tamRot * 0.5, tamRot, 'rgba(255,255,255,0.95)', alinhar, larg - base * 0.07);
      y += tamRot * 2.4;
    }
    if (b) {
      if (layout === 'impacto') { ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 14; }
      desenharTitulo(ctx, parT, b, xT, y, '#FFFFFF', alinhar);
      ctx.shadowBlur = 0;
      y += b.alt;
      if (layout === 'luxo') { ctx.fillStyle = o.paleta.acento; ctx.fillRect(W / 2 - base * 0.05, y + tamRot * 0.8, base * 0.1, 2); }
    }
    if (o.chamada) pilula(ctx, parT, o.chamada, alinhar === 'center' ? W / 2 : m, y + tamRot * 1.4, fonte(Math.round(tamRot * 1.05)), layout === 'impacto' ? o.paleta.acento : 'rgba(255,255,255,0.94)', layout === 'impacto' ? (lumHex(o.paleta.acento) > 0.35 ? '#111111' : '#FFFFFF') : '#111111', alinhar === 'center' ? 'center' : 'left');
    // logo/handle no topo
    const yTopo = seguroTopo + (layout === 'revista' ? base * 0.24 : 0);
    if ((handle || o.selo || o.logo) && pos === 'base' && layout !== 'revista') vedarTopo(ctx, yTopo + base * 0.16);
    if (o.logo) await desenharLogo(ctx, o.logo, W - m, yTopo, base * 0.2, base * 0.07, 'right');
    else if (handle) rotulo(ctx, par, handle, W - m, yTopo + tamRot, tamRot, 'rgba(255,255,255,0.88)', 'right', W / 2);
    if (o.selo) pilula(ctx, par, o.selo, m, yTopo - tamRot * 0.4, tamRot, o.paleta.acento, lumHex(o.paleta.acento) > 0.35 ? '#111111' : '#FFFFFF', 'left');
  } else if (layout === 'editorial' || layout === 'dividido' || (layout === 'minimal' && img)) {
    const papel = layout === 'editorial' ? '#F4F1EA' : o.paleta.fundo;
    ctx.fillStyle = papel;
    ctx.fillRect(0, 0, W, H);
    grain(ctx, 0, 0, W, H, 0.03);
    const corT = contraste(lumHex(papel), lumHex(corTextoMarca)) >= 4.5 ? corTextoMarca : lumHex(papel) > 0.4 ? '#16130F' : '#FFFFFF';
    const corApoio = contraste(lumHex(papel), lumHex(o.paleta.acento)) >= 3 ? o.paleta.acento : corT;
    // área da foto
    let fx: number, fy: number, fw: number, fh: number; // eslint-disable-line prefer-const
    if (layout === 'dividido' && horizontal) { fx = 0; fy = 0; fw = Math.round(W * 0.55); fh = H; }
    else if (layout === 'dividido') { fx = 0; fy = 0; fw = W; fh = Math.round(H * 0.6); }
    else if (layout === 'minimal') { fx = m * 2; fy = seguroTopo + m; fw = W - m * 4; fh = Math.round((H - seguroTopo - seguroBase) * 0.62); }
    else { fx = m; fy = seguroTopo; fw = W - m * 2; fh = Math.round((H - seguroTopo - seguroBase) * (horizontal ? 1 : 0.7)); if (horizontal) fw = Math.round(W * 0.5); }
    // a foto cede espaço ao texto: mede o bloco de texto num tamanho confortável e só então define a altura da foto
    const parPre = layout === 'minimal' ? { ...par, tracking: Math.max(par.tracking, 0.02) } : layout === 'editorial' ? { ...par, italico: par.titulo.includes('Playfair'), peso: par.titulo.includes('Playfair') ? '500' : par.peso } : par;
    if (!horizontal) {
      const iniPre = Math.round(tamTit * (layout === 'minimal' ? 0.6 : 0.82));
      const bPre = titulo ? medirTitulo(ctx, parPre, titulo, W - m * 2, 3, iniPre, Math.max(tamMin, Math.round(iniPre * 0.8))) : null;
      const rod = o.logo ? base * 0.1 : handle ? tamRot * 2.2 : 0;
      const precisa = (bPre?.alt ?? 0) + (apoio ? tamRot * 2.2 : 0) + (o.chamada ? tamRot * 3.4 : 0) + rod + m * 1.6;
      const maxFh = Math.floor(H - seguroBase - fy - precisa);
      fh = Math.max(Math.round((H - seguroTopo - seguroBase) * 0.38), Math.min(fh, maxFh));
    }
    ampliacao = cobrir(ctx, img!, fx, fy, fw, fh, o.foco);
    grade(ctx, fx, fy, fw, fh, o.look === 'cinema' ? 'editorial' : o.look);
    grain(ctx, fx, fy, fw, fh, 0.04);
    // área do texto
    let tx: number, ty: number, tw: number, th: number;
    if (horizontal) { tx = fx + fw + m; ty = seguroTopo; tw = W - tx - m; th = H - seguroTopo - seguroBase; }
    else { tx = m; ty = fy + fh + m * 0.8; tw = W - m * 2; th = H - ty - seguroBase; }
    const alinhar: CanvasTextAlign = layout === 'dividido' ? 'left' : 'center';
    const xT = alinhar === 'center' ? tx + tw / 2 : tx;
    const parT = parPre;
    // reserva o rodapé para o logo/@ e encolhe o título se o bloco não couber
    const rodape = horizontal ? 0 : o.logo ? base * 0.1 : handle ? tamRot * 2.2 : 0;
    const util = th - rodape;
    const extras = (apoio ? tamRot * 2.2 : 0) + (o.chamada ? tamRot * 3.4 : 0);
    let ini = Math.round(tamTit * (layout === 'minimal' ? 0.6 : 0.82));
    let b = titulo ? medirTitulo(ctx, parT, titulo, tw, alto > 1 ? 4 : 3, ini, tamMin) : null;
    while (b && b.alt + extras > util && ini > tamMin) { ini = Math.max(tamMin, Math.round(ini * 0.86)); b = medirTitulo(ctx, parT, titulo, tw, alto > 1 ? 4 : 3, ini, tamMin); }
    if (b) { tituloCortado = b.cortado || b.alt + extras > util + 2; fonte(b.tam); }
    const blocoH = (b?.alt ?? 0) + extras;
    let y = ty + Math.max(0, (util - blocoH) * (layout === 'dividido' ? 0.35 : 0.45));
    if (apoio) { rotulo(ctx, parT, apoio, xT, y + tamRot, tamRot, corApoio, alinhar, tw); y += tamRot * 2.2; }
    if (b) { desenharTitulo(ctx, parT, b, xT, y, corT, alinhar); y += b.alt; }
    if (o.chamada) pilula(ctx, parT, o.chamada, xT, y + tamRot * 1.2, fonte(Math.round(tamRot * 1.05)), o.paleta.acento, lumHex(o.paleta.acento) > 0.35 ? '#111111' : '#FFFFFF', alinhar === 'center' ? 'center' : 'left');
    anotar(contraste(lumHex(papel), lumHex(corT)));
    if (o.logo) await desenharLogo(ctx, o.logo, horizontal ? W - m : W / 2, H - seguroBase - base * 0.06 + (seguroBase > m ? 0 : base * 0.01), base * 0.18, base * 0.05, horizontal ? 'right' : 'center');
    else if (handle) rotulo(ctx, par, handle, horizontal ? W - m : W / 2, H - seguroBase + (seguroBase > m ? -tamRot : tamRot * 0.2), fonte(Math.round(tamRot * 0.9)), lumHex(papel) > 0.4 ? '#6B645A' : 'rgba(255,255,255,0.75)', horizontal ? 'right' : 'center', W);
  } else if (layout === 'luxo') {
    // LUXO sem foto: fundo escuro da marca, moldura fina dupla no acento, serifa em caixa alta centralizada
    const escuro = lumHex(o.paleta.fundo) < 0.25 ? o.paleta.fundo : lumHex(o.paleta.texto) < 0.25 ? o.paleta.texto : '#16130F';
    const g = ctx.createRadialGradient(W / 2, H * 0.42, base * 0.1, W / 2, H * 0.5, Math.max(W, H) * 0.75);
    g.addColorStop(0, misturar(escuro, '#ffffff', 0.07));
    g.addColorStop(1, misturar(escuro, '#000000', 0.25));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    grain(ctx, 0, 0, W, H, 0.04);
    const ouro = contraste(lumHex(escuro), lumHex(o.paleta.acento)) >= 3 ? o.paleta.acento : '#C9A45C';
    const claro = '#F6F1E7';
    // moldura dupla
    const mf = m * 0.7;
    ctx.strokeStyle = ouro;
    ctx.lineWidth = Math.max(2, base * 0.0025);
    ctx.strokeRect(mf, seguroTopo > m ? seguroTopo - m * 0.6 : mf, W - mf * 2, H - (seguroTopo > m ? seguroTopo - m * 0.6 : mf) - (seguroBase > m ? seguroBase - m * 0.6 : mf));
    ctx.globalAlpha = 0.45;
    const mi = mf + base * 0.018;
    ctx.strokeRect(mi, (seguroTopo > m ? seguroTopo - m * 0.6 : mf) + base * 0.018, W - mi * 2, H - (seguroTopo > m ? seguroTopo - m * 0.6 : mf) - (seguroBase > m ? seguroBase - m * 0.6 : mf) - base * 0.036);
    ctx.globalAlpha = 1;
    const parT = PARES.luxo;
    const larg = W - m * 3.2;
    const b = titulo ? medirTitulo(ctx, parT, titulo, larg, horizontal ? 3 : 4, Math.round(tamTit * 1.05), tamMin) : null;
    if (b) { tituloCortado = b.cortado; fonte(b.tam); }
    const blocoH = (b?.alt ?? 0) + (apoio ? tamRot * 3 : 0) + tamRot * 2.2 + (o.chamada ? tamRot * 3.8 : 0);
    let y = (H - blocoH) / 2;
    if (o.logo) await desenharLogo(ctx, o.logo, W / 2, Math.max(seguroTopo + base * 0.05, y - base * 0.2), base * 0.18, base * 0.08, 'center');
    if (apoio) { rotulo(ctx, parT, apoio, W / 2, y + tamRot, tamRot, ouro, 'center', larg); y += tamRot * 3; }
    if (b) { desenharTitulo(ctx, parT, b, W / 2, y, claro, 'center'); y += b.alt; }
    // ornamento: linha — losango — linha
    const oy = y + tamRot * 1.1, ow = base * 0.09, d = base * 0.009;
    ctx.fillStyle = ouro;
    ctx.fillRect(W / 2 - ow - d * 2, oy, ow, Math.max(2, base * 0.002));
    ctx.fillRect(W / 2 + d * 2, oy, ow, Math.max(2, base * 0.002));
    ctx.beginPath(); ctx.moveTo(W / 2, oy - d); ctx.lineTo(W / 2 + d, oy); ctx.lineTo(W / 2, oy + d); ctx.lineTo(W / 2 - d, oy); ctx.closePath(); ctx.fill();
    y += tamRot * 2.2;
    if (o.chamada) pilula(ctx, parT, o.chamada, W / 2, y + tamRot * 0.8, fonte(Math.round(tamRot * 1.05)), ouro, lumHex(ouro) > 0.35 ? '#111111' : '#FFFFFF', 'center');
    anotar(contraste(lumHex(escuro), lumHex(claro)));
    if (handle && !o.logo) rotulo(ctx, parT, handle, W / 2, H - seguroBase - (seguroBase > m ? tamRot * 0.2 : tamRot * 1.4), fonte(Math.round(tamRot * 0.9)), ouro, 'center', W);
    if (o.selo) rotulo(ctx, parT, o.selo, W / 2, (seguroTopo > m ? seguroTopo : mf) + base * 0.07, fonte(Math.round(tamRot * 0.95)), ouro, 'center', W);
  } else if (layout === 'minimal') {
    // MINIMAL sem foto: cartaz claro, muito respiro, título grande, moldura fina e um ponto de cor
    fundoMarca(ctx, W, H, o.paleta);
    const fundo = o.paleta.fundo;
    const corT = contraste(lumHex(fundo), lumHex(corTextoMarca)) >= 4.5 ? corTextoMarca : lumHex(fundo) > 0.4 ? '#141414' : '#FFFFFF';
    const corA = contraste(lumHex(fundo), lumHex(o.paleta.acento)) >= 3 ? o.paleta.acento : corT;
    const mf = m * 0.75;
    const topoF = seguroTopo > m ? seguroTopo - m * 0.5 : mf;
    const baseF = seguroBase > m ? seguroBase - m * 0.5 : mf;
    ctx.strokeStyle = misturar(fundo, corT, 0.35);
    ctx.lineWidth = Math.max(2, base * 0.002);
    ctx.strokeRect(mf, topoF, W - mf * 2, H - topoF - baseF);
    const larg = W - m * 3;
    const b = titulo ? medirTitulo(ctx, par, titulo, larg, horizontal ? 3 : 4, Math.round(tamTit * 1.12), tamMin) : null;
    if (b) { tituloCortado = b.cortado; fonte(b.tam); }
    const blocoH = (b?.alt ?? 0) + (apoio ? tamRot * 2.8 : 0) + (o.chamada ? tamRot * 4.2 : 0);
    let y = (H - blocoH) / 2 - base * 0.02;
    // ponto de cor acima do bloco
    ctx.fillStyle = corA;
    ctx.beginPath(); ctx.arc(W / 2, y - base * 0.06, base * 0.012, 0, Math.PI * 2); ctx.fill();
    if (apoio) { rotulo(ctx, par, apoio, W / 2, y + tamRot, tamRot, corA, 'center', larg); y += tamRot * 2.8; }
    if (b) { desenharTitulo(ctx, par, b, W / 2, y, corT, 'center'); y += b.alt; }
    if (o.chamada) {
      // chamada discreta: texto sublinhado no acento (mais elegante que botão)
      const tam = fonte(Math.round(tamRot * 1.15));
      ctx.font = `600 ${tam}px ${fam(par.apoio)}`;
      setSpacing(ctx, tam * 0.06);
      ctx.fillStyle = corT; ctx.textAlign = 'center';
      const yc = y + tamRot * 2.6;
      ctx.fillText(o.chamada, W / 2, yc);
      const cw = ctx.measureText(o.chamada).width;
      ctx.fillStyle = corA; ctx.fillRect(W / 2 - cw / 2, yc + tam * 0.35, cw, Math.max(3, base * 0.004));
      setSpacing(ctx, 0);
    }
    anotar(contraste(lumHex(fundo), lumHex(corT)));
    if (o.logo) await desenharLogo(ctx, o.logo, W / 2, H - baseF - base * 0.12, base * 0.18, base * 0.06, 'center');
    else if (handle) rotulo(ctx, par, handle, W / 2, H - baseF - base * 0.05, fonte(Math.round(tamRot * 0.9)), misturar(fundo, corT, 0.7), 'center', W);
    if (o.selo) rotulo(ctx, par, o.selo, W / 2, topoF + base * 0.08, fonte(Math.round(tamRot * 0.95)), corA, 'center', W);
  } else {
    // TIPOGRÁFICO: a frase é a imagem — título enorme alinhado à esquerda, bloco de cor da marca com a chamada
    fundoMarca(ctx, W, H, o.paleta);
    const fundo = o.paleta.fundo;
    const corT = contraste(lumHex(fundo), lumHex(corTextoMarca)) >= 4.5 ? corTextoMarca : lumHex(fundo) > 0.4 ? '#141414' : '#FFFFFF';
    const corA = contraste(lumHex(fundo), lumHex(o.paleta.acento)) >= 3 ? o.paleta.acento : corT;
    let corBloco = o.paleta.acento;
    const melhorTexto = (c: string) => (contraste(lumHex(c), 1) >= contraste(lumHex(c), lumHex('#141414')) ? '#FFFFFF' : '#141414');
    // a chamada dentro do bloco precisa de 4,5:1: escurece (ou clareia) um pouco o tom da marca se faltar
    for (let i = 0; i < 6 && contraste(lumHex(corBloco), lumHex(melhorTexto(corBloco))) < 4.5; i++) corBloco = misturar(corBloco, melhorTexto(corBloco) === '#FFFFFF' ? '#000000' : '#ffffff', 0.1);
    const textoBloco = melhorTexto(corBloco);
    // forma grande da marca saindo do canto (dá movimento sem poluir)
    ctx.fillStyle = misturar(fundo, corBloco, 0.14);
    ctx.beginPath(); ctx.arc(W * 0.92, seguroTopo * 0.4 + base * 0.12, base * 0.42, 0, Math.PI * 2); ctx.fill();
    const blocoAlt = Math.round((o.chamada || handle ? (alto > 1 ? 0.1 : 0.2) : 0.07) * H) + (seguroBase > m ? seguroBase - m : 0);
    ctx.fillStyle = corBloco;
    ctx.fillRect(0, H - blocoAlt, W, blocoAlt);
    const larg = W - m * 2;
    const util = H - blocoAlt - seguroTopo - base * 0.16;
    let ini = Math.round(tamTit * (horizontal ? 1.15 : 1.55));
    let b = titulo ? medirTitulo(ctx, par, titulo, larg, horizontal ? 3 : 5, ini, tamMin) : null;
    while (b && b.alt + (apoio ? tamRot * 2.8 : 0) > util && ini > tamMin) { ini = Math.max(tamMin, Math.round(ini * 0.88)); b = medirTitulo(ctx, par, titulo, larg, horizontal ? 3 : 5, ini, tamMin); }
    if (b) { tituloCortado = b.cortado; fonte(b.tam); }
    const blocoH = (b?.alt ?? 0) + (apoio ? tamRot * 2.8 : 0);
    // barra de acento no topo e selo
    ctx.fillStyle = corA;
    ctx.fillRect(m, seguroTopo + base * 0.02, base * 0.11, Math.max(6, base * 0.008));
    if (o.selo) pilula(ctx, par, o.selo, W - m, seguroTopo - tamRot * 0.2, tamRot, corA, lumHex(corA) > 0.35 ? '#111111' : '#FFFFFF', 'right');
    let y = H - blocoAlt - base * 0.07 - blocoH;
    if (apoio) { rotulo(ctx, par, apoio, m, y + tamRot, tamRot, corA, 'left', larg); y += tamRot * 2.8; }
    if (b) { desenharTitulo(ctx, par, b, m, y, corT, 'left'); }
    anotar(contraste(lumHex(fundo), lumHex(corT)));
    // dentro do bloco: chamada (texto + seta) à esquerda, @ ou logo à direita
    const yb = H - blocoAlt + (blocoAlt - (seguroBase > m ? seguroBase - m : 0)) / 2;
    if (o.chamada) {
      const tam = fonte(Math.round(tamRot * 1.3));
      ctx.font = `700 ${tam}px ${fam(par.apoio)}`;
      ctx.fillStyle = textoBloco; ctx.textAlign = 'left';
      ctx.fillText(`${o.chamada}  →`, m, yb + tam * 0.36);
      anotar(contraste(lumHex(corBloco), lumHex(textoBloco)));
    }
    if (o.logo) await desenharLogo(ctx, o.logo, W - m, yb - base * 0.03, base * 0.16, base * 0.06, 'right');
    else if (handle) rotulo(ctx, par, handle, o.chamada ? W - m : m, yb + tamRot * 0.36, fonte(Math.round(tamRot * 0.95)), textoBloco, o.chamada ? 'right' : 'left', W / 2);
  }
  img?.close?.();
  const medidas: Medidas = {
    w: W, h: H, contraste: Math.round(piorContraste * 10) / 10, ampliacao: Math.round(ampliacao * 100) / 100,
    tituloCortado, menorFonte: menorFonte === 999 ? 0 : menorFonte, textos: [titulo, apoio, o.chamada, o.selo].filter(Boolean),
  };
  const blob = await new Promise<Blob>((ok, erro) => canvas.toBlob((bl) => (bl ? ok(bl) : erro(new Error('Não consegui montar a arte.'))), tipo, 0.93));
  return { blob, medidas };
}
