// Carrossel minimalista: a mesma foto vira várias lâminas limpas, com muito respiro e a marca sempre no mesmo lugar.
import { carregarFontes, cobrir, desenharLogo, desenharTitulo, fam, lumHex, medirTitulo, misturar, PARES, type Paleta, type ParId } from './compositor';
import { loadBitmap } from '../lib/postStudio';
import type { Lamina } from '../lib/carrossel';

export type Tom = 'claro' | 'escuro' | 'cor';
export interface OpcoesMinimal { fotos: Blob[]; cores: Paleta; tom: Tom; fontes?: ParId; logo?: Blob | null; nome: string; handle?: string }
const W = 1080, H = 1350, M = 84;

/** onde está o assunto: o meio do que tem mais detalhe na foto */
export function focoDaFoto(img: ImageBitmap): { x: number; y: number } {
  const w = 40, h = Math.max(8, Math.round((40 * img.height) / img.width)), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, l = (x: number, y: number) => { const i = (y * w + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
  let s = 0, sx = 0, sy = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const e = (Math.abs(l(x + 1, y) - l(x - 1, y)) + Math.abs(l(x, y + 1) - l(x, y - 1))) ** 1.5 * (1 - 0.5 * Math.abs(x / w - 0.5)); s += e; sx += e * x; sy += e * y; }
  return s ? { x: Math.min(0.8, Math.max(0.2, sx / s / w)), y: Math.min(0.8, Math.max(0.2, sy / s / h)) } : { x: 0.5, y: 0.5 };
}
/** recorte aproximado, sem passar do que a foto aguenta */
function perto(g: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number, foco: { x: number; y: number }, zoom: number) {
  const base = Math.max(w / img.width, h / img.height), z = Math.max(1, Math.min(zoom, 2.2 / base)), sw = w / (base * z), sh = h / (base * z);
  g.drawImage(img, Math.max(0, Math.min(img.width - sw, foco.x * img.width - sw / 2)), Math.max(0, Math.min(img.height - sh, foco.y * img.height - sh / 2)), sw, sh, x, y, w, h);
}
export function tintas(tom: Tom, c: Paleta): { fundo: string; letra: string; suave: string; marca: string; sobreMarca: string } {
  const marca = [c.acento, c.fundo].find((x) => lumHex(x) < 0.3 && lumHex(x) > 0.01) ?? '#1f2937', sobreMarca = '#ffffff';
  const fundo = tom === 'escuro' ? '#131313' : tom === 'cor' ? misturar(marca, '#ffffff', 0.9) : '#faf8f5', letra = tom === 'escuro' ? '#ffffff' : '#161616';
  return { fundo, letra, suave: tom === 'escuro' ? '#c9c9c9' : '#55524d', marca, sobreMarca };
}
export async function pintarMinimal(l: Lamina[], o: OpcoesMinimal): Promise<Blob[]> {
  const par = PARES[o.fontes ?? 'editorial'], t = tintas(o.tom, o.cores), fotos = await Promise.all(o.fotos.map(loadBitmap)), focos = fotos.map(focoDaFoto), out: Blob[] = [];
  await carregarFontes(par);
  for (const [i, x] of l.entries()) {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, fim = i === l.length - 1; g.textBaseline = 'alphabetic';
    const k = Math.min(i, fotos.length - 1), f = fotos[k], foco = focos[k], apoio = (s: string, px: number, y: number, max: number, cor: string) => { g.font = `500 34px ${fam(par.apoio)}`; g.fillStyle = cor; g.textAlign = 'left'; const p = s.split(/\s+/), ls: string[] = ['']; for (const w of p) { const n = `${ls[ls.length - 1]} ${w}`.trim(); if (g.measureText(n).width <= max) ls[ls.length - 1] = n; else ls.push(w); } ls.slice(0, 3).forEach((q, j) => g.fillText(q, px, y + j * 48)); return Math.min(3, ls.length) * 48; };
    const rodape = (cor: string) => { g.font = `600 26px ${fam(par.apoio)}`; g.fillStyle = cor; g.textAlign = 'left'; let n = o.handle || o.nome; while (n.length > 4 && g.measureText(n).width > 640) n = n.slice(0, -1); g.fillText(n, M, H - 62); g.textAlign = 'right'; g.fillText(`${i + 1} / ${l.length}`, W - M, H - 62); };
    if (i === 0) {
      cobrir(g, f, 0, 0, W, H, foco); const v = g.createLinearGradient(0, H * 0.34, 0, H); v.addColorStop(0, 'rgba(8,8,10,0)'); v.addColorStop(0.5, 'rgba(8,8,10,.58)'); v.addColorStop(1, 'rgba(8,8,10,.9)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
      const b = medirTitulo(g, par, x.titulo, W - M * 2, 3, 112, 60), a = x.apoio ? 76 : 0, y = H - 140 - a - b.alt; desenharTitulo(g, par, b, M, y, '#ffffff', 'left'); if (x.apoio) apoio(x.apoio, M, y + b.alt + 54, W - M * 2, '#ededed'); rodape('#e4e4e4');
      if (o.logo) { const s = await loadBitmap(o.logo), r = Math.min(250 / s.width, 84 / s.height), w = s.width * r, h = s.height * r; s.close?.(); g.fillStyle = 'rgba(255,255,255,.94)'; g.beginPath(); g.roundRect(M - 24, 62, w + 48, h + 36, 20); g.fill(); await desenharLogo(g, o.logo, M, 80, 250, 84, 'left'); }
    } else if (fim) {
      g.fillStyle = t.marca; g.fillRect(0, 0, W, H); const R = 190; g.save(); g.beginPath(); g.arc(M + R, 300, R, 0, 7); g.clip(); perto(g, fotos[0], M, 300 - R, R * 2, R * 2, focos[0], 1.3); g.restore();
      const b = medirTitulo(g, par, x.titulo, W - M * 2, 3, 104, 56), y = 590; desenharTitulo(g, par, b, M, y, t.sobreMarca, 'left'); const alt = x.apoio ? apoio(x.apoio, M, y + b.alt + 56, W - M * 2, 'rgba(255,255,255,.88)') : 0;
      g.font = `700 34px ${fam(par.apoio)}`; const ch = x.chamada || 'Chamar no WhatsApp', w = g.measureText(ch).width + 92, by = y + b.alt + alt + 74; g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(M, by, w, 92, 46); g.fill(); g.fillStyle = t.marca; g.textAlign = 'left'; g.fillText(ch, M + 46, by + 58); rodape('rgba(255,255,255,.85)');
    } else {
      g.fillStyle = t.fundo; g.fillRect(0, 0, W, H); const ruim = !f, emCima = i % 2 === 1;
      // alterna: foto em cima com margem; foto embaixo de ponta a ponta. Nunca repete o mesmo recorte.
      const b = medirTitulo(g, par, x.titulo, W - M * 2, 3, 84, 50), desvio = { x: Math.min(0.85, Math.max(0.15, foco.x + (i % 3 - 1) * 0.14)), y: Math.min(0.85, Math.max(0.15, foco.y + (i % 2 ? -0.08 : 0.1))) }, z = fotos.length > i ? 1 : 1.25 + 0.3 * i;
      if (emCima || ruim) { const h = 700; g.save(); g.beginPath(); g.roundRect(M, M, W - M * 2, h, 28); g.clip(); perto(g, f, M, M, W - M * 2, h, desvio, z); g.restore(); const y = M + h + 66; desenharTitulo(g, par, b, M, y, t.letra, 'left'); if (x.apoio) apoio(x.apoio, M, y + b.alt + 50, W - M * 2, t.suave); rodape(t.suave); }
      else { const y = 104; desenharTitulo(g, par, b, M, y, t.letra, 'left'); const a = x.apoio ? apoio(x.apoio, M, y + b.alt + 50, W - M * 2, t.suave) : 0, topo = y + b.alt + a + 74; perto(g, f, 0, topo, W, H - topo, desvio, z); const v = g.createLinearGradient(0, H - 190, 0, H); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.66)'); g.fillStyle = v; g.fillRect(0, H - 190, W, 190); rodape('#ffffff'); }
      if (x.selo) { g.font = `700 32px ${fam(par.apoio)}`; const w = g.measureText(x.selo).width + 56; g.fillStyle = t.marca; g.beginPath(); const sy = emCima ? M + 28 : H - 190; g.roundRect(W - M - w - (emCima ? 28 : 0), sy, w, 70, 35); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(x.selo, W - M - w - (emCima ? 28 : 0) + 28, sy + 46); }
    }
    out.push(await new Promise<Blob>((ok, no) => c.toBlob((q) => (q ? ok(q) : no(new Error('Não consegui montar a imagem.'))), 'image/jpeg', 0.92)));
    await new Promise((r) => setTimeout(r, 0));
  }
  fotos.forEach((f) => f.close?.()); return out;
}
