// Modelos "de vitrine" da Jesse: cor forte, ilustração (ou foto) grande e selo de preço. Funcionam mesmo sem foto e sem IA.
import type { LayoutId, Par, Paleta } from './compositor';
import { desenharLogo, desenharTitulo, fam, medirTitulo, rotulo } from './compositor';
import { contraste, lumHex, misturar } from './cores';
import { setSpacing } from '../lib/postStudio';

export const VITRINES: LayoutId[] = ['vitrine', 'cartaz', 'arco'];

interface Ctx {
  ctx: CanvasRenderingContext2D; W: number; H: number; topo: number; base: number; m: number; un: number; alto: number;
  par: Par; paleta: Paleta; titulo: string; apoio: string; chamada: string; selo: string; handle: string; marca: string; logo?: Blob | null;
  arte?: CanvasImageSource & { width: number; height: number }; ehFoto: boolean; foco: { x: number; y: number };
}
export interface Saida { contraste: number; menorFonte: number; cortado: boolean; ampliacao: number }

const legivel = (fundo: string) => (contraste(lumHex(fundo), 1) >= 4.5 || contraste(lumHex(fundo), 1) >= contraste(lumHex(fundo), lumHex('#141414')) ? '#FFFFFF' : '#141414');

function confete(c: CanvasRenderingContext2D, pontos: [number, number, number, number][], cor: string, un: number) {
  // [x, y, tamanho, tipo 0 bola · 1 anel · 2 cruz]
  for (const [x, y, t, tipo] of pontos) {
    c.fillStyle = cor; c.strokeStyle = cor; c.lineWidth = un * 0.009; c.lineCap = 'round';
    const r = un * t;
    if (tipo === 0) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    else if (tipo === 1) { c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
    else { c.beginPath(); c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r); c.stroke(); }
  }
}

/** foto recortada na forma já marcada no caminho; ilustração inteira, com sombra de chão */
function fotoNoCaminho(k: Ctx, x: number, y: number, w: number, h: number): number {
  const { ctx, arte, foco } = k;
  if (!arte) return 1;
  const r = Math.max(w / arte.width, h / arte.height), sw = w / r, sh = h / r;
  const sx = Math.max(0, Math.min(arte.width - sw, foco.x * arte.width - sw / 2)), sy = Math.max(0, Math.min(arte.height - sh, foco.y * arte.height - sh / 2));
  ctx.save(); ctx.clip(); ctx.drawImage(arte, sx, sy, sw, sh, x, y, w, h); ctx.restore();
  return r;
}
function ilustra(k: Ctx, cx: number, cy: number, t: number, giro = 0) {
  const { ctx, arte } = k;
  if (!arte) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.save(); ctx.scale(1, 0.16); ctx.translate(0, (t * 0.5) / 0.16);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, t * 0.42); g.addColorStop(0, 'rgba(0,0,0,.34)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, t * 0.42, 0, 7); ctx.fill(); ctx.restore();
  ctx.rotate(giro);
  ctx.drawImage(arte, -t / 2, -t / 2, t, t);
  ctx.restore();
}

/** selo de preço/desconto: estrela arredondada com o valor bem grande */
function estrela(k: Ctx, cx: number, cy: number, r: number, cor: string) {
  if (!k.selo) return;
  const { ctx, par } = k;
  const [forte, ...resto] = k.selo.split(' · ');
  const extra = resto.join(' · ');
  const tinta = legivel(cor);
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(-0.14);
  ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = r * 0.18; ctx.shadowOffsetY = r * 0.07;
  ctx.fillStyle = cor;
  ctx.beginPath();
  const N = 14;
  for (let i = 0; i <= N * 12; i++) { const a = (i / (N * 12)) * Math.PI * 2, rr = r * (1 + 0.055 * Math.cos(a * N)); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = tinta; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const cabe = (t: string, ini: number, peso: string, f: string, larg: number) => { let s = ini; do { ctx.font = `${peso} ${s}px ${fam(f)}`; s -= 2; } while (s > r * 0.13 && ctx.measureText(t).width > larg); return s + 2; };
  const preco = forte.match(/^(R\$)\s*(.+)$/), pct = forte.match(/^(\d+%)\s*(OFF)$/);
  const meio = extra ? -r * 0.06 : r * 0.04;
  if (preco || pct) {
    const s = cabe(preco ? preco[2] : pct![1], r * 0.86, '400', 'Anton', r * 1.4);
    ctx.fillText(preco ? preco[2] : pct![1], 0, meio + s * 0.42);
    ctx.font = `800 ${r * 0.22}px ${fam('Inter')}`;
    ctx.fillText(preco ? 'POR R$' : 'DE DESCONTO', 0, meio - s * 0.62, r * 1.3);
    if (extra) { ctx.font = `800 ${r * 0.19}px ${fam('Inter')}`; ctx.fillText(extra.toLocaleUpperCase('pt-BR'), 0, meio + s * 0.42 + r * 0.3, r * 1.35); }
  } else {
    const ps = k.selo.split(/\s+/), n = ps.length > 1 ? 2 : 1, corte = Math.ceil(ps.length / n);
    const ls = n === 1 ? [k.selo] : [ps.slice(0, corte).join(' '), ps.slice(corte).join(' ')];
    const s = Math.min(...ls.map((l) => cabe(l.toLocaleUpperCase('pt-BR'), r * 0.42, '800', par.apoio, r * 1.5)));
    ctx.font = `800 ${s}px ${fam(par.apoio)}`;
    ls.forEach((l, i) => ctx.fillText(l.toLocaleUpperCase('pt-BR'), 0, s * 0.36 + (i - (ls.length - 1) / 2) * s * 1.12));
  }
  ctx.restore();
}

function botao(k: Ctx, texto: string, x: number, y: number, h: number, fundo: string, centro: boolean, maxW: number): number {
  if (!texto) return 0;
  const { ctx } = k;
  let s = h * 0.4;
  do { ctx.font = `800 ${s}px ${fam('Inter')}`; s -= 1; } while (s > h * 0.24 && ctx.measureText(texto).width > maxW - h * 1.1);
  const w = ctx.measureText(texto).width + h * 1.1, x0 = centro ? x - w / 2 : x;
  ctx.fillStyle = fundo; ctx.beginPath(); ctx.roundRect(x0, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = legivel(fundo); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(texto, x0 + w / 2, y + h / 2 + s * 0.38);
  return w;
}

export async function desenharVitrine(k: Ctx, layout: LayoutId): Promise<Saida> {
  const { ctx, W, H, topo, base, m, un, paleta, alto } = k;
  const y0 = topo, y1 = H - base, util = y1 - y0;
  const deitado = W > H * 1.15;
  const fundo = paleta.fundo, tinta = legivel(fundo), claro = lumHex(fundo) > 0.45;
  const acento = contraste(lumHex(fundo), lumHex(paleta.acento)) >= 1.6 ? paleta.acento : claro ? '#1A1A1A' : '#FFD43B';
  const forma = claro ? misturar(fundo, acento, 0.32) : misturar(fundo, '#ffffff', 0.15);
  const forma2 = claro ? misturar(fundo, acento, 0.16) : misturar(fundo, '#000000', 0.16);
  const out: Saida = { contraste: contraste(lumHex(fundo), lumHex(tinta)), menorFonte: 999, cortado: false, ampliacao: 1 };
  const peq = Math.round(Math.max(22, un * 0.029 * Math.min(alto, 1.12)));
  out.menorFonte = peq;
  const titulo = (maxW: number, maxH: number, linhas: number, ini: number) => {
    let s = ini, b = medirTitulo(ctx, k.par, k.titulo, maxW, linhas, s, Math.round(un * 0.05));
    while (b.alt > maxH && s > un * 0.05) { s = Math.round(s * 0.92); b = medirTitulo(ctx, k.par, k.titulo, maxW, linhas, s, Math.round(un * 0.05)); }
    out.cortado = b.cortado; out.menorFonte = Math.min(out.menorFonte, b.tam);
    return b;
  };
  ctx.fillStyle = fundo; ctx.fillRect(0, 0, W, H);

  const assinatura = async (x: number, y: number, cor: string, al: 'left' | 'center' | 'right') => {
    if (k.logo) await desenharLogo(ctx, k.logo, x, y - un * 0.02, un * 0.22, un * 0.075, al);
    else rotulo(ctx, k.par, k.marca || k.handle, x, y + peq, peq, cor, al, W * 0.6);
  };

  if (layout === 'cartaz') {
    // CARTAZ: listras ao fundo, cartão branco e a ilustração saltando para fora dele
    ctx.save(); ctx.strokeStyle = forma2; ctx.lineWidth = un * 0.075;
    for (let x = -H; x < W + H; x += un * 0.17) { ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + H, H + 10); ctx.stroke(); }
    ctx.restore();
    const cx = m, cw = W - m * 2;
    const cy = deitado ? y0 : y0 + util * (alto > 1 ? 0.25 : 0.23), ch = (deitado ? util : y1 - cy) - (deitado ? 0 : peq * 2.2);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = un * 0.05; ctx.shadowOffsetY = un * 0.015;
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, un * 0.06); ctx.fill(); ctx.restore();
    const cor = contraste(lumHex(fundo), 1) >= 4.5 ? fundo : '#1A1A1A';
    out.contraste = contraste(lumHex(cor), 1);
    const t = deitado ? Math.min(util * 0.86, W * 0.36) : Math.min(W * 0.6, util * 0.44);
    const ax = deitado ? cx + cw - t * 0.62 : W / 2, ay = deitado ? cy + ch / 2 : cy + t * 0.12;
    if (k.ehFoto) { ctx.beginPath(); ctx.arc(ax, ay, t / 2, 0, 7); ctx.fillStyle = fundo; ctx.fill(); ctx.beginPath(); ctx.arc(ax, ay, t / 2 - un * 0.014, 0, 7); out.ampliacao = fotoNoCaminho(k, ax - t / 2, ay - t / 2, t, t); }
    else { ctx.fillStyle = misturar(fundo, '#ffffff', 0.84); ctx.beginPath(); ctx.arc(ax, ay + t * 0.03, t * 0.56, 0, 7); ctx.fill(); ilustra(k, ax, ay, t * 0.86, -0.05); }
    const tx = deitado ? cx + m * 0.7 : W / 2, tw = deitado ? cw - t * 1.25 - m * 0.7 : cw - m * 1.3, al: CanvasTextAlign = deitado ? 'left' : 'center';
    const bh = k.chamada ? un * 0.088 * Math.min(alto, 1.15) : 0;
    const ini = deitado ? cy + m * 0.6 : ay + t * 0.62, fim = cy + ch - m * 0.65;
    const extras = (k.apoio ? peq * 2.1 : 0) + (bh ? bh + un * 0.045 : 0);
    const b = titulo(tw, fim - ini - extras, deitado ? 3 : 4, Math.round(un * (deitado ? 0.15 : 0.135) * alto));
    let y = ini + Math.max(0, (fim - ini - extras - b.alt) / 2);
    if (k.apoio) { rotulo(ctx, k.par, k.apoio, tx, y + peq, peq, misturar(cor, '#ffffff', 0.12), al, tw); y += peq * 2.1; }
    desenharTitulo(ctx, k.par, b, tx, y, cor, al); y += b.alt + un * 0.045;
    if (bh) botao(k, k.chamada, tx, y, bh, cor, !deitado, tw);
    estrela(k, deitado ? cx + cw - t * 1.12 : cx + cw - un * 0.12, deitado ? cy + util * 0.2 : cy + un * 0.05, un * 0.145, acento);
    if (!deitado) await assinatura(W / 2, y1 - peq * 1.15, tinta, 'center');
  } else if (layout === 'arco' && !deitado) {
    // ARCO: título em cima, um arco na cor de destaque subindo do rodapé com a ilustração dentro
    const aw = W * 0.74, ax = (W - aw) / 2, corArco = k.arte && !k.ehFoto ? misturar(acento, '#ffffff', 0.12) : acento;
    await assinatura(W / 2, y0, tinta, 'center');
    const ty = y0 + peq * (k.logo ? 3.6 : 2.6);
    const b = titulo(W - m * 2, util * 0.27, 3, Math.round(un * 0.135 * alto));
    desenharTitulo(ctx, k.par, b, W / 2, ty, tinta, 'center');
    let ay = ty + b.alt + un * 0.03;
    if (k.apoio) { rotulo(ctx, k.par, k.apoio, W / 2, ay + peq, peq, tinta, 'center', W - m * 2); ay += peq * 2; }
    ay += un * 0.03;
    const r = aw / 2;
    const caminho = (f: number) => { ctx.beginPath(); ctx.moveTo(ax - f, H + 5); ctx.lineTo(ax - f, ay + r); ctx.arc(W / 2, ay + r, r + f, Math.PI, 0); ctx.lineTo(ax + aw + f, H + 5); ctx.closePath(); };
    caminho(un * 0.05); ctx.fillStyle = forma; ctx.fill();
    caminho(0); ctx.fillStyle = corArco; ctx.fill();
    if (k.ehFoto) { caminho(-un * 0.018); out.ampliacao = fotoNoCaminho(k, ax, ay, aw, H - ay); }
    const bh = k.chamada ? un * 0.092 * Math.min(alto, 1.15) : 0, by = y1 - bh;
    if (!k.ehFoto) { const esp = (bh ? by : y1) - ay; const t = Math.min(aw * 0.78, esp * 0.84); ilustra(k, W / 2, ay + esp * 0.52, t, 0.04); }
    confete(ctx, [[m * 0.75, ay + r * 0.55, 0.016, 0], [W - m * 0.7, ay + r * 1.75, 0.022, 1], [m * 0.8, ay + r * 1.7, 0.018, 2]], acento, un);
    if (bh) botao(k, k.chamada, W / 2, by, bh, claro ? '#1A1A1A' : '#FFFFFF', true, aw * 1.1);
    estrela(k, W - un * 0.18, ay + r * 0.45, un * 0.15, claro ? fundo : '#FFFFFF');
  } else {
    // VITRINE: bola de cor com a ilustração gigante, título enorme embaixo
    const bh = k.chamada ? un * 0.092 * Math.min(alto, 1.15) : 0;
    const t = deitado ? Math.min(util * 0.92, W * 0.4) : Math.min(W * 0.62, util * (k.titulo.length > 14 ? 0.43 : 0.47));
    const cx = deitado ? W - m - t * 0.52 : W * 0.6, cy = deitado ? H / 2 : y0 + util * 0.05 + t * 0.56;
    ctx.fillStyle = forma; ctx.beginPath(); ctx.arc(cx, cy, t * 0.66, 0, 7); ctx.fill();
    ctx.strokeStyle = acento; ctx.lineWidth = un * 0.008; ctx.beginPath(); ctx.arc(cx, cy, t * 0.73, -0.5, 1.5); ctx.stroke();
    if (k.ehFoto) { ctx.beginPath(); ctx.arc(cx, cy, t * 0.6, 0, 7); out.ampliacao = fotoNoCaminho(k, cx - t * 0.6, cy - t * 0.6, t * 1.2, t * 1.2); }
    else ilustra(k, cx, cy, t * 0.94, -0.08);
    confete(ctx, deitado ? [[cx - t * 0.74, cy + t * 0.42, 0.02, 0], [cx - t * 0.8, cy - t * 0.1, 0.018, 2]] : [[m * 1.3, cy + t * 0.32, 0.02, 0], [W * 0.13, cy + t * 0.06, 0.024, 1], [W - m * 0.8, cy - t * 0.62, 0.018, 2]], acento, un);
    await assinatura(m, y0, tinta, 'left');
    const tw = deitado ? W - m * 2 - t * 1.4 : W - m * 2;
    const ini = deitado ? y0 + peq * 3 : cy + t * 0.66, fim = y1;
    const extras = (k.apoio ? peq * 1.9 : 0) + (bh ? bh + un * 0.045 : 0);
    const b = titulo(tw, fim - ini - extras, 3, Math.round(un * 0.17 * (alto > 1 ? 1.1 : 1)));
    let y = fim - extras - b.alt;
    if (k.apoio) { rotulo(ctx, k.par, k.apoio, m, y + peq * 0.8, peq, claro ? tinta : contraste(lumHex(fundo), lumHex(acento)) >= 4.5 ? acento : tinta, 'left', tw); y += peq * 1.9; }
    desenharTitulo(ctx, k.par, b, m, y, tinta, 'left'); y += b.alt + un * 0.045;
    if (bh) { const w = botao(k, k.chamada, m, y, bh, acento, false, W * 0.6); if (k.handle && !deitado) rotulo(ctx, k.par, k.handle, W - m, y + bh / 2 + peq * 0.36, peq, tinta, 'right', W - m * 2 - w - m * 0.5); }
    else if (k.handle && !deitado && k.logo) rotulo(ctx, k.par, k.handle, W - m, y0 + peq, peq, tinta, 'right', W / 2);
    estrela(k, deitado ? cx - t * 0.56 : m + un * 0.14, deitado ? Math.max(cy - t * 0.42, un * 0.18) : Math.max(cy - t * 0.22, y0 + peq * 2 + un * 0.16), un * (deitado ? 0.14 : 0.155), acento);
  }
  setSpacing(ctx, 0);
  return out;
}
