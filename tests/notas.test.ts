import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acharServicos, classificar, classificacoes, ehProduto, servicoPorCodigo } from '../src/lib/servicosNota.ts';
import { nomeDoPix, resumoSemNota, semNota, type DadosNotas } from '../src/lib/notas.ts';

test('acha o código do serviço pelo jeito que a pessoa fala, mesmo com erro', () => {
  const casos: [string, string][] = [['corte de cabelo', '060101'], ['dentista', '041201'], ['limpeza de pele', '060201'], ['fisioterapia', '040802'], ['advogado', '171401'], ['banho e tosa', '050801'], ['psicóloga', '041601'], ['aula de ingles', '080201'], ['fotografo', '130301'], ['corretor de imoveis', '100501'], ['barbero', '060101'], ['academia', '060401'], ['contador', '171901'], ['tatuagem', '060601'], ['veterinaria', '050101'], ['eletricista', '070201'], ['mecanico de carro', '140101'], ['faxina', '071001'], ['massagem', '060301'], ['nutricionista', '041001'], ['criacao de site', '010801'], ['marketing digital', '170601']];
  const erros: string[] = [];
  for (const [t, c] of casos) { const r = acharServicos(t).map((x) => x.codigo); if (!r.some((x) => x.slice(0, 4) === c.slice(0, 4))) erros.push(`${t}: ${r.join(',')}`); }
  assert.deepEqual(erros, []);
  assert.deepEqual(acharServicos('xyzqw'), []); assert.deepEqual(acharServicos(''), []);
  assert.equal(acharServicos('04.12.01')[0].codigo, '041201'); assert.equal(servicoPorCodigo('999999'), undefined);
});
test('CBS e IBS: cada serviço leva a classificação oficial dele', () => {
  const d = classificar('041201')!; assert.deepEqual([d.nbs, d.indicador, d.classe, d.situacao], ['123012300', '030101', '200029', '200']);
  assert.equal(classificar('060101', 'Manicure e pedicure')!.nbs, '126022000'); assert.equal(classificar('060101', 'Corte masculino barbeiro')!.nbs, '126021000');
  assert.equal(classificar('060101', '', '1.2602.20.00')!.nbs, '126022000'); assert.ok(classificacoes('010101').length > 1); assert.equal(classificar('000000'), undefined);
});
test('mercadoria não é nota de serviço', () => { for (const t of ['Pizzaria', 'loja de roupas', 'Vestido de linho', 'hamburgueria']) assert.ok(ehProduto(t), t); for (const t of ['Conserto de celular', 'Consulta', 'Corte de cabelo', 'aula de culinária', 'manutenção de peças']) assert.ok(!ehProduto(t), t); });
test('nome de quem mandou o Pix', () => {
  assert.equal(nomeDoPix('PIX RECEBIDO - MARIA ALVES COSTA'), 'Maria Alves Costa'); assert.equal(nomeDoPix('Transferência recebida João da Silva 1234 NUBANK'), 'Joao da Silva');
  assert.equal(nomeDoPix('RENDIMENTO POUPANCA'), ''); assert.equal(nomeDoPix('PIX QR CODE 123456'), '');
});
const base = (x: Partial<DadosNotas>): DadosNotas => ({ sales: [], invoices: [], charges: [], transactions: [], customers: [], services: [{ id: 's1', name: 'Limpeza', nationalCode: '041201', lc116Item: '4.12', cnae: '', issRate: 2, description: 'Limpeza dental', defaultValue: 180 }], ...x });
const cli = (id: string, name: string, document = '', phone = '') => ({ id, name, document, phone, email: '', cep: '', street: '', number: '', district: '', city: '', uf: '', ibgeCode: '', createdAt: '' });
const cob = (id: string, customer: string, amount: number, pagaEm: string, phone = '') => ({ id, customer, phone, description: 'Limpeza', amount, due: pagaEm, status: 'paga' as const, createdAt: '', pagaEm });
const ent = (id: string, description: string, amount: number, date: string) => ({ id, type: 'receita' as const, description, category: 'Vendas de serviços' as const, amount, date, recurrence: 'unica' as const, status: 'pago' as const, source: 'extrato' as const, createdAt: '' });
test('junta vendas, cobranças pagas e banco sem repetir', () => {
  const l = semNota(base({
    customers: [cli('k1', 'Maria Alves Costa', '52998224725', '5513977776666'), cli('k2', 'Rui Prado')],
    sales: [{ id: 'a', customerId: 'k1', serviceId: 's1', amount: 180, date: '2027-01-02', description: 'x', createdAt: '' }],
    charges: [cob('c1', 'Rui Prado', 300, '2027-01-03'), cob('c2', 'Maria', 90, '2027-01-03', '13 97777-6666')],
    transactions: [ent('t1', 'PIX RECEBIDO RUI PRADO', 300, '2027-01-04'), ent('t2', 'PIX RECEBIDO MARIA ALVES COSTA', 180, '2027-01-02'), ent('t3', 'PIX RECEBIDO ANA SOUZA', 55, '2027-01-05'), ent('t4', 'RENDIMENTO CDB', 9, '2027-01-05'), ent('t5', 'PIX RECEBIDO CARLOS DONO LIMA', 1000, '2027-01-05')],
    donos: ['Carlos Dono Lima'],
  }));
  assert.deepEqual(l.map((x) => x.id).sort(), ['b:t3', 'c:c1', 'c:c2', 'v:a']);
  assert.deepEqual(l.find((x) => x.id === 'c:c2')!.customerId, 'k1'); assert.deepEqual(l.find((x) => x.id === 'c:c1')!.falta, ['documento']);
  assert.equal(l.find((x) => x.id === 'b:t3')!.marcada, false);
  const r = resumoSemNota(l); assert.deepEqual([r.prontas, r.valor, r.falta], [2, 270, 1]);
});
test('o que já tem nota, o que foi ignorado e quem não quis dar CPF', () => {
  const nota = { id: 'n', ref: 'sale:a', saleId: 'a', customerId: 'k1', serviceId: 's1', amount: 180, competence: '2027-01-02', status: 'autorizada' } as never;
  assert.equal(semNota(base({ customers: [cli('k1', 'Ana Lima', '52998224725')], sales: [{ id: 'a', customerId: 'k1', serviceId: 's1', amount: 180, date: '2027-01-02', description: '', createdAt: '', invoiceId: 'n' }], invoices: [nota], transactions: [ent('t', 'PIX RECEBIDO ANA LIMA', 180, '2027-01-03')] })).length, 0);
  assert.equal(semNota(base({ charges: [cob('c1', 'Rui', 10, '2027-01-03')], ignoradas: ['c:c1'] })).length, 0);
  assert.equal(semNota(base({ sales: [{ id: 'z', customerId: 'k', serviceId: 's1', amount: 10, date: '2027-01-03', description: '', createdAt: '', origem: 'c:c1' }], charges: [cob('c1', 'Rui', 10, '2027-01-03')] })).filter((x) => x.origem === 'cobranca').length, 0);
  assert.deepEqual(semNota(base({ customers: [{ ...cli('k', 'Rui Prado'), semDocumento: true }], charges: [cob('c1', 'Rui Prado', 10, '2027-01-03')] }))[0].falta, []);
});
