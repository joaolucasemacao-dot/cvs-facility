// A logo da empresa entra uma vez só e vai para tudo: site, artes, banner do e-mail e as cores do aplicativo.
import { deleteBlob, getBlob, putBlob } from '../lib/blobs';
import { LETRAS, letraDe } from '../lib/siteTemas';
import { coresDominantes } from '../jesse/estudio';
import { getApp, useApp } from '../store/store';

const HEX = /^#[0-9a-f]{6}$/i;
const tela = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })!] as const; };
const png = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Não consegui preparar a logo. Tente outra imagem.'))), 'image/png'));
async function abrir(f: Blob): Promise<HTMLImageElement> {
  const u = URL.createObjectURL(f), i = new Image(); i.src = u;
  try { await i.decode(); return i; } catch { throw new Error('Esta imagem não abriu. Mande a logo em PNG, JPG ou WEBP.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 4000); }
}
/** tira a sobra em volta da logo (fundo liso ou transparente) e deixa no tamanho certo */
export async function prepararLogo(f: Blob): Promise<Blob> {
  if (!/^image\//.test(f.type)) throw new Error('Escolha a imagem da logo (PNG, JPG ou WEBP).');
  if (f.size > 15_000_000) throw new Error('Esta imagem é muito pesada. Mande uma com menos de 15 MB.');
  const i = await abrir(f), W = i.naturalWidth || 512, H = i.naturalHeight || 512, k = Math.min(1, 900 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), [c, x] = tela(w, h);
  x.drawImage(i, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, canto = [0, (w - 1) * 4, (h - 1) * w * 4, (h * w - 1) * 4].map((p) => [d[p], d[p + 1], d[p + 2], d[p + 3]]);
  const liso = canto.every((q) => (q[3] < 20 && canto[0][3] < 20) || (q[3] > 235 && q.every((v, n) => Math.abs(v - canto[0][n]) < 14))), f0 = canto[0];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  if (liso) for (let y = 0; y < h; y++) for (let a = 0; a < w; a++) { const p = (y * w + a) * 4, fundo = d[p + 3] < 20 || (f0[3] > 235 && Math.abs(d[p] - f0[0]) < 22 && Math.abs(d[p + 1] - f0[1]) < 22 && Math.abs(d[p + 2] - f0[2]) < 22); if (!fundo) { if (a < x0) x0 = a; if (a > x1) x1 = a; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < x0 || (x1 - x0) * (y1 - y0) < 64) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const folga = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04); x0 = Math.max(0, x0 - folga); y0 = Math.max(0, y0 - folga); x1 = Math.min(w - 1, x1 + folga); y1 = Math.min(h - 1, y1 + folga);
  const lw = x1 - x0 + 1, lh = y1 - y0 + 1, r = Math.min(1, 512 / Math.max(lw, lh)), [s, z] = tela(Math.max(1, Math.round(lw * r)), Math.max(1, Math.round(lh * r)));
  z.imageSmoothingQuality = 'high'; z.drawImage(c, x0, y0, lw, lh, 0, 0, s.width, s.height);
  return png(s);
}
/** a cor viva da logo, se ela tiver uma */
export const corDaLogo = async (b: Blob): Promise<string> => (await coresDominantes(b, 6)).filter((c) => HEX.test(c)).find((c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 60; }) ?? '';
async function usar(b: Blob): Promise<string> {
  const k = await putBlob(b, 'lg_'), antes = getApp().brand.logoKey, cor = await corDaLogo(b).catch(() => '');
  useApp.setState((s) => ({ brand: { ...s.brand, logoKey: k, corLogo: cor || undefined } }));
  if (antes && antes !== k) void deleteBlob(antes);
  return k;
}
export const guardarLogo = async (f: Blob) => usar(await prepararLogo(f));
export const logoAtual = async () => { const k = getApp().brand.logoKey; return k ? getBlob(k) : undefined; };

// ---------- quem ainda não tem logo ----------
export interface Rascunho { letra: keyof typeof LETRAS; forma: 'selo' | 'nome' | 'inicial'; cor: string }
const luz = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b; };
const iniciais = (n: string) => n.split(/\s+/).filter((w) => w.length > 2 || /^[A-ZÀ-Ú]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || n.slice(0, 1).toUpperCase();
async function letraPronta(id: string) {
  const [nome, arq] = letraDe(id)!.fontes[0]; if (document.fonts.check(`40px "${nome}"`) && [...document.fonts].some((f) => f.family.replace(/"/g, '') === nome)) return nome;
  try { const f = new FontFace(nome, `url(${new URL(`./fontes/${arq}.woff2`, location.href.split('#')[0]).href})`, { weight: '100 900' }); await f.load(); document.fonts.add(f); return nome; } catch { return 'Georgia'; }
}
/** desenha uma logo simples só com o nome da empresa */
export async function desenharLogo(empresa: string, r: Rascunho): Promise<Blob> {
  const nome = empresa.trim().slice(0, 40) || 'Minha empresa', f = await letraPronta(r.letra), peso = letraDe(r.letra)!.peso, fonte = (t: number) => `${peso} ${t}px "${f}", Georgia, serif`, maius = letraDe(r.letra)!.maius;
  if (r.forma === 'nome') {
    const [, m] = tela(8, 8), p = maius ? nome.toUpperCase() : nome; m.font = fonte(150);
    const palavras = p.split(/\s+/), linhas: string[] = []; for (const w of palavras) { const u = linhas[linhas.length - 1]; if (u && m.measureText(`${u} ${w}`).width < 900) linhas[linhas.length - 1] = `${u} ${w}`; else linhas.push(w); }
    const W = Math.ceil(Math.max(...linhas.map((l) => m.measureText(l).width))) + 40, H = linhas.length * 158 + 50, [c, x] = tela(W, H);
    x.font = fonte(150); x.fillStyle = r.cor; x.textAlign = 'center'; x.textBaseline = 'middle'; linhas.forEach((l, i) => x.fillText(l, W / 2, 25 + 158 * i + 79)); x.fillRect(W / 2 - 60, H - 14, 120, 7);
    return prepararLogo(await png(c));
  }
  const [c, x] = tela(512, 512), dentro = luz(r.cor) > 150 ? '#17191c' : '#ffffff'; x.fillStyle = r.cor;
  x.beginPath(); if (r.forma === 'selo') x.arc(256, 256, 250, 0, 7); else x.roundRect(6, 6, 500, 500, 110); x.fill();
  const i = iniciais(nome); let t = 300; x.font = fonte(t); while (x.measureText(i).width > 320 && t > 60) { t -= 10; x.font = fonte(t); }
  x.fillStyle = dentro; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; const q = x.measureText(i); x.fillText(i, 256, 256 + (q.actualBoundingBoxAscent - q.actualBoundingBoxDescent) / 2);
  if (r.forma === 'selo') { x.strokeStyle = dentro; x.lineWidth = 5; x.beginPath(); x.arc(256, 256, 224, 0, 7); x.stroke(); }
  return png(c);
}
export const usarLogoDesenhada = async (empresa: string, r: Rascunho) => usar(await desenharLogo(empresa, r));
