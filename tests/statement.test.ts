import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmountBR, parseDateBR, parseOFX, parseCSV } from '../src/lib/statement.ts';

test('valores e datas no formato dos bancos', () => {
  assert.equal(parseAmountBR('1.234,56'), 1234.56);
  assert.equal(parseAmountBR('-1.234,56'), -1234.56);
  assert.equal(parseAmountBR('R$ 99,90'), 99.9);
  assert.equal(parseAmountBR('(45,00)'), -45);
  assert.equal(parseAmountBR('123,45D'), -123.45);
  assert.equal(parseAmountBR('-1234.56'), -1234.56);
  assert.equal(parseDateBR('05/12/2026'), '2026-12-05');
  assert.equal(parseDateBR('20261205120000[-3:BRT]'), '2026-12-05');
  assert.equal(parseDateBR('2026-12-05'), '2026-12-05');
});

const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261201120000[-3:BRT]
<TRNAMT>-3500.00
<FITID>2026120101
<MEMO>PAGTO ALUGUEL SALA COMERCIAL
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261202
<TRNAMT>1200.00
<FITID>2026120202
<NAME>PIX RECEBIDO
<MEMO>MARIANA ALVES
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203<TRNAMT>-29.90<FITID>X3<MEMO>TARIFA CESTA DE SERVICOS</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('OFX: lê, categoriza e cria um identificador estável', () => {
  const r = parseOFX(OFX);
  assert.deepEqual(r.map((x) => [x.date, x.type, x.amount, x.category]), [
    ['2026-12-01', 'despesa', 3500, 'Aluguel'],
    ['2026-12-02', 'receita', 1200, 'Vendas de serviços'],
    ['2026-12-03', 'despesa', 29.9, 'Taxas bancárias'],
  ]);
  assert.equal(r[1].description, 'PIX RECEBIDO — MARIANA ALVES');
  assert.equal(parseOFX(OFX)[0].importId, r[0].importId, 'mesmo arquivo → mesmos ids (não duplica)');
});

test('CSV com ponto e vírgula, título antes do cabeçalho e coluna única de valor', () => {
  const csv = `Extrato conta corrente;;\nData;Lançamento;Valor;Saldo\n01/12/2026;SALDO ANTERIOR;;10.000,00\n02/12/2026;"COMPRA CARTAO; POSTO SHELL";-250,00;9.750,00\n03/12/2026;PIX RECEBIDO JOAO;1.500,00;11.250,00\n`;
  const r = parseCSV(csv);
  assert.deepEqual(r.map((x) => [x.date, x.description, x.type, x.amount, x.category]), [
    ['2026-12-02', 'COMPRA CARTAO; POSTO SHELL', 'despesa', 250, 'Outras despesas'],
    ['2026-12-03', 'PIX RECEBIDO JOAO', 'receita', 1500, 'Vendas de serviços'],
  ]);
});

test('CSV com colunas de crédito e débito separadas', () => {
  const csv = `data,historico,credito,debito\n2026-12-04,Energia eletrica,,312.40\n2026-12-05,Deposito cliente,800.00,\n`;
  const r = parseCSV(csv);
  assert.deepEqual(r.map((x) => [x.type, x.amount, x.category]), [['despesa', 312.4, 'Água, luz e internet'], ['receita', 800, 'Vendas de serviços']]);
  assert.throws(() => parseCSV('a;b\n1;2'), /Não reconheci as colunas/);
});
