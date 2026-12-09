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
