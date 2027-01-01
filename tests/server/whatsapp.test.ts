import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { digitando, json, start, until } from './helpers.ts';
import { parseWebhook, verifySignature } from '../../server/whatsapp.ts';
import { readState } from '../../server/state.ts';
import { normPhone, samePhone } from '../../server/docops.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.JOE_DEBOUNCE_MS = '0';
process.env.JOE_RETRY_MS = '5';

const SECRET = 'app-secret-meta';
const GRAPH = 'https://graph.test/v23.0';
const cfg = {
  whatsapp: { token: 'wa-token', phoneId: '1111', verifyToken: 'verifica-123', appSecret: SECRET },
  graphBase: GRAPH,
  anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' },
};

function nextWeekday(): string {
  const d = new Date();
  do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const webhook = (id: string, from: string, text: string) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { phone_number_id: '1111' },
    contacts: [{ wa_id: from, profile: { name: 'Ana Souza' } }],
    messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
  } }] }],
});

const sign = (body: string) => 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');

const message = (content: unknown[], stop: string) => json({
  id: 'msg_' + Math.random().toString(36).slice(2), type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
});

const baseDoc = {
  company: { tradeName: 'Clínica Vitta', address: 'Rua Augusta, 1500', openHour: '08:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5] },
  settings: { model: 'claude-opus-5-5' },
  training: { joe: [{ id: 't', title: 'Tom', transcript: 'Seja simpático e objetivo.', active: true, createdAt: '', durationSec: 0 }] },
  events: [], conversations: [], activity: [],
};

test('lê o formato de webhook da Meta e confere a assinatura', () => {
  const body = webhook('wamid.A', '5511987654321', 'Oi');
  const [m] = parseWebhook(body);
  assert.deepEqual([m.wamid, m.from, m.name, m.text], ['wamid.A', '5511987654321', 'Ana Souza', 'Oi']);
  const raw = Buffer.from(JSON.stringify(body));
  assert.equal(verifySignature(raw, sign(raw.toString()), SECRET), true);
  assert.equal(verifySignature(raw, 'sha256=00', SECRET), false);
  assert.equal(samePhone('5511987654321', '(11) 98765-4321'), true);
  assert.equal(samePhone('551187654321', '5511987654321'), true, 'celular antigo sem o 9');
  assert.equal(samePhone('5521987654321', '5511987654321'), false, 'DDD diferente');
});

test('uma mensagem torta no pacote não derruba as boas que vieram junto', () => {
  const boa = { id: 'w1', from: '5513999990000', type: 'text', text: { body: 'Oi' }, timestamp: '1767000000' };
  const pacote = (messages: unknown, contacts: unknown = []) => ({ entry: [null, { changes: [null, { value: null }, { value: { messages, contacts } }] }] });
  assert.equal(parseWebhook(pacote([null, 7, { type: 'text' }, { from: '55', type: 'contacts', contacts: 'x' }, boa], [null, 3])).filter((m) => m.text === 'Oi').length, 1);
  for (const x of [null, undefined, 1, 'x', {}, { entry: 5 }, { entry: [{ changes: 'x' }] }, pacote(1), pacote({}), pacote([boa], 'x')]) assert.doesNotThrow(() => parseWebhook(x));
});

test('verificação do webhook pela Meta', async () => {
  const s = await start(cfg);
  try {
    const ok = await fetch(`${s.url}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verifica-123&hub.challenge=987`);
    assert.equal(await ok.text(), '987');
    assert.equal((await fetch(`${s.url}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1`)).status, 403);
  } finally { await s.close(); }
});

test('cliente manda mensagem → Joe consulta a Lex, marca e responde com o app fechado', async () => {
  const day = nextWeekday();
  let step = 0;
  const sent: string[] = [];
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      step++;
      if (step === 1) {
        assert.match(body.system[1].text, /Seja simpático e objetivo/);
        assert.equal(body.messages.at(-1).content, 'Oi! Quero marcar uma avaliação ' + day + ' às 10h');
        assert.ok(body.tools.every((t: { strict: boolean }) => t.strict));
        return message([{ type: 'tool_use', id: 'tu1', name: 'verificar_disponibilidade', input: { data: day, duracao_min: 60 } }], 'tool_use');
      }
      if (step === 2) {
        const res = JSON.parse(body.messages.at(-1).content[0].content);
        assert.ok(res.dias[0].horarios_livres.includes('10:00'));
        return message([{ type: 'tool_use', id: 'tu2', name: 'agendar_reuniao', input: { nome_cliente: 'Ana Souza', data: day, hora: '10:00', duracao_min: 60, assunto: 'Avaliação — Ana Souza', observacoes: '' } }], 'tool_use');
      }
      const res = JSON.parse(body.messages.at(-1).content[0].content);
      assert.equal(res.agendado, true);
      return message([{ type: 'text', text: 'Prontinho, Ana! Sua avaliação está marcada.' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) {
      assert.equal(c.headers.authorization, 'Bearer wa-token');
      const b = JSON.parse(c.body);
      sent.push(`${b.to}: ${b.text.body}`);
      return json({ messages: [{ id: 'wamid.OUT' }] });
    }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: baseDoc }) });
    const raw = JSON.stringify(webhook('wamid.1', '5511987654321', 'Oi! Quero marcar uma avaliação ' + day + ' às 10h'));
    assert.equal((await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': 'sha256=bad' } })).status, 401);
    const r = await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw), 'content-type': 'application/json' } });
    assert.equal(r.status, 200);
    // a Meta reenviou a mesma mensagem: não pode duplicar
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });

    await until(() => sent.length === 1);
    assert.equal(sent[0], '5511987654321: Prontinho, Ana! Sua avaliação está marcada.');
    const d = readState(s.db).data as unknown as { events: { start: string; source: string; conversationId: string }[]; conversations: { id: string; stage: string; messages: { from: string; text: string }[] }[]; activity: { text: string }[] };
    assert.equal(d.conversations.length, 1);
    const conv = d.conversations[0];
    assert.equal(conv.stage, 'reuniao');
    assert.deepEqual(conv.messages.map((m) => m.from), ['cliente', 'agente']);
    assert.equal(d.events.length, 1);
    assert.deepEqual([d.events[0].start, d.events[0].source, d.events[0].conversationId], [`${day}T10:00`, 'joe', conv.id]);
    assert.ok(d.activity.some((a) => a.text.startsWith('Lex colocou na agenda')));
    assert.equal(step, 3);
  } finally { await s.close(); }
});

test('conversa assumida pelo dono: Joe não responde; falha de envio fica registrada', async () => {
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test')) return message([{ type: 'text', text: 'Olá!' }], 'end_turn');
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) return json({ error: { code: 131047, message: 'Re-engagement message' } }, 400);
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...baseDoc, conversations: [
      { id: 'cv_dono', contactName: 'Bruno', phone: '5511911112222', messages: [], stage: 'novo', summary: '', interest: '', autopilot: false, unread: 0, updatedAt: '2026-01-01', needsHuman: true, channel: 'whatsapp' },
    ] } }) });
    const raw1 = JSON.stringify(webhook('wamid.2', '5511911112222', 'Oi, ainda está aí?'));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw1, headers: { 'x-hub-signature-256': sign(raw1) } });
    const raw2 = JSON.stringify(webhook('wamid.3', '5511933334444', 'Bom dia'));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw2, headers: { 'x-hub-signature-256': sign(raw2) } });
    await until(() => {
      const d = readState(s.db).data as { conversations: { phone: string; messages: { from: string; text: string }[] }[] };
      return d.conversations.find((c) => c.phone === '5511933334444')?.messages.some((m) => m.from === 'sistema') ?? false;
    });
    const d = readState(s.db).data as { conversations: { id: string; phone: string; messages: { from: string; text: string }[] }[] };
    const dono = d.conversations.find((c) => c.id === 'cv_dono')!;
    assert.deepEqual(dono.messages.map((m) => m.from), ['cliente'], 'Joe ficou quieto na conversa do dono');
    const nova = d.conversations.find((c) => c.phone === '5511933334444')!;
    assert.match(nova.messages.at(-1)!.text, /24 horas/);
    assert.equal(s.calls.filter((c) => c.url.startsWith('https://api.anthropic.test')).length, 1);
  } finally { await s.close(); }
});

test('Joe no Haiku: modelo escolhido vai na chamada, sem o "fallback" que o Haiku não aceita', async () => {
  const corpos: Record<string, unknown>[] = [];
  const sent: string[] = [];
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      corpos.push(JSON.parse(c.body));
      return message([{ type: 'text', text: 'Oi! Atendemos das 8h às 18h.' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { sent.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.H' }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...baseDoc, settings: { model: 'claude-opus-5-5', modeloJoe: 'claude-haiku-5-5' } } }) });
    const raw = JSON.stringify(webhook('wamid.H1', '5511911112222', 'Qual o horário de vocês?'));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw), 'content-type': 'application/json' } });
    await until(() => sent.length === 1);
    assert.equal(corpos[0].model, 'claude-haiku-5-5');
    assert.equal(corpos[0].fallbacks, undefined);
    assert.ok(!String(s.calls.find((c) => c.url.includes('anthropic'))!.headers['anthropic-beta'] ?? '').includes('server-side-fallback'));
  } finally { await s.close(); }
});

test('desconto: Joe chama um responsável e CONTINUA no piloto automático (e responde a próxima mensagem)', async () => {
  let n = 0;
  const sent: string[] = [];
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      n++;
      if (n === 1) {
        assert.ok(body.tools.some((t: { name: string }) => t.name === 'chamar_responsavel'));
        assert.match(body.system[0].text, /nunca deixa uma pergunta sem resposta/);
        return message([{ type: 'tool_use', id: 'tu1', name: 'chamar_responsavel', input: { motivo: 'Cliente pediu desconto no clareamento' } }], 'tool_use');
      }
      if (n === 2) {
        const res = JSON.parse(body.messages.at(-1).content[0].content);
        assert.match(res.aviso, /continua ligado/);
        return message([{ type: 'text', text: 'Entendi! Vou ver aqui com um responsável e já te retorno.' }], 'end_turn');
      }
      return message([{ type: 'text', text: 'Temos quinta às 10h ou sexta às 15h.' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { sent.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.X' + sent.length }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: baseDoc }) });
    const enviar = async (id: string, txt: string) => { const raw = JSON.stringify(webhook(id, '5511933334444', txt)); await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw), 'content-type': 'application/json' } }); };
    await enviar('wamid.D1', 'Faz um desconto no clareamento?');
    await until(() => sent.length === 1);
    assert.equal(sent[0], 'Entendi! Vou ver aqui com um responsável e já te retorno.');
    let d = readState(s.db).data as unknown as { conversations: { autopilot: boolean; needsHuman: boolean }[] };
    assert.deepEqual([d.conversations[0].autopilot, d.conversations[0].needsHuman], [true, true], 'avisou a equipe sem desligar o piloto');
    await enviar('wamid.D2', 'E tem horário essa semana?');
    await until(() => sent.length === 2);
    assert.equal(sent[1], 'Temos quinta às 10h ou sexta às 15h.');
  } finally { await s.close(); }
});

test('se a inteligência falhar, o Joe tenta de novo e nunca deixa o cliente sem resposta', async () => {
  let n = 0;
  const sent: string[] = [];
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) { n++; return json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529); }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { sent.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'wamid.F' }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: baseDoc }) });
    const raw = JSON.stringify(webhook('wamid.F1', '5511955556666', 'Oi, quanto custa?'));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw), 'content-type': 'application/json' } });
    await until(() => sent.length === 1, 20000);
    assert.match(sent[0], /Recebi sua mensagem/);
    assert.ok(n >= 3, `tentou de novo (${n} chamadas)`);
    const d = readState(s.db).data as unknown as { conversations: { autopilot: boolean }[] };
    assert.equal(d.conversations[0].autopilot, true);
  } finally { await s.close(); }
});

test('cliente de outro país: o número guarda o "+" e a resposta volta para o mesmo lugar', () => {
  const corpo = (de: string) => ({ entry: [{ changes: [{ value: { contacts: [{ wa_id: de, profile: { name: 'Ann' } }], messages: [{ from: de, id: 'w1', timestamp: '1798800000', type: 'text', text: { body: 'hi' } }] } }] }] });
  for (const [de, guarda] of [['13055550123', '+13055550123'], ['4712345678', '+4712345678'], ['5513999998888', '5513999998888'], ['551399998888', '551399998888']]) {
    const [m] = parseWebhook(corpo(de) as never); assert.equal(m.from, guarda); assert.equal(m.name, 'Ann'); assert.equal(normPhone(m.from), de, 'a resposta vai para o número certo');
  }
});
