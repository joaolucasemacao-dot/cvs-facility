import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enxugar, pedePostEStory, pedeSoPrompt, promptBasico, quantasPediu, respostaCurta, semMarkdown } from '../src/lib/limites.ts';
import { assuntoDoPedido } from '../src/jesse/regras.ts';
import * as P from '../src/agents/prompts.ts';
import { LIMITE_DO_JOE } from '../src/lib/escopo.ts';

test('uma coisa por pedido; mais só quando a pessoa diz a quantidade (até 3)', () => {
  for (const [t, n] of [['cria um post do vestido novo', 1], ['faz uma arte de natal', 1], ['quero 3 posts', 3], ['me dá duas opções', 2], ['duas novas artes', 2], ['cria 10 posts', 3], ['vestido por 120 reais até sábado', 1], ['post com 3 dias de promoção', 1]] as const)
    assert.equal(quantasPediu(t), n, t);
});

test('pedir um prompt é pedir o texto, não a arte', () => {
  for (const t of ['me dá um prompt para criar uma imagem', 'cria um prompt de imagem de uma pizza', 'quero um prompt pra gerar uma foto']) assert.equal(pedeSoPrompt(t), true, t);
  for (const t of ['cria uma arte de pizza', 'usa esse prompt e cria a imagem', 'faz a arte com o prompt que te mandei']) assert.equal(pedeSoPrompt(t), false, t);
});

test('prompt sem a inteligência: um só, curto, sobre o assunto', () => {
  const p = promptBasico('me dá um prompt para criar uma imagem de uma pizza de calabresa');
  assert.match(p, /pizza de calabresa/); assert.ok(p.length < 260); assert.doesNotMatch(p, /#|\n/);
  assert.match(promptBasico('cria um prompt pra gerar uma foto de um cachorro na praia.'), /Foto realista de cachorro na praia,/);
  assert.equal(promptBasico('me dá um prompt'), '');
  assert.match(promptBasico('quero um prompt de imagem', 'Pizzaria'), /ambiente de pizzaria/);
});

test('a quantidade não vai para o título da arte', () => {
  assert.equal(assuntoDoPedido('cria 2 posts do clareamento'), 'clareamento');
  assert.equal(assuntoDoPedido('faz três artes de vestido novo'), 'vestido novo');
});

test('story junto só quando pede post e story', () => {
  assert.equal(pedePostEStory('cria um post e um story do vestido'), true);
  assert.equal(pedePostEStory('cria um post do vestido'), false);
});

test('resposta comprida é cortada no fim de uma frase', () => {
  const t = 'Primeira frase aqui. Segunda frase aqui. ' + 'palavra '.repeat(50);
  assert.equal(enxugar(t, 60), 'Primeira frase aqui. Segunda frase aqui.');
  assert.equal(enxugar('curta', 60), 'curta');
  assert.ok(enxugar('palavra '.repeat(50), 60).endsWith('palavra…'));
  assert.equal(enxugar('O valor é R$ 1.200,00 à vista e depois parcelado', 30).includes('R$ 1.200'), true);
});

test('tira símbolos de formatação sem estragar hashtag, @ e valores', () => {
  assert.equal(semMarkdown('## Prompt\n**Foto** de pizza, `luz` natural #pizza @loja_da_ana'), 'Prompt\nFoto de pizza, luz natural #pizza @loja_da_ana');
});

test('instruções: limites em todos; Jesse só monta a peça completa no estúdio; Harvey sem resposta em 5 partes', () => {
  for (const p of [P.JOE_PROMPT, P.JOE_EQUIPE_PROMPT, P.MAC_PROMPT, P.FINN_PROMPT, P.OP_PROMPT, P.HARVEY_PROMPT, P.SHERLOCK_PROMPT, P.HAMILTON_PROMPT]) assert.match(p, /Entregue SOMENTE o que foi pedido/);
  assert.doesNotMatch(P.MAC_PROMPT, /preencha os campos/); assert.match(P.MAC_PECA_PROMPT, /preencha os campos/);
  assert.match(P.MAC_PROMPT, /Regras|Conselho|conselho/); assert.doesNotMatch(P.HARVEY_PROMPT, /1\. Resposta direta/);
  assert.match(P.JOE_PROMPT, new RegExp(LIMITE_DO_JOE.trim().split('\n')[0].slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('o atendente fala no máximo 2 frases, guarda a pergunta e respeita as ordens do dono', () => {
  const textao = 'Oi, Ana! Aqui é o Joe, da Clínica Sorriso. A limpeza fica R$ 180. Ela inclui avaliação, polimento e flúor. Trabalhamos há 10 anos na região. Ficamos na Av. Ana Costa, 10. Quer marcar um horário?';
  assert.equal(respostaCurta(textao), 'Oi, Ana! Aqui é o Joe, da Clínica Sorriso. A limpeza fica R$ 180. Quer marcar um horário?');
  assert.equal(respostaCurta('Ficamos na Av. Ana Costa, 10. Fica perto do Dr. João.'), 'Ficamos na Av. Ana Costa, 10. Fica perto do Dr. João.');
  assert.equal(respostaCurta('Fica R$ 1.500 à vista. Parcelo em 3x. Tem garantia. Te amo.', ['te amo']), 'Fica R$ 1.500 à vista. Parcelo em 3x. Te amo.');
  assert.equal(respostaCurta('**Temos:**\n- Limpeza\n- Canal\n- Clareamento\nQual você quer? 😊'), 'Temos: Limpeza, Canal, Clareamento.\nQual você quer? 😊');
  assert.equal(respostaCurta('Atendemos sim.'), 'Atendemos sim.');
});
