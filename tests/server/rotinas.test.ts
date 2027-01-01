import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { digitando, json, start, until } from './helpers.ts';
import { readState } from '../../server/state.ts';
import type { AvisoJoe, CalendarEvent, Charge, Conversation, EsperaAgenda } from '../../src/store/types.ts';

process.env.TZ = 'America/Sao_Paulo'; process.env.NODE_ENV = 'test';
const GRAPH = 'https://graph.test/v23.0', H = 3600_000;
const p2 = (n: number) => String(n).padStart(2, '0'), ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, iso = (d: Date) => `${ymd(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}:00`;
// uma quarta-feira às 11h, sempre no passado próximo: não depende do dia em que o teste roda
const quarta = () => { const d = new Date(); d.setHours(11, 0, 0, 0); while (d.getDay() !== 3) d.setDate(d.getDate() - 1); return d; };
const mais = (d: Date, dias: number, h = 11) => { const x = new Date(d); x.setDate(x.getDate() + dias); x.setHours(h, 0, 0, 0); return x; };
const conv = (id: string, phone: string, at: Date, p: Partial<Conversation> = {}) => ({ id, contactName: 'Ana Lima', phone, stage: 'qualificado', summary: '', interest: 'clareamento', autopilot: true, unread: 0, updatedAt: iso(at), needsHuman: false, channel: 'whatsapp', messages: [{ id: id + '1', from: 'cliente', text: 'Oi', at: iso(at) }, { id: id + '2', from: 'agente', text: 'Olá!', at: iso(new Date(at.getTime() + 60_000)) }], ...p }) as unknown as Conversation;
const evento = (id: string, d: Date, p: Partial<CalendarEvent> = {}) => ({ id, title: 'Avaliação', start: iso(d), durationMin: 60, status: 'confirmado', createdAt: iso(mais(d, -10)), contactName: 'Ana Lima', phone: '11988887777', ...p }) as CalendarEvent;
const cobr = (id: string, due: string, p: Partial<Charge> = {}) => ({ id, customer: 'Ana Lima', phone: '11988887777', description: 'limpeza', amount: 180, due, status: 'aberta', ...p }) as Charge;
const base = { company: { tradeName: 'Clínica', workDays: [1, 2, 3, 4, 5], openHour: '09:00', closeHour: '18:00' }, settings: {}, training: {}, events: [], activity: [], conversations: [] };

async function subir(data: Record<string, unknown>, o: { wa?: boolean; ia?: boolean; aprovados?: boolean; falha?: boolean } = {}) {
  const saiu: { to: string; type: string; text?: { body: string }; template?: { name: string; components: { parameters: { text: string }[] }[] } }[] = [];
  const s = await start({ graphBase: GRAPH, anthropic: { key: o.ia ? 'k' : '', base: 'https://api.anthropic.test' }, whatsapp: o.wa === false ? { token: '', phoneId: '', verifyToken: '', appSecret: '' } : { token: 'wa', phoneId: '1111', verifyToken: 'v', appSecret: 'seg' } } as never, (c) => {
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { if (o.falha) return json({ error: { code: 131026, message: 'undeliverable' } }, 400); saiu.push(JSON.parse(c.body)); return json({ messages: [{ id: 'w' + saiu.length }] }); }
  });
  if (o.aprovados) for (const id of ['joe_lembrete_horario', 'joe_vaga_abriu', 'joe_vencimento', 'joe_pagamento_aberto', 'joe_retorno']) s.db.prepare("INSERT INTO wa_modelos (id, conta, status, visto) VALUES (?, 'W1', 'APPROVED', ?)").run(id, Date.now());
  if (o.aprovados) s.db.prepare("INSERT INTO wa_conexao (chave, valor) VALUES ('waba', 'W1')").run();
  await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...base, ...data } }) });
  const doc = () => readState(s.db).data as unknown as { avisosJoe?: AvisoJoe[]; events: CalendarEvent[]; charges: Charge[]; conversations: Conversation[]; esperaAgenda: EsperaAgenda[] };
  return { ...s, saiu, doc };
}

test('rotina: lembrete dentro das 24 h sai como texto, uma vez só; “sim” confirma mesmo sem a inteligência', async () => {
  const q = quarta(), agora = new Date(); void agora;
  const s = await subir({ events: [evento('e1', mais(q, 1, 10), { conversationId: 'c1' })], conversations: [conv('c1', '5511988887777', mais(q, 0, 9))] });
  try {
    assert.deepEqual(await s.app.rotinas.tique(mais(q, 0, 22)), { enviados: 0, toques: 0 }, 'de noite, não');
    assert.deepEqual(await s.app.rotinas.tique(q), { enviados: 1, toques: 0 });
    assert.equal(s.saiu[0].type, 'text'); assert.match(s.saiu[0].text!.body, /lembrar do seu horário.*às 10h/);
    assert.deepEqual(await s.app.rotinas.tique(new Date(q.getTime() + 60_000)), { enviados: 0, toques: 0 });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511988887777', profile: { name: 'Ana' } }], messages: [{ from: '5511988887777', id: 'in1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Sim!' } }] } }] }] });
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'seg').update(body).digest('hex') } });
    await until(() => s.saiu.length === 2);
    assert.equal(s.doc().events[0].presenca, 'confirmada'); assert.match(s.saiu[1].text!.body, /^Confirmado!/);
  } finally { await s.close(); }
});
test('rotina: fora das 24 h, sem modelo aprovado, fica pronto para um toque; com modelo, sai pelo modelo', async () => {
  const q = quarta(), dados = { events: [evento('e1', mais(q, 1, 10))] };
  const a = await subir(dados);
  try {
    assert.deepEqual(await a.app.rotinas.tique(q), { enviados: 0, toques: 1 }); assert.equal(a.saiu.length, 0);
    assert.equal(a.doc().avisosJoe![0].estado, 'toque'); assert.equal(a.doc().conversations.length, 0, 'não inventa conversa');
    assert.deepEqual(await a.app.rotinas.tique(q), { enviados: 0, toques: 0 });
  } finally { await a.close(); }
  const b = await subir(dados, { aprovados: true });
  try {
    assert.equal((await b.app.rotinas.tique(q)).enviados + (await b.app.rotinas.tique(q)).enviados, 1);
    assert.equal(b.saiu[0].template!.name, 'joe_lembrete_horario'); assert.equal(b.saiu[0].to, '5511988887777'); assert.equal(b.saiu[0].template!.components[0].parameters.length, 3);
    assert.equal(b.doc().conversations.length, 1); assert.equal(b.doc().conversations[0].pergunta!.tipo, 'presenca');
  } finally { await b.close(); }
});
test('rotina: cobrança só ligada, uma por pessoa por dia, nunca para quem pagou ou pediu para parar; 15 dias passa para o dono', async () => {
  const q = quarta(), hoje = ymd(q), atraso = ymd(mais(q, -3)), velho = ymd(mais(q, -20));
  const charges = [cobr('k1', hoje), cobr('k2', atraso), cobr('k3', atraso, { phone: '21977776666', status: 'paga' }), cobr('k4', atraso, { phone: '21911112222' }), cobr('k5', velho, { phone: '31933334444' })];
  const conversations = [conv('c4', '5521911112222', mais(q, 0, 9), { parouEm: iso(q) } as never)];
  const off = await subir({ charges });
  try { assert.deepEqual(await off.app.rotinas.tique(q), { enviados: 0, toques: 0 }); } finally { await off.close(); }
  const s = await subir({ charges, conversations, rotinaJoe: { cobrar: true, pix: 'pix@exemplo.com' } }, { aprovados: true });
  try {
    assert.deepEqual(await s.app.rotinas.tique(mais(q, 4)), { enviados: 0, toques: 0 }, 'domingo, não');
    assert.equal((await s.app.rotinas.tique(q)).enviados, 2);
    assert.deepEqual(s.saiu.map((x) => x.to).sort(), ['5511988887777', '5531933334444']);
    const d = s.doc(); assert.equal(d.charges.find((c) => c.id === 'k5')!.pausada, true); assert.equal(d.charges.find((c) => c.id === 'k2')!.status, 'atrasada');
    assert.equal(d.avisosJoe!.find((a) => a.ref === 'k4')!.estado, 'falhou');
    await s.app.rotinas.tique(new Date(q.getTime() + H)); const n = s.saiu.length; await s.app.rotinas.tique(new Date(q.getTime() + 2 * H));
    assert.equal(s.saiu.length, n); assert.ok(n <= 3);
  } finally { await s.close(); }
});
test('rotina: retorno pedido, terceira tentativa e lista de espera', async () => {
  const q = quarta();
  const conversations = [conv('r1', '5511911111111', mais(q, -5), { retorno: { data: ymd(q), motivo: 'orçamento' } }), conv('s1', '5511922222222', mais(q, -4)), conv('s2', '5511933333333', mais(q, -4), { needsHuman: true })];
  const esperaAgenda = [{ id: 'w1', convId: '', nome: 'Rui', phone: '11944444444', data: '', periodo: 'qualquer', assunto: '', duracaoMin: 60, criadoEm: iso(q) }, { id: 'w2', convId: '', nome: 'Bia', phone: '11955555555', data: '', periodo: 'qualquer', assunto: '', duracaoMin: 60, criadoEm: iso(mais(q, 0, 12)) }];
  const s = await subir({ conversations, esperaAgenda, rotinaJoe: { vezes: 3 } }, { aprovados: true });
  try {
    assert.equal((await s.app.rotinas.tique(q)).enviados, 3);
    assert.deepEqual(s.saiu.map((x) => x.to).sort(), ['5511911111111', '5511922222222', '5511944444444'], 'uma vaga, uma pessoa por vez');
    assert.match(s.saiu.find((x) => x.to === '5511911111111')!.template!.components[0].parameters[2].text, /orçamento/);
    assert.equal(s.doc().conversations.find((c) => c.id === 'r1')!.retorno, undefined);
    assert.equal((await s.app.rotinas.tique(q)).enviados, 0);
  } finally { await s.close(); }
});
test('rotina: se a Meta recusa, vira mensagem pronta e não tenta de novo sozinho', async () => {
  const q = quarta(), s = await subir({ events: [evento('e1', mais(q, 1, 10))] }, { aprovados: true, falha: true });
  try { assert.deepEqual(await s.app.rotinas.tique(q), { enviados: 0, toques: 1 }); assert.ok(s.doc().avisosJoe![0].motivo); assert.deepEqual(await s.app.rotinas.tique(q), { enviados: 0, toques: 0 }); } finally { await s.close(); }
});
test('follow-up: a segunda tentativa só perto de fechar as 24 h, e só se o dono quiser', async () => {
  for (const [vezes, esperado] of [[1, 0], [2, 1]] as const) {
    const t = new Date(); t.setHours(10, 0, 0, 0); const ini = new Date(t.getTime() - 19 * H), enviados: string[] = [];
    const s = await start({ graphBase: GRAPH, anthropic: { key: 'k', base: 'https://api.anthropic.test' }, whatsapp: { token: 'wa', phoneId: '1111', verifyToken: 'v', appSecret: 'seg' } }, (c) => {
      if (c.url.startsWith('https://api.anthropic.test')) { assert.match(c.body, /ÚLTIMA mensagem/); return json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'Oi, Ana! Também temos uma opção mais simples. Quer que eu explique?' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }); }
      if (digitando(c)) return json({ success: true });
      if (c.url.endsWith('/messages')) { enviados.push(c.body); return json({ messages: [{ id: 'x' }] }); }
    });
    try {
      const jaFoi = new Date(ini.getTime() + 4 * H);
      await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...base, rotinaJoe: { vezes }, conversations: [conv('c1', '5511988887777', ini, { retomadaEm: iso(jaFoi), retomadas: 1 } as never)] } }) });
      assert.equal(await s.app.atendimento.retomarParados(new Date(ini.getTime() + 15 * H)), 0, 'cedo demais');
      assert.equal(await s.app.atendimento.retomarParados(t), esperado);
      if (esperado) { await until(() => enviados.length === 1); assert.equal(await s.app.atendimento.retomarParados(new Date(t.getTime() + H)), 0); }
    } finally { await s.close(); }
  }
});
test('Joe com a inteligência: remarca de verdade, avisa o dono e sabe da cobrança na conversa', async () => {
  const amanha = new Date(); amanha.setDate(amanha.getDate() + 3); while ([0, 6].includes(amanha.getDay())) amanha.setDate(amanha.getDate() + 1); amanha.setHours(10, 0, 0, 0);
  const corpos: string[] = [], saiu: string[] = []; let n = 0;
  const ia = (content: unknown[], stop: string) => json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
  const s = await start({ graphBase: GRAPH, anthropic: { key: 'k', base: 'https://api.anthropic.test' }, whatsapp: { token: 'wa', phoneId: '1111', verifyToken: 'v', appSecret: 'seg' } }, (c) => {
    if (c.url.startsWith('https://api.anthropic.test')) { corpos.push(c.body); return n++ === 0 ? ia([{ type: 'tool_use', id: 't1', name: 'remarcar_horario', input: { qual: '', data: ymd(amanha), hora: '15:00' } }], 'tool_use') : ia([{ type: 'text', text: 'Pronto, remarquei para as 15h.' }], 'end_turn'); }
    if (digitando(c)) return json({ success: true });
    if (c.url.endsWith('/messages')) { saiu.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'x' }] }); }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { ...base, rotinaJoe: { cobrar: true, pix: 'pix@exemplo.com' }, charges: [cobr('k1', ymd(new Date()))], events: [evento('e1', amanha, { conversationId: 'c1' })], conversations: [conv('c1', '5511988887777', new Date(Date.now() - H))] } }) });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511988887777', profile: { name: 'Ana' } }], messages: [{ from: '5511988887777', id: 'z1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Dá para mudar para as 15h?' } }] } }] }] });
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'seg').update(body).digest('hex') } });
    await until(() => saiu.length === 1, 9000);
    const d = readState(s.db).data as unknown as { events: CalendarEvent[]; activity: { text: string }[] };
    assert.equal(d.events.length, 1); assert.equal(d.events[0].start.slice(0, 16), `${ymd(amanha)}T15:00`);
    assert.match(corpos[0], /Horários já marcados/); assert.match(corpos[0], /Pagamento em aberto/); assert.match(corpos[1], /novo_horario/); assert.ok(JSON.stringify(d.activity).includes('remarcou'));
    const nomes = (JSON.parse(corpos[0]).tools as { name: string }[]).map((t) => t.name); assert.equal(new Set(nomes).size, nomes.length); assert.ok(nomes.length <= 20);
  } finally { await s.close(); }
});

test('mandar agora: dentro das 24 h vai o texto do dono, uma vez por dia; fora, só modelo aprovado ou um toque', async () => {
  const q = quarta(), msg = [{ id: 'm', from: 'cliente', text: 'oi', at: new Date(q.getTime() - 2 * H).toISOString() }] as never;
  const dados = { conversations: [conv('c1', '5511988887777', mais(q, 0, 9), { messages: msg })] };
  const a = await subir(dados, { aprovados: true });
  try {
    const r = await a.app.rotinas.mandarAgora({ tipo: 'retorno', nome: 'Ana Lima', phone: '5511988887777', convId: 'c1', texto: 'Oi, Ana! Ficou alguma dúvida?', assunto: 'clareamento' }, q);
    assert.equal(r.estado, 'enviado'); assert.equal(a.saiu[0].text!.body, 'Oi, Ana! Ficou alguma dúvida?');
    assert.equal((await a.app.rotinas.mandarAgora({ tipo: 'retorno', nome: 'Ana', phone: '5511988887777', convId: 'c1', texto: 'De novo aqui' }, q)).estado, 'repetido'); assert.equal(a.saiu.length, 1);
    const n = await a.app.rotinas.mandarAgora({ tipo: 'cobranca', nome: 'Bruno Sá', phone: '11 97777-6666', ref: 'k1', texto: 'Oi, Bruno! Texto livre', valor: 50, vence: ymd(mais(q, -3)), assunto: 'corte' }, q);
    assert.equal(n.estado, 'enviado'); assert.equal(a.saiu[1].template!.name, 'joe_pagamento_aberto'); assert.ok(!n.texto.includes('Texto livre'), 'mostra o que saiu de verdade');
  } finally { await a.close(); }
  const b = await subir({});
  try {
    const r = await b.app.rotinas.mandarAgora({ tipo: 'avaliacao', nome: 'Caio', phone: '11977776666', texto: 'Oi, Caio! Conte como foi.', link: 'https://g.page/r/x/review' }, q);
    assert.equal(r.estado, 'toque'); assert.ok(r.motivo); assert.equal(b.saiu.length, 0);
    await assert.rejects(b.app.rotinas.mandarAgora({ tipo: 'retorno', nome: 'X', phone: '123', texto: 'Oi, tudo bem?' }, q), /DDD/);
    await assert.rejects(b.app.rotinas.mandarAgora({ tipo: 'outro', phone: '11977776666', texto: 'Oi, tudo bem?' }, q), /mensagem/);
  } finally { await b.close(); }
});
