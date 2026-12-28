import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { createECDH, createHmac, randomBytes } from 'node:crypto';
import { digitando, json, start, until, wait } from './helpers.ts';
import { parseWebhook } from '../../server/whatsapp.ts';
import { parseInstagram } from '../../server/igdm.ts';
import { resumoDoDia } from '../../server/push.ts';
import { readState } from '../../server/state.ts';
import { custoUS } from '../../src/lib/precos.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.JOE_DEBOUNCE_MS = '0';
process.env.JOE_RETRY_MS = '5';
const GRAPH = 'https://graph.test/v23.0';
const cfg = () => ({ anthropic: { key: 'sk-ant-revenda', base: 'https://api.anthropic.test' }, graphBase: GRAPH, whatsapp: { token: 'wa', phoneId: '1111', verifyToken: 'v', appSecret: 'seg' } });
const msg = (content: unknown[], stop: string) => json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } });
// inscrição de notificação válida (chave pública P-256 de verdade, como um navegador gera)
const inscricao = (endpoint: string) => { const e = createECDH('prime256v1'); e.generateKeys(); return { endpoint, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } }; };
// títulos dos avisos de limite enviados (o corpo vai cifrado, então lê antes de cifrar); ignora os outros avisos,
// como o resumo do dia, que também sai pelas tarefas de fundo depois das 19h
const avisosDeLimite = (t: TestContext) => {
  const m = t.mock.method(webpush, 'generateRequestDetails');
  return () => m.mock.calls.map((c) => (JSON.parse(String(c.arguments[1])) as { titulo: string }).titulo).filter((x) => x.includes('limite de IA'));
};

test('cliente entra com usuário e senha (gerados no painel); senha errada não entra; senha nova derruba a antiga', async () => {
  const s = await start(cfg());
  try {
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Pizzaria do Zé', agentes: ['joe'] }) })).json() as { id: string; instalar: string; usuario: string; senha: string };
    assert.equal(c.usuario, 'pizzariadoze');
    assert.match(c.senha, /^[a-z2-9]{4}-[a-z2-9]{4}$/);
    assert.equal(c.instalar, `https://cvs.example.com/c/${c.id}/`);
    const entrar = (usuario: string, senha: string) => fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario, senha }), headers: { 'content-type': 'application/json' } });
    assert.equal((await entrar('pizzariadoze', 'errada-123')).status, 401);
    const ok = await (await entrar(' PizzariaDoZe ', c.senha.toUpperCase())).json() as { token: string };
    const st = await fetch(`${s.url}/c/${c.id}/api/status`, { headers: { Authorization: `Bearer ${ok.token}` } });
    assert.equal(st.status, 200, 'entrou (maiúsculas e espaços não atrapalham)');
    // a revenda vê a mesma senha de novo no painel
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { senha: string; usuario: string }[] };
    assert.equal(lista.clientes[0].senha, c.senha);
    // senha nova: a antiga não entra e o aparelho conectado sai
    const n = await (await s.api(`/api/clientes/${c.id}/nova-senha`, { method: 'POST' })).json() as { senha: string };
    assert.notEqual(n.senha, c.senha);
    assert.equal((await entrar('pizzariadoze', c.senha)).status, 401);
    assert.equal((await fetch(`${s.url}/c/${c.id}/api/status`, { headers: { Authorization: `Bearer ${ok.token}` } })).status, 401);
    assert.equal((await entrar('pizzariadoze', n.senha)).status, 200);
    // suspenso: não entra
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: false }) });
    const susp = await entrar('pizzariadoze', n.senha);
    assert.equal(susp.status, 403);
    assert.match(((await susp.json()) as { mensagem: string }).mensagem, /suspenso/);
    // muitas tentativas erradas: bloqueia por 15 min
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: true }) });
    for (let i = 0; i < 10; i++) await entrar('pizzariadoze', 'x');
    assert.equal((await entrar('pizzariadoze', n.senha)).status, 429);
    // dois clientes com o mesmo nome ganham usuários diferentes
    const c2 = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Pizzaria do Zé', agentes: ['joe'] }) })).json() as { usuario: string };
    assert.equal(c2.usuario, 'pizzariadoze2');
  } finally { await s.close(); }
});

test('cliente que chegou por anúncio: o Joe sabe qual anúncio (WhatsApp e Instagram)', () => {
  const [m] = parseWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '55119', profile: { name: 'Ana' } }], messages: [{ from: '55119', id: 'w1', timestamp: '1', type: 'text', text: { body: 'Quero saber mais' }, referral: { source_type: 'ad', headline: 'Clareamento por R$ 389', body: 'Agende sua avaliação' } }] } }] }] });
  assert.equal(m.text, '(o cliente chegou por um anúncio: "Clareamento por R$ 389" — Agende sua avaliação) Quero saber mais');
  const ig = parseInstagram({ object: 'instagram', entry: [{ id: '1', messaging: [{ sender: { id: 'U' }, recipient: { id: '1' }, timestamp: 1, message: { mid: 'x', text: 'Oi', referral: { source: 'ADS', ads_context_data: { ad_title: 'Promo de dezembro' } } } }] }] });
  assert.equal(ig.dms[0].text, '(o cliente chegou por um anúncio: "Promo de dezembro") Oi');
});

test('notificações: reunião marcada e pedido de ajuda chegam no celular (Web Push cifrado); aparelho removido some da lista', async () => {
  const pushes: { url: string; headers: Record<string, string>; len: number }[] = [];
  let step = 0;
  const dia = (() => { const d = new Date(); do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const s = await start(cfg(), (c) => {
    if (c.url.startsWith('https://push.test/')) { pushes.push({ url: c.url, headers: c.headers, len: c.body.length }); return new Response('', { status: c.url.endsWith('/sumiu') ? 410 : 201 }); }
    if (c.url === 'https://api.anthropic.test/v1/messages') {
      step++;
      if (step === 1) return msg([{ type: 'tool_use', id: 't1', name: 'agendar_reuniao', input: { nome_cliente: 'Ana', data: dia, hora: '10:00', duracao_min: 60, assunto: 'Avaliação', observacoes: '' } }, { type: 'tool_use', id: 't2', name: 'chamar_responsavel', input: { motivo: 'pediu desconto' } }], 'tool_use');
      return msg([{ type: 'text', text: 'Marcado!' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) return json({ messages: [{ id: 'x' }] });
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Clínica', openHour: '08:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5] }, settings: {}, training: {}, conversations: [], events: [], activity: [] } }) });
    const { publicKey } = await (await s.api('/api/push/chave')).json() as { publicKey: string };
    assert.ok(publicKey.length > 40);
    assert.equal((await s.api('/api/push/inscrever', { method: 'POST', body: JSON.stringify({ inscricao: { endpoint: 'http://inseguro' } }) })).status, 400);
    for (const e of ['https://push.test/celular', 'https://push.test/sumiu']) assert.equal((await s.api('/api/push/inscrever', { method: 'POST', body: JSON.stringify({ inscricao: inscricao(e) }) })).status, 200);
    const t = await s.api('/api/push/teste', { method: 'POST' });
    assert.equal(t.status, 200);
    assert.equal(((await t.json()) as { aparelhos: number }).aparelhos, 1, 'o aparelho que desinstalou (410) não conta');
    const p0 = pushes.find((p) => p.url.endsWith('/celular'))!;
    assert.match(p0.headers.authorization, /^vapid t=.+, k=/);
    assert.equal(p0.headers['content-encoding'], 'aes128gcm');
    assert.ok(p0.len > 50, 'conteúdo cifrado');
    pushes.length = 0;
    // mensagem do cliente → Joe marca e pede ajuda → 2 avisos no celular
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511988887777', profile: { name: 'Ana' } }], messages: [{ from: '5511988887777', id: 'w9', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Quero marcar' } }] } }] }] });
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'seg').update(body).digest('hex') } });
    await until(() => pushes.length >= 2);
    assert.deepEqual(pushes.map((p) => p.url), ['https://push.test/celular', 'https://push.test/celular']);
    // resumo do dia às 19h, uma vez só
    const resumo = (h: number) => { const d = new Date(); d.setHours(h, 5); return resumoDoDia(s.app.deps, d); };
    assert.equal(await resumo(10), false, 'antes das 19h não manda');
    assert.equal(await resumo(19), true);
    assert.equal(await resumo(20), false, 'só uma vez por dia');
    assert.equal(pushes.length, 3);
    const d = readState(s.db).data as { events: unknown[]; activity: { tipo?: string; nome?: string; text: string }[] };
    assert.equal(d.events.length, 1);
    const fech = d.activity.filter((x) => x.tipo === 'fechamento');
    assert.equal(fech.length, 1, 'o fechamento aparece no painel do cliente');
    assert.equal(fech[0].nome, 'Ana');
    assert.match(fech[0].text, /^Fechei com Ana/);
  } finally { await s.close(); }
});

test('páginas públicas para a Meta: privacidade, termos e exclusão de dados (da revenda e de cada cliente)', async () => {
  const s = await start(cfg());
  try {
    for (const p of ['/privacidade', '/termos', '/exclusao-de-dados']) {
      const r = await fetch(s.url + p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    }
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Pizzaria do Zé', agentes: ['joe'] }) })).json() as { id: string; usuario: string; senha: string };
    const { token } = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    // nome da empresa com HTML malicioso: aparece como texto, nunca como código
    await fetch(`${s.url}/c/${c.id}/api/sync`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Pizza <script>alert(1)</script>', email: 'ze@pizza.com' } } }) });
    const pag = await (await fetch(`${s.url}/c/${c.id}/privacidade`)).text();
    assert.match(pag, /Pizza &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(pag, /<script>/);
    assert.match(pag, /assistente virtual com inteligência artificial/);
    assert.match(pag, /ze@pizza\.com/);
    const cred = await (await fetch(`${s.url}/c/${c.id}/api/credenciais`, { headers: { Authorization: `Bearer ${token}` } })).json() as { paginas: { privacidade: string; exclusao: string } };
    assert.equal(cred.paginas.privacidade, `https://cvs.example.com/c/${c.id}/privacidade`);
    assert.equal(cred.paginas.exclusao, `https://cvs.example.com/c/${c.id}/exclusao-de-dados`);
  } finally { await s.close(); }
});

test('senha nova do cliente NÃO apaga as chaves do WhatsApp dele (nem depois de reiniciar o servidor)', async () => {
  const s = await start(cfg());
  try {
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Loja X', agentes: ['joe'] }) })).json() as { id: string; usuario: string; senha: string };
    const entrar = async (senha: string) => ((await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario: c.usuario, senha }) })).json()) as { token: string }).token;
    let tok = await entrar(c.senha);
    const api = (p: string, init: RequestInit = {}) => fetch(`${s.url}/c/${c.id}${p}`, { ...init, headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' } });
    await api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { WHATSAPP_TOKEN: 'EAAcliente', WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_APP_SECRET: 'seg' } }) });
    const n = await (await s.api(`/api/clientes/${c.id}/nova-senha`, { method: 'POST' })).json() as { senha: string };
    tok = await entrar(n.senha);
    // mexer em outra chave faz o servidor reler o cofre: as do WhatsApp têm que continuar lá
    const r = await (await api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { INSTAGRAM_USER_ID: '123' } }) })).json() as { features: { whatsapp: boolean }; chaves: { WHATSAPP_TOKEN: { definida: boolean; origem: string } } };
    assert.equal(r.features.whatsapp, true);
    assert.equal(r.chaves.WHATSAPP_TOKEN.origem, 'app');
  } finally { await s.close(); }
});

test('cliente NÃO consegue trocar para um modelo mais caro: o servidor sempre usa o Haiku na conta da revenda', async () => {
  const vistos: { model: string; fallbacks: unknown; beta: string }[] = [];
  const s = await start(cfg(), (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') {
      const b = JSON.parse(c.body);
      vistos.push({ model: b.model, fallbacks: b.fallbacks, beta: c.headers['anthropic-beta'] ?? '' });
      return msg([{ type: 'text', text: 'Oi!' }], 'end_turn');
    }
    if (c.url.endsWith('/messages')) return json({ messages: [{ id: 'x' }] });
  });
  try {
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Loja Cara', agentes: ['joe'] }) })).json() as { id: string; usuario: string; senha: string };
    const { token } = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    const api = (p: string, init: RequestInit = {}) => fetch(`${s.url}/c/${c.id}${p}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
    // pelo app (ponte da IA), pedindo Opus com fallback
    await api('/api/ai/v1/messages', { method: 'POST', headers: { 'x-cvs-agente': 'joe', 'anthropic-beta': 'server-side-fallback-2026-07-01' }, body: JSON.stringify({ model: 'claude-opus-5-5', fallbacks: 'default', max_tokens: 10, messages: [{ role: 'user', content: 'oi' }] }) });
    // pelo WhatsApp, com o modelo do app trocado para Opus
    await api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { WHATSAPP_TOKEN: 'EAA', WHATSAPP_PHONE_NUMBER_ID: '777', WHATSAPP_APP_SECRET: 'sc' } }) });
    await api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Loja Cara' }, settings: { model: 'claude-opus-5-5', modeloJoe: 'claude-opus-5-5' }, training: {}, conversations: [], events: [], activity: [] } }) });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511977776666', profile: { name: 'Bia' } }], messages: [{ from: '5511977776666', id: 'w-caro', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'oi' } }] } }] }] });
    await fetch(`${s.url}/c/${c.id}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'sc').update(body).digest('hex') } });
    await until(() => vistos.length >= 2);
    assert.deepEqual(vistos.map((v) => v.model), ['claude-haiku-5-5', 'claude-haiku-5-5']);
    assert.equal(vistos[0].fallbacks, undefined);
    assert.doesNotMatch(vistos[0].beta, /server-side-fallback/);
  } finally { await s.close(); }
});

test('áudio do cliente no WhatsApp: o servidor transcreve e o Joe responde ao que foi falado; sem a chave do Google, pede para escrever', async () => {
  for (const comGoogle of [true, false]) {
    const doJoe: string[] = [];
    const s = await start({ ...cfg(), gemini: { key: comGoogle ? 'AIzaChaveDoGoogleDeTeste123' : '', base: 'https://gemini.test', modelo: 'img', modeloAudio: 'gemini-2.5-flash' } }, (c) => {
      if (c.url === `${GRAPH}/MID-AUDIO`) return json({ url: 'https://lookaside.test/audio', mime_type: 'audio/ogg; codecs=opus' });
      if (c.url === 'https://lookaside.test/audio') return new Response(Buffer.alloc(3000, 1), { headers: { 'content-type': 'audio/ogg' } });
      if (c.url === 'https://gemini.test/v1beta/models/gemini-2.5-flash:generateContent') {
        const b = JSON.parse(c.body);
        assert.equal(b.contents[0].parts[1].inline_data.mime_type, 'audio/ogg');
        return json({ candidates: [{ content: { parts: [{ text: 'Oi, vocês abrem domingo?' }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 8 } });
      }
      if (c.url === 'https://api.anthropic.test/v1/messages') { doJoe.push(JSON.stringify(JSON.parse(c.body).messages)); return msg([{ type: 'text', text: 'Abrimos sim!' }], 'end_turn'); }
      if (digitando(c)) return json({ success: true });
      if (c.url === `${GRAPH}/1111/messages`) return json({ messages: [{ id: 'x' }] });
    });
    try {
      await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Loja' }, settings: {}, training: {}, conversations: [], events: [], activity: [] } }) });
      const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511955554444', profile: { name: 'Rui' } }], messages: [{ from: '5511955554444', id: 'w-audio', timestamp: String(Math.floor(Date.now() / 1000)), type: 'audio', audio: { id: 'MID-AUDIO', mime_type: 'audio/ogg; codecs=opus' } }] } }] }] });
      await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'seg').update(body).digest('hex') } });
      await until(() => doJoe.length === 1);
      if (comGoogle) assert.match(doJoe[0], /🎤 \(áudio\) Oi, vocês abrem domingo\?/);
      else assert.match(doJoe[0], /não consegui ouvir; peça gentilmente para escrever/);
    } finally { await s.close(); }
  }
});

test('Joe retoma UMA vez quem parou de responder (horário comercial, dentro das 24 h); não insiste nem de madrugada', async () => {
  const enviados: string[] = [];
  const pediu: string[] = [];
  let resposta = 'Oi, Ana! Ficou alguma dúvida sobre a avaliação?';
  const s = await start(cfg(), (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') { pediu.push(JSON.stringify(JSON.parse(c.body).messages.at(-1))); return msg([{ type: 'text', text: resposta }], 'end_turn'); }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { enviados.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'x' }] }); }
  });
  try {
    const hoje = new Date(); hoje.setHours(14, 0, 0, 0);
    const t = (h: number) => { const d = new Date(hoje.getTime() - h * 3600_000); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`; };
    const conv = (id: string, stage: string, hCli: number, hAg: number) => ({ id, contactName: 'Ana', phone: '5511911112222', stage, summary: '', interest: '', autopilot: true, unread: 0, updatedAt: t(hAg), needsHuman: false, channel: 'whatsapp',
      messages: [{ id: id + 'c', from: 'cliente', text: 'Quanto custa?', at: t(hCli) }, { id: id + 'a', from: 'agente', text: 'A avaliação é grátis! Quer marcar?', at: t(hAg) }] });
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Clínica' }, settings: {}, training: {}, events: [], activity: [],
      conversations: [conv('parada', 'qualificado', 6, 5.9), conv('recente', 'qualificado', 1.5, 1), conv('marcada', 'reuniao', 6, 5.9), conv('antiga', 'novo', 30, 29)] } }) });
    assert.equal(await s.app.atendimento.retomarParados(new Date(hoje.getTime() + 7 * 3600_000)), 0, '21h: não manda');
    assert.equal(await s.app.atendimento.retomarParados(hoje), 1, 'só a conversa parada há horas, ainda em negociação e dentro das 24 h');
    await until(() => enviados.length === 1);
    assert.equal(enviados[0], 'Oi, Ana! Ficou alguma dúvida sobre a avaliação?');
    assert.match(pediu[0], /aviso do sistema, não é o cliente/);
    assert.equal(await s.app.atendimento.retomarParados(hoje), 0, 'uma vez só');
    // desligado pelo dono: não retoma
    const st = (await (await s.api('/api/sync')).json()) as { version: number; data: Record<string, unknown> };
    const convs = (st.data.conversations as { id: string; retomadaEm?: string }[]).map((c) => (c.id === 'recente' ? { ...c } : c));
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: st.version, data: { ...st.data, conversations: convs, canaisJoe: { retomar: false } } }) });
    assert.equal(await s.app.atendimento.retomarParados(new Date(hoje.getTime() + 3 * 3600_000)), 0);
    // quando não faz sentido retomar, o Joe não manda nada
    resposta = 'SEM_RETOMADA';
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: st.version + 1, data: { ...st.data, conversations: convs, canaisJoe: { retomar: true } } }) });
    await s.app.atendimento.retomarParados(new Date(hoje.getTime() + 3 * 3600_000));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(enviados.length, 1);
  } finally { await s.close(); }
});

test('limite de gasto por cliente: a revenda recebe aviso no celular em 100% (uma vez) e o Joe continua atendendo', async (t) => {
  const avisos = avisosDeLimite(t);
  const pushes: string[] = [];
  const s = await start(cfg(), (c) => {
    if (c.url.startsWith('https://push.test/')) { pushes.push(c.url); return new Response('', { status: 201 }); }
    if (c.url === 'https://api.anthropic.test/v1/messages') return msg([{ type: 'text', text: 'ok' }], 'end_turn');
  });
  try {
    await s.api('/api/push/inscrever', { method: 'POST', body: JSON.stringify({ inscricao: inscricao('https://push.test/revenda') }) });
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Loja Limite', agentes: ['joe'] }) })).json() as { id: string; usuario: string; senha: string };
    assert.equal((await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ limiteReais: -1 }) })).status, 400);
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ limiteReais: 0.00001, cotacao: 5.5 }) });
    const { token } = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    const ia = () => fetch(`${s.url}/c/${c.id}/api/ai/v1/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-cvs-agente': 'joe', 'content-type': 'application/json' }, body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [{ role: 'user', content: 'oi' }] }) });
    await ia();
    s.app.tarefas(); s.app.tarefas();
    await until(() => avisos().length >= 1 && pushes.length >= 1);
    await wait(100);
    assert.deepEqual(avisos(), ['💸 Loja Limite passou do limite de IA'], 'avisa uma vez só');
    assert.equal((await ia()).status, 200, 'o Joe continua funcionando acima do limite');
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { limiteReais: number; gastoReais: number }[] };
    assert.equal(lista.clientes[0].limiteReais, 0.00001);
  } finally { await s.close(); }
});

test('limite de gasto: avisa em 80% e depois em 100% no mesmo mês, uma vez cada, e recomeça no mês seguinte', async (t) => {
  // última noite do mês em Brasília (em UTC já é janeiro) e depois das 19h (o resumo do dia também sai)
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T21:30:00-03:00') });
  const avisos = avisosDeLimite(t);
  let entrada = 0;
  const s = await start(cfg(), (c) => {
    if (c.url.startsWith('https://push.test/')) return new Response('', { status: 201 });
    if (c.url === 'https://api.anthropic.test/v1/messages') return json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: entrada, output_tokens: 0 } });
  });
  try {
    await s.api('/api/push/inscrever', { method: 'POST', body: JSON.stringify({ inscricao: inscricao('https://push.test/revenda') }) });
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Loja Limite', agentes: ['joe'] }) })).json() as { id: string; usuario: string; senha: string };
    // limite = o custo de 1 milhão de tokens de entrada
    const limiteReais = custoUS({ modelo: 'claude-haiku-5-5', entrada: 1_000_000, saida: 0, cache_lido: 0, cache_criado: 0 }) * 5.5;
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ limiteReais, cotacao: 5.5 }) });
    const { token } = await (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).json() as { token: string };
    const gastar = async (tokens: number) => {
      entrada = tokens;
      const r = await fetch(`${s.url}/c/${c.id}/api/ai/v1/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-cvs-agente': 'joe', 'content-type': 'application/json' }, body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [{ role: 'user', content: 'oi' }] }) });
      assert.equal(r.status, 200);
      await r.text();
      s.app.tarefas(); s.app.tarefas();
      await wait(50);
    };
    const marca = () => (s.db.prepare('SELECT alerta FROM clientes WHERE id = ?').get(c.id) as { alerta: string | null }).alerta;
    const de80 = '⚠️ Loja Limite usou 80% do limite de IA', de100 = '💸 Loja Limite passou do limite de IA';
    await gastar(500_000);
    assert.deepEqual(avisos(), [], '50%: ainda não avisa');
    await gastar(350_000);
    assert.deepEqual(avisos(), [de80]);
    assert.equal(marca(), '2026-12:80');
    await gastar(200_000);
    assert.deepEqual(avisos(), [de80, de100], 'quem já recebeu o de 80% recebe o de 100%');
    assert.equal(marca(), '2026-12:100');
    await gastar(200_000);
    assert.equal(avisos().length, 2, 'não repete no mesmo mês');
    t.mock.timers.setTime(new Date('2027-01-02T10:00:00-03:00').getTime());
    await gastar(850_000);
    assert.deepEqual(avisos(), [de80, de100, de80], 'mês novo, conta nova');
  } finally { await s.close(); }
});
