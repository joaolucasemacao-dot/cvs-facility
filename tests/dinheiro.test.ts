import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmountBR, parseOFX } from '../src/lib/statement.ts';
import { parseMoneyInput, valorNaFrase } from '../src/lib/util.ts';

test('valor digitado de qualquer jeito é lido certo', () => {
  const T: [string, number][] = [['150', 150], ['150,5', 150.5], ['150,50', 150.5], ['150.50', 150.5], ['150.5', 150.5], ['1.500', 1500], ['10.000', 10000], ['1.234.567', 1234567], ['1.500,00', 1500], ['1,500.00', 1500], ['1500.00', 1500], ['R$ 1.500,90', 1500.9], ['R$1500', 1500], ['150 reais', 150], ['1.234.567,89', 1234567.89], ['1 500', 1500], [' 99,9 ', 99.9], ['0,99', 0.99], ['0.990', 0.99], ['.50', 0.5], ['50,', 50], ['R$ 50.', 50], ['1.50', 1.5], ['12.5', 12.5], ['2 mil', 2000], ['1,5 mil', 1500], ['1 milhão', 1e6], ['-50', -50], ['-1.500,00', -1500], ['', 0], ['abc', 0], ['-', 0], ['R$ 0', 0]];
  for (const [t, v] of T) assert.equal(parseMoneyInput(t), v, t);
  // o que o app escreve, ele lê de volta igual
  for (let c = 1; c < 400000; c += 1237) { const v = c / 100; assert.equal(parseMoneyInput(v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })), v); assert.equal(parseMoneyInput(String(v).replace('.', ',')), v); }
});
test('o valor dentro da frase não se confunde com a quantidade', () => {
  const T: [string, number][] = [['emite 1 nota de 300 para Ana', 300], ['uma nota de 150.50 para Ana', 150.5], ['nota de R$ 1.500 para Ana', 1500], ['nota avulsa de 2 mil para Ana', 2000], ['faz uma nota para Ana no valor de 80', 80], ['2 notas de 90 reais', 90], ['emite as notas de hoje', 0], ['emite tudo dos últimos 3 dias', 0]];
  for (const [t, v] of T) assert.equal(valorNaFrase(t), v, t);
});
test('extrato do banco: nenhum lançamento some por causa do jeito do número', () => {
  for (const [t, v] of [['-1500.00', -1500], ['1.500,00', 1500], ['-1,234.56', -1234.56], ['(150,00)', -150], ['150,00 D', -150], ['150,00-', -150], ['1.500', 1500], ['0.125', 0.13]] as [string, number][]) assert.ok(Math.abs(parseAmountBR(t) - v) < 0.006, t);
  for (const a of ['-1500.00', '-1500,00', '-1,500.00', '-1.500,00']) { const [l] = parseOFX(`<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261230120000[-3:BRT]<TRNAMT>${a}<FITID>1<MEMO>PIX JOAO</STMTTRN></OFX>`); assert.equal(l?.amount, 1500, a); assert.equal(l.type, 'despesa'); }
});
