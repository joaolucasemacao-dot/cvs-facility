import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirSelo, fazerSelo } from '../../server/clientes.ts';
import { esquecerBuscas } from '../../server/espiao.ts';
import { json, start, TOKEN } from './helpers.ts';

const CHAVE = 'EAAchaveDeTesteDaBiblioteca1234567890', LONGA = 'EAAchaveLongaDeTesteDaBiblioteca123456';
const ha = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const linha = (id: string, dias: number, alcance: number) => ({ id, page_id: id, page_name: `Clínica ${id}`, ad_creative_bodies: [`Marque a sua avaliação número ${id}`], ad_delivery_start_time: ha(dias), eu_total_reach: alcance, publisher_platforms: ['INSTAGRAM'] });
const meta = (extra?: (u: URL) => Response | undefined) => (c: { url: string }) => {
  const u = new URL(c.url); if (u.hostname !== 'graph.facebook.com') return undefined;
  const x = extra?.(u); if (x) return x;
  if (u.pathname.endsWith('/oauth/access_token')) return json({ access_token: LONGA, expires_in: 5_184_000 });
  return json({ data: u.searchParams.has('ad_delivery_date_max') ? [linha('10', 90, 200000), linha('11', 40, 100)] : [linha('10', 90, 200000), linha('12', 2, 50)] });
};
const cria = async (s: Awaited<ReturnType<typeof start>>, agentes: string[]) => {
  const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Clínica Boa', agentes }) })).json() as { id: string; usuario: string; senha: string };
  const e = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
  return { id: c.id, api: (p: string, i: RequestInit = {}) => fetch(`${s.url}/c/${c.id}${p}`, { ...i, headers: { Authorization: `Bearer ${e.token}`, 'Content-Type': 'application/json' } }) };
};
const post = (b: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(b) });

test('liga a Meta, troca pela chave longa, busca de verdade e nunca devolve a chave', async () => {
  esquecerBuscas(); const s = await start({}, meta() as never);
  try {
    assert.equal((await s.api('/api/espiao/buscar', post({ nicho: 'dentista' }))).status, 503, 'sem chave');
    assert.equal((await s.api('/api/espiao/ligar', post({ token: 'curta' }))).status, 400); assert.equal((await s.api('/api/espiao/ligar', post({ token: CHAVE, appId: '1', segredo: 'x' }))).status, 400);
    const l = await s.api('/api/espiao/ligar', post({ token: CHAVE, appId: '1234567890', segredo: 'a'.repeat(32) })), lt = await l.text();
    assert.equal(l.status, 200); assert.equal(JSON.parse(lt).dias, 60); assert.ok(!lt.includes(LONGA) && !lt.includes(CHAVE));
    s.calls.length = 0;
    const r = await s.api('/api/espiao/buscar', post({ nicho: 'dentista' })), t = await r.text(), v = JSON.parse(t); assert.equal(r.status, 200, t);
    assert.deepEqual(v.anuncios.map((a: { id: string }) => a.id), ['10', '11', '12']); assert.equal(v.lidos, 3); assert.equal(v.anuncios[0].sinal, 'forte');
    assert.equal(s.calls.length, 4); const u = new URL(s.calls[0].url);
    assert.match(u.pathname, /\/v27\.0\/ads_archive$/); assert.equal(u.searchParams.get('search_terms'), 'dentista'); assert.ok(JSON.parse(u.searchParams.get('ad_reached_countries')!).includes('PT')); assert.equal(u.searchParams.get('ad_type'), 'ALL'); assert.equal(u.searchParams.get('languages'), '["pt"]');
    assert.ok(s.calls.every((c) => !c.url.includes(LONGA) && c.headers.authorization === `Bearer ${LONGA}`), 'a chave vai no cabeçalho'); assert.ok(!u.searchParams.get('fields')!.includes('snapshot'));
    assert.ok(!/snapshot|access_token|EAA/.test(t));
    await s.api('/api/espiao/buscar', post({ nicho: 'Dentista' })); assert.equal(s.calls.length, 4, 'a segunda vez vem da memória');
    for (const n of ['', 'a', '!!']) assert.equal((await s.api('/api/espiao/buscar', post({ nicho: n }))).status, 400);
    const st = await (await s.api('/api/espiao')).text(); assert.ok(!st.includes('EAA')); assert.equal(JSON.parse(st).ligado, true); assert.equal(JSON.parse(st).ultima.nicho, 'Dentista');
    assert.equal(((await (await s.api('/api/status')).json()) as { features: { espiao: boolean } }).features.espiao, true);
    const cr = await (await s.api('/api/credenciais')).text(); assert.ok(!cr.includes(LONGA));
  } finally { await s.close(); }
});
test('cliente: só com o Espião no plano; usa a chave da revenda e não mexe nela', async () => {
  esquecerBuscas(); const s = await start({}, meta() as never);
  try {
    assert.equal((await s.api('/api/espiao/ligar', post({ token: CHAVE }))).status, 200);
    const sem = await cria(s, ['joe']), com = await cria(s, ['espiao']);
    assert.equal((await sem.api('/api/espiao')).status, 403); assert.equal((await sem.api('/api/espiao/buscar', post({ nicho: 'pizza' }))).status, 403);
    assert.equal(((await (await com.api('/api/espiao')).json()) as { ligado: boolean }).ligado, true); assert.equal((await com.api('/api/espiao/buscar', post({ nicho: 'pizza' }))).status, 200);
    assert.equal((await com.api('/api/espiao/ligar', post({ token: CHAVE }))).status, 404); assert.equal((await com.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { META_BIBLIOTECA_TOKEN: CHAVE } }) })).status, 400);
    // a revenda troca a chave: o cliente acompanha na hora
    await s.api('/api/espiao/ligar', post({ token: '' })); assert.equal(((await (await com.api('/api/espiao')).json()) as { ligado: boolean }).ligado, false);
    await s.api('/api/espiao/ligar', post({ token: LONGA })); esquecerBuscas(); s.calls.length = 0; await com.api('/api/espiao/buscar', post({ nicho: 'pizza' })); assert.equal(s.calls[0].headers.authorization, `Bearer ${LONGA}`);
    // análises: guarda limpo, lista, apaga; um cliente não vê a do outro
    const a = await (await com.api('/api/espiao/analises', post({ de: 'X', gancho: 'g'.repeat(900), porque: ['a', '', 'b'], ideias: [{ titulo: 't', formato: 'nave', frase: 'f', legenda: 'l', cena: 'c' }], extra: 1 }))).json() as { id: string; gancho: string; porque: string[]; ideias: { formato: string }[] };
    assert.equal(a.gancho.length, 300); assert.deepEqual(a.porque, ['a', 'b']); assert.equal(a.ideias[0].formato, 'foto'); assert.ok(!('extra' in a)); assert.equal((await com.api('/api/espiao/analises', post({}))).status, 400);
    const outro = await cria(s, ['espiao']); assert.equal(((await (await outro.api('/api/espiao')).json()) as { analises: unknown[] }).analises.length, 0);
    assert.equal(((await (await com.api(`/api/espiao/analises/${a.id}`, { method: 'DELETE' })).json()) as { analises: unknown[] }).analises.length, 0);
  } finally { await s.close(); }
});
test('erros da Meta viram frases claras, e a chave vencida desliga a busca sem derrubar o resto', async () => {
  let codigo = 0; esquecerBuscas();
  const s = await start({ espiao: { token: CHAVE } }, meta(() => (codigo ? json({ error: { code: codigo, message: 'x' } }, 400) : undefined)) as never);
  try {
    const c = await cria(s, ['espiao']), b = async () => { const r = await c.api('/api/espiao/buscar', post({ nicho: 'barbearia' })); return [r.status, ((await r.json()) as { mensagem?: string }).mensagem ?? ''] as const; };
    codigo = 613; assert.deepEqual((await b())[0], 429); codigo = 10; assert.match((await b())[1], /não foi liberada/); codigo = 1; assert.equal((await b())[0], 502);
    codigo = 190; const v = await b(); assert.equal(v[0], 503); assert.match(v[1], /venceu/);
    const st = await (await s.api('/api/espiao')).json() as { ligado: boolean; venceu: boolean }; assert.deepEqual([st.ligado, st.venceu], [false, true]);
    assert.equal((await s.api('/api/espiao/ligar', post({ token: LONGA }))).status, 503, 'a chave nova também é testada'); codigo = 0;
    assert.equal((await s.api('/api/espiao/ligar', post({ token: LONGA }))).status, 200); assert.equal((await b())[0], 200);
  } finally { await s.close(); }
});
test('uma busca que falha não perde as outras', async () => {
  esquecerBuscas(); let n = 0; const s = await start({ espiao: { token: CHAVE } }, meta(() => (n++ === 0 ? json({ error: { code: 2 } }, 500) : undefined)) as never);
  try { const v = await (await s.api('/api/espiao/buscar', post({ nicho: 'academia' }))).json() as { anuncios: unknown[] }; assert.equal(v.anuncios.length, 2); } finally { await s.close(); }
});
test('o link do cliente leva o Espião, sem confundir com as ferramentas, e os links antigos continuam iguais', () => {
  const base = { nome: 'A', usuario: 'a', senha: 'b', versao: 1 }, ida = (agentes: string[], ferramentas: string[]) => abrirSelo(TOKEN, 'cliente1', fazerSelo(TOKEN, 'cliente1', { ...base, agentes, ferramentas }))!;
  assert.deepEqual([...ida(['joe', 'espiao'], []).agentes], ['joe', 'espiao']); assert.deepEqual(ida(['joe', 'espiao'], []).ferramentas, []);
  assert.deepEqual([...ida(['joe'], ['prospeccao']).agentes], ['joe']); assert.deepEqual(ida(['joe'], ['prospeccao']).ferramentas, ['prospeccao']);
});
