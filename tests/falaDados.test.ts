import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dadosDaFala, produtosDaFicha } from '../src/lib/falaDados.ts';
import { entenderFala } from '../src/lib/entenderFala.ts';
import { achadosDaFala } from '../src/lib/cacaGastos.ts';

test('áudio: tira cidade, WhatsApp, Instagram, Pix e compras de uma fala corrida', () => {
  const d = dadosDaFala('A gente é uma clínica em Santos, SP. O nosso WhatsApp é 13 99876-5432 e o Instagram é arroba clinica.sorriso. A chave Pix é contato arroba clinicasorriso ponto com ponto br. Compro luvas todo mês da Dental Sul por 1200 reais.');
  assert.deepEqual(d, { cidade: 'Santos', uf: 'SP', telefone: '13998765432', instagram: '@clinica.sorriso', pix: 'contato@clinicasorriso.com.br', produtos: [], compras: [{ item: 'Luvas', fornecedor: 'Dental Sul', valor: 1200 }] });
});
test('áudio: variações do jeito de falar', () => {
  assert.deepEqual([dadosDaFala('Ficamos em Curitiba').cidade, dadosDaFala('Ficamos em Curitiba').uf], ['Curitiba', 'PR']);
  assert.deepEqual([dadosDaFala('A loja fica em Bom Jesus, Santa Catarina.').cidade, dadosDaFala('A loja fica em Bom Jesus, Santa Catarina.').uf], ['Bom Jesus', 'SC']);
  assert.equal(dadosDaFala('Somos de São José dos Campos').uf, 'SP');
  assert.equal(dadosDaFala('Meu número é (11) 98765 4321').telefone, '11987654321');
  assert.equal(dadosDaFala('Meu pix é o celular (13) 99876-5432').pix, '+5513998765432');
  assert.equal(dadosDaFala('Meu pix é o celular (13) 99876-5432').telefone, '', 'a chave Pix não vira telefone sem a pessoa dizer');
  assert.equal(dadosDaFala('instagram @Pizza_doZe.').instagram, '@pizza_doze');
});
test('áudio: não inventa quando a fala não diz', () => {
  for (const f of ['Atendemos em Pinheiros de segunda a sexta', 'Aceitamos pix, cartão e boleto em 3 vezes', 'A consulta custa 150 reais e dura 40 minutos', 'O Instagram tem que ser bonito, com foto @ nada', 'Compro muita coisa todo mês', 'Abrimos em Janeiro'])
    assert.deepEqual(dadosDaFala(f), { cidade: '', uf: '', telefone: '', instagram: '', pix: '', produtos: [], compras: [] }, f);
  assert.equal(dadosDaFala('meu whatsapp é 123').telefone, ''); assert.equal(dadosDaFala('a chave pix é 111.111.111-11').pix, '');
});
test('áudio: preços ditos viram produtos do catálogo', () => {
  const f = entenderFala('A limpeza custa cento e cinquenta reais e o clareamento custa oitocentos e noventa reais.');
  const p = produtosDaFicha(f.ficha.servicos);
  assert.deepEqual(p.map((x) => x.preco), [150, 890]); assert.match(p[0].nome, /limpeza/i); assert.match(p[1].nome, /clareamento/i);
  assert.deepEqual(produtosDaFicha('Atendemos com hora marcada\nPizza: R$ 1.250,50\nPizza: R$ 10'), [{ nome: 'Pizza', preco: 1250.5 }]);
});
test('áudio: o que a empresa compra ou paga nunca vira produto à venda', () => {
  const f = entenderFala('A limpeza custa 150 reais. Compro luvas todo mês da Dental Sul por 1200 reais. A gente paga 300 reais no sistema. Gastamos 500 reais com gasolina.');
  assert.deepEqual(produtosDaFicha(f.ficha.servicos), [{ nome: 'Limpeza', preco: 150 }]);
  assert.doesNotMatch(JSON.stringify(f.ficha), /1\.200|1200|gasolina/);
  assert.match(entenderFala('Quem compra dois paga 80 reais no corte').ficha.servicos ?? '', /80/);
});
test('áudio: gasto essencial não entra na lista de cortar', () => {
  assert.deepEqual(achadosDaFala([{ descricao: 'Aluguel', valor: 2000 }, { descricao: 'Internet', valor: 120 }]).map((x) => x.titulo), ['Internet']);
});
