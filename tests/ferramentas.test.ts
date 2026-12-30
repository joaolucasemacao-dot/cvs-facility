import test from 'node:test';
import assert from 'node:assert/strict';
import { crc16, lerChavePix, pixCopiaECola } from '../src/lib/pix.ts';
import { cacarGastos, totalPorMes } from '../src/lib/cacaGastos.ts';
import { economizado, falaTempo, tempoPoupado } from '../src/lib/resultado.ts';
import { lerLinkGoogle, notaDe, pedidoAvaliacao, respostaAvaliacao } from '../src/lib/avaliacoes.ts';
import { entenderCobranca, mensagemCobranca, situacao } from '../src/lib/cobranca.ts';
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
  const t = tempoPoupado({ conversations: [conv('whatsapp'), conv('simulacao')] as never, posts: [{ createdAt: '2026-12-03T10:00:00' }] as never, invoices: [], charges: [] }, '2026-12');
  assert.equal(t.minutos, 32); assert.equal(t.itens.length, 2);
  assert.equal(falaTempo(32), '32 min'); assert.equal(falaTempo(150), '2 h 30'); assert.equal(falaTempo(1200), '20 h');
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

test('Cobrar: entende a fala e escreve a mensagem certa', () => {
  const agora = new Date('2026-12-30T10:00:00'); // quarta
  const c = entenderCobranca('cobrar cento e cinquenta reais da Maria Souza até sexta', agora);
  assert.equal(c.valor, 150); assert.equal(c.nome, 'Maria Souza'); assert.equal(c.vence, '2027-01-01');
  const d = entenderCobranca('O João me deve R$ 1.250,90 pelo conserto do portão, vence amanhã', agora);
  assert.equal(d.valor, 1250.9); assert.equal(d.nome, 'João'); assert.equal(d.vence, '2026-12-31'); assert.equal(d.de, 'conserto do portão');
  assert.equal(entenderCobranca('oi tudo bem', agora).valor, 0);
  const b = { customer: 'Maria Souza', description: 'consulta', amount: 1250.5, due: '2026-12-20', status: 'aberta' };
  assert.equal(situacao(b, '2026-12-30'), 'atrasada');
  assert.match(mensagemCobranca(b, 'Loja', '2026-12-30'), /^Oi, Maria!.*Loja\.\nPassando para lembrar do pagamento de R\$ 1\.250,50 \(consulta\), que venceu em 20\/12/);
  assert.match(mensagemCobranca({ ...b, due: '2026-12-30' }, '', '2026-12-30', 'https://mpago.la/x'), /vence hoje\.\nPara pagar.*\nhttps:\/\/mpago\.la\/x$/);
});

test('Ferramentas: cliente antigo mantém o que tinha; rota e pedido apontam a ferramenta certa', () => {
  assert.deepEqual(lerFerramentas(null), ['prospeccao']); assert.deepEqual(lerFerramentas([]), []); assert.deepEqual(lerFerramentas(['cobrar', 'nada']), ['cobrar']);
  assert.equal(ferramentaDaRota('/api/prospeccao/x'), 'prospeccao'); assert.equal(ferramentaDaRota('/api/ai/v1/messages', 'ferramenta:gastos'), 'gastos'); assert.equal(ferramentaDaRota('/api/ai/v1/messages', 'joe'), null);
});
