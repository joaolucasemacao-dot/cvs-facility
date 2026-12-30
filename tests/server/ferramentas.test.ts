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
    const c = await cliente(s, { ferramentas: ['vitrine', 'cobrar', 'inventada'] });
    assert.deepEqual(c.ferramentas, ['vitrine'], 'as que saíram não voltam');
    const st = await (await c.api('/api/status')).json() as { plano: { ferramentas: string[] } };
    assert.deepEqual(st.plano.ferramentas, ['vitrine']);
    assert.equal((await c.api('/api/cobrar')).status, 404);
    assert.equal((await c.api('/api/prospeccao')).status, 403); assert.equal((await c.api('/api/anuncios')).status, 404, 'tráfego pago é só da revenda');
    // a IA de uma ferramenta vale o plano da ferramenta, mesmo sem o agente dela
    const ia = (f: string) => c.api('/api/ai/v1/messages', { method: 'POST', headers: { 'x-cvs-agente': f }, body: JSON.stringify({ model: 'x', max_tokens: 5, messages: [{ role: 'user', content: 'oi' }] }) });
    assert.equal((await ia('ferramenta:gastos')).status, 403); assert.equal((await ia('finn')).status, 403);
    assert.notEqual((await ia('ferramenta:vitrine')).status, 403);
    await post(s, `/api/clientes/${c.id}`, { ferramentas: ['prospeccao'] }, 'PUT');
    assert.equal((await c.api('/api/prospeccao')).status, 200); assert.notEqual((await ia('ferramenta:prospeccao')).status, 403);
    // quem foi criado sem escolher (versão antiga) continua com a prospecção
    assert.deepEqual((await cliente(s)).ferramentas, ['prospeccao']);
  } finally { await s.close(); }
});

const estado = (ligada: boolean, x: Record<string, unknown> = {}) => ({ company: { tradeName: 'Zé <script>alert(1)</script>', phone: '(13) 99999-0000', city: 'Santos', uf: 'SP', segment: 'Pizzaria', openHour: '09:00', closeHour: '18:30', workDays: [1, 2, 3, 4, 5] }, ferramentas: { vitrine: { ligada, ...x } }, produtos: [{ id: 'p', nome: 'Calabresa', preco: 1059.9, descricao: '', fotos: [{ key: 'foto_1' }] }, { id: 'q', nome: 'Escondido', preco: 1, ativo: false, fotos: [{ key: 'foto_x' }] }] });
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone) Safari' };

test('Meu site: só no ar quando a pessoa liga, texto protegido, só as fotos dele, endereço curto e contagem', async () => {
  const s = await start({});
  try {
    const c = await cliente(s, { ferramentas: ['vitrine'] });
    const pub = (p: string, ua = UA) => fetch(p.startsWith('/s/') ? s.url + p : c.base + p, { headers: ua, redirect: 'manual' });
    for (const k of ['foto_1', 'foto_x']) await c.api(`/api/blobs/${k}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: Buffer.from(JPG, 'base64') });
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: estado(false) }) });
    assert.equal((await pub('/loja')).status, 404); assert.equal((await pub('/loja/foto/foto_1')).status, 404);
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 1, data: estado(true, { site: { titulo: 'Oi "><img src=x onerror=1>', visual: 'cartaz', cores: { papel: 'red;}', tinta: '#000000', marca: '#111111', apoio: '#222222' }, capa: '../../x', desenho: 'pizza', ordem: ['produtos', 'nada', 'produtos'] } }) }) });
    const r = await pub('/loja'), h = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.ok(!h.includes('<script')); assert.ok(!h.includes('<img src=x')); assert.ok(!h.includes('red;}')); assert.ok(h.includes('R$ 1.059,90')); assert.ok(!h.includes('Escondido')); assert.equal(h.split('id="vende"').length, 2);
    assert.equal((await pub('/loja/foto/foto_1')).status, 200); assert.equal((await pub('/loja/foto/foto_x')).status, 404, 'foto que não está no site continua privada');
    assert.equal((await pub('/loja/desenho/pizza.svg')).status, 200); assert.equal((await pub('/loja/desenho/constructor.svg')).status, 404);
    // endereço curto e botão do WhatsApp
    const v = await (await c.api('/api/vitrine/endereco', { method: 'POST', body: '{}' })).json() as { caminho: string };
    assert.match(v.caminho, /^\/s\/ze-/); assert.match(await (await pub(v.caminho)).text(), new RegExp(`${v.caminho}/foto/foto_1`));
    const z = await pub(`${v.caminho}/zap?i=0`); assert.equal(z.status, 302); assert.match(z.headers.get('location') ?? '', /^https:\/\/wa\.me\/5513999990000\?text=.*Calabresa/);
    assert.equal((await pub(`${v.caminho}/api/sync`)).status, 404); assert.equal((await pub('/s/nao-existe')).status, 404);
    await pub('/loja', { 'User-Agent': 'WhatsApp/2.2' }); // robô de prévia não conta
    const n = await (await c.api('/api/vitrine')).json() as { mes: { visitas: number; toques: number } };
    assert.deepEqual(n.mes, { visitas: 1, toques: 1 }, 'a mesma pessoa conta uma vez');
    await post(s, `/api/clientes/${c.id}`, { ferramentas: [] }, 'PUT');
    assert.equal((await pub('/loja')).status, 404, 'sem a ferramenta, sai do ar'); assert.equal((await pub(v.caminho)).status, 404);
  } finally { await s.close(); }
});

test('Domínio: cliente escolhe e paga, a revenda recebe, liga e o site abre só no endereço certo', async () => {
  let noAr = '';
  const s = await start({}, (c: Call) => {
    if (c.url.includes('rdap.registro.br')) return json({}, /pizzaria\.com|pizzariasantos/.test(c.url) ? 200 : 404);
    if (c.url.endsWith('/cvs-site')) return noAr ? new Response(noAr) : json({}, 404);
  });
  const host = (h: string, p: string) => new Promise<{ status: number; corpo: string }>((ok, ruim) => { const u = new URL(s.url); import('node:http').then(({ get }) => get({ host: u.hostname, port: u.port, path: p, headers: { Host: h, ...UA } }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode!, corpo: t })); }).on('error', ruim)); });
  try {
    const c = await cliente(s, { ferramentas: ['vitrine'] });
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: estado(true) }) });
    const cp = async (p: string, b: unknown = {}, method = 'POST') => c.api(p, { method, body: JSON.stringify(b) });
    assert.equal((await post(s, '/api/clientes/venda-dominio', { preco: 40, pix: 'abc' }, 'PUT')).status, 400);
    assert.equal((await post(s, '/api/clientes/venda-dominio', { preco: 40, pix: '(13) 98888-7777', nome: 'Revenda' }, 'PUT')).status, 200);
    const busca = await (await c.api(`/api/vitrine/dominio?nome=${encodeURIComponent('www.Pizzaria.com.br')}`)).json() as { nome: string; livre: boolean; sugestoes: string[] };
    assert.equal(busca.nome, 'pizzaria.com.br'); assert.equal(busca.livre, false); assert.ok(busca.sugestoes.length); assert.ok(!busca.sugestoes.includes('pizzariasantos.com.br'), 'não sugere o que já tem dono');
    assert.equal((await cp('/api/vitrine/dominio', { nome: 'pizzaria' })).status, 409);
    const ped = await (await cp('/api/vitrine/dominio', { nome: 'Pizzaria do Zé' })).json() as { dominio: { nome: string; estado: string; pix: string; preco: number } };
    assert.equal(ped.dominio.nome, 'pizzariadoze.com.br'); assert.equal(ped.dominio.estado, 'pedido'); assert.match(ped.dominio.pix, /540540\.00/); assert.match(ped.dominio.pix, /\+5513988887777/);
    assert.equal((await post(s, `/api/clientes/${c.id}/dominio`, { acao: 'conferir' })).status, 409, 'sem dinheiro não liga');
    await cp('/api/vitrine/dominio/paguei');
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { site: { dominio: { estado: string } } }[] };
    assert.equal(lista.clientes[0].site.dominio.estado, 'avisou'); assert.equal((await cp('/api/vitrine/dominio', {}, 'DELETE')).status, 409);
    assert.notEqual((await host('pizzariadoze.com.br', '/')).corpo.includes('Calabresa'), true, 'antes de pagar não abre');
    await post(s, `/api/clientes/${c.id}/dominio`, { acao: 'recebi' });
    assert.match((await host('www.pizzariadoze.com.br', '/')).corpo, /Calabresa/);
    const a = await (await post(s, `/api/clientes/${c.id}/dominio`, { acao: 'conferir' })).json() as { recado: string; site: { dominio: { estado: string } } };
    assert.match(a.recado, /Ainda não abriu/); assert.equal(a.site.dominio.estado, 'pago');
    noAr = (await host('pizzariadoze.com.br', '/cvs-site')).corpo; assert.equal(noAr, c.id);
    const b = await (await post(s, `/api/clientes/${c.id}/dominio`, { acao: 'conferir' })).json() as { site: { dominio: { estado: string } } };
    assert.equal(b.site.dominio.estado, 'noar');
    // por esse endereço nunca abre o app nem a API
    for (const p of ['/api/health', '/api/clientes', '/c/x/', '/index.html']) assert.equal((await host('pizzariadoze.com.br', p)).status, 404, p);
    // outra empresa não fica com o mesmo nome
    const o = await cliente(s, { nome: 'Outra', ferramentas: ['vitrine'] });
    assert.equal((await o.api('/api/vitrine/dominio', { method: 'POST', body: JSON.stringify({ nome: 'pizzariadoze' }) })).status, 409);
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
