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

const BR = 'chave-de-teste-do-brasil';
const anuncio = (id: string, dias: number) => ({ ad_archive_id: id, page_id: id, page_name: `Clínica ${id}`, start_date: Math.round((Date.now() - dias * 864e5) / 1000), publisher_platform: ['INSTAGRAM'], snapshot: { display_format: 'IMAGE', body: { text: `Clareamento com avaliação marcada ${id}` }, images: [{ resized_image_url: `https://scontent.xx.fbcdn.net/${id}.jpg` }], videos: [], cards: [] } });
const servico = (st: { status: number; vazio?: string }) => (c: { url: string }) => {
  const u = new URL(c.url);
  if (u.hostname.endsWith('fbcdn.net')) return u.pathname === '/21.jpg' ? new Response('<script>', { headers: { 'Content-Type': 'text/html' } }) : new Response(new Uint8Array([255, 216, 255]), { headers: { 'Content-Type': 'image/jpeg' } });
  if (u.hostname !== 'api.scrapecreators.com') return undefined;
  if (st.status !== 200) return json({ success: false, message: 'x' }, st.status);
  return json({ success: true, credits_remaining: 9990, credits_charged: 1, searchResults: u.searchParams.get('query') === st.vazio ? [] : [anuncio('20', 60), anuncio('21', 30)] });
};
test('Brasil: vai sozinho, resume o pedido, guarda a foto e nunca mostra a chave', async () => {
  esquecerBuscas(); const st = { status: 200 } as { status: number; vazio?: string }, s = await start({}, servico(st) as never);
  try {
    const lig = async () => ((await (await s.api('/api/clientes')).json()) as { ligacoes: Record<string, boolean> }).ligacoes; assert.equal((await lig()).anuncios, false);
    assert.equal((await s.api('/api/espiao/ligar', post({ brasil: 'com espaço' }))).status, 400);
    st.status = 401; const ruim = await s.api('/api/espiao/ligar', post({ brasil: BR })); assert.equal(ruim.status, 503); assert.equal(((await (await s.api('/api/espiao')).json()) as { ligado: boolean }).ligado, false, 'chave recusada não é guardada'); st.status = 200;
    const l = await (await s.api('/api/espiao/ligar', post({ brasil: BR }))).text(); assert.equal(JSON.parse(l).achou, 2); assert.equal(JSON.parse(l).brasil.saldo, 9990); assert.ok(!l.includes(BR)); assert.equal((await lig()).anuncios, true);
    const c = await cria(s, ['espiao']); s.calls.length = 0;
    const r = await c.api('/api/espiao/buscar', post({ nicho: 'clínica, clareamento dental, tal, etc, sei lá' })), t = await r.text(), v = JSON.parse(t); assert.equal(r.status, 200, t);
    assert.deepEqual(v.termos, ['clareamento dental', 'dentista']); assert.equal(v.fonte, 'brasil'); assert.equal(v.anuncios[0].id, '20'); assert.equal(v.anuncios[0].foto, true); assert.ok(!t.includes('fbcdn') && !t.includes(BR));
    assert.equal(s.calls.length, 2); const u = new URL(s.calls[0].url); assert.deepEqual([u.searchParams.get('country'), u.searchParams.get('status'), u.searchParams.get('sort_by')], ['BR', 'ACTIVE', 'total_impressions']); assert.equal(s.calls[0].headers['x-api-key'], BR); assert.ok(!u.href.includes(BR));
    await c.api('/api/espiao/buscar', post({ nicho: 'outro jeito', termos: ['clareamento dental', 'dentista'] })); assert.equal(s.calls.length, 2, 'não gasta de novo no mesmo dia');
    const f = await c.api('/api/espiao/foto/20'); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/jpeg'); assert.equal((await f.arrayBuffer()).byteLength, 3);
    assert.equal((await c.api('/api/espiao/foto/21')).status, 404, 'só imagem passa'); assert.equal((await c.api('/api/espiao/foto/99')).status, 404); assert.equal((await fetch(`${s.url}/c/${c.id}/api/espiao/foto/20`)).status, 401);
    // a recomendação guarda só os anúncios que a busca achou, e a arte da Jesse
    const a = await (await c.api('/api/espiao/analises', post({ de: 'x', gancho: 'g', ideias: [], achado: { pedido: 'p', termos: ['a'], lidos: 2, frase: 'Um vídeo.', base: [{ id: '20', pagina: 'Falsa', nota: 999 }, { id: '777' }], fonte: 'brasil' } }))).json() as { id: string; achado: { base: { pagina: string }[] } };
    assert.deepEqual(a.achado.base.map((x) => x.pagina), ['Clínica 20']);
    assert.equal((await c.api(`/api/espiao/analises/${a.id}/arte`, post({ post: '../x' }))).status, 400); assert.equal((await c.api('/api/espiao/analises/nada/arte', post({ post: 'po_1' }))).status, 404);
    await c.api(`/api/espiao/analises/${a.id}/arte`, post({ post: 'po_1' })); assert.equal(((await (await c.api('/api/espiao')).json()) as { analises: { achado: { arte: string } }[] }).analises[0].achado.arte, 'po_1');
    const st2 = await (await c.api('/api/espiao')).text(); assert.ok(!st2.includes('saldo') && !st2.includes(BR), 'o cliente não vê o saldo da revenda');
    // termo específico demais: tenta uma vez a palavra comum
    st.vazio = 'lente de contato dental ultrafina'; const o = await (await c.api('/api/espiao/buscar', post({ nicho: 'sou dentista', termos: [st.vazio] }))).json() as { anuncios: unknown[]; termos: string[] }; assert.equal(o.anuncios.length, 2); assert.equal(o.termos[0], 'dentista');
  } finally { await s.close(); }
});
test('Brasil: sem crédito, chave vencida e queda viram frases claras; a Europa fica de reserva', async () => {
  esquecerBuscas(); const st = { status: 402 }, s = await start({ espiao: { token: '', br: BR } }, servico(st) as never);
  try {
    const c = await cria(s, ['espiao']), b = async (n: string) => { const r = await c.api('/api/espiao/buscar', post({ nicho: n })); return [r.status, ((await r.json()) as { mensagem?: string }).mensagem ?? ''] as const; };
    let r = await b('pizzaria'); assert.equal(r[0], 503); assert.match(r[1], /buscas do mês acabaram.*quem te vendeu/); assert.equal(((await (await s.api('/api/espiao')).json()) as { brasil: { problema: string } }).brasil.problema, 'credito');
    st.status = 200; r = await b('pizzaria'); assert.equal(r[0], 200, 'voltou sozinho quando a revenda pôs crédito');
    st.status = 500; s.calls.length = 0; r = await b('açaí'); assert.equal(r[0], 502); assert.equal(s.calls.length, 2, 'tenta duas vezes'); st.status = 429; assert.equal((await b('sushi'))[0], 429);
    st.status = 401; r = await b('barbearia'); assert.match(r[1], /Avise quem te vendeu/); assert.equal(((await (await c.api('/api/espiao')).json()) as { ligado: boolean }).ligado, false);
  } finally { await s.close(); }
  esquecerBuscas(); const d = await start({ espiao: { token: CHAVE, br: BR } }, ((c: { url: string }) => (c.url.includes('scrapecreators') ? json({}, 500) : meta()(c))) as never);
  try { const v = await (await d.api('/api/espiao/buscar', post({ nicho: 'dentista' }))).json() as { fonte: string }; assert.equal(v.fonte, 'europa'); } finally { await d.close(); }
});
test('servidor de demonstração sem chave: mostra exemplo, sempre marcado', async () => {
  esquecerBuscas(); const s = await start({ demo: true }, meta() as never);
  try {
    const c = await cria(s, ['espiao']), x = await (await c.api('/api/espiao')).json() as { ligado: boolean; exemplo: boolean }; assert.deepEqual([x.ligado, x.exemplo], [true, true]);
    const v = await (await c.api('/api/espiao/buscar', post({ nicho: 'clareamento' }))).json() as { exemplo: boolean; anuncios: unknown[] }; assert.equal(v.exemplo, true); assert.equal(v.anuncios.length, 4);
  } finally { await s.close(); }
});
