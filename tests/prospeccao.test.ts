import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alvoDe, ALVOS, emailsDoTexto, emailValido, escolherEmail, falta, lerLista, mensagemPadrao, sugerirAlvos } from '../src/lib/prospeccao.ts';
import { creditosDe, creditosDoCliente } from '../src/lib/creditos.ts';

test('créditos: US$ 20 = 20.000, e o cliente recebe um pouco menos', () => {
  assert.equal(creditosDe(20), 20000);
  assert.equal(creditosDoCliente(20), 16000);
  assert.equal(creditosDoCliente(20, 10), 18000);
  assert.equal(creditosDoCliente(0.5, 0), 500);
});
test('e-mails: acha os escondidos no HTML e descarta imagens, exemplos e caixas que não servem', () => {
  const h = '<a href="mailto:Contato%40padaria.com.br">x</a> vendas&#64;padaria.com.br logo@2x.png seu@email.com noreply@padaria.com.br a@sentry.io foo@exemplo.com.br';
  assert.deepEqual(emailsDoTexto(h), ['contato@padaria.com.br', 'vendas@padaria.com.br', 'a@sentry.io'].filter(emailValido));
  assert.equal(escolherEmail(['a@agencia.com', 'joao@padaria.com.br', 'contato@padaria.com.br', 'x@gmail.com'], 'https://www.padaria.com.br', 'empresa'), 'contato@padaria.com.br');
  assert.equal(escolherEmail(['contato@padaria.com.br', 'x@gmail.com'], 'https://www.padaria.com.br', 'gmail'), 'x@gmail.com');
  assert.equal(escolherEmail(['contato@padaria.com.br'], '', 'gmail'), '');
});
test('lista colada: nomes, repetidos e formatos diferentes', () => {
  assert.deepEqual(lerLista('Ana Souza, ana@gmail.com\nCarlos <carlos@x.com.br>\nana@gmail.com\nsem email\nmaria.silva@hotmail.com'), [
    { nome: 'Ana Souza', email: 'ana@gmail.com' }, { nome: 'Carlos', email: 'carlos@x.com.br' }, { nome: 'Maria Silva', email: 'maria.silva@hotmail.com' }]);
  assert.equal(lerLista('a1@x.com; b2@x.com, c3@x.com').length, 3);
});
test('sugestões combinam com o ramo e existem na lista', () => {
  for (const r of ['Clínica odontológica', 'Barbearia', 'agência de marketing', 'marmitas', 'qualquer coisa', '']) { const s = sugerirAlvos(r); assert.ok(s.length >= 4); for (const x of s) assert.ok(ALVOS.some((a) => a.nome === x)); }
  assert.ok(!sugerirAlvos('Clínica odontológica').includes('Clínicas e consultórios'));
  assert.equal(alvoDe('hoteis')?.id, 'hoteis'); assert.equal(alvoDe('Salões e barbearias')?.id, 'saloes'); assert.equal(alvoDe('gráficas'), null);
});
test('mensagem padrão e tempo estimado', () => {
  const m = mensagemPadrao({ nome: 'Escola Aurora' }, { empresa: 'Marmitas da Lu', dono: 'Lu', cidade: 'Santos', telefone: '', faz: '' }, 'entregamos marmitas para equipes.', 'empresa');
  assert.match(m.texto, /Escola Aurora[\s\S]*Lu, da Marmitas da Lu, em Santos\. Entregamos marmitas para equipes\./);
  assert.equal(falta(180), '3 minutos'); assert.equal(falta(60), '1 minuto'); assert.equal(falta(20), 'menos de 1 minuto');
});

test('página com bloco gigante sem espaços não trava a leitura de e-mails', () => {
  const t0 = performance.now();
  for (const lixo of ['a'.repeat(400_000), 'a.'.repeat(200_000), 'a@'.repeat(200_000), 'a@b.'.repeat(100_000)]) emailsDoTexto(lixo);
  assert.ok(performance.now() - t0 < 2000, `levou ${Math.round(performance.now() - t0)} ms`);
  assert.deepEqual(emailsDoTexto(`${'x'.repeat(100_000)} fale com contato@clinica.com.br`), ['contato@clinica.com.br']);
});
