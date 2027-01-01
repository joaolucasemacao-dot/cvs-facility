import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permitido } from '../../server/usuarios.ts';
import { json, start, TOKEN } from './helpers.ts';

process.env.NODE_ENV = 'test';
process.env.NFSE_POLL_MS = '5';
process.env.NFSE_POLL_TIMES = '3';
const FOCUS = 'https://homologacao.focus.test';

test('acessos da equipe: dono cria, cada papel só faz o que pode (decidido no servidor) e o histórico registra quem', async () => {
  const s = await start({ focus: { token: 'tok-focus', env: 'homologacao', base: FOCUS, extra: {} } }, (c) => {
    if (c.method === 'GET' && c.url.startsWith(`${FOCUS}/v2/nfsen/`)) return json({ codigo: 'nao_encontrado' }, 404);
    if (c.method === 'POST' && c.url.startsWith(`${FOCUS}/v2/nfsen?ref=`)) return json({ status: 'negado', erros: [{ codigo: 'E1', mensagem: 'teste' }] });
  });
  const como = (token: string, path: string, init: RequestInit = {}) => fetch(s.url + path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  try {
    const criar = async (nome: string, papel: string) => (await (await s.api('/api/usuarios', { method: 'POST', body: JSON.stringify({ nome, papel }) })).json()) as { id: string; token: string };
    const fiscal = await criar('Ana Fiscal', 'fiscal');
    const equipe = await criar('Beto Recepção', 'equipe');
    const consulta = await criar('Contador', 'consulta');
    assert.match(fiscal.token, /^cvsu_[0-9a-f]{48}$/);
    const lista = await (await s.api('/api/usuarios')).json();
    assert.equal(lista.usuarios.length, 3);
    assert.ok(!JSON.stringify(lista).includes(fiscal.token), 'a lista nunca mostra tokens');

    // quem sou eu
    assert.deepEqual((await (await como(consulta.token, '/api/status')).json()).eu, { nome: 'Contador', papel: 'consulta' });
    assert.deepEqual((await (await s.api('/api/status')).json()).eu, { nome: 'Dono', papel: 'dono' });

    const emitir = (t: string) => como(t, '/api/nfse/emitir', { method: 'POST', body: JSON.stringify({ ref: 'sale:x1', ambiente: 'homologacao', prestador: { cnpj: '11222333000181', codigo_municipio: '3550308', regime: 'simples' }, servico: { nationalCode: '041201' }, valores: { servico: 10 }, discriminacao: 'teste de permissao', competencia: '2026-12-01' }) });
    assert.equal((await emitir(equipe.token)).status, 403, 'equipe não emite');
    assert.equal((await emitir(consulta.token)).status, 403, 'consulta não emite');
    assert.equal((await emitir(fiscal.token)).status, 200, 'fiscal emite');
    assert.equal((await como(consulta.token, '/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: {} }) })).status, 403, 'consulta não altera dados');
    assert.equal((await como(consulta.token, '/api/sync')).status, 200, 'consulta lê');
    assert.equal((await como(consulta.token, '/api/nfse/historico')).status, 200);
    for (const t of [fiscal.token, equipe.token, consulta.token]) {
      assert.equal((await como(t, '/api/credenciais')).status, 403, 'só o dono vê/muda chaves');
      assert.equal((await como(t, '/api/usuarios')).status, 403, 'só o dono gerencia acessos');
    }
    const h = await (await s.api('/api/nfse/historico')).json();
    assert.equal(h.linhas[0].usuario, 'Ana Fiscal', 'auditoria registra quem emitiu');

    // remover acesso
    assert.equal((await s.api(`/api/usuarios/${equipe.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await como(equipe.token, '/api/status')).status, 401);
    assert.equal((await como('cvsu_' + '0'.repeat(48), '/api/status')).status, 401);
    assert.equal((await s.api('/api/usuarios', { method: 'POST', body: JSON.stringify({ nome: 'X', papel: 'dono' }) })).status, 400, 'ninguém vira dono');
    void TOKEN;
  } finally { await s.close(); }
});

test('reenviar nota por e-mail e campos extras da prefeitura pelo app', async () => {
  const posts: { url: string; body: string }[] = [];
  const s = await start({ focus: { token: 'tok-focus', env: 'homologacao', base: FOCUS, extra: {} } }, (c) => {
    if (c.method === 'POST' && c.url === `${FOCUS}/v2/nfsen/sale-ok/email`) { posts.push(c); return json({ emails: JSON.parse(c.body).emails }); }
    if (c.method === 'POST' && c.url === `${FOCUS}/v2/nfsen/sale-nao/email`) return json({ codigo: 'nao_encontrado' }, 404);
    if (c.method === 'GET' && c.url.startsWith(`${FOCUS}/v2/nfsen/`)) return json({ codigo: 'nao_encontrado' }, 404);
    if (c.method === 'POST' && c.url.startsWith(`${FOCUS}/v2/nfsen?ref=`)) { posts.push(c); return json({ status: 'autorizado', numero: '9' }); }
  });
  try {
    const r = await s.api('/api/nfse/sale:ok/email', { method: 'POST', body: JSON.stringify({ emails: ['cliente@ex.com'] }) });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(posts[0].body), { emails: ['cliente@ex.com'] });
    assert.equal((await s.api('/api/nfse/sale:ok/email', { method: 'POST', body: JSON.stringify({ emails: ['nao-e-email'] }) })).status, 400);
    assert.equal((await s.api('/api/nfse/sale:nao/email', { method: 'POST', body: JSON.stringify({ emails: ['a@b.com'] }) })).status, 404);
    // campos extras: JSON inválido é recusado; válido passa a valer na emissão
    let c = await s.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { FOCUS_CAMPOS_EXTRAS: '{ruim' } }) });
    assert.equal(c.status, 400);
    c = await s.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { FOCUS_CAMPOS_EXTRAS: '{"regime_especial_tributacao":6}' } }) });
    assert.equal(c.status, 200);
    await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify({ ref: 'sale:extra', ambiente: 'homologacao', prestador: { cnpj: '11222333000181', codigo_municipio: '3550308', regime: 'simples' }, servico: { nationalCode: '041201' }, valores: { servico: 10 }, discriminacao: 'teste campos extras', competencia: '2026-12-01' }) });
    assert.equal(JSON.parse(posts[1].body).regime_especial_tributacao, 6);
  } finally { await s.close(); }
});

test('contas da empresa e compras: funcionário não troca, só o dono', () => {
  const u = (papel: string) => ({ id: 'x', nome: 'x', papel }) as never;
  for (const [m, p] of [['POST', '/api/whatsapp/conectar'], ['PUT', '/api/prospeccao/gmail'], ['DELETE', '/api/prospeccao/gmail'], ['POST', '/api/vitrine/dominio/paguei'], ['POST', '/api/espiao/ligar'], ['POST', '/api/mapa/ligar'], ['POST', '/api/anuncios/ligar'], ['POST', '/api/usuarios']]) {
    for (const papel of ['equipe', 'fiscal', 'consulta']) assert.equal(permitido(u(papel), m, p), false, `${papel} ${m} ${p}`);
    assert.equal(permitido(u('dono'), m, p), true);
  }
  // o trabalho do dia a dia continua
  for (const p of ['/api/whatsapp/send', '/api/prospeccao', '/api/espiao/buscar', '/api/mapa/buscar', '/api/videos']) assert.equal(permitido(u('equipe'), 'POST', p), true, p);
  assert.equal(permitido(u('equipe'), 'GET', '/api/whatsapp/situacao'), true);
});
