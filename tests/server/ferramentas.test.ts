import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start, type Call } from './helpers.ts';
process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
const GRAPH = 'https://graph.test/v23.0';
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3000)]).toString('base64');
type S = Awaited<ReturnType<typeof start>>;
const post = (s: S, p: string, b: unknown = {}, m = 'POST') => s.api(p, { method: m, body: JSON.stringify(b) });
async function cliente(s: S, extra: Record<string, unknown> = {}) {
  const c = await (await post(s, '/api/clientes', { nome: 'Pizzaria do Zé', agentes: ['joe'], ...extra })).json() as { id: string; link: string; ferramentas: string[]; perfil: Record<string, unknown> };
  const H = { Authorization: `Bearer ${c.link.split('#/entrar/')[1]}`, 'Content-Type': 'application/json' };
  return { ...c, base: `${s.url}/c/${c.id}`, api: (p: string, init: RequestInit = {}) => fetch(`${s.url}/c/${c.id}${p}`, { ...init, headers: { ...H, ...(init.headers ?? {}) } }) };
}

test('cada cliente só usa as ferramentas que a revenda ligou; ligar depois vale na hora', async () => {
  const s = await start({ graphBase: GRAPH, anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' } }, () => json({ content: [] }));
  try {
    const c = await cliente(s, { ferramentas: ['cobrar', 'inventada'] });
    assert.deepEqual(c.ferramentas, ['cobrar']);
    const st = await (await c.api('/api/status')).json() as { plano: { ferramentas: string[] } };
    assert.deepEqual(st.plano.ferramentas, ['cobrar']);
    assert.equal((await c.api('/api/cobrar')).status, 200);
    assert.equal((await c.api('/api/prospeccao')).status, 403); assert.equal((await c.api('/api/anuncios')).status, 403);
    // a IA de uma ferramenta vale o plano da ferramenta, mesmo sem o agente dela
    const ia = (f: string) => c.api('/api/ai/v1/messages', { method: 'POST', headers: { 'x-cvs-agente': f }, body: JSON.stringify({ model: 'x', max_tokens: 5, messages: [{ role: 'user', content: 'oi' }] }) });
    assert.equal((await ia('ferramenta:gastos')).status, 403); assert.equal((await ia('finn')).status, 403);
    assert.notEqual((await ia('ferramenta:cobrar')).status, 403);
    await post(s, `/api/clientes/${c.id}`, { ferramentas: ['anuncios', 'prospeccao'] }, 'PUT');
    assert.equal((await c.api('/api/anuncios')).status, 200); assert.equal((await c.api('/api/cobrar')).status, 403);
    // quem foi criado sem escolher (versão antiga) continua com a prospecção
    assert.deepEqual((await cliente(s)).ferramentas, ['prospeccao']);
  } finally { await s.close(); }
});

test('Minha página: só no ar quando a pessoa liga, com os textos protegidos e só as fotos dela', async () => {
  const s = await start({});
  try {
    const c = await cliente(s, { ferramentas: ['vitrine'] });
    const pub = (p: string) => fetch(c.base + p);
    await c.api('/api/blobs/foto_1', { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.from(JPG, 'base64') });
    await c.api('/api/blobs/foto_x', { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.from(JPG, 'base64') });
    const data = (ligada: boolean) => ({ company: { tradeName: 'Zé <script>alert(1)</script>', phone: '(13) 99999-0000', city: 'Santos', uf: 'SP', openHour: '09:00', closeHour: '18:30', workDays: [1, 2, 3, 4, 5] }, ferramentas: { vitrine: { ligada, frase: 'A melhor "pizza"' } }, produtos: [{ id: 'p', nome: 'Pizza', preco: 1059.9, descricao: '', fotos: [{ key: 'foto_1', legenda: '' }], ativo: true }, { id: 'q', nome: 'Escondido', fotos: [], ativo: false }] });
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: data(false) }) });
    assert.equal((await pub('/loja')).status, 404); assert.equal((await pub('/loja/foto/foto_1')).status, 404);
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 1, data: data(true) }) });
    const r = await pub('/loja'), h = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.ok(!h.includes('<script')); assert.ok(h.includes('Zé &lt;script&gt;')); assert.ok(h.includes('R$ 1.059,90')); assert.ok(h.includes('seg a sex, 9h às 18h30')); assert.ok(h.includes('https://wa.me/5513999990000?text=')); assert.ok(!h.includes('Escondido'));
    assert.equal((await pub('/loja/foto/foto_1')).status, 200); assert.equal((await pub('/loja/foto/foto_x')).status, 404, 'foto que não está na página continua privada');
    await post(s, `/api/clientes/${c.id}`, { ferramentas: [] }, 'PUT');
    assert.equal((await pub('/loja')).status, 404, 'sem a ferramenta, sai do ar');
  } finally { await s.close(); }
});

test('Cobrar: liga o Mercado Pago, cria um link só e marca sozinho quem pagou', async () => {
  let pago = 0; const refs: string[] = [];
  const s = await start({}, (c: Call) => {
    if (c.url.endsWith('/users/me')) return c.headers.authorization.includes('ERRADA') ? json({}, 401) : json({ id: 1 });
    if (c.url.endsWith('/checkout/preferences')) { refs.push(JSON.parse(c.body).external_reference); return json({ init_point: 'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1' }, 201); }
    if (c.url.includes('/v1/payments/search')) return json({ results: pago ? [{ status: 'approved', transaction_amount: pago, external_reference: refs[0] }] : [] });
  });
  try {
    assert.equal((await post(s, '/api/cobrar/link', { id: 'c_1', valor: 10 })).status, 503);
    assert.equal((await post(s, '/api/cobrar/ligar', { token: 'APP_USR-ERRADA-0000000000000' })).status, 400);
    assert.equal((await post(s, '/api/cobrar/ligar', { token: 'TEST-1234567890123456789012' })).status, 400);
    assert.equal((await post(s, '/api/cobrar/ligar', { token: 'APP_USR-1234567890123456789012' })).status, 200);
    assert.ok(!(await (await s.api('/api/cobrar')).text()).includes('APP_USR'), 'a chave não volta');
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { charges: [{ id: 'c_1', customer: 'Ana', amount: 50, status: 'aberta' }] } }) });
    const a = await (await post(s, '/api/cobrar/link', { id: 'c_1', nome: 'Ana', valor: 50 })).json() as { link: string };
    const b = await (await post(s, '/api/cobrar/link', { id: 'c_1', nome: 'Ana', valor: 50 })).json() as { link: string };
    assert.equal(a.link, b.link); assert.equal(refs.length, 1, 'tocar de novo não cria outro link');
    pago = 10; await s.app.tiqueCobrar(Date.now() + 60_000);
    assert.deepEqual((await (await s.api('/api/cobrar')).json() as { pagas: string[] }).pagas, [], 'valor menor não quita');
    pago = 50; await s.app.tiqueCobrar(Date.now() + 120_000);
    assert.deepEqual((await (await s.api('/api/cobrar')).json() as { pagas: string[] }).pagas, ['c_1']);
    const d = await (await s.api('/api/sync')).json() as { data: { charges: { status: string }[] } };
    assert.equal(d.data.charges[0].status, 'paga');
  } finally { await s.close(); }
});

test('Anúncios: nasce pausado, com teto exato; falha no meio apaga; revenda usa a Página do cliente', async () => {
  let quebra = false; const feito: { url: string; metodo: string; b: Record<string, any> }[] = [];
  const s = await start({ graphBase: GRAPH }, (c: Call) => {
    const u = c.url.replace(GRAPH, '').split('?')[0];
    if (c.method !== 'GET') feito.push({ url: u, metodo: c.method, b: c.body ? JSON.parse(c.body) : {} });
    if (u === '/me/adaccounts') return json({ data: [{ id: 'act_1', name: 'Minha conta', account_status: 1, currency: 'BRL' }] });
    if (u === '/me/accounts') return json({ data: [{ id: '111', name: 'Loja' }, { id: '222222', name: 'Pizzaria' }] });
    if (u === '/search') return json({ data: [{ key: '9', name: 'Santos', region: 'Minas Gerais' }, { key: '10', name: 'Santos', region: 'São Paulo (state)' }] });
    if (u.endsWith('/adimages')) return json({ images: { bytes: { hash: `h${feito.length}` } } });
    if (u.endsWith('/campaigns') && c.method === 'GET') return json({ data: [{ id: '77', name: 'CVS · Antigo · 2026-01-02', status: 'ACTIVE', created_time: '2026-01-02T10:00:00-0300', adsets: { data: [{ lifetime_budget: '5000', end_time: '2099-01-09T10:00:00-0300' }] } }, { id: '78', name: 'Campanha feita à mão', status: 'ACTIVE', adsets: { data: [{ lifetime_budget: '1', end_time: '2099-01-09T10:00:00-0300' }] } }] });
    if (u === '/77') return json({ success: true });
    if (u.endsWith('/campaigns')) return json({ id: '500' });
    if (u.endsWith('/adsets')) return json({ id: '600' });
    if (u.endsWith('/adcreatives')) return quebra ? json({ error: { code: 100, message: 'The page is not linked to a WhatsApp account' } }, 400) : json({ id: '700' });
    if (u.endsWith('/ads')) return json({ id: '800' });
    if (u === '/500') return json({ success: true });
    if (u === '/500/insights') return json({ data: [{ spend: '12.50', actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '5' }] }] });
  });
  try {
    const ped = { cidade: 'Santos', uf: 'SP', porDia: 10, dias: 7, confirmo: 7000, titulo: 'Pizza', texto: 'Peça já', imagens: [JPG, JPG] };
    assert.equal((await post(s, '/api/anuncios', ped)).status, 503, 'sem conta ligada não anuncia');
    const lig = await (await post(s, '/api/anuncios/ligar', { token: 'EAAB'.padEnd(60, 'x'), pagina: '111' })).json() as { ligado: boolean; paginas: unknown[]; lista: { nome: string; total: number; estado: string }[] };
    assert.deepEqual(lig.lista.map((l) => [l.nome, l.total, l.estado]), [['Antigo', 50, 'ativo']], 'recupera só os anúncios feitos por aqui');
    assert.equal(lig.ligado, true); assert.equal(lig.paginas.length, 2);
    for (const ruim of [{ confirmo: 6900 }, { confirmo: undefined }, { porDia: 3, confirmo: 2100 }, { porDia: 9000, confirmo: 6300000 }, { dias: 60, confirmo: 60000 }, { imagens: [] }, { uf: 'RJ' }]) assert.equal((await post(s, '/api/anuncios', { ...ped, ...ruim })).status, 400, JSON.stringify(ruim));
    assert.ok(!feito.some((f) => f.url.endsWith('/campaigns')), 'nada foi criado sem o total certo');
    feito.length = 0;
    const a = await (await post(s, '/api/anuncios', ped)).json() as { id: string; estado: string; total: number };
    assert.equal(a.estado, 'pausado'); assert.equal(a.total, 70);
    const camp = feito.find((f) => f.url.endsWith('/campaigns'))!, adset = feito.find((f) => f.url.endsWith('/adsets'))!, peca = feito.find((f) => f.url.endsWith('/adcreatives'))!;
    assert.equal(camp.b.status, 'PAUSED'); assert.equal(adset.b.lifetime_budget, 7000); assert.ok(!('daily_budget' in adset.b)); assert.equal(adset.b.targeting.geo_locations.cities[0].key, '10');
    assert.ok(Math.abs(Date.parse(adset.b.end_time) - Date.now() - 7 * 864e5) < 60_000); assert.equal(peca.b.object_story_spec.page_id, '111'); assert.equal(peca.b.object_story_spec.link_data.child_attachments.length, 2);
    assert.ok(!feito.some((f) => f.url === '/500'), 'não ligou sozinho');
    assert.equal((await (await post(s, `/api/anuncios/${a.id}/ligar`)).json() as { estado: string }).estado, 'ativo');
    const v = await (await s.api('/api/anuncios')).json() as { lista: { gasto: number; conversas: number }[] };
    assert.deepEqual([v.lista[0].gasto, v.lista[0].conversas], [12.5, 5]);
    assert.ok(!JSON.stringify(v).includes('EAAB'));
    // falha no meio: apaga a campanha e explica
    quebra = true; feito.length = 0;
    const f = await post(s, '/api/anuncios', ped);
    assert.equal(f.status, 502); assert.match(await f.text(), /ligada ao WhatsApp/); assert.ok(feito.some((x) => x.metodo === 'DELETE' && x.url === '/500'));
    quebra = false;
    // pela revenda: precisa da Página do cliente
    const c = await cliente(s); feito.length = 0;
    assert.equal((await post(s, '/api/anuncios', { ...ped, cliente: c.id })).status, 400);
    await post(s, `/api/clientes/${c.id}`, { perfil: { pagina: '222222', cidade: 'Santos', uf: 'sp', faz: 'Pizzaria' } }, 'PUT');
    assert.equal((await post(s, '/api/anuncios', { ...ped, cliente: c.id, ligar: true })).status, 200);
    assert.equal(feito.find((x) => x.url.endsWith('/adcreatives'))!.b.object_story_spec.page_id, '222222');
    const p = await (await post(s, '/api/anuncios/pausar-todos')).json() as { lista: { estado: string }[]; falhou: string[] };
    assert.ok(p.lista.every((l) => l.estado === 'pausado')); assert.deepEqual(p.falhou, []);
    // o cliente não anuncia por outro cliente
    await post(s, `/api/clientes/${c.id}`, { ferramentas: ['anuncios'] }, 'PUT');
    await c.api('/api/anuncios/ligar', { method: 'POST', body: JSON.stringify({ token: 'EAAC'.padEnd(60, 'x'), pagina: '111' }) });
    assert.equal((await c.api('/api/anuncios', { method: 'POST', body: JSON.stringify({ ...ped, cliente: c.id }) })).status, 404);
  } finally { await s.close(); }
});

test('Painel: o resumo do cliente junta o que ele contou com o que a revenda anotou', async () => {
  const s = await start({});
  try {
    const c = await cliente(s);
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Zé', segment: 'Pizzaria', city: 'Santos', uf: 'SP', sobre: 'A gente faz pizza no forno a lenha. Também entregamos.' }, produtos: [{ nome: 'Calabresa', preco: 40, ativo: true }], conversations: [{ id: 'a', stage: 'fechado' }] } }) });
    const ver = async () => ((await (await s.api('/api/clientes')).json()) as { clientes: { perfil: Record<string, unknown> }[] }).clientes[0].perfil;
    const p = await ver();
    assert.equal(p.faz, 'A gente faz pizza no forno a lenha.'); assert.equal(p.cidade, 'Santos'); assert.deepEqual(p.vende, ['Calabresa · R$ 40,00']); assert.equal(p.fechados, 1);
    await post(s, `/api/clientes/${c.id}`, { perfil: { cidade: 'Guarujá' } }, 'PUT');
    assert.equal((await ver()).cidade, 'Guarujá');
    assert.equal((await post(s, `/api/clientes/${c.id}`, { perfil: { pagina: 'abc' } }, 'PUT')).status, 400);
  } finally { await s.close(); }
});
