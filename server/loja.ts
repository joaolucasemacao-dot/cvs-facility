// O site da empresa, público só quando a pessoa coloca no ar. Abre em /c/<id>/loja, em /s/<nome> e no endereço próprio (pizzariadoze.com.br).
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { readState } from './state.ts';
import { dadosDoSite, esc, fotosDoSite, lerSite, renderSite, siteBasico, zapDe } from '../src/lib/site.ts';

const ROBO = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slurp|curl|wget|python|headless|monitor/i;
let desenhos: Record<string, string> | null = null;
const desenho = (n: string): string | undefined => { desenhos ??= JSON.parse(readFileSync(new URL('../src/jesse/ilustras.json', import.meta.url), 'utf8')) as Record<string, string>; return Object.hasOwn(desenhos, n) ? desenhos[n] : undefined; };
const CAB = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" };

export function registerLoja(router: Router, deps: Deps) {
  const { db, config } = deps, aqui = config.cliente ? `/c/${config.cliente.id}/loja` : '/loja';
  db.exec('CREATE TABLE IF NOT EXISTS site_dias (dia TEXT PRIMARY KEY, visitas INTEGER NOT NULL DEFAULT 0, toques INTEGER NOT NULL DEFAULT 0)');
  const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: config.timezone || 'America/Sao_Paulo' });
  // a mesma pessoa conta uma vez por dia (só na memória, nada dela fica guardado)
  let vistos = new Set<string>(), dia = '';
  const contar = (req: IncomingMessage, o: 'visitas' | 'toques') => {
    const ua = String(req.headers['user-agent'] ?? '');
    if (!ua || ROBO.test(ua) || req.method !== 'GET' || req.headers['sec-purpose']) return;
    const h = hoje(); if (h !== dia) { dia = h; vistos = new Set(); }
    const k = `${o}|${String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0]}|${ua}`;
    if (vistos.has(k) || vistos.size > 50_000) return;
    vistos.add(k);
    db.prepare(`INSERT INTO site_dias (dia, ${o}) VALUES (?, 1) ON CONFLICT(dia) DO UPDATE SET ${o} = ${o} + 1`).run(h);
  };
  const soma = (mes: string) => db.prepare('SELECT COALESCE(SUM(visitas), 0) visitas, COALESCE(SUM(toques), 0) toques FROM site_dias WHERE dia LIKE ?').get(`${mes}%`) as { visitas: number; toques: number };
  function dados() {
    const e = (readState(db).data ?? {}) as Record<string, any>, d = dadosDoSite(e), v = e.ferramentas?.vitrine as { ligada?: boolean; site?: unknown } | undefined;
    if (d.nome === 'Nossa empresa' && config.cliente) d.nome = config.cliente.nome;
    const existe = db.prepare("SELECT 1 FROM blobs WHERE key = ? AND mime IN ('image/jpeg','image/png','image/webp')"), tem = (k?: string) => (k && existe.get(k) ? k : undefined); // foto que ainda não subiu não deixa buraco
    d.logo = tem(d.logo); d.fotos = d.fotos.filter(tem); for (const p of d.produtos) p.foto = tem(p.foto);
    const s = lerSite(v?.site, siteBasico(d)); s.capa = tem(s.capa); s.fotos.chaves = s.fotos.chaves.filter(tem);
    return { d, s, ligada: !!v?.ligada && (!config.ferramentas || config.ferramentas.includes('vitrine')) };
  }

  /** resto: '' (página), 'foto/<chave>', 'desenho/<nome>.svg' ou 'zap'; base: por onde a pessoa entrou */
  function servir(req: IncomingMessage, res: ServerResponse, resto: string, base = aqui, url = ''): void {
    const x = dados(), [o, n = ''] = resto.split('/');
    if (!x.ligada) {
      if (resto) throw new HttpError(404, 'Não encontrado.');
      res.writeHead(404, { ...CAB, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Site em preparo</title><body style="font-family:system-ui;padding:60px 24px;text-align:center"><h1 style="font-size:26px">Este site ainda não está no ar</h1><p style="font-size:18px">Volte daqui a pouco.</p></body></html>'); return;
    }
    if (!resto) {
      contar(req, 'visitas');
      const corpo = renderSite(x.s, x.d, { foto: (k) => `${base}/foto/${k}`, desenho: (k) => `${base}/desenho/${k}.svg`, fonte: (f) => `/fontes/${f}.woff2`, zap: (i) => `${base}/zap${i >= 0 ? `?i=${i}` : ''}`, url });
      res.writeHead(200, { ...CAB, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(corpo); return;
    }
    if (o === 'zap') {
      const q = new URL(req.url ?? '/', 'http://x').searchParams.get('i'), p = q === null ? undefined : x.d.produtos[Number(q)], tel = zapDe(x.d.telefone);
      if (!tel) throw new HttpError(404, 'Não encontrado.');
      contar(req, 'toques');
      res.writeHead(302, { Location: `https://wa.me/${tel}?text=${encodeURIComponent(p ? `Oi! Vi no site e quero saber sobre ${p.nome}.` : 'Oi! Vim pelo site.')}`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); res.end(); return;
    }
    if (o === 'foto' && fotosDoSite(x.s, x.d).has(n)) {
      const r = db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(n) as { mime: string; bytes: Uint8Array } | undefined;
      if (r) { res.writeHead(200, { 'Content-Type': r.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.end(Buffer.from(r.bytes)); return; }
    }
    const svg = o === 'desenho' ? desenho(n.replace(/\.svg$/, '')) : undefined;
    if (!svg) throw new HttpError(404, 'Não encontrado.');
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' });
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 32">${svg}</svg>`);
  }
  router.add('GET', '/loja', ({ req, res }) => servir(req, res, ''), { auth: false });
  router.add('GET', '/loja/zap', ({ req, res }) => servir(req, res, 'zap'), { auth: false });
  router.add('GET', '/loja/:o/:n', ({ req, res, params }) => servir(req, res, `${params.o}/${params.n}`), { auth: false });

  const semRevenda = () => { throw new HttpError(503, 'O endereço próprio é pedido pelo app do cliente.'); };
  const situacao = () => {
    const m = hoje().slice(0, 7), [a, b] = m.split('-').map(Number), antes = b === 1 ? `${a - 1}-12` : `${a}-${String(b - 1).padStart(2, '0')}`;
    const s = config.cliente?.site?.situacao();
    return { mes: soma(m), antes: soma(antes), caminho: s?.slug ? `/s/${s.slug}` : aqui, dominio: s?.dominio ?? null, preco: s?.preco ?? 0, revenda: !!s };
  };
  router.add('GET', '/api/vitrine', ({ res }) => send(res, 200, situacao()));
  router.add('POST', '/api/vitrine/endereco', ({ res }) => { config.cliente?.site?.garantirSlug(dados().d.nome); send(res, 200, situacao()); });
  router.add('GET', '/api/vitrine/dominio', async ({ res, url }) => send(res, 200, await (config.cliente?.site ?? semRevenda()).procurar(url.searchParams.get('nome') ?? '', dados().d.cidade)));
  router.add('POST', '/api/vitrine/dominio', async ({ req, res }) => { await (config.cliente?.site ?? semRevenda()).pedir(String((await readJson<{ nome?: string }>(req)).nome ?? '')); send(res, 200, situacao()); });
  router.add('POST', '/api/vitrine/dominio/paguei', ({ res }) => { (config.cliente?.site ?? semRevenda()).avisei(); send(res, 200, situacao()); });
  router.add('DELETE', '/api/vitrine/dominio', ({ res }) => { (config.cliente?.site ?? semRevenda()).desistir(); send(res, 200, situacao()); });
  void esc;
  return { servir };
}
