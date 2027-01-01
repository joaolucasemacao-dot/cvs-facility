process.env.TZ = 'America/Sao_Paulo';
import test from 'node:test';
import assert from 'node:assert/strict';
import { instanteDaAgenda, relogioDaEmpresa } from '../src/lib/fuso.ts';
import { buildIcs } from '../server/calendar.ts';
import { toLocalISO } from '../src/lib/dates.ts';

test('a hora é a de onde a empresa fica, não a do servidor', () => {
  const agora = new Date('2027-01-05T12:30:00Z'); // 9h30 em Brasília
  const la = (uf: string) => toLocalISO(relogioDaEmpresa({ uf }, agora));
  assert.equal(la('SP'), '2027-01-05T09:30'); assert.equal(la(''), '2027-01-05T09:30');
  assert.equal(la('AM'), '2027-01-05T08:30'); assert.equal(la(' mt '), '2027-01-05T08:30'); assert.equal(la('AC'), '2027-01-05T07:30');
  assert.equal(toLocalISO(relogioDaEmpresa({ uf: 'AC' }, new Date('2027-01-05T04:00:00Z'))), '2027-01-04T23:00', 'vira o dia na hora de lá');
  assert.equal(instanteDaAgenda({ uf: 'AC' }, new Date(2027, 0, 10, 15, 0)).toISOString(), '2027-01-10T20:00:00.000Z');
});
test('agenda do Google mostra a hora certa para empresa de Manaus', () => {
  const e = [{ id: 'a', title: 'Visita', start: '2027-01-10T15:00', durationMin: 60, status: 'confirmado' }] as never;
  assert.match(buildIcs(e, [], 'x', new Date(), { uf: 'AM' }), /DTSTART:20270110T190000Z/);
  assert.match(buildIcs(e, [], 'x', new Date(), { uf: 'SP' }), /DTSTART:20270110T180000Z/);
});
