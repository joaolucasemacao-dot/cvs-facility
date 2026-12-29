import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alvoDe, ALVOS, bannerValido, daEmpresa, emailHtml, emailsDoTexto, emailValido, escolherEmail, falta, fraseDaOferta, ideiaPadrao, lerLista, mensagemPadrao, quemDe, sugerirAlvos } from '../src/lib/prospeccao.ts';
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
test('o que a empresa contou no áudio vira a oferta, os públicos e o diferencial', () => {
  const lu = quemDe({ tradeName: 'Marmitas da Lu', owner: 'Lu', city: 'Santos', segment: 'Marmitaria', sobre: 'Somos de Santos. Entregamos marmitas caseiras para equipes, com cardápio novo toda semana. Abre de segunda a sexta.' }, { diferenciais: 'Comida feita no dia.' });
  assert.equal(lu.oferta, 'Entregamos marmitas caseiras para equipes, com cardápio novo toda semana');
  const i = ideiaPadrao(lu); assert.equal(i.alvos[0].nome, 'Escritórios e empresas'); assert.ok(i.alvos.every((a) => a.porque.length > 20));
  assert.equal(quemDe({ segment: 'Barbearia' }, { servicos: 'Corte masculino: R$ 45\nBarba - R$ 30\nCorte + barba: R$ 65\nNão atendemos sem hora' }).oferta, 'corte masculino, barba e corte com barba');
  assert.equal(quemDe(undefined).empresa, 'nossa empresa');
});
test('oferta em qualquer jeito de escrever vira uma frase certa', () => {
  assert.deepEqual(['quero vender marmitas', 'Uniformes bordados', 'a gente faz sites.', 'limpamos vidros', 'TI para empresas', ''].map(fraseDaOferta), ['Trabalhamos com marmitas.', 'Trabalhamos com uniformes bordados.', 'A gente faz sites.', 'Limpamos vidros.', 'Trabalhamos com TI para empresas.', '']);
  assert.equal(daEmpresa('Studio Ana'), 'do Studio Ana'); assert.equal(daEmpresa('Barbearia do Zé'), 'da Barbearia do Zé');
});
test('mensagem padrão: completa, com três pontos, do ramo certo e sem nada inventado', () => {
  const q = quemDe({ tradeName: 'Marmitas da Lu', owner: 'Lu', city: 'Santos' }, { diferenciais: 'Comida feita no dia.' });
  const m = mensagemPadrao({ nome: 'Escola Aurora', ramo: 'Escolas e cursos' }, q, 'entregamos marmitas para equipes.', 'empresa');
  assert.match(m.texto, /equipe Escola Aurora![\s\S]*Meu nome é Lu e falo em nome da Marmitas da Lu, de Santos\. Entregamos marmitas para equipes\.[\s\S]*alunos e famílias[\s\S]*comida feita no dia\./i);
  assert.equal(m.texto.match(/^• /gm)?.length, 3); assert.ok(m.texto.split(/\s+/).length >= 110); assert.doesNotMatch(m.texto, /site de vocês|R\$|%/);
  // quem quer oferecer outra coisa recebe a mensagem daquela coisa
  const outra = mensagemPadrao({ nome: 'Escola Aurora', ramo: 'Escolas e cursos' }, q, 'uniformes bordados', 'empresa');
  assert.match(outra.texto, /Trabalhamos com uniformes bordados\./); assert.match(outra.assunto, /marca/); assert.doesNotMatch(outra.texto, /Comida boa/);
  for (const a of ALVOS) assert.ok(mensagemPadrao({ nome: 'X', ramo: a.nome }, q, '', 'empresa').texto.includes(a.vive));
  assert.equal(falta(180), '3 minutos'); assert.equal(falta(60), '1 minuto'); assert.equal(falta(20), 'menos de 1 minuto');
});
test('e-mail com banner: lista de verdade, texto protegido e o banner no lugar escolhido', () => {
  const q = quemDe({ tradeName: 'Lu & Cia', owner: 'Lu', phone: '(13) 99999-0000' });
  const h = emailHtml('Olá, <b>Ana</b>!\n\nAjudamos:\n\n• Um\n• Dois\n\nFim.', q, { img: 'cid:banner', onde: 'fim' });
  assert.match(h, /&lt;b&gt;Ana/); assert.match(h, /<ul[^>]*><li[^>]*>Um<\/li><li[^>]*>Dois<\/li><\/ul>/); assert.match(h, /Lu &amp; Cia/); assert.ok(h.indexOf('cid:banner') > h.indexOf('Fim.'));
  assert.ok(!emailHtml('Oi', q).includes('<img'));
  assert.ok(bannerValido('data:image/jpeg;base64,/9j/4AAQ')); for (const x of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://x.com/a.png', 'data:image/png;base64,/9j/4AAQ', null]) assert.ok(!bannerValido(x));
});

test('página com bloco gigante sem espaços não trava a leitura de e-mails', () => {
  const t0 = performance.now();
  for (const lixo of ['a'.repeat(400_000), 'a.'.repeat(200_000), 'a@'.repeat(200_000), 'a@b.'.repeat(100_000)]) emailsDoTexto(lixo);
  assert.ok(performance.now() - t0 < 2000, `levou ${Math.round(performance.now() - t0)} ms`);
  assert.deepEqual(emailsDoTexto(`${'x'.repeat(100_000)} fale com contato@clinica.com.br`), ['contato@clinica.com.br']);
});
