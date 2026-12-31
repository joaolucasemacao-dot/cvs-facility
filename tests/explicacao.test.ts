import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEMBRETES, horarioFalado, lembreteDaVez, separarPorAgente } from '../src/lib/explicacao.ts';

const FALA = 'A gente é uma clínica odontológica em Pinheiros. Atendemos de segunda a sábado das 8h às 19h. A limpeza custa 250 reais e o clareamento 900 reais. No WhatsApp quero que respondam rápido, passem o preço e se o cliente pedir desconto passa pra mim. O aluguel é 4.500 todo mês e a secretária ganha 2.200. No Instagram nunca mostrar rosto de paciente sem autorização. Também preciso contratar uma recepcionista.';

test('lembretes pulam o que já foi falado e mudam com o tempo', () => {
  const nada = lembreteDaVez('', 0);
  assert.equal(nada.lembrete?.id, LEMBRETES[0].id);
  assert.notEqual(lembreteDaVez('', 20).lembrete?.id, nada.lembrete?.id);
  const r = lembreteDaVez('No WhatsApp respondam rápido', 0);
  assert.ok(r.cobertos.includes('whatsapp'));
  assert.notEqual(r.lembrete?.id, 'whatsapp');
  assert.equal(lembreteDaVez(FALA + ' Pago por pix e cartão. Tem contrato de aluguel. Emite a nota no dia. Ficamos em Santos. Quero vender mais clareamento.', 0).lembrete, null, 'falou de tudo: nada a lembrar');
});

test('horário falado vira horário da empresa', () => {
  assert.deepEqual(horarioFalado(FALA), { abre: '08:00', fecha: '19:00', dias: [1, 2, 3, 4, 5, 6] });
  assert.deepEqual(horarioFalado('abrimos de terça a domingo, das 11:30 até 23h'), { abre: '11:30', fecha: '23:00', dias: [0, 2, 3, 4, 5, 6] });
  assert.deepEqual(horarioFalado('sem horário'), {});
});

test('cada agente recebe a parte que é dele (Hamilton só com o que foi dito sobre notas)', () => {
  const r = separarPorAgente(FALA);
  assert.match(r.joe!, /WhatsApp/);
  assert.match(r.joe!, /desconto passa pra mim/);
  assert.match(r.finn!, /aluguel/);
  assert.match(r.mac!, /Instagram nunca mostrar rosto/);
  assert.match(r.op!, /segunda a sábado/);
  assert.match(r.sherlock!, /recepcionista/);
  assert.ok(!('hamilton' in r), 'não falou de nota: nada para ele');
  assert.match(separarPorAgente('A nota fiscal sai no mesmo dia, com o nome do tratamento.').hamilton!, /mesmo dia/);
});
