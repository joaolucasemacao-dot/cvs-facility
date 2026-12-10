import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inteiroPorExtenso, normalizarFala, reaisPorExtenso, dividirFala } from '../src/lib/falaTexto.ts';
import { fonemizar, regras } from '../src/lib/fonetica.ts';

test('números e dinheiro por extenso', () => {
  assert.equal(inteiroPorExtenso(2500), 'dois mil e quinhentos');
  assert.equal(inteiroPorExtenso(1234), 'mil duzentos e trinta e quatro');
  assert.equal(inteiroPorExtenso(1000000), 'um milhão');
  assert.equal(reaisPorExtenso(1234.56), 'mil duzentos e trinta e quatro reais e cinquenta e seis centavos');
  assert.equal(reaisPorExtenso(1), 'um real');
  assert.equal(reaisPorExtenso(2000000), 'dois milhões de reais');
});

test('o texto do agente vira fala natural', () => {
  assert.equal(normalizarFala('O Joe marcou 2 reuniões às 14h30.'), 'O Djôu marcou duas reuniões às catorze e trinta.');
  assert.equal(normalizarFala('Saldo: R$ 1.250,00'), 'Saldo: mil duzentos e cinquenta reais.');
  assert.equal(normalizarFala('Vence em 10/12, nota nº 42'), 'Vence em dez de dezembro, nota número quarenta e dois.');
  assert.equal(normalizarFala('**Atenção:** 1 tarefa às 9h'), 'Atenção: uma tarefa às nove horas.');
});

test('trechos não cortam palavras', () => {
  const t = dividirFala('Primeira frase. Segunda frase bem maior que a primeira, com vírgula no meio. Terceira!', 40);
  assert.ok(t.every((x) => x.length <= 40));
  assert.equal(t.join(' ').replace(/\s+/g, ' '), 'Primeira frase. Segunda frase bem maior que a primeira, com vírgula no meio. Terceira!');
});

test('pronúncia: regras do português do Brasil', () => {
  assert.equal(regras('contrato'), 'koŋtrˈatʊ');
  assert.equal(regras('gente'), 'ʒˈeɪŋtʃy');
  assert.equal(regras('trabalho'), 'trabˈaljʊ');
  assert.equal(regras('falar'), 'falˈar');
  assert.equal(regras('casa'), 'kˈazæ');
  assert.equal(regras('ação'), 'asˈɐ̃ʊ̃');
  // dicionário tem prioridade; "s" final vira "z" antes de vogal
  assert.equal(fonemizar('os amigos', { os: 'ʊs', amigos: 'ˌæmˈiɡʊs' }), 'ʊz ˌæmˈiɡʊs');
  assert.equal(fonemizar('Olá!', { 'olá': 'olˈa' }), 'olˈa!');
});
