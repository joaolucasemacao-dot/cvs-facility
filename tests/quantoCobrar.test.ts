import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENTES, bonito, entendeuAlgo, entender, juntar, sugerir, TABELA, VAZIO, type Pedido } from '../src/lib/quantoCobrar.ts';
const C = { motor: 'haiku' as const, empresas: 5, fixoUS: 10, cotacao: 5.5, tabela: TABELA };
const ouvir = (t: string, p: Pedido = VAZIO, m: '' | 'pergunta' | 'completa' = '') => juntar(p, entender(t, m));

test('a fala vira a conta: pessoas por mês, em todo jeito de falar', () => {
  for (const [t, n] of [['recebe uns 300 leads por mês', 300], ['chega cinquenta pessoas por dia no whatsapp', 1500], ['recebe de duzentos a trezentos contatos por mês', 300], ['recebe mil e quinhentas mensagens por mês', 250], ['recebe 2 mil leads', 2000], ['recebe 1.500 leads por mês', 1500], ['entram 40 clientes por semana', 171], ['por dia chegam umas 40 pessoas', 1200], ['trezentas e poucas pessoas por mês', 300], ['tem uns 500 alunos e uns 20 30 leads por dia', 900], ['mercado com 5 mil clientes e 30 pedidos por dia', 900], ['dez pessoas por dia na verdade vinte pessoas por dia', 600], ['fatura 50 mil por mês e recebe 200 leads', 200], ['chega uns 15 orçamentos por dia útil', 330]] as const) assert.equal(entender(t).leads, n, t);
  assert.equal(entender('o corte custa 80 reais').leads, undefined); assert.equal(entendeuAlgo(entender('bla bla bla')), false);
});
test('a fala diz os agentes pelo nome ou pelo que a empresa quer', () => {
  assert.deepEqual(ouvir('recebe 300 leads, quer o Joe no WhatsApp e a Jesse fazendo 3 posts por semana'), { nome: '', leads: 300, agentes: ['joe', 'mac'], usos: { arte: 13 }, pode: null });
  assert.deepEqual(ouvir('ele quer o Joey a Jessie e o Alex não precisa do Hamilton').agentes, ['joe', 'mac', 'op']);
  assert.deepEqual(ouvir('recebe 2 mil leads quer tudo').agentes, [...AGENTES]);
  const i = ouvir('imobiliária recebe 300 contatos por mês quer achar cinquenta clientes novos por semana emite vinte notas fiscais'); assert.deepEqual(i.agentes, ['joe', 'sherlock', 'hamilton']); assert.deepEqual(i.usos, { nota: 20, busca: 11 }); assert.equal(i.leads, 300);
  assert.equal(ouvir('uma loja que se chama Bella Moda e vende roupa, entram 40 clientes').nome, 'Bella Moda');
});
test('o que a empresa pode pagar não se confunde com o preço dela', () => {
  assert.equal(entender('o corte custa 80 reais e ele atende 30 pessoas por dia, quer gastar no máximo 500 reais').pode, 500);
  assert.equal(entender('pode pagar trezentos reais').pode, 300); assert.equal(entender('R$ 1.200,00 por mês ele pode pagar').pode, 1200); assert.equal(entender('o corte custa 80 reais').pode, undefined); assert.equal(entender('recebe 15 orçamentos por dia e 200 leads').pode, undefined);
});
test('falar de novo corrige sem apagar o resto', () => {
  const p = ouvir('recebe 300 leads, quer o Joe e a Jesse com 12 posts por mês');
  assert.equal(ouvir('não, na verdade são 800', p, 'completa').leads, 800); assert.deepEqual(ouvir('não, na verdade são 800', p, 'completa').usos, { arte: 12 });
  assert.deepEqual(ouvir('tira a Jesse', p, 'completa').agentes, ['joe']); assert.deepEqual(ouvir('coloca o espião também', p, 'completa').agentes, ['joe', 'mac', 'espiao']); assert.deepEqual(ouvir('só o Joe mesmo', p, 'completa').agentes, ['joe']);
  assert.equal(ouvir('umas 30 por dia', VAZIO, 'pergunta').leads, 900); assert.equal(ouvir('duzentas', VAZIO, 'pergunta').leads, 200);
});
test('o preço: pedir ≥ fechar ≥ mínimo, e o mínimo nunca dá prejuízo', () => {
  assert.deepEqual([397, 398, 1, 0].map(bonito), [397, 447, 47, 0]);
  const s = sugerir({ ...VAZIO, leads: 300 }, C); assert.equal(s.fechar, 397); assert.equal(s.pedir, 497); assert.equal(s.minimo, 297);
  for (const motor of ['haiku', 'sonnet', 'opus'] as const) for (const leads of [null, 0, 10, 300, 1000, 20000, 100000]) for (const agentes of [['joe'], ['op'], [...AGENTES]] as Pedido['agentes'][]) { const x = sugerir({ ...VAZIO, leads, agentes }, { ...C, motor }); assert.ok(x.pedir >= x.fechar && x.fechar >= x.minimo, `${motor} ${leads}`); assert.ok(x.minimo >= x.conta.totalBRL * 3 - 1, `${motor} ${leads} ${x.minimo} ${x.conta.totalBRL}`); assert.ok(x.partes.reduce((a, y) => a + y.valor, 0) <= x.fechar); }
  const pode = (v: number) => sugerir({ ...VAZIO, leads: 300, pode: v }, C).pode; assert.equal(pode(500), 'folgado'); assert.equal(pode(300), 'aperta'); assert.equal(pode(100), 'nao');
  const z = sugerir({ ...VAZIO, leads: 0 }, { ...C, empresas: 0, fixoUS: 0, tabela: { agentes: Object.fromEntries(AGENTES.map((a) => [a, 0])) as typeof TABELA.agentes, inclui: 0, cem: 0 } }); assert.ok(Number.isFinite(z.fechar));
});
