import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrumar } from '../src/lib/arrumar.ts';

test('dados certos voltam iguaizinhos (o mesmo objeto: nada é redesenhado nem reenviado)', () => {
  const d = { conversations: [{ id: 'a', contactName: 'Ana', phone: '1', messages: [{ id: 'm', from: 'cliente', text: 'oi', at: '2026-12-01T10:00:00Z' }], stage: 'novo', summary: '', interest: '', autopilot: true, unread: 0, updatedAt: '2026-12-01T10:00:00Z', needsHuman: false, channel: 'whatsapp' }], transactions: [], training: { joe: [] }, company: { name: 'X' }, campoNovo: 7 };
  assert.equal(arrumar(d), d);
});
test('falta, nulo ou tipo errado viram valor neutro, sem mexer no que está bom', () => {
  const r = arrumar({ conversations: [{ id: 'a' }, null, 'x', { id: 'b', messages: [null, { text: 5 }], extra: 1 }], customers: null, transactions: [{ id: 't', amount: '150.5', description: 77, date: null }], teamChat: 3, outro: 'fica' } as Record<string, unknown>) as Record<string, any>;
  assert.equal(r.conversations.length, 2); assert.deepEqual(r.conversations[0].messages, []);
  assert.equal(r.conversations[1].messages[0].text, '5'); assert.equal(r.conversations[1].messages[0].from, 'sistema'); assert.ok(r.conversations[1].messages[0].id); assert.equal(r.conversations[1].extra, 1);
  assert.deepEqual(r.customers, []); assert.equal(r.transactions[0].amount, 150.5); assert.equal(r.transactions[0].description, '77'); assert.deepEqual(r.teamChat, {}); assert.equal(r.outro, 'fica');
  assert.deepEqual(arrumar(r), r);
});
test('nada perigoso nasce do conserto: nota com número não volta a rascunho, Joe não liga sozinho, pedido não fica aprovado', () => {
  const r = arrumar({ invoices: [{ id: 'n', number: '55' }, { id: 'm' }], conversations: [{ id: 'c' }], approvals: [{ id: 'p', agent: 'inventado' }], produtos: [{ id: 'q' }] } as Record<string, unknown>) as Record<string, any>;
  assert.equal(r.invoices[0].status, 'autorizada'); assert.equal(r.invoices[1].status, 'rascunho'); assert.equal(r.invoices[1].approvedByOwner, false);
  assert.equal(r.conversations[0].autopilot, false); assert.notEqual(r.approvals[0].status, 'aprovado'); assert.equal(r.approvals[0].agent, 'joe'); assert.equal(r.produtos[0].ativo, true, 'produto sem o campo continua no site');
});
test('blocos únicos ganham os valores de fábrica que faltam', () => {
  const r = arrumar({ company: { name: null, city: 'Santos' }, hamilton: null } as Record<string, unknown>, { company: { name: '', city: '', uf: '' }, hamilton: { mode: 'manual' } }) as Record<string, any>;
  assert.deepEqual(r.company, { name: '', city: 'Santos', uf: '' }); assert.deepEqual(r.hamilton, { mode: 'manual' });
});
