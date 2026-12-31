import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIGE_TODAS, ORDEM, PERGUNTAS_PADRAO, perguntaDaVez, respondida, validarPerguntas } from '../src/lib/personalizar.ts';

test('cada agente tem perguntas; o Joe pergunta sobre desconto, preço e quando chamar alguém', () => {
  assert.deepEqual(ORDEM, ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton', 'espiao']);
  const joe = PERGUNTAS_PADRAO.joe.map((p) => p.texto).join(' ');
  assert.match(joe, /desconto/); assert.match(joe, /preço/); assert.match(joe, /chamar você ou uma funcionária/);
  assert.equal(EXIGE_TODAS.joe, true);
  assert.ok(PERGUNTAS_PADRAO.harvey.length <= 3, 'Harvey faz perguntas simples');
});

test('perguntas respondidas pela fala são marcadas e a próxima aparece', () => {
  const qs = PERGUNTAS_PADRAO.joe;
  const fala = 'A limpeza custa 250 reais. Se pedirem desconto, diga que vai ver com a responsável. Aceitamos pix e cartão em até 3 vezes.';
  assert.ok(respondida(qs[0], fala) && respondida(qs[1], fala) && respondida(qs[2], fala));
  const r = perguntaDaVez(qs, fala, 0);
  assert.deepEqual(r.respondidas.slice(0, 3), [true, true, true]);
  assert.ok(r.atual >= 3, 'mostra uma pergunta que ainda falta');
  assert.equal(perguntaDaVez([qs[0]], fala, 0).atual, -1, 'tudo respondido');
});

test('perguntas feitas pela IA são validadas (e caem nas padrão se vierem ruins)', () => {
  const boas = validarPerguntas([
    { texto: 'Quanto custa a gestão de tráfego por mês?', palavras: ['custa', 'mês', 'R$'] },
    { texto: 'Vocês fazem contrato mínimo?', palavras: ['contrato', 'mínimo'] },
    { texto: 'Como o cliente envia o briefing?', palavras: ['briefing'] },
  ], PERGUNTAS_PADRAO.joe);
  assert.equal(boas.length, 3);
  assert.deepEqual(boas[0].palavras, ['custa', 'mes', 'r$']);
  assert.equal(validarPerguntas('lixo', PERGUNTAS_PADRAO.mac), PERGUNTAS_PADRAO.mac);
  assert.equal(validarPerguntas([{ texto: 'oi', palavras: [] }], PERGUNTAS_PADRAO.op), PERGUNTAS_PADRAO.op);
});
