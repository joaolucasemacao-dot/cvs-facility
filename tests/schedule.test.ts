import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBooking, freeSlots } from '../src/lib/schedule.ts';

test('pedidos tortos não viram horário errado; quem fecha depois da meia-noite também tem agenda', () => {
  const H = { openHour: '09:00', closeHour: '18:00', workDays: [0, 1, 2, 3, 4, 5, 6] } as never, now = new Date(2027, 0, 1, 10);
  const r = checkBooking(H, [], '2027-02-31', '10:00', 60, now); assert.equal(r.ok, false); assert.match((r as { reason: string }).reason, /não existe no calendário/);
  for (const [d, h] of [['2027-01-04', '25:00'], ['2027-01-04', '10:60'], ['2099-01-05', '10:00'], ['lixo', '10:00'], ['2026-12-01', '10:00'], ['2027-01-04', '17:30']]) assert.equal(checkBooking(H, [], d, h, 60, now).ok, false, `${d} ${h}`);
  // duração sem sentido vira 1 hora: não cabe às 17:30
  for (const m of [0, -60, NaN]) { assert.equal(checkBooking(H, [], '2027-01-04', '17:30', m, now).ok, false); assert.equal(checkBooking(H, [], '2027-01-04', '17:00', m, now).ok, true); }
  const bar = { openHour: '18:00', closeHour: '02:00', workDays: [5, 6] } as never, l = freeSlots(bar, [], '2027-01-08', 60, now);
  assert.equal(l[0], '18:00'); assert.equal(l.at(-1), '23:30'); assert.equal(checkBooking(bar, [], '2027-01-08', '23:00', 120, now).ok, true); assert.equal(checkBooking(bar, [], '2027-01-08', '12:00', 60, now).ok, false);
});
