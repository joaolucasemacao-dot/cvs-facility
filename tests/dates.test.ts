import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTimePt, parseDatePt, parseWhenPt, toYMD, fromYMD, addDays } from '../src/lib/dates.ts';

// quarta-feira, 9 de dezembro de 2026, 10h
const NOW = new Date(2026, 11, 9, 10, 0);

test('horários', () => {
  assert.equal(parseTimePt('às 15h'), '15:00');
  assert.equal(parseTimePt('15h30'), '15:30');
  assert.equal(parseTimePt('14:45'), '14:45');
  assert.equal(parseTimePt('3 da tarde'), '15:00');
  assert.equal(parseTimePt('às 3'), '15:00');
  assert.equal(parseTimePt('10 da manhã'), '10:00');
  assert.equal(parseTimePt('meio-dia'), '12:00');
  assert.equal(parseTimePt('14 horas'), '14:00');
  assert.equal(parseTimePt('quero marcar'), null);
});

test('datas relativas', () => {
  assert.equal(parseDatePt('hoje', NOW), '2026-12-09');
  assert.equal(parseDatePt('amanhã', NOW), '2026-12-10');
  assert.equal(parseDatePt('depois de amanhã', NOW), '2026-12-11');
  assert.equal(parseDatePt('sexta', NOW), '2026-12-11');
  assert.equal(parseDatePt('segunda-feira', NOW), '2026-12-14');
  assert.equal(parseDatePt('quarta', NOW), '2026-12-16');
});

test('datas absolutas', () => {
  assert.equal(parseDatePt('15/12', NOW), '2026-12-15');
  assert.equal(parseDatePt('05/01', NOW), '2027-01-05');
  assert.equal(parseDatePt('dia 20', NOW), '2026-12-20');
  assert.equal(parseDatePt('dia 3', NOW), '2027-01-03');
  assert.equal(parseDatePt('20 de janeiro', NOW), '2027-01-20');
  assert.equal(parseDatePt('31/02', NOW), null);
});

test('data + hora juntos', () => {
  assert.deepEqual(parseWhenPt('pode ser amanhã às 15h?', NOW), { date: '2026-12-10', time: '15:00' });
  assert.deepEqual(parseWhenPt('sexta 9h', NOW), { date: '2026-12-11', time: '09:00' });
});

test('ida e volta de datas', () => {
  assert.equal(toYMD(fromYMD('2026-02-28')), '2026-02-28');
  assert.equal(toYMD(addDays(fromYMD('2026-02-28'), 1)), '2026-03-01');
});
