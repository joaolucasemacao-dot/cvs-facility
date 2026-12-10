import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ocorridoAteHoje } from '../src/lib/caixa.ts';
import type { Transaction } from '../src/store/types.ts';

const tx = (p: Partial<Transaction>): Transaction => ({ id: 'x', createdAt: '', type: 'despesa', description: 'd', category: 'Aluguel', amount: 100, date: '2026-01-05', recurrence: 'unica', status: 'pago', source: 'manual', ...p });

test('mensal só conta os meses cujo dia já chegou', () => {
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'mensal', date: '2026-01-05' }), '2026-03-04'), 200); // jan e fev; março ainda não
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'mensal', date: '2026-01-05' }), '2026-03-05'), 300);
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'mensal', date: '2026-01-31' }), '2026-02-28'), 200); // dia 31 em fevereiro vira 28
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'mensal', date: '2026-12-10' }), '2027-01-09'), 100); // virada de ano
});

test('semanal, anual, futuro e pendente', () => {
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'semanal', date: '2026-03-02' }), '2026-03-15'), 200);
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'anual', date: '2025-06-10' }), '2026-06-09'), 100);
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'anual', date: '2025-06-10' }), '2026-06-10'), 200);
  assert.equal(ocorridoAteHoje(tx({ recurrence: 'mensal', date: '2026-05-01' }), '2026-04-30'), 0);
  assert.equal(ocorridoAteHoje(tx({ status: 'pendente' }), '2026-02-01'), 0);
  assert.equal(ocorridoAteHoje(tx({ date: '2026-02-02' }), '2026-02-01'), 0);
});
