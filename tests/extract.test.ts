import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoExtract } from '../src/lib/extract.ts';

test('despesas faladas viram lançamentos separados', () => {
  const r = demoExtract('Paguei 3.200 de aluguel, todo mês. Gastei 450 reais de luz ontem e 1.200 com o contador. Comprei material de limpeza por 180. Recebi 2 mil de um cliente.');
  const short = r.map((x) => [x.tipo, x.categoria, x.valor, x.recorrencia]);
  assert.deepEqual(short, [
    ['despesa', 'Aluguel', 3200, 'mensal'],
    ['despesa', 'Água, luz e internet', 450, 'unica'],
    ['despesa', 'Serviços profissionais', 1200, 'unica'],
    ['despesa', 'Fornecedores', 180, 'unica'],
    ['receita', 'Vendas de serviços', 2000, 'unica'],
  ]);
  assert.equal(r[0].descricao, 'Aluguel');
  assert.equal(r[1].descricao, 'Luz');
  assert.equal(r[2].descricao, 'Contador');
  assert.equal(r[3].descricao, 'Material de limpeza');
});

test('valores por extenso e dia de vencimento', () => {
  const r = demoExtract('O sistema é 2 mil e 500 por mês dia 10; internet R$ 149,90 mensal');
  assert.equal(r[0].valor, 2500);
  assert.equal(r[0].dia_vencimento, 10);
  assert.equal(r[0].recorrencia, 'mensal');
  assert.equal(r[1].valor, 149.9);
  assert.equal(r[1].categoria, 'Água, luz e internet');
});

test('receita de produto não cai em categoria de despesa', () => {
  const [x] = demoExtract('Vendi 800 reais de produto hoje');
  assert.equal(x.tipo, 'receita');
  assert.equal(x.categoria, 'Vendas de produtos');
});

test('números por extenso, "e gastei" separa e pago/a pagar', () => {
  const r = demoExtract('Pago 3.500 de aluguel todo mês dia 5, 900 de luz, a contadora é 600 por mês e gastei 1.200 em material hoje. Comprei um computador de quatro mil e quinhentos. Vou pagar 300 de água dia 28.');
  assert.deepEqual(r.map((x) => [x.descricao, x.categoria, x.valor, x.recorrencia, x.ja_pago]), [
    ['Aluguel', 'Aluguel', 3500, 'mensal', true],
    ['Luz', 'Água, luz e internet', 900, 'unica', true],
    ['Contadora', 'Serviços profissionais', 600, 'mensal', true],
    ['Material', 'Fornecedores', 1200, 'unica', true],
    ['Computador', 'Equipamentos', 4500, 'unica', true],
    ['Água', 'Água, luz e internet', 300, 'unica', false],
  ]);
});
