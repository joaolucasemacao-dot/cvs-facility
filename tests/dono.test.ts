import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agenteDaOrigem, estimativaMensalUS, familiaDe, precoParaMargem, resultado } from '../src/lib/dono.ts';

test('painel do dono: lucro, margem e preço para a margem', () => {
  const r = resultado({ mensalidade: 497, outrosCustos: 60 }, 137);
  assert.deepEqual([r.receita, r.custo, r.lucro], [497, 197, 300]);
  assert.equal(Math.round(r.margem! * 100), 60);
  assert.equal(resultado({ mensalidade: 0, outrosCustos: 10 }, 5).margem, null);
  assert.ok(resultado({ mensalidade: 100, outrosCustos: 50 }, 80).lucro < 0, 'prejuízo aparece negativo');
  assert.equal(precoParaMargem(300, 0.7), 1000);
  assert.equal(precoParaMargem(301, 0.7), 1010, 'arredonda para cima de 10 em 10');
});

test('estimativa: Haiku no Joe derruba o custo (Joe é ~70% do gasto)', () => {
  assert.equal(estimativaMensalUS('pequena', 'opus', 'opus'), 46);
  assert.equal(estimativaMensalUS('media', 'sonnet', 'sonnet'), 80.5);
  const haiku = estimativaMensalUS('media', 'opus', 'haiku');
  assert.ok(haiku < 52 && haiku > 48, `média Opus + Joe Haiku ≈ US$ 51 (deu ${haiku})`);
  assert.equal(familiaDe('claude-haiku-5-5'), 'haiku');
  assert.equal(familiaDe('claude-sonnet-5-5'), 'sonnet');
  assert.equal(familiaDe(''), 'opus');
});

test('consumo separado por agente', () => {
  assert.equal(agenteDaOrigem('joe-whatsapp'), 'joe');
  assert.equal(agenteDaOrigem('app:mac'), 'mac');
  assert.equal(agenteDaOrigem('aparelho:app:finn'), 'finn');
  assert.equal(agenteDaOrigem('jesse-imagem'), 'mac-imagem');
  assert.equal(agenteDaOrigem('app'), 'outros');
});
