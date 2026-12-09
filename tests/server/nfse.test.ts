import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';
import { focusBody } from '../../server/nfse.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.NFSE_POLL_MS = '5';
process.env.NFSE_POLL_TIMES = '5';

const FOCUS = 'https://homologacao.focus.test';
const focusCfg = (extra: Record<string, unknown> = {}) => ({ focus: { token: 'tok-focus', env: 'homologacao' as const, base: FOCUS, extra } });

const payload = (ref = 'sale:abc123', over: Record<string, unknown> = {}) => ({
  ref, ambiente: 'homologacao',
  prestador: { cnpj: '11.222.333/0001-81', inscricao_municipal: '1234567', codigo_municipio: '3550308', regime: 'simples' },
  tomador: { name: 'Mariana Alves', document: '529.982.247-25', email: 'm@x.com', cep: '01310-100', street: 'Av. Paulista', number: '1000', district: 'Bela Vista', ibgeCode: '3550308' },
  servico: { nationalCode: '041201', lc116Item: '4.12' },
  valores: { servico: 250, deducoes: 0, aliquota_iss: 2, iss: 5, iss_retido: false },
  discriminacao: 'Consulta odontológica de avaliação clínica.', competencia: '2026-12-09', ...over,
});

test('mapeia a nota para o formato da Focus (NFS-e nacional)', () => {
  const b = focusBody(payload() as never, { regime_especial_tributacao: 6 });
  assert.equal(b.cnpj_prestador, '11222333000181');
  assert.equal(b.cpf_tomador, '52998224725');
  assert.equal(b.cnpj_tomador, undefined);
  assert.equal(b.codigo_municipio_emissora, 3550308);
  assert.equal(b.codigo_tributacao_nacional_iss, '041201');
  assert.equal(b.codigo_opcao_simples_nacional, 3);
  assert.equal(b.valor_servico, 250);
  assert.equal(b.data_competencia, '2026-12-09');
  assert.match(String(b.data_emissao), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
  assert.equal(b.regime_especial_tributacao, 6, 'campos extras do contador têm a palavra final');
});

test('emite: consulta antes, envia uma vez, espera autorizar', async () => {
  let posted = 0;
  let consults = 0;
  const s = await start(focusCfg(), (c) => {
    assert.equal(c.headers.authorization, 'Basic ' + Buffer.from('tok-focus:').toString('base64'));
    if (c.method === 'GET' && c.url === `${FOCUS}/v2/nfsen/sale-abc123`) {
      consults++;
      if (!posted) return json({ codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' }, 404);
      return consults < 3 ? json({ status: 'processando_autorizacao' }) : json({ status: 'autorizado', numero: '42', codigo_verificacao: 'AB12', url: 'https://x/danfse' });
    }
    if (c.method === 'POST' && c.url === `${FOCUS}/v2/nfsen?ref=sale-abc123`) {
      posted++;
      const body = JSON.parse(c.body);
      assert.equal(body.descricao_servico, 'Consulta odontológica de avaliação clínica.');
      return json({ status: 'processando_autorizacao', ref: 'sale-abc123' }, 202);
    }
  });
  try {
    const r = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload()) })).json();
    assert.deepEqual([r.status, r.numero, r.codigo_verificacao], ['autorizada', '42', 'AB12']);
    // o app manda de novo (ex.: perdeu a resposta): devolve a mesma nota, sem emitir outra
    const again = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload()) })).json();
    assert.equal(again.numero, '42');
    assert.equal(posted, 1);
  } finally { await s.close(); }
});

test('recusa da prefeitura volta com o motivo; ambiente errado é bloqueado', async () => {
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'GET') return json({}, 404);
    if (c.method === 'POST') return json({ status: 'erro_autorizacao', erros: [{ codigo: 'E0312', mensagem: 'Código de tributação nacional inexistente', correcao: 'Confira o cTribNac' }] });
  });
  try {
    const r = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('sale:zzz')) })).json();
    assert.equal(r.status, 'erro');
    assert.match(r.mensagem, /E0312 — Código de tributação nacional inexistente — Confira o cTribNac/);
    const prod = await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('sale:p', { ambiente: 'producao' })) });
    assert.equal(prod.status, 409);
    assert.match((await prod.json()).mensagem, /PRODUÇÃO/);
    assert.equal((await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('x y z')) })).status, 400);
  } finally { await s.close(); }
});

test('sem resposta da prefeitura: avisa que está processando (não reemitir)', async () => {
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'GET') return json({ status: 'processando_autorizacao' });
  });
  try {
    const r = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('sale:lenta')) })).json();
    assert.equal(r.status, 'processando');
    assert.equal(s.calls.filter((c) => c.method === 'POST').length, 0, 'já existia: não pode emitir de novo');
  } finally { await s.close(); }
});

test('cancelamento exige justificativa e repassa ao emissor', async () => {
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'DELETE' && c.url === `${FOCUS}/v2/nfsen/sale-abc123`) {
      assert.equal(JSON.parse(c.body).justificativa, 'Serviço não foi prestado, cliente desistiu.');
      return json({ status: 'cancelado' });
    }
  });
  try {
    assert.equal((await s.api('/api/nfse/cancelar', { method: 'POST', body: JSON.stringify({ ref: 'sale:abc123', ambiente: 'homologacao', justificativa: 'curta' }) })).status, 400);
    const r = await (await s.api('/api/nfse/cancelar', { method: 'POST', body: JSON.stringify({ ref: 'sale:abc123', ambiente: 'homologacao', justificativa: 'Serviço não foi prestado, cliente desistiu.' }) })).json();
    assert.equal(r.status, 'cancelada');
  } finally { await s.close(); }
});

test('sem conexão com a Focus: erro claro, nada emitido', async () => {
  const s = await start(focusCfg(), () => { throw new TypeError('fetch failed'); });
  try {
    const r = await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('sale:off')) });
    assert.equal(r.status, 502);
    assert.match((await r.json()).mensagem, /Sem conexão com a Focus NFe/);
  } finally { await s.close(); }
});
