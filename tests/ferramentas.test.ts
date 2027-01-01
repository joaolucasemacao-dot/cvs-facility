import test from 'node:test';
import assert from 'node:assert/strict';
import { crc16, lerChavePix, pixCopiaECola } from '../src/lib/pix.ts';
import { cacarGastos, juntarAchados, pedidoDeCorte, porCobrador, totalPorMes } from '../src/lib/cacaGastos.ts';
import { lerLinhas } from '../src/lib/statement.ts';
import { comparar, doMes, economizado, falaTempo, mesAnterior, tempoPoupado } from '../src/lib/resultado.ts';
import { chaveAvaliacao, lerLinkGoogle, notaDe, pedidoAvaliacao, respostaAvaliacao } from '../src/lib/avaliacoes.ts';
import { ferramentaDaRota, lerFerramentas } from '../src/lib/ferramentas.ts';

test('Pix: o código segue o padrão do Banco Central', () => {
  assert.equal(crc16('123456789'), '29B1'); // valor de conferência do CRC-16/CCITT-FALSE
  // exemplo do Manual de Padrões do Pix
  const c = pixCopiaECola({ chave: '123e4567-e12b-12d1-a456-426655440000', nome: 'Fulano de Tal', cidade: 'BRASILIA' });
  assert.equal(c, '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  const v = pixCopiaECola({ chave: '+5513999990000', nome: 'Salão da Conceição & Filhas Beleza', cidade: 'São José dos Campos', valor: 1250.5, id: 'c_ab-12' });
  assert.match(v, /54071250\.50/); assert.match(v, /5925|59\d\d/); assert.match(v, /0505cab12/); assert.doesNotMatch(v, /[ãçé&]/);
  assert.equal(v.slice(-4), crc16(v.slice(0, -4)));
});

test('Pix: entende a chave do jeito que a pessoa digita', () => {
  assert.deepEqual(lerChavePix('(13) 99999-0000'), { tipo: 'celular', chave: '+5513999990000' });
  assert.deepEqual(lerChavePix('+55 13 99999-0000'), { tipo: 'celular', chave: '+5513999990000' });
  assert.deepEqual(lerChavePix('529.982.247-25'), { tipo: 'CPF', chave: '52998224725' });
  assert.deepEqual(lerChavePix('11.222.333/0001-81'), { tipo: 'CNPJ', chave: '11222333000181' });
  assert.deepEqual(lerChavePix('Loja@Exemplo.com'), { tipo: 'e-mail', chave: 'loja@exemplo.com' });
  assert.equal(lerChavePix('123e4567e12b12d1a456426655440000')?.tipo, 'aleatória');
  assert.equal(lerChavePix('123'), null); assert.equal(lerChavePix('111.111.111-11'), null); assert.equal(lerChavePix('minha chave'), null);
});

const L = (date: string, description: string, amount: number) => ({ date, description, amount });
test('Caça-gastos: tarifa, assinatura, dobro e conta que subiu; nada de inventar', () => {
  const a = cacarGastos([
    L('2026-10-05', 'TARIFA PACOTE DE SERVICOS', 39.9), L('2026-11-05', 'TARIFA PACOTE DE SERVICOS', 39.9),
    L('2026-10-08', 'NETFLIX.COM', 55.9), L('2026-11-08', 'NETFLIX.COM', 55.9),
    L('2026-10-10', 'PAGTO VIVO FIBRA', 99.9), L('2026-11-10', 'PAGTO VIVO FIBRA', 139.9),
    L('2026-11-12', 'COMPRA CARTAO POSTO SHELL', 200), L('2026-11-12', 'COMPRA CARTAO POSTO SHELL', 200),
    L('2026-10-01', 'ALUGUEL SALA', 2500), L('2026-11-01', 'ALUGUEL SALA', 2500),
    L('2026-10-20', 'SALARIO ANA', 1800), L('2026-11-20', 'SALARIO ANA', 1800), L('2026-11-22', 'JUROS CHEQUE ESPECIAL', 80),
  ]);
  const de = (t: string) => a.filter((x) => x.tipo === t);
  assert.equal(de('tarifa').length, 2); assert.equal(de('tarifa').find((x) => x.id === 'tarifa:banco')?.valor, 39.9);
  assert.equal(de('assinatura')[0].titulo, 'Netflix'); assert.equal(de('subiu')[0].valor, 40); assert.equal(de('dobro')[0].valor, 200);
  assert.ok(!a.some((x) => /aluguel|ana/i.test(x.titulo)), 'aluguel e salário não são desperdício');
  assert.equal(totalPorMes(a), 175.8); // 39,90 + 40 (juros por mês) + 55,90 + 40
  assert.deepEqual(cacarGastos([]), []);
  assert.ok(!cacarGastos([L('2026-11-08', 'NETFLIX.COM', 55.9)], ['assinatura:netflix']).length, 'o que a pessoa disse que precisa não volta');
});

test('Resultado: só conta o que foi confirmado; mensal soma por mês', () => {
  const r = economizado([{ id: '1', titulo: 'a', valor: 50, mensal: true, de: 'gastos', at: '2026-10-20T10:00:00' }, { id: '2', titulo: 'b', valor: 200, mensal: false, de: 'gastos', at: '2026-12-01T10:00:00' }], new Date('2026-12-15T10:00:00'));
  assert.deepEqual(r, { porMes: 50, total: 350 });
  const conv = (channel: string) => ({ channel, messages: [{ from: 'agente', at: '2026-12-02T10:00:00' }, { from: 'cliente', at: '2026-12-02T10:00:00' }, { from: 'agente', at: '2026-11-02T10:00:00' }] });
  const t = tempoPoupado({ conversations: [conv('whatsapp'), conv('simulacao')] as never, posts: [{ createdAt: '2026-12-03T10:00:00' }] as never, invoices: [] }, '2026-12');
  assert.equal(t.minutos, 32); assert.equal(t.itens.length, 2);
  assert.equal(falaTempo(32), '32 min'); assert.equal(falaTempo(150), '2 h 30 min'); assert.equal(falaTempo(1200), '20 h');
});

test('Avaliações: link só do Google, pedido sem prêmio e resposta educada', () => {
  assert.equal(lerLinkGoogle('g.page/r/abc/review'), 'https://g.page/r/abc/review');
  assert.ok(lerLinkGoogle('https://search.google.com/local/writereview?placeid=XYZ')); assert.ok(lerLinkGoogle('https://maps.app.goo.gl/abc'));
  assert.equal(lerLinkGoogle('https://google.com.golpe.net/x'), null); assert.equal(lerLinkGoogle('https://evilgoogle.com'), null); assert.equal(lerLinkGoogle('oi'), null);
  assert.doesNotMatch(pedidoAvaliacao('Ana Lima', 'Loja', 'https://g.page/r/a'), /desconto|brinde|prêmio|ganh|5 estrelas/i);
  assert.equal(notaDe('Péssimo, demorou demais'), 'ruim'); assert.equal(notaDe('Adorei, sem demora'), 'boa');
  assert.match(respostaAvaliacao('Demorou muito', 'Carlos', 'Loja', '(13) 99999-0000'), /^Carlos, sentimos muito.*99999-0000/);
  assert.match(respostaAvaliacao('Ótimo atendimento', '', 'Loja', ''), /^Obrigado pela avaliação! Que bom que gostou do atendimento/);
});

test('Ferramentas: cliente antigo mantém o que tinha; rota e pedido apontam a ferramenta certa', () => {
  assert.deepEqual(lerFerramentas(null), ['prospeccao']); assert.deepEqual(lerFerramentas([]), []); assert.deepEqual(lerFerramentas(['cobrar', 'gastos', 'anuncios']), ['gastos']);
  assert.equal(ferramentaDaRota('/api/prospeccao/x'), 'prospeccao'); assert.equal(ferramentaDaRota('/api/ai/v1/messages', 'ferramenta:gastos'), 'gastos'); assert.equal(ferramentaDaRota('/api/ai/v1/messages', 'joe'), null);
});

test('Gastos: o que foi cortado e cobrou de novo volta primeiro; pedido pronto; a inteligência não inventa quem cobra', () => {
  const l = [L('2026-10-08', 'NETFLIX.COM', 55.9), L('2026-11-08', 'NETFLIX.COM', 55.9), L('2026-12-08', 'NETFLIX.COM', 55.9), L('2026-12-09', 'TARIFA CESTA', 90)];
  const cortado = [{ chave: 'assinatura:netflix', at: '2026-11-20T10:00:00Z' }];
  const a = cacarGastos(l, ['assinatura:netflix'], cortado);
  assert.equal(a[0].id, 'assinatura:netflix'); assert.ok(a[0].voltou); assert.match(a[0].porque, /08\/12/); assert.match(pedidoDeCorte(a[0]), /valor de volta/);
  assert.ok(!cacarGastos(l.slice(0, 2), ['assinatura:netflix'], cortado).length, 'sem cobrança nova, não volta');
  assert.match(pedidoDeCorte({ tipo: 'assinatura', titulo: 'Zoom', valor: 84.9 }, 'Loja'), /Loja.*cancelar Zoom.*84,90/);
  const cob = porCobrador([...l, L('2026-12-01', 'PAGTO VIVO FIBRA', 139.9)]), ia = (quem: string, v: number) => ({ quem, tipo: 'negociar', titulo: 'Internet Vivo', porque: 'x', fazer: 'y', mensagem: 'z', economia_por_mes: v });
  const j = juntarAchados([], [ia('vivo fibra', 9999), ia('empresa que nao existe', 50)], cob);
  assert.equal(j.length, 1); assert.equal(j[0].valor, 139.9, 'nunca acima do que é cobrado');
  assert.ok(!juntarAchados([], [ia('vivo fibra', 40)], cob, ['assinatura:vivo fibra']).length);
  assert.deepEqual(lerLinhas(['2026-11-03|1.045,90|NETFLIX', 'x', '2026-13-01|5|a', '2026-11-04|-20,00|LOJA | CENTRO']), [{ date: '2026-11-03', description: 'NETFLIX', amount: 1045.9 }, { date: '2026-11-04', description: 'LOJA CENTRO', amount: 20 }]);
});

test('Resultado do mês e avaliações repetidas', () => {
  const c = (stage: string, at: string, channel = 'whatsapp') => ({ channel, stage, updatedAt: at, messages: [{ from: 'cliente', at }, { from: 'agente', at }] });
  assert.deepEqual(doMes({ conversations: [c('fechado', '2026-12-02T10:00:00'), c('novo', '2026-12-03T10:00:00'), c('fechado', '2026-11-02T10:00:00'), c('fechado', '2026-12-02T10:00:00', 'simulacao')] as never }, '2026-12'), { pessoas: 2, fechados: 1, respostas: 2 });
  assert.equal(mesAnterior('2026-01'), '2025-12'); assert.equal(comparar(5, 3, 'novembro'), 'já passou de novembro, que teve 3'); assert.equal(comparar(1, 103, 'dezembro'), 'em dezembro foram 103'); assert.equal(comparar(5, 0, 'novembro'), '');
  assert.equal(chaveAvaliacao({ nome: 'Ana', texto: 'Ótimo!' }), chaveAvaliacao({ nome: 'ana', texto: 'otimo' }));
  assert.equal(lerLinkGoogle('Clínica Sorriso https://maps.app.goo.gl/abc'), 'https://maps.app.goo.gl/abc');
});
