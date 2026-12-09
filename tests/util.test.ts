import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nowISO, parseMoneyInput, round2 } from '../src/lib/util.ts';

test('nowISO grava hora local com fuso e continua sendo uma data válida', () => {
  const d = new Date(2026, 11, 9, 23, 45, 12, 7); // 23:45 local — em UTC já seria outro dia no Brasil
  const s = nowISO(d);
  assert.equal(s.slice(0, 10), '2026-12-09');
  assert.equal(s.slice(11, 16), '23:45');
  assert.equal(new Date(s).getTime(), d.getTime());
});

test('dinheiro', () => {
  assert.equal(parseMoneyInput('1.234,56'), 1234.56);
  assert.equal(parseMoneyInput('R$ 250'), 250);
  assert.equal(parseMoneyInput('149,9'), 149.9);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1.005), 1.01);
});
