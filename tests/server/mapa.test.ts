import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';
import { rede } from '../../server/prospeccao.ts';
import type { BuscaMapa } from '../../src/lib/mapa.ts';

process.env.NODE_ENV = 'test';
const KEY = 'AIza' + 'x'.repeat(35), G = 'https://places.googleapis.com/v1/places:searchText';
const lugar = (id: string, nome: string, tel?: string, p = {}) => ({ id, displayName: { text: nome }, nationalPhoneNumber: tel, shortFormattedAddress: 'Rua A, 1', rating: 4.6, userRatingCount: 80, businessStatus: 'OPERATIONAL', googleMapsUri: 'https://maps.google.com/?cid=1', ...p });
const buscar = (s: { api: (p: string, i?: RequestInit) => Promise<Response> }, b: unknown) => s.api('/api/mapa/buscar', { method: 'POST', body: JSON.stringify(b) });

test('mapa: liga com uma busca de verdade, traz celular primeiro, tira os fechados e não guarda os dados', async () => {
  const s = await start({ mapa: { key: '' } }, (c) => {
    if (c.url !== G) return;
    if (c.headers['x-goog-api-key'] !== KEY) return json({ error: { status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' } }, 400);
    assert.match(c.headers['x-goog-fieldmask'], /places\.id/);
    return json({ places: [lugar('lugar1', 'Fixo Ltda', '(13) 3222-1111'), lugar('lugar2', 'Celular Ltda', '(13) 99711-2222'), lugar('lugar3', 'Fechou', '(13) 99711-3333', { businessStatus: 'CLOSED_PERMANENTLY' })], nextPageToken: 'mais' });
  });
  try {
    assert.equal((await s.api('/api/mapa/ligar', { method: 'POST', body: JSON.stringify({ chave: 'curta' }) })).status, 400);
    assert.equal((await s.api('/api/mapa/ligar', { method: 'POST', body: JSON.stringify({ chave: 'AIza' + 'y'.repeat(35) }) })).status, 503);
    assert.equal(((await (await s.api('/api/mapa')).json()) as { ligado: boolean }).ligado, false, 'chave ruim não fica');
    assert.equal((await s.api('/api/mapa/ligar', { method: 'POST', body: JSON.stringify({ chave: KEY }) })).status, 200);
    const r = await (await buscar(s, { quem: 'restaurantes', cidade: 'santos sp' })).json() as BuscaMapa;
    assert.equal(r.fonte, 'google'); assert.equal(r.cidade, 'Santos, SP'); assert.deepEqual(r.lugares.map((l) => l.id), ['lugar2', 'lugar1']); assert.equal(r.proxima, 'mais');
    assert.ok(!JSON.stringify(r).includes(KEY));
    await s.api('/api/mapa/chamado', { method: 'POST', body: JSON.stringify({ id: 'lugar2' }) });
    assert.equal(((await (await buscar(s, { quem: 'restaurantes', cidade: 'Santos' })).json()) as BuscaMapa).lugares.find((l) => l.id === 'lugar2')!.chamado, true);
    const tudo = (s.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => JSON.stringify(s.db.prepare(`SELECT * FROM "${t.name}"`).all())).join('');
    { const m = /.{0,60}(Celular Ltda|99711).{0,40}/.exec(tudo); if (m) console.log('ACHOU', m[0]); }
    assert.ok(!/Celular Ltda|99711/.test(tudo), 'regra do Google: nada de nome ou telefone no banco');
    assert.equal((await buscar(s, { quem: 'x', cidade: '' })).status, 400);
    s.db.prepare('UPDATE mapa_uso SET n = 40').run(); assert.equal((await buscar(s, { quem: 'bares', cidade: 'Santos' })).status, 429);
  } finally { await s.close(); }
});
test('mapa: sem a chave usa o mapa aberto', async () => {
  const s = await start({ mapa: { key: '' } }, (c) => (rede.mapas.includes(c.url) ? json({ elements: [{ type: 'node', id: 7, tags: { name: 'Cantina', phone: '+55 13 99711-2222', 'addr:street': 'Rua B' } }] }) : undefined));
  try {
    const r = await (await buscar(s, { quem: 'restaurantes', cidade: 'Santos, SP' })).json() as BuscaMapa;
    assert.equal(r.fonte, 'aberto'); assert.equal(r.lugares[0].nome, 'Cantina'); assert.equal(r.lugares[0].zap, true);
    assert.equal((await buscar(s, { quem: 'restaurantes', cidade: 'Cidadequenaoexiste' })).status, 422);
  } finally { await s.close(); }
});
test('mapa e modelos: cliente usa a chave da revenda sem enxergar; sem o Joe no plano, não abre', async () => {
  const s = await start({ mapa: { key: KEY } }, (c) => (c.url === G ? json({ places: [lugar('lugar1', 'A', '(13) 99711-2222')] }) : undefined));
  const criar = async (agentes: string[]) => {
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Clínica Boa', agentes }) })).json() as { id: string; usuario: string; senha: string };
    const e = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    return (p: string, i: RequestInit = {}) => fetch(`${s.url}/c/${c.id}${p}`, { ...i, headers: { authorization: `Bearer ${e.token}`, 'content-type': 'application/json' } });
  };
  try {
    const joe = await criar(['joe']);
    const r = await joe('/api/mapa/buscar', { method: 'POST', body: JSON.stringify({ quem: 'bares', cidade: 'Santos' }) }); assert.equal(r.status, 200); assert.equal((await r.json() as BuscaMapa).fonte, 'google');
    assert.equal((await joe('/api/mapa/ligar', { method: 'POST', body: '{"chave":""}' })).status, 404);
    assert.equal((await joe('/api/whatsapp/modelos', { method: 'POST' })).status, 409, 'sem WhatsApp ligado');
    assert.equal((await (await criar(['finn']))('/api/mapa')).status, 403);
  } finally { await s.close(); }
});

test('avaliações: acha a empresa, traz as últimas e não guarda nada do que foi escrito', async () => {
  const s = await start({ mapa: { key: KEY } }, (c) => { if (c.url === G) return json({ places: [lugar('lugarDaClinica', 'Clínica Boa')] });
    if (c.url.startsWith('https://places.googleapis.com/v1/places/lugarDaClinica')) { assert.equal(c.headers['x-goog-fieldmask'], 'rating,userRatingCount,reviews'); return json({ rating: 4.7, userRatingCount: 88, reviews: [{ rating: 5, originalText: { text: 'Atendimento maravilhoso' }, relativePublishTimeDescription: 'há 2 dias', authorAttribution: { displayName: 'Paula Reis' }, googleMapsUri: 'javascript:alert(1)' }, { rating: 2 }] }); } });
  try {
    const e = await (await s.api('/api/avaliacoes/empresa', { method: 'POST', body: JSON.stringify({ nome: 'Clínica Boa', cidade: 'Santos' }) })).json() as { lugares: { id: string }[] }; assert.equal(e.lugares[0].id, 'lugarDaClinica');
    const u = await (await s.api('/api/avaliacoes/ultimas/lugarDaClinica')).json() as { total: number; ultimas: { nome: string; texto: string; link: string }[] }; assert.equal(u.total, 88); assert.deepEqual([u.ultimas[0].nome, u.ultimas[0].link, u.ultimas[1].texto], ['Paula Reis', '', '']);
    assert.equal((await s.api('/api/avaliacoes/ultimas/..%2Fx')).status, 400); assert.equal((await s.api('/api/avaliacoes/empresa', { method: 'POST', body: '{}' })).status, 400);
    const tudo = (s.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => JSON.stringify(s.db.prepare(`SELECT * FROM "${t.name}"`).all())).join(''); assert.ok(!/Paula|maravilhoso/.test(tudo));
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'A', agentes: ['joe'], ferramentas: ['prospeccao'] }) })).json() as { id: string; usuario: string; senha: string };
    const t = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    assert.equal((await fetch(`${s.url}/c/${c.id}/api/avaliacoes`, { headers: { authorization: `Bearer ${t.token}` } })).status, 403, 'só com a ferramenta contratada');
  } finally { await s.close(); }
  const sem = await start({ mapa: { key: '' } }, () => undefined); try { assert.equal((await sem.api('/api/avaliacoes/ultimas/lugarDaClinica')).status, 503); } finally { await sem.close(); }
});
