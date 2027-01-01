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

test('nota autorizada traz PDF (DANFSe), link do portal e XML (o XML vem pelo servidor, com o token)', async () => {
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'GET' && c.url === `${FOCUS}/v2/nfsen/sale-doc1`) return json({ status: 'autorizado', numero: '77', codigo_verificacao: 'XYZ9', data_emissao: '2026-12-10T10:00:00-03:00', url: 'https://www.nfse.gov.br/consulta/77', url_danfse: 'https://focus.test/danfse/77.pdf', caminho_xml_nota_fiscal: '/arquivos/77.xml' });
    if (c.method === 'GET' && c.url === `${FOCUS}/arquivos/77.xml`) {
      assert.equal(c.headers.authorization, 'Basic ' + Buffer.from('tok-focus:').toString('base64'));
      return new Response('<NFSe><numero>77</numero></NFSe>', { status: 200, headers: { 'content-type': 'application/xml' } });
    }
    if (c.method === 'GET' && c.url === `${FOCUS}/v2/nfsen/sale-semxml`) return json({ codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' }, 404);
  });
  try {
    const r = await (await s.api('/api/nfse/sale:doc1')).json();
    assert.deepEqual([r.status, r.numero, r.url_danfse, r.url_portal, r.tem_xml], ['autorizada', '77', 'https://focus.test/danfse/77.pdf', 'https://www.nfse.gov.br/consulta/77', true]);
    const x = await s.api('/api/nfse/sale:doc1/xml');
    assert.equal(x.status, 200);
    assert.match(x.headers.get('content-disposition') ?? '', /nfse-sale-doc1\.xml/);
    assert.equal(await x.text(), '<NFSe><numero>77</numero></NFSe>');
    assert.equal((await s.api('/api/nfse/sale:semxml/xml')).status, 404);
    assert.equal((await fetch(s.url + '/api/nfse/sale:doc1/xml')).status, 401, 'sem token do app, nada');
  } finally { await s.close(); }
});

test('testar conexão: token aceito (404 da consulta) ou recusado (401), sem expor o token', async () => {
  let tokenBom = true;
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'GET' && c.url.startsWith(`${FOCUS}/v2/nfsen/cvs-teste-de-conexao-`)) return tokenBom ? json({ codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' }, 404) : json({ codigo: 'nao_autorizado', mensagem: 'Token inválido' }, 401);
  });
  try {
    let r = await (await s.api('/api/nfse/testar')).json();
    assert.equal(r.ok, true); assert.match(r.mensagem, /homologação/);
    tokenBom = false;
    r = await (await s.api('/api/nfse/testar')).json();
    assert.equal(r.ok, false); assert.match(r.mensagem, /recusou o token/);
    assert.ok(!JSON.stringify(r).includes('tok-focus'));
  } finally { await s.close(); }
  const sem = await start({});
  try { assert.equal((await (await sem.api('/api/nfse/testar')).json()).ok, false); } finally { await sem.close(); }
});

test('nota negada vira erro com o motivo e tudo fica no histórico fiscal (auditoria)', async () => {
  const s = await start(focusCfg(), (c) => {
    if (c.method === 'GET' && c.url === `${FOCUS}/v2/nfsen/sale-neg`) return json({ codigo: 'nao_encontrado' }, 404);
    if (c.method === 'POST') return json({ status: 'negado', erros: [{ codigo: 'E0312', mensagem: 'Código de tributação nacional inexistente', correcao: 'Use um código válido da lista nacional' }] });
  });
  try {
    const r = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(payload('sale:neg')) })).json();
    assert.equal(r.status, 'erro');
    assert.match(r.mensagem, /E0312 — Código de tributação nacional inexistente — Use um código válido/);
    const h = await (await s.api('/api/nfse/historico')).json();
    assert.equal(h.linhas[0].acao, 'emitir'); assert.equal(h.linhas[0].resultado, 'erro'); assert.equal(h.linhas[0].ref, 'sale-neg');
    assert.ok(!JSON.stringify(h).includes('tok-focus'));
  } finally { await s.close(); }
});

test('CNPJ novo, com letras, vai inteiro para o emissor (empresa e cliente)', () => {
  const b = focusBody({ ...payload(), prestador: { cnpj: '12.ABC.345/01DE-35', codigo_municipio: '3550308', regime: 'simples' }, tomador: { name: 'Nova Ltda', document: '12abc34501de35' } } as never, {});
  assert.equal(b.cnpj_prestador, '12ABC34501DE35'); assert.equal(b.cnpj_tomador, '12ABC34501DE35'); assert.equal(b.cpf_tomador, undefined);
});
