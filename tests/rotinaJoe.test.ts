import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROTINA_PADRAO, contextoRotina, disseSim, etapaDaCobranca, lerRotina, MODELOS, precisaLembrar, preencher, camposDaCobranca, rodarRotina, vagaPara, type Mundo } from '../src/lib/rotinaJoe.ts';
import { ehCelular } from '../src/lib/telefone.ts';
import { mensagemPadraoMapa, mensagemPara, ordenar } from '../src/lib/mapa.ts';
import { freeSlots } from '../src/lib/schedule.ts';
import type { CalendarEvent, Charge, Company, Conversation } from '../src/store/types.ts';

const agora = new Date(2027, 2, 10, 10, 0, 0); // quarta-feira
const company = { tradeName: 'Clínica Sorriso', workDays: [1, 2, 3, 4, 5], openHour: '09:00', closeHour: '18:00' } as unknown as Company;
const ev = (id: string, start: string, p: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title: 'Avaliação', start, durationMin: 60, status: 'confirmado', createdAt: '2027-03-01T10:00:00', conversationId: 'c1', phone: '5511988887777', contactName: 'Ana Lima', ...p }) as CalendarEvent;
const ch = (p: Partial<Charge> = {}): Charge => ({ id: 'k1', customer: 'Ana Lima', phone: '11988887777', description: 'limpeza', amount: 180, due: '2027-03-10', status: 'aberta', ...p }) as Charge;
const conv = { id: 'c1', contactName: 'Ana Lima', phone: '5511988887777' } as Conversation;
const mundo = (p: Partial<Mundo> = {}): Mundo => ({ company, events: [], charges: [], espera: [], conv, rotina: { ...ROTINA_PADRAO, cobrar: true, pix: 'pix@exemplo.com' }, agora, ...p });
const roda = (n: string, i: Record<string, unknown>, m: Mundo) => rodarRotina(n, i, m, () => 'novo');

test('régua de cobrança: véspera, no dia, 3, 7 e 15 dias, cada uma uma vez só', () => {
  const r = lerRotina({ cobrar: true }), c = ch();
  assert.equal(etapaDaCobranca(c, '2027-03-08', r), null);
  assert.equal(etapaDaCobranca(c, '2027-03-09', r), -1);
  assert.equal(etapaDaCobranca(c, '2027-03-09', { ...r, avisarAntes: false }), null);
  assert.equal(etapaDaCobranca({ ...c, etapas: [-1] }, '2027-03-10', r), 0);
  assert.equal(etapaDaCobranca({ ...c, etapas: [0] }, '2027-03-12', r), null);
  assert.equal(etapaDaCobranca({ ...c, etapas: [0] }, '2027-03-13', r), 3);
  assert.equal(etapaDaCobranca({ ...c, etapas: [15] }, '2027-04-30', r), null, 'depois de 15 dias, é com o dono');
  for (const p of [{ status: 'paga' }, { pausada: true }, { dizPagou: 'x' }, { prometeu: '2027-03-20' }] as Partial<Charge>[]) assert.equal(etapaDaCobranca({ ...c, ...p }, '2027-03-15', r), null);
  const k = etapaDaCobranca({ ...c, prometeu: '2027-03-14' }, '2027-03-15', r)!; assert.ok(k >= 100);
  assert.equal(etapaDaCobranca({ ...c, prometeu: '2027-03-14', etapas: [k] }, '2027-03-25', r), null, 'um aviso só depois da promessa');
});
test('os modelos seguem as regras da Meta e nunca ameaçam', () => {
  for (const m of MODELOS) {
    assert.match(m.id, /^[a-z_]+$/); assert.doesNotMatch(m.texto, /^\{\{|\}\}$/);
    assert.equal(new Set(m.texto.match(/\{\{\d\}\}/g)).size, m.exemplo.length);
    assert.doesNotMatch(preencher(m.id, m.exemplo), /\{|undefined/); assert.doesNotMatch(m.texto, /spc|serasa|protesto|juros|multa|justiça/i);
  }
  assert.match(preencher('joe_pagamento_aberto', camposDaCobranca(ch({ description: '' }), 'Clínica')), /R\$\s180,00.*nosso atendimento.*10\/03/);
});
test('lembrete: só na véspera, uma vez, e não para quem acabou de marcar', () => {
  assert.equal(precisaLembrar(ev('a', '2027-03-11T10:00:00'), agora), true);
  assert.equal(precisaLembrar(ev('a', '2027-03-12T14:00:00'), agora), false);
  assert.equal(precisaLembrar(ev('a', '2027-03-11T10:00:00', { lembradoEm: 'x' }), agora), false);
  assert.equal(precisaLembrar(ev('a', '2027-03-11T10:00:00', { status: 'cancelado' }), agora), false);
  assert.equal(precisaLembrar(ev('a', '2027-03-11T10:00:00', { createdAt: agora.toISOString() }), agora), false);
});
test('“sim” de verdade', () => {
  for (const t of ['Sim', 'sim!', 'Confirmado', 'ok 👍', 'pode ser', 'Com certeza']) assert.ok(disseSim(t), t);
  for (const t of ['não', 'sim, mas preciso remarcar', 'quanto custa?', 'simples assim', 'não posso']) assert.ok(!disseSim(t), t);
});
test('remarcar, cancelar e confirmar mexem só no horário da pessoa', () => {
  const m = mundo({ events: [ev('a', '2027-03-11T10:00:00', { presenca: 'confirmada' }), ev('b', '2027-03-11T14:00:00', { conversationId: 'c2', phone: '5521977776666' })] });
  const r = roda('remarcar_horario', { qual: '', data: '2027-03-12', hora: '15:00' }, m);
  assert.equal(r.resultado.feito, true); assert.equal(r.events!.find((e) => e.id === 'a')!.start.slice(0, 16), '2027-03-12T15:00'); assert.equal(r.events!.find((e) => e.id === 'a')!.presenca, undefined); assert.equal(r.events!.length, 2);
  assert.equal(roda('remarcar_horario', { qual: '', data: '2027-03-11', hora: '14:00' }, m).resultado.feito, false, 'ocupado');
  assert.equal(roda('remarcar_horario', { qual: '', data: '2027-03-13', hora: '10:00' }, m).resultado.feito, false, 'sábado fechado');
  assert.equal(roda('cancelar_horario', { qual: '', motivo: 'viagem' }, m).events!.find((e) => e.id === 'a')!.status, 'cancelado');
  assert.equal(roda('confirmar_presenca', { qual: '2027-03-11 14:00' }, m).resultado.feito, false, 'não alcança o horário de outra pessoa');
});
test('espera: só entra se não há vaga; quando abre, acha', () => {
  const cheio = freeSlots(company, [], '2027-03-11', 60, agora).filter((h) => h.endsWith(':00')).map((h, k) => ev(`x${k}`, `2027-03-11T${h}:00`, { conversationId: 'z', phone: '' }));
  assert.equal(roda('entrar_na_espera', { data: '2027-03-11', periodo: 'tarde', assunto: '' }, mundo()).resultado.feito, false);
  const r = roda('entrar_na_espera', { data: '2027-03-11', periodo: 'tarde', assunto: 'limpeza' }, mundo({ events: cheio }));
  assert.equal(r.espera!.length, 1); assert.equal(vagaPara(r.espera![0], company, cheio, agora), null);
  assert.equal(vagaPara(r.espera![0], company, cheio.filter((e) => !e.start.includes('T15')), agora), '2027-03-11T15:00');
});
test('pausa do almoço e respiro entre clientes', () => {
  const c = { ...company, pausaDe: '12:00', pausaAte: '13:00', intervaloMin: 30 } as Company;
  const h = freeSlots(c, [ev('a', '2027-03-11T10:00:00')], '2027-03-11', 60, agora);
  for (const x of ['11:30', '12:00', '12:30', '09:30', '11:00']) assert.ok(!h.includes(x), x);
  assert.ok(h.includes('13:00'));
});
test('pagamento: Joe anota, nunca dá baixa', () => {
  const m = mundo({ charges: [ch({ due: '2027-03-05' }), ch({ id: 'k2', phone: '21977776666' })] });
  const p = roda('anotar_pagamento', { tipo: 'diz_que_pagou', data: '' }, m);
  assert.ok(p.charges![0].dizPagou); assert.notEqual(p.charges![0].status, 'paga'); assert.equal(p.charges![1].dizPagou, undefined);
  assert.equal(roda('anotar_pagamento', { tipo: 'prometeu', data: '2027-03-15' }, m).charges![0].prometeu, '2027-03-15');
  assert.equal(roda('anotar_pagamento', { tipo: 'prometeu', data: '2027-05-15' }, m).resultado.feito, false);
  const x = roda('anotar_pagamento', { tipo: 'contesta', data: '' }, m); assert.equal(x.charges![0].pausada, true); assert.equal(x.conv!.needsHuman, true);
  const t = contextoRotina(m); assert.match(t, /pix@exemplo\.com/); assert.match(t, /Nunca ameace/); assert.equal((t.match(/^- R\$/gm) ?? []).length, 1);
  assert.doesNotMatch(contextoRotina({ ...m, rotina: { ...m.rotina, cobrar: false } }), /Pagamento em aberto/);
});
test('mapa: celular primeiro e mensagem com o nome certo', () => {
  assert.ok(ehCelular('(11) 98888-7777')); assert.ok(ehCelular('+55 11 98888-7777')); assert.ok(!ehCelular('(11) 3333-4444'));
  const l = (id: string, zap: boolean, telefone: string, avaliacoes: number) => ({ id, nome: id, endereco: '', telefone, zap, site: '', nota: 0, avaliacoes, mapa: '', tipo: '' });
  assert.deepEqual(ordenar([l('a', false, '', 900), l('b', false, '1', 5), l('c', true, '1', 1)]).map((x) => x.id), ['c', 'b', 'a']);
  assert.equal(mensagemPara('Oi, {empresa}!', 'Bar $& do Zé'), 'Oi, Bar $& do Zé!');
  assert.doesNotMatch(mensagemPadraoMapa({ empresa: 'Loja', cidade: '', oferta: '', dono: '' } as never), /undefined|\s,/);
});
