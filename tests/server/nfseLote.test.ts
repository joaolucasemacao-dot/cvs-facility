// O Hamilton contra um emissor que aplica as regras oficiais: todas as notas de uma vez, sem repetir e consertando o que dá.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';
import { emissorFalso, esquema, regras, type Cidade, type OpcoesEmissor } from './emissorFalso.ts';
process.env.NODE_ENV = 'test'; process.env.NFSE_POLL_MS = '4'; process.env.NFSE_POLL_TIMES = '30'; process.env.NFSE_POR_MINUTO = '100000';
const { focusBody, dataDeEmissao, consertoPara } = await import('../../server/nfse.ts');
import { classificar } from '../../src/lib/servicosNota.ts';

const BASE = 'https://homologacao.focus.test', hoje = dataDeEmissao().slice(0, 10);
const cpf = (i: number) => { const b = String(100000000 + i * 7919).slice(0, 9), d = (s: string) => { let t = 0; for (let k = 0; k < s.length; k++) t += Number(s[k]) * (s.length + 1 - k); const r = (t * 10) % 11; return r === 10 ? 0 : r; }; const a = d(b); return b + a + d(b + a); };
const nota = (i: number, over: Record<string, unknown> = {}, regime = 'simples', codigo = '041201') => {
  const c = classificar(codigo)!;
  return { ref: `sale:v${i}`, ambiente: 'homologacao', prestador: { cnpj: '11.222.333/0001-81', inscricao_municipal: '1234567', codigo_municipio: '3550308', regime }, tomador: { name: `Cliente ${i}`, document: cpf(i), email: `c${i}@x.com` },
    servico: { nationalCode: codigo, lc116Item: '4.12', nbs: c.nbs }, ibscbs: { situacao: c.situacao, classe: c.classe, indicador: c.indicador }, valores: { servico: 100 + i, aliquota_iss: 2, iss_retido: false }, discriminacao: 'Limpeza dental com profilaxia.', competencia: hoje, ...over };
};
const subir = async (o: Partial<OpcoesEmissor> = {}) => { const em = emissorFalso({ base: BASE, token: 'tok', ...o }); const s = await start({ focus: { token: 'tok', env: 'homologacao' as const, base: BASE, extra: {} } }, (c) => em.tratar(c) ?? json({}, 404)); return { em, s }; };
type Lote = { total: number; prontas: number; erros: number; faltam: number; itens: { ref: string; estado: string; resultado: { status: string; numero?: string; mensagem?: string; consertos?: string[] } | null }[]; recusadas?: { ref: string; mensagem: string }[] };
const mandar = async (s: Awaited<ReturnType<typeof subir>>['s'], notas: unknown[]) => (await (await s.api('/api/nfse/lote', { method: 'POST', body: JSON.stringify({ notas }) })).json()) as Lote & { lote: string };
const esperar = async (s: Awaited<ReturnType<typeof subir>>['s'], ms = 8000) => { const t = Date.now(); for (;;) { const r = (await (await s.api('/api/nfse/lote')).json()) as Lote; if (!r.faltam || Date.now() - t > ms) return r; await new Promise((k) => setTimeout(k, 15)); } };

test('a nota passa no esquema e nas regras oficiais em todos os regimes', () => {
  const erros: string[] = [];
  for (const regime of ['mei', 'simples', 'presumido', 'real']) for (const cod of ['041201', '060101', '171401', '010101', '100501', '140101', '080201']) for (const t of [undefined, { name: 'Empresa X', document: '11.444.777/0001-61', cep: '01310-100', street: 'Av. Paulista', number: '', district: 'Bela Vista', ibgeCode: '3550308' }, { name: 'Ana', document: '529.982.247-25', street: 'Rua A', cep: '' }]) for (const retido of [false, true]) {
    if (retido && (!t || regime === 'mei')) continue;
    const b = focusBody(nota(1, { ...(t === undefined ? { tomador: null } : { tomador: t }), valores: { servico: 180.5, aliquota_iss: 3, iss_retido: retido } }, regime, cod) as never, {});
    for (const x of [...esquema(b), ...regras(b, retido && regime !== 'simples' ? { ativa: true } : {}, Date.now())]) erros.push(`${regime} ${cod} ${t ? 'com' : 'sem'} cliente ${retido ? 'retido' : ''}: ${x}`);
  }
  assert.deepEqual([...new Set(erros)], []);
});
test('o emissor exigente pega a nota do jeito antigo (prova que o teste é de verdade)', () => {
  const b = focusBody(nota(1) as never, {}); delete b.finalidade_emissao; delete b.regime_tributario_simples_nacional; delete b.percentual_total_tributos_simples_nacional; b.logradouro_tomador = 'Rua A';
  assert.deepEqual(esquema(b).map((x) => x.split(' ')[0]), ['finalidade_emissao', 'endereço', 'cep_tomador', 'totTrib:']); assert.match(regras(b, {}, Date.now()).join(), /E0166/);
});
test('à noite a nota sai com a data de Brasília, não com a do servidor', () => {
  assert.equal(dataDeEmissao(Date.parse('2027-02-01T01:30:00Z')), '2027-01-31T22:29:00-03:00');
  assert.equal(focusBody(nota(1, { competencia: '2099-01-01' }) as never, {}).data_competencia, hoje);
});
test('40 notas com um toque: todas autorizadas, cada uma uma vez', async () => {
  const { em, s } = await subir({ demora: 2 });
  try {
    const l = await mandar(s, Array.from({ length: 40 }, (_, i) => nota(i))); assert.equal(l.total, 40);
    await mandar(s, Array.from({ length: 40 }, (_, i) => nota(i))); // tocou de novo sem querer
    const um = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(nota(3)) })).json(); assert.ok(['processando', 'autorizada'].includes(um.status));
    const r = await esperar(s); assert.deepEqual([r.prontas, r.erros, r.faltam], [40, 0, 0]);
    assert.equal(em.estat.autorizadas, 40); assert.equal(em.estat.posts, 40); assert.equal(new Set(r.itens.map((x) => x.resultado?.numero)).size, 40);
  } finally { await s.close(); }
});
test('internet caindo e emissor pedindo calma: nada se perde nem se repete', async () => {
  const { em, s } = await subir({ demora: 1, porMinuto: 12, cai: (n) => n % 7 === 0 });
  try { await mandar(s, Array.from({ length: 20 }, (_, i) => nota(i))); const r = await esperar(s, 20000); assert.deepEqual([r.prontas, r.erros], [20, 0]); assert.equal(em.estat.autorizadas, 20); assert.ok(em.estat.barrados > 0); } finally { await s.close(); }
});
test('conserta sozinho o que a cidade pede ou proíbe, e aprende', async () => {
  const casos: [string, Cidade, string, string[]][] = [['simples', { im: 'proibe' }, '041201', ['sem_im']], ['presumido', { ativa: false }, '041201', ['aliquota']], ['simples', { semReforma: true, im: 'proibe' }, '060101', ['sem_im', 'sem_ibscbs']]];
  for (const [regime, cidade, cod, quer] of casos) {
    const { em, s } = await subir({ cidade });
    try {
      await mandar(s, [nota(1, {}, regime, cod)]); let r = await esperar(s); assert.deepEqual(r.itens[0].resultado?.consertos, quer, JSON.stringify(r.itens[0]));
      const antes = em.estat.posts; await mandar(s, [nota(2, {}, regime, cod), nota(3, {}, regime, cod)]); r = await esperar(s); assert.equal(r.prontas, 2); assert.equal(em.estat.posts - antes, 2, 'já sai certa de primeira');
      const e = await (await s.api('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(nota(9, {}, regime, cod)) })).json(); assert.equal(e.status, 'autorizada');
    } finally { await s.close(); }
  }
});
test('cliente com CPF errado não trava os outros; corrigiu, sai', async () => {
  const { em, s } = await subir();
  try {
    await mandar(s, [nota(1), nota(2, { tomador: { name: 'Zé', document: '11111111112' } }), nota(3)]); let r = await esperar(s); assert.deepEqual([r.prontas, r.erros], [2, 1]); assert.match(r.itens.find((x) => x.estado === 'erro')!.resultado!.mensagem!, /E0206/);
    await mandar(s, [nota(2)]); r = await esperar(s); assert.equal(r.prontas, 1); assert.equal(em.estat.autorizadas, 3);
  } finally { await s.close(); }
});
test('pedido malfeito é recusado sem chegar no emissor', async () => {
  const { em, s } = await subir();
  try {
    const l = await mandar(s, [nota(1, { valores: { servico: -5 } }), nota(2, { servico: { nationalCode: '12' } }), nota(3, { ref: "x'; DROP TABLE nfse_fila;--" }), null, nota(4, { prestador: { cnpj: '1', codigo_municipio: '3550308', regime: 'mei' } })]); assert.equal(l.recusadas!.length, 5); assert.equal(em.estat.pedidos, 0);
    assert.equal((await s.api('/api/nfse/lote', { method: 'POST', body: '{"notas":[]}' })).status, 400); assert.equal((await s.api('/api/nfse/lote', { method: 'POST', body: JSON.stringify({ notas: Array(301).fill(nota(1)) }) })).status, 400);
    assert.equal((await s.api('/api/nfse/lote', { method: 'POST', body: JSON.stringify({ notas: [nota(1, { ambiente: 'producao' })] }) })).status, 409);
  } finally { await s.close(); }
});
test('conserto nunca mexe em valor, cliente ou serviço', () => {
  for (const m of ['E0206 — CPF do tomador inválido', 'E0310 — código não existe', 'E0188', 'E0100', 'erro qualquer']) assert.equal(consertoPara(m, nota(1) as never, new Set()), null, m);
  assert.equal(consertoPara('E0240 CEP', nota(1, { tomador: { document: '11444777000161' } }) as never, new Set()), null); assert.equal(consertoPara('E0120', nota(1) as never, new Set(['sem_im'])), null);
});
