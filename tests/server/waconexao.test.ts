import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { digitando, json, start, until, wait, type Call } from './helpers.ts';
import { parseWebhook } from '../../server/whatsapp.ts';
import { partesDoTexto, pediuParaParar } from '../../server/wameta.ts';
import { readState } from '../../server/state.ts';
import type { Conversation } from '../../src/store/types.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.JOE_DEBOUNCE_MS = '0';
process.env.JOE_RETRY_MS = '5';
process.env.WA_RETRY_MS = '1';

const GRAPH = 'https://graph.test/v23.0';
const TOK = 'EAA' + 'x'.repeat(60);
const SEG = 'a1b2c3d4'.repeat(4);
const APP = '634974688087057', WABA = '102290129340398', FONE = '106540352242922';
const URL_WH = 'https://cvs.example.com/webhooks/whatsapp';
const cfg = (over = {}) => ({ graphBase: GRAPH, anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' }, whatsapp: { token: '', phoneId: '', verifyToken: 'verifica-123', appSecret: '' }, ...over });
const ligado = () => cfg({ whatsapp: { token: TOK, phoneId: FONE, verifyToken: 'verifica-123', appSecret: SEG } });
const doc = (conversations: unknown[] = []) => ({ company: { tradeName: 'Pizzaria do Zé' }, settings: {}, training: {}, events: [], activity: [], conversations });
const msg = (text: string) => json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

interface Mundo {
  permissao?: Record<string, unknown>; segredoErrado?: boolean; numeros?: Record<string, unknown>[]; status?: string; verificado?: string; registro?: { code: number } | null;
  subs?: unknown[]; contas?: unknown[]; saude?: unknown; qualidade?: string; webhookRecusado?: boolean; autoInspecao?: boolean;
}
/** Uma Meta de mentira, com o formato de resposta do manual oficial. */
function meta(m: Mundo = {}) {
  const feito: { registrou: { pin: string }[]; assinou: URLSearchParams[]; override: Record<string, string>[] } = { registrou: [], assinou: [], override: [] };
  const h = (c: Call) => {
    const u = new URL(c.url), p = u.pathname.replace('/v23.0', '');
    const quem = c.headers.authorization.replace('Bearer ', '');
    if (p === '/debug_token') {
      if (quem === `${APP}|${SEG}` && m.segredoErrado) return json({ error: { code: 1, message: 'Error validating application.' } }, 400);
      if (quem === TOK && m.autoInspecao === false) return json({ error: { code: 100, message: 'You must provide an app access token' } }, 400);
      return json({ data: { app_id: APP, application: 'Zé App', is_valid: true, expires_at: 0, scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'],
        granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: [WABA] }, { scope: 'whatsapp_business_messaging', target_ids: [WABA] }], ...m.permissao } });
    }
    if (p === `/${WABA}/phone_numbers`) return json({ data: m.numeros ?? [{ id: FONE, display_phone_number: '+55 13 99999-0000', verified_name: 'Pizzaria do Zé', quality_rating: 'GREEN' }] });
    if (p === `/${WABA}/subscribed_apps`) {
      if (c.method === 'POST') { feito.override.push(JSON.parse(c.body)); return json({ success: true }); }
      return json({ data: m.contas ?? [] });
    }
    if (p === `/${APP}/subscriptions`) {
      assert.equal(quem, `${APP}|${SEG}`, 'a assinatura do app usa o token do app');
      if (c.method === 'POST') { feito.assinou.push(new URLSearchParams(c.body)); return m.webhookRecusado ? json({ error: { code: 2200, message: 'Callback verification failed' } }, 400) : json({ success: true }); }
      return json({ data: m.subs ?? [] });
    }
    if (p.endsWith('/register')) {
      feito.registrou.push(JSON.parse(c.body));
      if (m.registro && JSON.parse(c.body).pin !== '212834') return json({ error: { code: m.registro.code, message: 'x' } }, 400);
      return json({ success: true });
    }
    if (u.searchParams.get('fields') === 'health_status') return json({ id: FONE, health_status: m.saude ?? { can_send_message: 'AVAILABLE', entities: [{ entity_type: 'PHONE_NUMBER', id: FONE, can_send_message: 'AVAILABLE' }, { entity_type: 'WABA', id: WABA, can_send_message: 'AVAILABLE' }] } });
    if (/^\/\d+$/.test(p)) return json({ id: p.slice(1), display_phone_number: '+55 13 99999-0000', verified_name: 'Pizzaria do Zé', quality_rating: m.qualidade ?? 'GREEN', code_verification_status: m.verificado ?? 'VERIFIED', status: m.status ?? 'CONNECTED' });
  };
  return { h, feito };
}
type R = { ok: boolean; precisa?: string; pin?: string; numero?: string; numeros?: { id: string }[]; etapas: { id: string; estado: string; texto: string }[] };
const conectar = async (s: Awaited<ReturnType<typeof start>>, b: Record<string, unknown> = {}) => (await s.api('/api/whatsapp/conectar', { method: 'POST', body: JSON.stringify({ token: TOK, appSecret: SEG, ...b }) })).json() as Promise<R>;
const etapa = (r: { etapas: R['etapas'] }, id: string) => r.etapas.find((e) => e.id === id);
const aviso = (value: Record<string, unknown>, field = 'messages') => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field, value }] }] });
const entregar = (s: Awaited<ReturnType<typeof start>>, body: string) => fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', SEG).update(body).digest('hex') } });
const ts = (menosMin = 0) => String(Math.floor(Date.now() / 1000) - menosMin * 60);
const conversas = (s: Awaited<ReturnType<typeof start>>) => (readState(s.db).data?.conversations ?? []) as Conversation[];

test('conectar: só token + chave secreta → acha o número, ativa na API, liga o webhook e guarda tudo', async () => {
  const m = meta({ status: 'PENDING' });
  const s = await start(cfg(), m.h);
  try {
    const r = await conectar(s);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.etapas.map((e) => `${e.id}:${e.estado}`), ['token:ok', 'segredo:ok', 'numero:ok', 'aviso:ok', 'saude:ok', 'teste:fazer']);
    assert.match(r.pin ?? '', /^\d{6}$/, 'mostra o PIN criado para a pessoa anotar');
    assert.equal(m.feito.registrou[0].pin, r.pin);
    assert.equal(s.config.whatsapp.phoneId, FONE);
    assert.equal(m.feito.assinou[0].get('object'), 'whatsapp_business_account');
    assert.equal(m.feito.assinou[0].get('callback_url'), URL_WH);
    assert.match(m.feito.assinou[0].get('fields') ?? '', /messages/);
    assert.deepEqual(m.feito.override[0], { override_callback_uri: URL_WH, verify_token: 'verifica-123' });
    // o "oi" chega: a tela que está esperando fica verde
    const sit = async () => (await s.api('/api/whatsapp/situacao')).json() as Promise<{ recebidaEm: string | null; numero: string; completo: boolean }>;
    assert.deepEqual([(await sit()).recebidaEm, (await sit()).numero, (await sit()).completo], [null, '+55 13 99999-0000', true]);
    await entregar(s, aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id: 'wamid.1', timestamp: ts(), type: 'text', text: { body: 'oi' } }] }));
    await until(async () => !!(await sit()).recebidaEm);
    // conectar de novo não gasta outra ativação nem troca o PIN
    const m2 = await conectar(s); assert.equal(m2.pin, undefined);
  } finally { await s.close(); }
});

test('conectar: número já ativo não é ativado de novo (não mexe no PIN da pessoa)', async () => {
  const m = meta();
  const s = await start(cfg(), m.h);
  try { assert.equal((await conectar(s)).ok, true); assert.equal(m.feito.registrou.length, 0); } finally { await s.close(); }
});

test('conectar: cada erro vira uma explicação, e nada é guardado se as chaves não servem', async () => {
  const casos: [Mundo, Record<string, unknown>, string, RegExp][] = [
    [{}, { token: 'oi' }, 'token', /não parece um token/],
    [{}, { appSecret: '123' }, 'segredo', /32 letras e números/],
    [{ permissao: { is_valid: false } }, {}, 'token', /não vale mais/],
    [{ permissao: { scopes: ['whatsapp_business_management'], granular_scopes: [] } }, {}, 'token', /whatsapp_business_messaging/],
    [{ permissao: { expires_at: Math.floor(Date.now() / 1000) + 3600 } }, {}, 'token', /temporário/],
    [{ segredoErrado: true }, {}, 'segredo', /não é do mesmo app/],
    [{ numeros: [] }, {}, 'numero', /ainda não tem nenhum número/],
    [{ status: 'PENDING', verificado: 'NOT_VERIFIED' }, {}, 'numero', /código de SMS/],
    [{ status: 'PENDING', registro: { code: 133016 } }, {}, 'numero', /72 horas/],
    [{ status: 'BANNED' }, {}, 'numero', /baniu/],
  ];
  for (const [mundo, corpo, id, re] of casos) {
    const s = await start(cfg(), meta(mundo).h);
    try {
      const r = await conectar(s, corpo);
      assert.equal(r.ok, false);
      assert.equal(etapa(r, id)?.estado, 'erro', `${re}: ${JSON.stringify(r)}`);
      assert.match(etapa(r, id)!.texto, re);
      assert.equal(s.config.whatsapp.token, '', 'não guardou chave que não funciona');
    } finally { await s.close(); }
  }
});

test('conectar: pede só o que falta (ID do app, qual número, PIN)', async () => {
  let s = await start(cfg(), meta({ autoInspecao: false }).h);
  try { assert.equal((await conectar(s)).precisa, 'appId'); assert.equal((await conectar(s, { appId: APP })).ok, true); } finally { await s.close(); }
  const dois = [{ id: FONE, display_phone_number: '+55 13 99999-0000' }, { id: '222222', display_phone_number: '+55 13 98888-0000' }];
  s = await start(cfg(), meta({ numeros: dois }).h);
  try {
    const r = await conectar(s);
    assert.deepEqual([r.precisa, r.numeros?.length, r.ok], ['numero', 2, false]);
    assert.equal((await conectar(s, { phoneId: '222222' })).ok, true); assert.equal(s.config.whatsapp.phoneId, '222222');
  } finally { await s.close(); }
  // o número de teste da Meta não atrapalha: escolhe o de verdade sozinho
  s = await start(cfg(), meta({ numeros: [{ id: '999999', display_phone_number: '+1 555-179-7781' }, dois[0]] }).h);
  try { assert.equal((await conectar(s)).ok, true); assert.equal(s.config.whatsapp.phoneId, FONE); } finally { await s.close(); }
  s = await start(cfg(), meta({ status: 'PENDING', registro: { code: 133005 } }).h);
  try { assert.equal((await conectar(s)).precisa, 'pin'); const r = await conectar(s, { pin: '212834' }); assert.deepEqual([r.ok, r.pin], [true, undefined]); } finally { await s.close(); }
});

test('conectar: se as mensagens já vão para outro sistema, NÃO desliga o outro sem a pessoa confirmar', async () => {
  const outro = 'https://outro-sistema.com/wh';
  const m = meta({ subs: [{ object: 'whatsapp_business_account', callback_url: outro, active: true, fields: [{ name: 'messages' }] }], contas: [{ whatsapp_business_api_data: { id: APP } }] });
  const s = await start(cfg(), m.h);
  try {
    const r = await conectar(s);
    assert.equal(r.precisa, 'troca'); assert.match(etapa(r, 'aviso')!.texto, /outro-sistema\.com/);
    assert.deepEqual([m.feito.assinou.length, m.feito.override.length], [0, 0], 'não mexeu em nada');
    assert.equal((await conectar(s, { trocar: true })).ok, true);
    assert.equal(m.feito.assinou.length, 0, 'o endereço geral do app do outro sistema continua como estava');
    assert.equal(m.feito.override.length, 1);
  } finally { await s.close(); }
});

test('exame de saúde: mostra bloqueio da Meta e reputação baixa em português; com reputação baixa o Joe não puxa conversa', async () => {
  const s = await start(ligado(), meta({ qualidade: 'RED', saude: { can_send_message: 'BLOCKED', entities: [{ entity_type: 'BUSINESS', id: '1', can_send_message: 'BLOCKED', errors: [{ error_code: 141006, error_description: 'There is an error with the payment method.', possible_solution: 'Add a payment method.' }] }] } }).h);
  try {
    const d = await (await s.api('/api/whatsapp/diagnostico')).json() as { ligado: boolean; etapas: R['etapas'] };
    assert.equal(d.ligado, true);
    assert.equal(etapa(d, 'qualidade')?.estado, 'erro');
    assert.match(etapa(d, 'saude')!.texto, /empresa — a Meta diz: "There is an error with the payment method/);
    assert.equal(s.app.whatsapp.conexao.cautela(), true);
  } finally { await s.close(); }
});

test('cliente com nome de usuário (sem telefone): cada pessoa na sua conversa e o Joe responde pelo código dela', async () => {
  const enviados: Record<string, unknown>[] = [];
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) return msg('Oi! Como posso ajudar?');
    if (c.url.endsWith('/messages')) { enviados.push(JSON.parse(c.body)); return json({ messages: [{ id: 'wamid.o' + enviados.length }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc() }) });
    const de = (user: string, nome: string, id: string, extra = {}) => aviso({ metadata: { phone_number_id: FONE }, contacts: [{ user_id: user, profile: { name: nome, username: nome.toLowerCase() } }], messages: [{ from_user_id: user, id, timestamp: ts(), type: 'text', text: { body: 'oi' }, ...extra }] });
    await entregar(s, de('BR.111', 'Ana', 'wamid.a')); await entregar(s, de('BR.222', 'Bia', 'wamid.b'));
    await until(() => enviados.length === 2);
    assert.deepEqual(enviados.map((e) => e.recipient).sort(), ['BR.111', 'BR.222']);
    assert.ok(enviados.every((e) => !('to' in e)));
    assert.deepEqual(conversas(s).map((c) => c.contactName).sort(), ['Ana', 'Bia'], 'não misturou as pessoas');
    // depois o telefone aparece: é a mesma conversa
    await entregar(s, de('BR.111', 'Ana', 'wamid.c', { from: '5513988887777' }));
    await until(() => enviados.length === 3);
    assert.equal(conversas(s).length, 2); assert.equal(enviados[2].to, '5513988887777');
  } finally { await s.close(); }
});

test('webhook: ignora outro número da conta, grupo e reação; entende contato e pedido', () => {
  const v = (m: Record<string, unknown>, id = FONE) => JSON.parse(aviso({ metadata: { phone_number_id: id }, messages: [{ from: '5513988887777', id: 'w', timestamp: ts(), ...m }] }));
  assert.equal(parseWebhook(v({ type: 'text', text: { body: 'oi' } }, '777'), FONE).length, 0);
  assert.equal(parseWebhook(v({ type: 'text', text: { body: 'oi' }, group_id: 'G' }), FONE).length, 0);
  assert.equal(parseWebhook(v({ type: 'reaction', reaction: { emoji: '👍' } }), FONE).length, 0);
  assert.match(parseWebhook(v({ type: 'contacts', contacts: [{ name: { formatted_name: 'João' }, phones: [{ phone: '+55 13 9' }] }] }), FONE)[0].text, /João \+55 13 9/);
  assert.match(parseWebhook(v({ type: 'order', order: { product_items: [{}, {}] } }), FONE)[0].text, /2 itens/);
});

test('pediu para parar: o Joe confirma uma vez, fica quieto e nunca mais puxa conversa', async () => {
  for (const t of ['PARAR', 'pare por favor', 'Sair', 'não quero mais receber mensagens', 'para de me mandar mensagem', 'me tira da lista']) assert.equal(pediuParaParar(t), true, t);
  for (const t of ['quero parar de fumar', 'posso sair mais cedo?', 'cancelar meu horário', 'pare na esquina da rua 3', 'para amanhã', 'não quero cebola']) assert.equal(pediuParaParar(t), false, t);
  const enviados: string[] = []; let ia = 0;
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) { ia++; return msg('Claro!'); }
    if (c.url.endsWith('/messages')) { enviados.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.o' + enviados.length }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc() }) });
    const m = (id: string, body: string) => aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id, timestamp: ts(), type: 'text', text: { body } }] });
    await entregar(s, m('wamid.p', 'Parar'));
    await until(() => enviados.length === 1);
    assert.match(enviados[0], /não vou mais te chamar/);
    await entregar(s, m('wamid.q', 'obrigado')); await wait(120);
    assert.deepEqual([enviados.length, ia], [1, 0]);
    assert.equal(s.app.atendimento.retomarPendentes(Date.now() + 10 * 60_000), 0, 'nem a rotina de pendentes responde');
    assert.ok(conversas(s)[0].parouEm);
  } finally { await s.close(); }
});

test('nada se perde: mensagem que chega antes de configurar a empresa é atendida depois', async () => {
  const enviados: string[] = [];
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) return msg('Oi! Abrimos às 18h.');
    if (c.url.endsWith('/messages')) { enviados.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.o' }] }); }
  });
  try {
    await entregar(s, aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id: 'wamid.cedo', timestamp: ts(), type: 'text', text: { body: 'Abrem hoje?' } }] }));
    await wait(60); assert.equal(enviados.length, 0);
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc() }) });
    assert.equal(s.app.whatsapp.esvaziarFila(), 1);
    await until(() => enviados.length === 1);
    assert.equal(s.app.whatsapp.esvaziarFila(), 0, 'uma vez só');
  } finally { await s.close(); }
});

test('servidor reiniciou no meio: o Joe volta e responde quem ficou esperando (e não insiste depois das 24 h)', async () => {
  const enviados: string[] = [];
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) return msg('Desculpe a demora! Temos sim.');
    if (c.url.endsWith('/messages')) { enviados.push(JSON.parse(c.body).to); return json({ messages: [{ id: 'wamid.o' }] }); }
  });
  try {
    const conv = (id: string, fone: string, min: number, extra = {}) => ({ id, contactName: id, phone: fone, stage: 'novo', summary: '', interest: '', autopilot: true, unread: 1, updatedAt: new Date().toISOString(), needsHuman: false, channel: 'whatsapp', messages: [{ id: 'wa_' + id, from: 'cliente', text: 'Tem calabresa?', at: new Date(Date.now() - min * 60_000).toISOString() }], ...extra });
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc([conv('espera', '5513911110001', 10), conv('velha', '5513911110002', 60 * 30), conv('manual', '5513911110003', 10, { autopilot: false }), conv('agora', '5513911110004', 0)]) }) });
    assert.equal(s.app.atendimento.retomarPendentes(), 1);
    await until(() => enviados.length === 1);
    assert.equal(enviados[0], '5513911110001');
    await until(() => conversas(s).find((c) => c.id === 'espera')!.messages.length === 2);
    assert.equal(s.app.atendimento.retomarPendentes(), 0);
  } finally { await s.close(); }
});

test('IA fora do ar: um pedido de "só um instante" (sem repetir) e, quando ela volta, o Joe responde de verdade', async () => {
  const enviados: string[] = []; let fora = true;
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) return fora ? json({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }, 400) : msg('Temos calabresa por R$ 50!');
    if (c.url.endsWith('/messages')) { enviados.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.o' + enviados.length }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...doc(), training: { joe: [{ id: 't', title: 'Preços', transcript: 'A calabresa é cinquenta reais.', active: true, createdAt: '', durationSec: 0 }] } } }) });
    const m = (id: string, body: string) => aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id, timestamp: ts(5), type: 'text', text: { body } }] });
    await entregar(s, m('wamid.1', 'Tem calabresa?'));
    await until(() => conversas(s)[0]?.messages.length === 2);
    assert.match(enviados[0], /Só um instante/);
    assert.equal(s.app.atendimento.retomarPendentes(), 0, 'espera alguns minutos');
    s.app.atendimento.retomarPendentes(Date.now() + 5 * 60_000); await wait(150);
    assert.equal(enviados.length, 1, 'não repete a desculpa');
    fora = false;
    s.app.atendimento.retomarPendentes(Date.now() + 30 * 60_000);
    await until(() => enviados.length === 2);
    assert.equal(enviados[1], 'Temos calabresa por R$ 50!');
  } finally { await s.close(); }
});

test('envio: repete só erro passageiro; falha de entrega e problema da conta aparecem para o dono; conta as respostas do mês', async () => {
  let vez = 0; let modo: 'passageiro' | 'cartao' = 'passageiro';
  const s = await start(ligado(), (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url.startsWith('https://api.anthropic.test')) return msg('Oi!');
    if (c.url.endsWith('/messages')) { vez++; return modo === 'cartao' ? json({ error: { code: 131042, message: 'payment' } }, 400) : vez < 3 ? json({ error: { code: 131016, message: 'unavailable' } }, 503) : json({ messages: [{ id: 'wamid.o' + vez }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc() }) });
    const m = (id: string) => aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id, timestamp: ts(), type: 'text', text: { body: 'oi' } }] });
    await entregar(s, m('wamid.1'));
    await until(() => conversas(s)[0]?.messages.some((x) => x.from === 'agente') === true);
    assert.equal(vez, 3, 'duas falhas passageiras e a terceira foi');
    const sit = async () => (await s.api('/api/whatsapp/situacao')).json() as Promise<{ mes: { entregues: number; cobradas: number; gratis: number }; alerta: { tipo: string } | null }>;
    const st = (status: string, extra = {}) => entregar(s, aviso({ metadata: { phone_number_id: FONE }, statuses: [{ id: 'wamid.o3', status, timestamp: ts(), ...extra }] }));
    await st('delivered', { pricing: { billable: false, category: 'service', type: 'free_customer_service', subtype: 'free_tier' } }); await st('read');
    await until(async () => (await sit()).mes.entregues === 1);
    assert.deepEqual((await sit()).mes, { entregues: 1, cobradas: 0, gratis: 1000 });
    modo = 'cartao';
    await entregar(s, m('wamid.2'));
    await until(async () => (await sit()).alerta?.tipo === 'pagamento');
    assert.ok(conversas(s)[0].messages.some((x) => x.from === 'sistema' && /forma de pagamento/.test(x.text)));
    // a Meta aceitou e depois avisou que não entregou
    s.app.whatsapp.conexao.registrarEnvio('wamid.f', conversas(s)[0].id);
    await entregar(s, aviso({ metadata: { phone_number_id: FONE }, statuses: [{ id: 'wamid.f', status: 'failed', timestamp: ts(), errors: [{ code: 131026, title: 'Message undeliverable' }] }] }));
    await until(() => conversas(s)[0].messages.some((x) => /não foi entregue: O WhatsApp não conseguiu entregar/.test(x.text)));
    await entregar(s, aviso({ event: 'ACCOUNT_RESTRICTION', restriction_info: [{ restriction_type: 'X' }] }, 'account_update'));
    await until(async () => (await sit()).alerta?.tipo === 'restricao');
    assert.equal(s.app.whatsapp.conexao.cautela(), true);
  } finally { await s.close(); }
});

test('robô falando com robô: depois de 40 respostas em 1 hora o Joe dá uma pausa e chama o dono', async () => {
  let ia = 0;
  const s = await start(ligado(), (c) => { if (c.url.startsWith('https://api.anthropic.test')) { ia++; return msg('oi'); } return json({ success: true, messages: [{ id: 'x' }] }); });
  try {
    const at = new Date().toISOString();
    const messages = Array.from({ length: 41 }, (_, i) => [{ id: `c${i}`, from: 'cliente', text: 'oi', at }, { id: `a${i}`, from: 'agente', text: 'oi', at }]).flat();
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: doc([{ id: 'r', contactName: 'Robô', phone: '5513988887777', stage: 'novo', summary: '', interest: '', autopilot: true, unread: 0, updatedAt: at, needsHuman: false, channel: 'whatsapp', messages }]) }) });
    await entregar(s, aviso({ metadata: { phone_number_id: FONE }, messages: [{ from: '5513988887777', id: 'wamid.z', timestamp: ts(), type: 'text', text: { body: 'oi' } }] }));
    await until(() => conversas(s)[0].needsHuman);
    assert.equal(ia, 0);
  } finally { await s.close(); }
});

test('texto comprido vira mais de uma mensagem sem cortar palavra', () => {
  const t = Array.from({ length: 1500 }, (_, i) => `palavra${i}`).join(' ');
  const p = partesDoTexto(t);
  assert.ok(p.length > 1 && p.every((x) => x.length <= 4000));
  assert.equal(p.join(' '), t);
});
