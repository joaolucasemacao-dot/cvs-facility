// "Minha página": o site da empresa, montado com o que já está no app. Público só quando a pessoa liga.
import type { Produto } from '../src/store/types';
import type { Deps } from './app.ts';
import { HttpError, type Router } from './http.ts';
import { readState } from './state.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const HEX = /^#[0-9a-f]{6}$/i;
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const lum = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722; };
export const letraSobre = (h: string) => (1.05 / (lum(h) + 0.05) >= 4.5 ? '#ffffff' : '#14181c');
/** "seg a sex, 9h às 18h" */
export function horarioTexto(dias: number[] = [], abre = '', fecha = ''): string {
  const d = [...new Set(dias)].sort((a, b) => a - b);
  if (!d.length || !abre || !fecha) return '';
  const h = (x: string) => x.replace(/^0/, '').replace(':00', 'h').replace(/:(\d\d)$/, 'h$1');
  const junto = d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1);
  return `${d.length === 7 ? 'Todos os dias' : junto ? `${DIAS[d[0]]} a ${DIAS[d[d.length - 1]]}` : d.map((x) => DIAS[x]).join(', ')}, ${h(abre)} às ${h(fecha)}`;
}

export function registerLoja(router: Router, deps: Deps) {
  const { db } = deps;
  function dados() {
    const d = (readState(db).data ?? {}) as Record<string, unknown>;
    const c = (d.company ?? {}) as Record<string, unknown> & { workDays?: number[]; fotos?: string[]; capa?: string };
    const f = (d.ferramentas ?? {}) as { vitrine?: { ligada?: boolean; frase?: string }; linkGoogle?: string }, b = (d.brand ?? {}) as { cores?: { fundo?: string; acento?: string }; logoKey?: string; handle?: string };
    const produtos = ((d.produtos ?? []) as Produto[]).filter((p) => p && p.ativo !== false && p.nome).slice(0, 60);
    return { c, b, f, produtos, ligada: !!f.vitrine?.ligada && (!deps.config.ferramentas || deps.config.ferramentas.includes('vitrine')) };
  }
  /** só as fotos que aparecem na página podem ser abertas sem senha */
  const publicas = (x: ReturnType<typeof dados>) => new Set([x.b.logoKey, x.c.capa ?? x.c.fotos?.[0], ...x.produtos.map((p) => p.fotos?.[0]?.key)].filter((k): k is string => !!k));

  router.add('GET', '/loja/foto/:key', ({ res, params }) => {
    const x = dados();
    const r = x.ligada && publicas(x).has(params.key) ? db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(params.key) as { mime: string; bytes: Uint8Array } | undefined : undefined;
    if (!r || !/^image\/(jpeg|png|webp)$/.test(r.mime)) throw new HttpError(404, 'Não encontrado.');
    res.writeHead(200, { 'Content-Type': r.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.from(r.bytes));
  }, { auth: false });

  router.add('GET', '/loja', ({ res }) => {
    const x = dados(), { c, b, f, produtos } = x;
    const cab = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" };
    const nome = String(c.tradeName || c.name || deps.config.cliente?.nome || 'Nossa empresa');
    if (!x.ligada) { res.writeHead(404, cab); res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Página desligada</title><body style="font-family:system-ui;padding:60px 24px;text-align:center"><h1 style="font-size:22px">Esta página ainda não está no ar</h1></body></html>'); return; }
    const cor = [b.cores?.acento, b.cores?.fundo].find((h) => h && HEX.test(h) && lum(h) < 0.6) ?? '#15803d', tinta = letraSobre(cor);
    const tel = String(c.phone ?? '').replace(/\D/g, ''), zap = tel.length === 10 || tel.length === 11 ? `55${tel}` : tel.length >= 12 && tel.length <= 15 ? tel : '';
    const wa = (t: string) => `https://wa.me/${zap}?text=${encodeURIComponent(t)}`;
    const tem = (k?: string) => !!k && !!db.prepare("SELECT 1 FROM blobs WHERE key = ? AND mime LIKE 'image/%'").get(k);
    const capa = c.capa ?? c.fotos?.[0], hora = horarioTexto(c.workDays, String(c.openHour ?? ''), String(c.closeHour ?? ''));
    const lugar = [c.address, c.city, c.uf].filter(Boolean).join(', '), ig = String(b.handle || c.instagram || '').replace(/^@/, '').replace(/[^\w.]/g, '');
    const frase = f.vitrine?.frase || (c.segment ? `${c.segment}${c.city ? ` em ${c.city}` : ''}` : '');
    const icone = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.2-.7-2.700-1.100-4.400-3.900-4.500-4.100-.1-.2-1.100-1.500-1.100-2.800s.7-2 .9-2.200c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.500l.8 2c.1.1.1.3 0 .5l-.3.4-.4.5c-.1.1-.3.3-.1.6.2.3.7 1.200 1.500 1.900 1 .9 1.900 1.200 2.200 1.300.3.1.4.1.6-.1l.8-1c.2-.300.400-.200.600-.100l1.900.9c.300.100.500.200.500.300.1.200.1.700-.2 1.200Z"/></svg>';
    const cartao = (p: Produto) => { const k = p.fotos?.[0]?.key; return `<article>${tem(k) ? `<img src="loja/foto/${esc(k)}" alt="${esc(p.nome)}" loading="lazy">` : `<div class="sem">${esc(p.nome.slice(0, 1).toUpperCase())}</div>`}<div class="t"><h3>${esc(p.nome)}</h3>${p.descricao ? `<p>${esc(p.descricao.slice(0, 140))}</p>` : ''}<b>${p.preco ? `R$ ${esc(Number(p.preco).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'))}` : 'Consulte o preço'}</b>${zap ? `<a href="${esc(wa(`Oi! Vi na página e quero saber de: ${p.nome}`))}">Quero este</a>` : ''}</div></article>`; };
    res.writeHead(200, cab);
    res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(nome)}</title><meta name="description" content="${esc(frase)}"><meta name="theme-color" content="${cor}"><meta property="og:title" content="${esc(nome)}"><meta property="og:description" content="${esc(frase)}">
<style>*{box-sizing:border-box;margin:0}html{-webkit-text-size-adjust:100%}body{font:17px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#14181c;background:#fff;overflow-wrap:anywhere;padding-bottom:96px}img{display:block;max-width:100%}a{color:inherit}
header{background:${cor};color:${tinta};padding:calc(28px + env(safe-area-inset-top)) 20px 30px;text-align:center}header img.logo{width:84px;height:84px;object-fit:contain;background:#fff;border-radius:22px;padding:8px;margin:0 auto 14px}h1{font-size:clamp(27px,8vw,42px);line-height:1.1;letter-spacing:-.02em}header p{max-width:560px;margin:10px auto 0;opacity:.95}
.capa{width:100%;max-height:340px;object-fit:cover}main{max-width:960px;margin:0 auto;padding:26px 16px}h2{font-size:22px;margin:0 0 14px}.g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@media(min-width:720px){.g{grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}}
article{border:2px solid #e8ebee;border-radius:20px;overflow:hidden;display:flex;flex-direction:column}article img,.sem{width:100%;aspect-ratio:1;object-fit:cover}.sem{display:grid;place-items:center;font-size:52px;font-weight:800;background:color-mix(in srgb,${cor} 12%,#fff);color:${cor}}.t{padding:12px;display:flex;flex-direction:column;gap:6px;flex:1}h3{font-size:16px;line-height:1.25}.t p{font-size:14px;color:#4b5563;line-height:1.4}.t b{margin-top:auto;font-size:17px}.t a{display:block;text-align:center;border:2px solid ${cor};border-radius:12px;padding:9px 6px;font-weight:700;text-decoration:none;font-size:15px}
.i{margin-top:28px;border-top:2px solid #e8ebee}.i div{padding:14px 0;border-bottom:2px solid #e8ebee}.i small{display:block;color:#59626c;font-size:14px}.i a{font-weight:700}
.zap{position:fixed;left:16px;right:16px;bottom:calc(14px + env(safe-area-inset-bottom));max-width:460px;margin:0 auto;display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;background:#15803d;color:#fff;border-radius:18px;font-weight:800;font-size:18px;text-decoration:none;box-shadow:0 4px 0 #0c5a29}footer{text-align:center;font-size:14px;color:#59626c;padding:8px 16px 20px}</style></head><body>
<header>${tem(b.logoKey) ? `<img class="logo" src="loja/foto/${esc(b.logoKey)}" alt="">` : ''}<h1>${esc(nome)}</h1>${frase ? `<p>${esc(frase)}</p>` : ''}</header>
${tem(capa) ? `<img class="capa" src="loja/foto/${esc(capa)}" alt="Foto de ${esc(nome)}">` : ''}
<main>${produtos.length ? `<h2>O que temos</h2><div class="g">${produtos.map(cartao).join('')}</div>` : ''}
<section class="i">${hora ? `<div><small>Horário</small>${esc(hora)}</div>` : ''}${lugar ? `<div><small>Onde estamos</small><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(lugar)}">${esc(lugar)}</a></div>` : ''}${ig ? `<div><small>Instagram</small><a href="https://www.instagram.com/${esc(ig)}/">@${esc(ig)}</a></div>` : ''}${f.linkGoogle && /^https:\/\/[\w.]+\//.test(f.linkGoogle) ? `<div><small>Já é cliente?</small><a href="${esc(f.linkGoogle)}">Conte no Google como foi</a></div>` : ''}</section></main>
<footer><a href="privacidade">Privacidade</a></footer>${zap ? `<a class="zap" href="${esc(wa('Oi! Vim pela página.'))}">${icone} Chamar no WhatsApp</a>` : ''}</body></html>`);
  }, { auth: false });
}
