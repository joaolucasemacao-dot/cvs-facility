// Ataques comuns contra o próprio servidor: entrar sem senha, pular de uma empresa para outra, caminhos tortos e enxurrada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, TOKEN } from './helpers.ts';
import { criarLimite, ipDe } from '../../server/protecao.ts';
process.env.NODE_ENV = 'test';
type S = Awaited<ReturnType<typeof start>>;
type Rotas = { method: string; parts: string[]; auth: boolean }[];
const rotasDe = (r: unknown) => (r as { routes: Rotas }).routes, caminho = (p: string[]) => `/${p.map((x) => (x.startsWith(':') ? 'aaaaaaaaaaaa' : x)).join('/')}`;
const empresa = async (s: S, nome: string) => { const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome, agentes: ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton', 'espiao'], custoUS: 5 }) })).json() as { id: string; link: string; usuario: string; senha: string }; return { ...c, token: c.link.split('#/entrar/')[1], base: `${s.url}/c/${c.id}` }; };
const dist = mkdtempSync(join(tmpdir(), 'cvs-at-')); mkdirSync(join(dist, 'assets')); writeFileSync(join(dist, 'index.html'), '<!doctype html><title>app</title>'); writeFileSync(join(dist, '.segredo'), 'x'); writeFileSync(`${dist}-irma`, 'vazou');
const cru = (s: S, texto: string) => new Promise<string>((ok) => { const k = connect(Number(new URL(s.url).port), '127.0.0.1', () => k.write(texto)); let t = ''; k.on('data', (d) => { t += d; }); k.on('close', () => ok(t)); k.on('error', () => ok(t)); setTimeout(() => k.destroy(), 700); });

test('toda rota com senha recusa quem não tem senha, quem tem senha errada e quem é de outra empresa', async () => {
  const s = await start({ staticDir: dist });
  try {
    const a = await empresa(s, 'A'), b = await empresa(s, 'B'); await fetch(`${a.base}/api/status`, { headers: { Authorization: `Bearer ${a.token}` } });
    const rotas = rotasDe(s.app.router).filter((r) => r.auth); assert.ok(rotas.length > 90, `${rotas.length} rotas`);
    for (const r of rotas) {
      const c = caminho(r.parts), opt = { method: r.method, ...(r.method === 'GET' || r.method === 'DELETE' ? {} : { body: '{}' }) };
      assert.equal((await fetch(s.url + c, opt)).status, 401, `principal aberta: ${r.method} ${c}`);
    }
    // o token de uma empresa não abre a outra nem o painel (poucas por endereço: depois de 20 erros a trava fecha, o que também é certo)
    for (const c of ['/api/sync', '/api/clientes', '/api/videos', '/api/log']) { assert.ok([401, 404].includes((await fetch(b.base + c, { headers: { Authorization: `Bearer ${a.token}` } })).status), c); assert.equal((await fetch(s.url + c, { headers: { Authorization: `Bearer ${a.token}` } })).status, 401, c); }
    assert.equal((await fetch(`${a.base}/api/sync`, { headers: { Authorization: `Bearer ${a.token}` } })).status, 200);
    for (const c of ['/api/clientes', '/api/anuncios', '/api/muse']) assert.ok((await fetch(a.base + c, { headers: { Authorization: `Bearer ${a.token}` } })).status >= 400, `${c} não existe dentro da empresa`);
  } finally { await s.close(); }
});
test('caminhos tortos não saem da pasta do app, não derrubam o servidor e não mostram arquivo escondido', async () => {
  const s = await start({ staticDir: dist });
  try {
    for (const c of ['/%', '/api/blobs/%E0%A4%A', '/c/%/api/sync', '/%00', '//', '///etc/passwd', '/..%2f..%2f..%2fetc%2fpasswd', `/..%2f${dist.split('/').pop()}-irma`, '/.segredo', '/assets/velho.js', '/.env', '/%2e%2e/%2e%2e/etc/passwd']) {
      const t = await cru(s, `GET ${c} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), st = Number(t.slice(9, 12)); assert.ok(st >= 200 && st < 500, `${c} -> ${t.slice(0, 40)}`); assert.ok(!/root:|vazou|^x$/m.test(t), c); if (/segredo|assets|env/.test(c)) assert.equal(st, 404, c);
    }
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);
    const h = (await fetch(`${s.url}/`, { headers: { 'x-forwarded-proto': 'https' } })).headers; assert.match(h.get('content-security-policy') ?? '', /frame-ancestors 'self'/); assert.match(h.get('strict-transport-security') ?? '', /max-age/); assert.equal(h.get('x-frame-options'), 'SAMEORIGIN');
  } finally { await s.close(); }
});
test('errar a senha tranca quem errou, não o dono; trocar o endereço falso não adianta', async () => {
  const s = await start({ staticDir: dist });
  try {
    const a = await empresa(s, 'A'), lista = await (await s.api('/api/clientes')).json() as { clientes: { id: string; usuario: string; senha: string }[] }, acesso = lista.clientes.find((c) => c.id === a.id)!;
    const entrar = (senha: string, ip: string) => fetch(`${a.base}/api/entrar`, { method: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify({ usuario: acesso.usuario, senha }) });
    for (let i = 0; i < 10; i++) assert.equal((await entrar('errada', `9.9.9.${i}, 200.1.1.1`)).status, 401);
    assert.equal((await entrar('errada', '8.8.4.4, 200.1.1.1')).status, 429, 'o começo inventado do endereço não conta');
    assert.equal((await entrar(acesso.senha, '177.2.2.2')).status, 200, 'o dono entra do aparelho dele');
    for (let i = 0; i < 25; i++) await fetch(`${s.url}/api/status`, { headers: { Authorization: `Bearer chute-${i}`, 'x-forwarded-for': '201.5.5.5' } });
    assert.equal((await fetch(`${s.url}/api/status`, { headers: { Authorization: `Bearer ${TOKEN}`, 'x-forwarded-for': '201.5.5.5' } })).status, 401, 'depois de 20 chutes nem o certo passa');
    assert.equal((await s.api('/api/status')).status, 200, 'os outros seguem normais');
  } finally { await s.close(); }
});
test('arquivo enviado nunca abre como página', async () => {
  const s = await start({ staticDir: dist });
  try { const H = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'text/html' }; await fetch(`${s.url}/api/blobs/xx_teste`, { method: 'PUT', headers: H, body: '<script>alert(1)</script>' }); const r = await fetch(`${s.url}/api/blobs/xx_teste`, { headers: H }); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.match(r.headers.get('content-security-policy') ?? '', /sandbox/); assert.equal((await fetch(`${s.url}/api/blobs/yy_vazio`, { method: 'PUT', headers: H, body: '' })).status, 400); } finally { await s.close(); }
});
test('limite e endereço de quem chama', () => {
  const l = criarLimite(2, 1000, 5); l.somar('a'); assert.ok(!l.passou('a')); l.somar('a'); assert.ok(l.passou('a')); for (let i = 0; i < 50; i++) l.somar(`k${i}`); assert.ok(l.tamanho <= 5, 'não cresce sem fim');
  const q = (h: Record<string, string>, ip = '10.0.0.1') => ({ headers: h, socket: { remoteAddress: ip } }) as never;
  assert.equal(ipDe(q({ 'x-forwarded-for': '1.1.1.1, 200.9.9.9, 10.0.0.2' }), false), '200.9.9.9'); assert.equal(ipDe(q({ 'x-forwarded-for': '1.1.1.1' }, '187.1.1.1'), false), '187.1.1.1'); assert.equal(ipDe(q({ 'cf-connecting-ip': '5.5.5.5', 'x-forwarded-for': '1.1.1.1' }), true), '5.5.5.5'); assert.equal(ipDe(q({ 'cf-connecting-ip': '5.5.5.5' }, '187.1.1.1'), false), '187.1.1.1');
});

test('arquivo comprimido que "explode" ao abrir é recusado e o servidor continua de pé; o normal entra', async () => {
  const { gzipSync } = await import('node:zlib'); const s = await start({});
  try {
    const H = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, put = (b: Uint8Array) => fetch(`${s.url}/api/sync`, { method: 'PUT', headers: H, body: b as never });
    assert.equal((await put(gzipSync(Buffer.alloc(80 * 1048576, 32)))).status, 413); assert.equal((await put(new Uint8Array([1, 2, 3]))).status, 400);
    assert.equal((await put(gzipSync(JSON.stringify({ baseVersion: 0, data: { company: { name: 'á'.repeat(9000) } } })))).status, 200);
    const r = await fetch(`${s.url}/api/sync`, { headers: { Authorization: `Bearer ${TOKEN}` } }); assert.equal(r.headers.get('content-encoding'), 'gzip'); assert.equal(((await r.json()) as { data: { company: { name: string } } }).data.company.name.length, 9000);
  } finally { await s.close(); }
});
