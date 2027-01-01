import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rede } from '../../server/prospeccao.ts';
import { olhos } from '../../server/seguranca.ts';
import { abriu, lerEndereco, mensagemParaOTecnico, notaDe, type Relatorio } from '../../src/lib/seguranca.ts';
import { start } from './helpers.ts';

rede.enderecos = async (h) => (h.includes('interno') ? ['10.0.0.5'] : h.includes('naoexiste') ? [] : ['203.0.113.9']);
olhos.pausaMs = 0; olhos.txt = async () => []; olhos.cadeado = async () => ({ ok: true, dias: 60 });
const pag = (corpo: string, h: Record<string, string> = {}, status = 200) => new Response(corpo, { status, headers: { 'content-type': 'text/html', ...h } });
const RUIM = `<html><head><script src="/app.js"></script><script src="https://cdn.outro.com/jquery-1.12.4.min.js"></script></head><body><a href="/admin">admin</a>Cliente 529.982.247-25 e 111.444.777-35<form action="http://ruim.com.br/x"><input type="password"></form></body></html>`;

test('endereço: aceita do jeito que a pessoa escreve e recusa o que não é site', () => {
  assert.equal(lerEndereco(' WWW.Loja.com.br/promo '), 'https://www.loja.com.br/promo'); assert.equal(lerEndereco('http://loja.com'), 'http://loja.com/');
  for (const x of ['', 'loja', 'http://10.0.0.1', 'http://localhost', 'ftp://a.com', 'https://a.com:8080', 'https://u:s@a.com']) assert.equal(lerEndereco(x), '', x);
});
test('porta dos fundos: só conta quando abriu de verdade', () => {
  const r = (corpo: string, status = 200) => ({ status, corpo, cabecalhos: {} });
  assert.equal(abriu('segredo', r('DB_HOST=x\nDB_PASSWORD=y'), []), true); assert.equal(abriu('segredo', r('<html>DB_HOST=x'), []), false); assert.equal(abriu('codigo', r('ref: refs/heads/main\n'), []), true);
  assert.equal(abriu('admin', r('<html><h1>Painel</h1>Pedidos Clientes Sair</html>'), []), true); assert.equal(abriu('admin', r('<html>Painel<input type="password"></html>'), []), false);
  assert.equal(abriu('admin', r('<html><h1>Painel</h1>Pedidos</html>'), ['<html><h1>Painel</h1>Pedidos</html>']), false, 'devolve a mesma página para tudo'); assert.equal(abriu('pasta', r('<title>Index of /uploads</title>'), []), true); assert.equal(abriu('admin', r('x', 404), []), false);
});
test('site de outra pessoa: relatório completo só com o que é público; as portas dos fundos só com prova de dono', async () => {
  const pedidos: string[] = []; let codigo = '';
  const s = await start({}, ((c: { url: string }) => {
    pedidos.push(c.url); const u = new URL(c.url);
    if (u.hostname === 'ruim.com.br') {
      if (u.pathname === '/') return pag(RUIM + (codigo ? `<meta name="cvs-verificacao" content="${codigo}">` : ''), { 'set-cookie': 'PHPSESSID=abc; Path=/', 'x-powered-by': 'PHP/7.2.1' });
      if (u.pathname === '/app.js') return pag('const k="sk_live_' + 'a1B2c3D4e5F6g7H8i9J0"', { 'content-type': 'text/javascript' });
      if (u.pathname === '/robots.txt') return pag('User-agent: *\nDisallow: /backup-antigo', { 'content-type': 'text/plain' });
      if (u.pathname === '/admin') return pag('<html><h1>Painel</h1>Pedidos Clientes Sair</html>');
      if (u.pathname === '/.env') return pag('DB_PASSWORD=segredo123', { 'content-type': 'text/plain' });
      return pag('não achei', {}, 404);
    }
    if (u.hostname === 'bom.com.br') return u.protocol === 'http:' ? new Response('', { status: 301, headers: { location: 'https://bom.com.br/' } }) : u.pathname === '/' ? pag('<html>Olá</html>', { 'strict-transport-security': 'max-age=1', 'content-security-policy': "frame-ancestors 'self'", 'x-content-type-options': 'nosniff' }) : pag('', {}, 404);
    return pag('', {}, 500);
  }) as never);
  const post = (b: unknown, p = '') => s.api(`/api/seguranca${p}`, { method: 'POST', body: JSON.stringify(b) });
  try {
    const r = await (await post({ endereco: 'ruim.com.br' })).json() as Relatorio, ids = r.itens.map((i) => i.id);
    for (const x of ['http', 'segredo-chave de pagamento (Stripe)', 'cpf', 'form', 'cookie', 'jquery', 'php', 'entrada', 'robots', 'email', 'moldura']) assert.ok(ids.includes(x), x);
    assert.equal(r.dono, false); assert.ok(r.nota < 40); assert.equal(r.nota, notaDe(r.itens));
    assert.ok(!pedidos.some((u) => /admin|\.env|\.git|backup\.sql/.test(new URL(u).pathname)), 'não mexe nas portas do site dos outros');
    const tudo = JSON.stringify(r); assert.ok(!tudo.includes('sk_live_a1B2c3D4e5') && !tudo.includes('982.247'), 'não devolve o segredo nem o CPF');
    assert.match(mensagemParaOTecnico(r), /1\. .*\n {3}Como arrumar:/);
    assert.equal((await post({ endereco: 'ruim.com.br', dono: true })).status, 409, 'sem o código não testa as portas');
    assert.ok(!pedidos.some((u) => u.endsWith('/.env')));
    codigo = (await (await post({ endereco: 'www.ruim.com.br' }, '/codigo')).json() as { codigo: string }).codigo;
    const d = await (await post({ endereco: 'ruim.com.br', dono: true })).json() as Relatorio;
    assert.equal(d.dono, true); assert.ok(d.itens.some((i) => i.id === 'porta-admin' && i.prova === '/admin')); assert.ok(d.itens.some((i) => i.id === 'porta-segredo')); assert.ok(!JSON.stringify(d).includes('segredo123'));
    const b = await (await post({ endereco: 'bom.com.br' })).json() as Relatorio; assert.ok(b.nota >= 85, JSON.stringify(b.itens));
    for (const [e, st] of [['interno.com.br', 422], ['naoexiste.com.br', 422], ['x', 400], ['caiu.com.br', 422]] as const) assert.equal((await post({ endereco: e })).status, st, e);
    const h = await (await s.api('/api/seguranca')).json() as { historico: Relatorio[] }; assert.equal(h.historico.length, 3);
    assert.equal((await (await s.api(`/api/seguranca/${b.id}`, { method: 'DELETE' })).json() as { historico: unknown[] }).historico.length, 2);
  } finally { await s.close(); }
});

test('site bem protegido: sem falhas mesmo com um detalhe; o que fecha a porta para robôs ganha resultado parcial', async () => {
  const bons = { 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'self'; frame-ancestors 'self'", 'referrer-policy': 'strict-origin' };
  const s = await start({}, ((c: { url: string }) => {
    const u = new URL(c.url);
    if (u.hostname === 'porteiro.com.br') return pag('Access Denied', bons, 403);
    if (u.protocol === 'http:') return new Response('', { status: 301, headers: { location: `https://${u.hostname}/` } });
    if (u.hostname === 'porteiro.com.br') return pag('Access Denied', bons, 403);
    return u.pathname === '/' ? pag('<html>Olá</html>', bons) : pag('', {}, 404);
  }) as never);
  olhos.txt = async (h: string) => [h.startsWith('_dmarc') ? 'v=DMARC1; p=reject' : 'v=spf1 -all'];
  const ver = async (endereco: string) => await (await s.api('/api/seguranca', { method: 'POST', body: JSON.stringify({ endereco }) })).json() as Relatorio;
  try {
    const g = await ver('grande.com.br'); assert.ok(g.nota >= 90, `nota ${g.nota} ${g.itens.map((i) => i.peso + i.id)}`); assert.equal(0, g.itens.filter((i) => i.peso === 'alta' || i.peso === 'media').length);
    assert.ok(g.areas!.length >= 5 && g.areas!.every((a) => a.certos <= a.feitos));
    const p = await ver('porteiro.com.br'); assert.equal(p.parcial, true); assert.ok(p.nota >= 95, `nota ${p.nota}`);
  } finally { olhos.txt = async () => []; await s.close(); }
});
