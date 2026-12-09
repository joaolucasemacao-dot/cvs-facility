import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDocs } from '../src/lib/merge.ts';

const conv = (msgs: string[], updatedAt: string, extra = {}) => ({ id: 'c1', contactName: 'Ana', stage: 'novo', updatedAt, messages: msgs.map((m, i) => ({ id: m, from: 'cliente', text: m, at: `2026-12-09T10:0${i}` })), ...extra });

test('cada lado mudou coisas diferentes: fica tudo', () => {
  const base = { company: { tradeName: 'A', city: 'SP' }, tasks: [{ id: 't1', title: 'x' }] };
  const local = { company: { tradeName: 'B', city: 'SP' }, tasks: [{ id: 't1', title: 'x' }, { id: 't2', title: 'novo aqui' }] };
  const remote = { company: { tradeName: 'A', city: 'Rio' }, tasks: [{ id: 't1', title: 'x' }, { id: 't3', title: 'novo lá' }] };
  const m = mergeDocs(local, remote, base) as typeof base;
  assert.deepEqual(m.company, { tradeName: 'B', city: 'Rio' });
  assert.deepEqual(m.tasks.map((t) => t.id).sort(), ['t1', 't2', 't3']);
});

test('apagar num aparelho apaga no outro (sem ressuscitar)', () => {
  const base = { tasks: [{ id: 't1', title: 'a' }, { id: 't2', title: 'b' }] };
  const local = { tasks: [{ id: 't2', title: 'b' }] }; // apagou t1 aqui
  const remote = { tasks: [{ id: 't1', title: 'a' }, { id: 't2', title: 'b' }, { id: 't3', title: 'c' }] };
  assert.deepEqual((mergeDocs(local, remote, base) as typeof base).tasks.map((t) => t.id), ['t2', 't3']);
  // apagado lá, mas editado aqui: a edição vence (nada some sem querer)
  const local2 = { tasks: [{ id: 't1', title: 'a editado' }, { id: 't2', title: 'b' }] };
  const remote2 = { tasks: [{ id: 't2', title: 'b' }] };
  assert.deepEqual((mergeDocs(local2, remote2, base) as typeof base).tasks.map((t) => t.title), ['a editado', 'b']);
});

test('conversa: mensagem do cliente (servidor) + resposta do dono (aparelho) — nenhuma some', () => {
  const base = { conversations: [conv(['m1'], '2026-12-09T10:00')] };
  const remote = { conversations: [conv(['m1', 'm2'], '2026-12-09T10:05', { stage: 'reuniao' })] };
  const local = { conversations: [{ ...conv(['m1'], '2026-12-09T10:03'), messages: [...conv(['m1'], '').messages, { id: 'h1', from: 'humano', text: 'oi', at: '2026-12-09T10:03' }] }] };
  const m = mergeDocs(local, remote, base) as { conversations: { messages: { id: string }[]; stage: string; updatedAt: string }[] };
  assert.deepEqual(m.conversations[0].messages.map((x) => x.id), ['m1', 'm2', 'h1'], 'em ordem de horário');
  assert.equal(m.conversations[0].stage, 'reuniao');
  assert.equal(m.conversations[0].updatedAt, '2026-12-09T10:05');
});

test('aparelho novo (sem base): junta os dois lados', () => {
  const m = mergeDocs({ events: [{ id: 'e2', start: '2026-12-11T09:00' }] }, { events: [{ id: 'e1', start: '2026-12-10T09:00' }] }, null) as { events: { id: string }[] };
  assert.deepEqual(m.events.map((e) => e.id), ['e1', 'e2'], 'ordenado pela data');
});

test('treinamentos por agente (objeto de listas) e listas vazias', () => {
  const base = { training: { joe: [{ id: 'a', active: true }], mac: [] } };
  const local = { training: { joe: [{ id: 'a', active: false }], mac: [] } };
  const remote = { training: { joe: [{ id: 'a', active: true }], mac: [{ id: 'b', active: true }] } };
  const m = mergeDocs(local, remote, base) as typeof remote;
  assert.equal(m.training.joe[0].active, false);
  assert.deepEqual(m.training.mac.map((x) => x.id), ['b']);
});
