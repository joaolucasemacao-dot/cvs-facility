import test from 'node:test';
import assert from 'node:assert/strict';
import { montarCarrossel } from '../src/lib/carrossel.ts';
import { acharCidade, erroDaVerba, erroMeta, lerCidade, tetoCentavos } from '../src/lib/anuncios.ts';
import { melhorOferta, pedidoDesconto } from '../src/lib/fornecedores.ts';

test('Carrossel: usa só o que se sabe, com gancho do ramo', () => {
  const c = montarCarrossel({ nome: 'Pizzaria do Zé', faz: 'A gente faz pizza no forno a lenha.', segmento: 'Pizzaria', cidade: 'Santos', vende: ['Calabresa · R$ 40,00', 'Portuguesa'] });
  assert.equal(c.laminas[0].titulo, 'Hoje pede pizza'); assert.equal(c.laminas[1].selo, 'R$ 40,00'); assert.equal(c.laminas[2].selo, ''); assert.equal(c.laminas.length, 5);
  assert.match(c.legenda, /Pizza no forno a lenha em Santos\./); assert.match(c.legenda, /✅ Calabresa: R\$ 40,00\n✅ Portuguesa/);
  const v = montarCarrossel({ nome: 'Casa Azul' });
  assert.ok(v.laminas.length >= 3); assert.doesNotMatch(JSON.stringify(v), /undefined|R\$|melhor da|nº 1|desconto|grátis/i);
});
test('Anúncios: teto, cidade certa e erros em português simples', () => {
  assert.equal(tetoCentavos({ porDia: 12.35, dias: 7 }), 8645);
  assert.ok(erroDaVerba({ porDia: 5, dias: 3 })); assert.ok(erroDaVerba({ porDia: 10, dias: 0 })); assert.ok(erroDaVerba({ porDia: NaN, dias: 3 })); assert.equal(erroDaVerba({ porDia: 10, dias: 7 }), null);
  assert.deepEqual(lerCidade('Santos, SP'), { cidade: 'Santos', uf: 'SP' }); assert.deepEqual(lerCidade('São José dos Campos-sp'), { cidade: 'São José dos Campos', uf: 'SP' }); assert.deepEqual(lerCidade('Pelotas', 'rs'), { cidade: 'Pelotas', uf: 'RS' });
  const l = [{ key: '1', name: 'Bom Jesus', region: 'Goiás' }, { key: '2', name: 'Bom Jesus', region: 'Santa Catarina' }];
  assert.equal(acharCidade(l, 'bom jesus', 'SC')?.key, '2'); assert.equal(acharCidade(l, 'Bom Jesus', ''), null); assert.equal(acharCidade(l, 'Bom Jesus', 'SP'), null);
  assert.match(erroMeta({ code: 190 }), /venceu/); assert.match(erroMeta({ code: 100, error_user_msg: 'Sem forma de pagamento válida' }), /cartão/); assert.match(erroMeta({ code: 200 }), /permissão/);
});
test('Fornecedores: menor preço ganha; empate fica com quem já vende; sem inventar concorrente', () => {
  const o = (id: string, preco: number, x = {}) => ({ id, nome: id, contato: '', preco, ...x });
  assert.equal(melhorOferta({ opcoes: [o('a', 100, { atual: true }), o('b', 90)] })?.id, 'b'); assert.equal(melhorOferta({ opcoes: [o('b', 100), o('a', 100, { atual: true })] })?.id, 'a');
  assert.equal(melhorOferta({ opcoes: [o('a', 100, { atual: true, novo: 80 }), o('b', 90)] })?.id, 'a');
  assert.doesNotMatch(pedidoDesconto('luvas', 1400, 'Loja'), /concorrente|outra proposta|mais barato/i);
});
