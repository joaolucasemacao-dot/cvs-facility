import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campeaoDe, lerRoteiro, maisViral, roteiroDe, roteiroEmTexto } from '../src/lib/campeao.ts';
import type { AnuncioVisto, Empresa } from '../src/lib/espiao.ts';
import { ACOES, calcular, creditosDaAcao, custoDaAcao, usosDe } from '../src/lib/calculadora.ts';
import { creditosDoCliente } from '../src/lib/creditos.ts';
import { contraste } from '../src/lib/site.ts';
import { coresDoApp, TEMAS_APP, temaDoRamo } from '../src/lib/temaApp.ts';
import { faixaDeBytes, tipoDoVideo } from '../src/lib/videos.ts';

const e: Empresa = { nome: 'Cantina Bella', vende: 'pizza', cidade: 'Santos', sabe: '' } as Empresa;
const ad = (x: Partial<AnuncioVisto>): AnuncioVisto => ({ id: '1', pagina: 'P', titulo: '', texto: 'Quer pizza de verdade? Chame agora', dias: 5, versoes: 1, alcance: 0, nota: 10, sinal: 'novo', lugar: 0, midia: 'imagem', link: 'x', ...x } as AnuncioVisto);
test('campeão: o mais visto, com mais versões e mais tempo ganha, e o porquê só tem fato medido', () => {
  const l = [ad({ id: 'a' }), ad({ id: 'b', lugar: 1, versoes: 6, dias: 90, sinal: 'forte', nota: 70 }), ad({ id: 'c', lugar: 4, sinal: 'bom', nota: 30 })];
  assert.equal(maisViral(l)?.id, 'b'); assert.equal(maisViral([]), undefined);
  const c = campeaoDe(l, e, 'pizza')!; assert.match(c.porque.join(' '), /mais visto/); assert.match(c.porque.join(' '), /6 versões/); assert.equal(c.roteiro.length, 4); assert.ok(!/R\$|%|garant/i.test(roteiroEmTexto(c)));
  assert.ok(!campeaoDe([ad({})], e, '')!.porque.some((p) => /mais visto|versões/.test(p)), 'não inventa prova');
});
test('roteiro vindo de fora é limpo e curto', () => { assert.deepEqual(lerRoteiro('x'), []); assert.equal(lerRoteiro(Array(20).fill({ tempo: 'a', faz: 'b'.repeat(900), fala: 'c' })).length, 6); assert.ok(lerRoteiro([{ faz: 'b'.repeat(900) }])[0].faz.length <= 220); assert.match(roteiroDe(e, 'Pizza').roteiro[0].fala, /pizza em Santos/); for (const t of ['Dúvida que todo cliente tem', 'Por que escolher a gente', 'Como funciona o meu trabalho', 'Uma novidade']) assert.ok(!/procurando/.test(roteiroDe(e, t).roteiro[0].fala), t); });
test('calculadora: soma certa, plano cobre o uso com folga, sem divisão por zero', () => {
  const um = calcular({ usos: { resposta: 1000 }, motor: 'haiku', empresas: 5, fixoUS: 10, cotacao: 5, precoBRL: 497 }), a = ACOES[0];
  assert.ok(Math.abs(um.us - 1000 * custoDaAcao(a, 'haiku')) < 1e-9); assert.equal(um.fixoUS, 2); assert.ok(Math.abs(um.totalBRL - (um.us + 2) * 5) < 1e-9); assert.ok(Math.abs(um.lucroBRL + um.totalBRL - 497) < 1e-9);
  for (const t of [0, 1, 2] as const) for (const m of ['haiku', 'sonnet', 'opus'] as const) { const c = calcular({ usos: usosDe(t), motor: m, empresas: 1, fixoUS: 0, cotacao: 5, precoBRL: 497 }); assert.ok(creditosDoCliente(c.plano, 20) >= c.creditos, `${t} ${m}`); }
  const z = calcular({ usos: {}, motor: 'haiku', empresas: 0, fixoUS: 0, cotacao: 5, precoBRL: 0 }); assert.equal(z.us, 0); assert.equal(z.margem, 0); assert.equal(z.plano, 0);
  for (const x of ACOES) { assert.ok(creditosDaAcao(x, 'haiku') >= 1); assert.ok(custoDaAcao(x, 'haiku') < custoDaAcao(x, 'sonnet')); }
  assert.equal(usosDe(1, ['joe']).arte, 0);
});
test('cores do app: todo tema lê bem com letra branca, e o ramo escolhe o tema', () => {
  for (const ramo of ['clínica odontológica', 'cantina italiana', 'imobiliária', 'pet shop', 'barbearia', 'qualquer coisa']) { const v = coresDoApp(ramo, undefined, undefined) as Record<string, string>; assert.ok(contraste(v['--verde'], '#ffffff') >= 4.5, `${ramo} ${v['--verde']}`); }
  for (const cor of ['#ffff00', '#ffffff', '#00ff88', '#ffb3c1']) assert.ok(contraste((coresDoApp('', undefined, cor) as Record<string, string>)['--verde'], '#ffffff') >= 4.5, cor);
  assert.notEqual(temaDoRamo('clínica odontológica'), temaDoRamo('cantina italiana')); assert.ok(TEMAS_APP.length >= 10);
});
test('vídeo: reconhece pelo conteúdo e entende pedaços', () => {
  assert.equal(tipoDoVideo(Buffer.from('\0\0\0\x18ftypisom0000', 'latin1')), 'video/mp4'); assert.equal(tipoDoVideo(Buffer.from('\0\0\0\x18ftypheic0000', 'latin1')), null); assert.equal(tipoDoVideo(Buffer.from('<html><body>aaa')), null);
  assert.deepEqual(faixaDeBytes('bytes=0-', 10), [0, 9]); assert.deepEqual(faixaDeBytes('bytes=-3', 10), [7, 9]); assert.equal(faixaDeBytes('bytes=10-', 10), null); assert.equal(faixaDeBytes('bytes=5-2', 10), null);
});
