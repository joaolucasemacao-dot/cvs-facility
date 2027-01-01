// O banner dos e-mails: nasce da logo, da letra e das cores da empresa. Com a Muse ligada, ela cria a foto de fundo; sem ela, entra a foto da empresa ou do ramo.
import { blobUrl } from '../lib/blobs';
import { acervoDe, termosDeFoto } from '../lib/fotosLivres';
import { faixaDe, letraDe, TEMAS, temasPara, type Tema } from '../lib/siteTemas';
import type { Cores } from '../lib/siteVisuais';
import { contraste } from '../lib/site';
import { geradorPronto, gerarImagem } from '../jesse/estudio';
import { getApp } from '../store/store';

const L = 1200, A = 400;
export type Modelo = 'lado' | 'foto' | 'centro';
export interface PedidoBanner { nome: string; frase: string; contato: string; cores: Cores; letra?: string; enfeite?: string; modelo: Modelo; foto?: string; logo?: string }
export const abrirImagem = (url: string) => new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error('Não consegui abrir essa imagem. Use JPG ou PNG.')); i.src = url; });
/** o estilo da empresa: o do site, se ela já escolheu um; senão, o que combina com o ramo */
export const temaDaEmpresa = (): Tema => { const e = getApp(), n = e.ferramentas.vitrine?.site?.tema; return TEMAS.find((t) => t.nome === n) ?? temasPara(e.company.segment || e.company.tradeName)[0]; };
export const coresDaEmpresa = (): Cores => getApp().ferramentas.vitrine?.site?.cores ?? temaDaEmpresa().cores[0];
const letraNaTela = async (id?: string) => {
  const l = letraDe(id) ?? letraDe('limpa')!, [nome, arq] = l.fontes[0];
  if (![...document.fonts].some((f) => f.family.replace(/"/g, '') === nome && f.status === 'loaded')) try { const f = new FontFace(nome, `url(${new URL(`./fontes/${arq}.woff2`, location.href.split('#')[0]).href})`, { weight: '100 900' }); await f.load(); document.fonts.add(f); } catch { return { l, nome: 'Georgia' }; }
  return { l, nome };
};
function linhas(x: CanvasRenderingContext2D, t: string, larg: number, max: number): string[] {
  const out: string[] = []; let l = '';
  for (const p of t.split(/\s+/).filter(Boolean)) { if (l && x.measureText(`${l} ${p}`).width > larg) { out.push(l); l = p; } else l = l ? `${l} ${p}` : p; }
  if (l) out.push(l);
  if (out.length > max) { out.length = max; while (out[max - 1].length > 1 && x.measureText(`${out[max - 1]}…`).width > larg) out[max - 1] = out[max - 1].slice(0, -1); out[max - 1] = `${out[max - 1].trimEnd()}…`; }
  return out;
}
const cobrir = (x: CanvasRenderingContext2D, i: HTMLImageElement, a: number, b: number, w: number, h: number) => { const k = Math.max(w / i.naturalWidth, h / i.naturalHeight), iw = i.naturalWidth * k, ih = i.naturalHeight * k; x.save(); x.beginPath(); x.rect(a, b, w, h); x.clip(); x.drawImage(i, a + (w - iw) / 2, b + (h - ih) * 0.45, iw, ih); x.restore(); };
/** o enfeite do site, desenhado no banner */
async function enfeite(x: CanvasRenderingContext2D, e: string | undefined, c: Cores, y: number, larg: number, baixo: boolean) {
  const s = faixaDe(e, 9); if (!s) return 0;
  const h = Number(s.match(/height="(\d+)"/)?.[1] ?? 0), svg = s.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${larg} ${h}" `).replace('width="100%"', `width="${larg}"`).replace(/var\(--(papel|tinta|marca|apoio)\)/g, (_, k: keyof Cores) => c[k]);
  const i = await abrirImagem(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`).catch(() => null); if (!i) return 0;
  const alt = Math.min(h, 44); x.drawImage(i, 0, 0, larg, alt, 0, baixo ? y - alt : y, larg, alt); return alt;
}
const sobre = (f: string) => (contraste(f, '#ffffff') >= 4.5 ? '#ffffff' : '#15181c');
export async function montarBanner(o: PedidoBanner): Promise<string> {
  const { l, nome: fam } = await letraNaTela(o.letra); await document.fonts?.load('600 40px Inter').catch(() => undefined);
  const c = document.createElement('canvas'); c.width = L; c.height = A; const x = c.getContext('2d')!;
  const foto = o.modelo !== 'centro' && o.foto ? await abrirImagem(o.foto).catch(() => null) : null, logo = o.logo ? await abrirImagem(o.logo).catch(() => null) : null, modelo = o.modelo === 'foto' && !foto ? 'centro' : o.modelo;
  const fundo = modelo === 'foto' ? '#14110f' : modelo === 'centro' ? o.cores.marca : o.cores.papel, tinta = modelo === 'lado' ? o.cores.tinta : sobre(fundo), destaque = modelo === 'lado' ? (contraste(o.cores.marca, fundo) >= 3 ? o.cores.marca : tinta) : tinta;
  x.fillStyle = fundo; x.fillRect(0, 0, L, A);
  if (foto && modelo === 'lado') cobrir(x, foto, 690, 0, 510, A);
  if (foto && modelo === 'foto') { cobrir(x, foto, 0, 0, L, A); const g = x.createLinearGradient(0, 0, L, 0); g.addColorStop(0, 'rgba(12,10,8,.9)'); g.addColorStop(0.55, 'rgba(12,10,8,.66)'); g.addColorStop(1, 'rgba(12,10,8,.18)'); x.fillStyle = g; x.fillRect(0, 0, L, A); }
  const faixa = modelo === 'foto' ? 0 : await enfeite(x, o.enfeite, modelo === 'centro' ? { papel: o.cores.marca, tinta, marca: o.cores.papel, apoio: o.cores.apoio } : o.cores, A, modelo === 'lado' && foto ? 690 : L, true);
  const centro = modelo === 'centro', util = A - faixa, x0 = centro ? L / 2 : 56, larg = centro ? 1040 : foto && modelo === 'lado' ? 580 : 760;
  // a logo fica num cartão branco: qualquer cor de logo aparece
  const ml = 132; let lw = 0, lh = 0; if (logo) { const k = Math.min(300 / logo.naturalWidth, (ml - 24) / logo.naturalHeight); lw = logo.naturalWidth * k; lh = logo.naturalHeight * k; }
  const fonte = (t: number) => { x.font = `${l.peso} ${t}px "${fam}", Georgia, serif`; }, N = l.maius ? o.nome.toUpperCase() : o.nome; let t = logo ? 58 : 78; fonte(t); while (t > 30 && linhas(x, N, larg, 9).length > (logo ? 1 : 2)) fonte(t -= 2);
  const nome = linhas(x, N, larg, 2); x.font = '500 34px Inter, Arial, sans-serif'; const fr = linhas(x, o.frase, larg, logo ? 2 : 3); x.font = '600 28px Inter, Arial, sans-serif'; const ct = o.contato ? linhas(x, o.contato, larg, 1)[0] : '';
  const alt = (logo ? ml + 20 : 0) + nome.length * t * 1.12 + (fr.length ? 10 + fr.length * 43 : 0) + (ct ? 50 : 0); let y = Math.max(18, (util - alt) / 2);
  x.textBaseline = 'top'; x.textAlign = centro ? 'center' : 'left';
  if (logo) { const w = lw + 28, a = centro ? L / 2 - w / 2 : x0; x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(a, y, w, ml, 18); x.fill(); x.drawImage(logo, a + 14, y + (ml - lh) / 2, lw, lh); y += ml + 20; }
  x.fillStyle = destaque; fonte(t); for (const q of nome) { x.fillText(q, x0, y); y += t * 1.12; }
  x.fillStyle = tinta; x.font = '500 34px Inter, Arial, sans-serif'; if (fr.length) y += 10; for (const q of fr) { x.fillText(q, x0, y); y += 43; }
  if (ct) { x.font = '600 28px Inter, Arial, sans-serif'; x.fillText(ct, x0, y + 12); }
  for (const q of [0.9, 0.8, 0.68]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 900_000) return d; }
  throw new Error('A imagem ficou pesada demais. Use outra foto.');
}
/** foto do fundo: a da empresa; sem ela, uma do ramo */
export async function fotoDoBanner(): Promise<string | undefined> {
  const e = getApp(), k = e.company.capa || e.company.fotos?.[0] || e.ferramentas.vitrine?.site?.capa; if (k) { const u = await blobUrl(k).catch(() => undefined); if (u) return u; }
  const l = acervoDe(termosDeFoto(e.company.segment || '', [])[0]); return l.length ? `./fotos-livres/${l[0]}.webp` : undefined;
}
export const podeMuse = () => geradorPronto();
export async function fotoDaMuse(): Promise<string> {
  const c = getApp().company, t = temaDaEmpresa(), b = await gerarImagem(`Fotografia editorial real, horizontal, para o banner de e-mail de um pequeno negócio brasileiro. Assunto: ${c.segment || c.tradeName}. Estilo: ${t.nome}, ${t.jeito}. Luz natural, um assunto só do lado direito, lado esquerdo limpo e escuro para receber texto. Minimalista, sem cara de banco de imagem. Sem texto, sem letras, sem logo, sem rosto em primeiro plano.`, 'linkedin');
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('A imagem não abriu.')); r.readAsDataURL(b); });
}
/** o banner pronto, sem perguntar nada: usado quando a empresa já tem logo e ainda não escolheu um */
export async function bannerPronto(frase: string): Promise<string | null> {
  const e = getApp(), c = e.company, k = e.brand.logoKey; if (!k || !(c.tradeName || c.name)) return null;
  const t = temaDaEmpresa(), s = e.ferramentas.vitrine?.site;
  return montarBanner({ nome: c.tradeName || c.name, frase, contato: [c.city, c.phone].filter(Boolean).join(' · '), cores: coresDaEmpresa(), letra: s?.letra ?? t.letra, enfeite: s?.enfeite ?? t.enfeite, modelo: 'lado', foto: await fotoDoBanner(), logo: await blobUrl(k).catch(() => undefined) });
}
