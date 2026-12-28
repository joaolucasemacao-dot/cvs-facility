// Personagens: corpo sintético conferido, permissão do rosto e da voz, memória autorizada, histórico, link para clientes e Nuance.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/http.ts';
import { Motor } from '../../server/motor/motor.ts';
import { doTar } from '../../server/motor/personagens.ts';
import { Pontes } from '../../server/motor/pontes.ts';
import { criarRotas } from '../../server/motor/rotas.ts';
import { TOKEN, json, start, type Call } from './helpers.ts';

/** um .tar de verdade, só com o retrato */
function tar(nome: string, dado: Buffer) {
  const h = Buffer.alloc(512); h.write(nome); h.write(dado.length.toString(8).padStart(11, '0') + '\0', 124); h.write('ustar', 257);
  return Buffer.concat([h, dado, Buffer.alloc((512 - (dado.length % 512)) % 512), Buffer.alloc(1024)]);
}
const CORPO = tar('retrato.jpg', Buffer.from('uma foto qualquer')), SHA = createHash('sha256').update(CORPO).digest('hex');
const CATALOGO = [{ arquivo: 'corpo-x.cvs', nome: 'Helena', sha256: SHA, descricao: 'd', origem: 'sintético' }];
const erro = (status: number, re?: RegExp) => (e: unknown) => e instanceof HttpError && e.status === status && (!re || re.test(e.message));

function novo(t: { after: (f: () => void) => void }) {
  const pasta = mkdtempSync(join(tmpdir(), 'pers-')), relogio = { t: Date.UTC(2026, 11, 10, 12) };
  const m = new Motor({ pasta, segredo: 'segredo-do-cofre-de-teste', livekit: { url: 'ws://sala', urlInterna: 'ws://sala', chave: 'k', segredo: 's' }, pontes: new Pontes(null), publico: 'https://cvs.example.com', corpos: CATALOGO, buscar: (async () => new Response('{}')) as typeof fetch, agora: () => relogio.t });
  t.after(() => { m.db.close(); rmSync(pasta, { recursive: true, force: true }); });
  const pulso = (vagas = 4) => m.pulso({ id: 'maq1', nome: 'maq1', vagas, medido: {}, sessoes: [] });
  const clone = (nome: string, dono: string) => { const c = m.criarClone('a', dono, { nome, dono, proprio: true, ciente: true, responsavel: true }); m.db.prepare("UPDATE clones SET estado = 'aprovado', ativo = 1, versao = 1 WHERE id = ?").run(c.id); return c.id; };
  const trabalho = async () => (await m.ordens('t:maq1', 0, 0)).filter((x) => x.dado.type === 'assumir').at(-1)!.dado.trabalho as any;
  let n = 0;
  const contar = (tr: { id: string; chave: string }, tipo: string, dado: Record<string, unknown> = {}) => m.receber(tr.id, tr.chave, [{ n: ++n, em: relogio.t, tipo, ...dado }]);
  const helena = () => { m.personagens.instalarCorpo('a', 'Ana', CORPO); return m.clones('a', true).find((c) => c.origem === 'sintetico')!.id; };
  return { m, ps: m.personagens, relogio, pulso, clone, trabalho, contar, helena };
}

test('corpo pronto: só entra o arquivo original, e ele não aparece como clone de gente', (t) => {
  const { m, ps } = novo(t);
  assert.equal(doTar(CORPO, 'retrato.jpg')!.toString(), 'uma foto qualquer');
  assert.equal(ps.corpos('a', 'ana').faltam.length, 1);
  assert.throws(() => ps.instalarCorpo('a', 'Ana', Buffer.concat([CORPO, Buffer.from('x')])), erro(400, /não é um corpo pronto/));
  ps.instalarCorpo('a', 'Ana', CORPO); ps.instalarCorpo('a', 'Ana', CORPO);
  const { corpos, faltam } = ps.corpos('a', 'ana');
  assert.deepEqual([corpos.length, corpos[0].sintetico, faltam.length], [1, true, 0], 'repetir não duplica');
  assert.equal(m.clones('a').length, 0);
  assert.equal(ps.corpos('b', 'ana').corpos.length, 0, 'cada empresa com os seus');
});

test('rosto e voz de gente: só pela própria pessoa ou com permissão, e quem retira para a conversa na hora', async (t) => {
  const { m, ps, pulso, clone, helena } = novo(t); pulso();
  const h = helena(), bia = clone('Bia', 'bia');
  assert.throws(() => ps.salvar('a', 'Caio', 'caio', null, { nome: 'Nina', rosto: bia, voz: h }), erro(403));
  assert.ok(ps.salvar('a', 'Bia', 'bia', null, { nome: 'Nina', rosto: bia, voz: bia }).id, 'com o próprio rosto pode');
  m.mudarClone('a', 'Bia', bia, { permissoes: { usar: ['personagens'] } });
  const p = ps.salvar('a', 'Caio', 'caio', null, { nome: 'Nina', rosto: h, voz: bia });
  const { reuniao } = ps.conversar(ps.personagem('a', p.id), 'Caio', 'caio', undefined);
  m.mudarClone('a', 'Bia', bia, { permissoes: { usar: [] } });
  await new Promise((ok) => setImmediate(ok));
  assert.match(ps.ver(ps.personagem('a', p.id)).impedimento, /voz/);
  assert.ok(m.reuniao('a', reuniao.id).motivo, 'a conversa recebeu ordem de encerrar');
  assert.throws(() => ps.conversar(ps.personagem('a', p.id), 'Caio', 'caio', undefined), erro(409, /voz/));
  await assert.rejects(async () => ps.personagem('b', p.id), erro(404));
});

test('memória: só com autorização, uma para cada pessoa, e desligar apaga', async (t) => {
  const { ps, m, pulso, trabalho, contar, helena, relogio } = novo(t); pulso();
  const h = helena(), id = ps.salvar('a', 'Ana', 'ana', null, { nome: 'Nina', objetivo: 'Vender', contexto: 'Loja', persona: { humor: 'leve' }, rosto: h, voz: h }).id, p = () => ps.personagem('a', id);
  ps.conversar(p(), 'Ana', 'ana', undefined);
  let tr = await trabalho();
  assert.deepEqual([tr.tipo, tr.clone.nome, tr.clone.persona.character, tr.clone.persona.purpose, tr.clone.persona.partner, tr.personagem.lembrar, tr.personagem.conhece, tr.voz_separada], ['conversa', 'Nina', true, 'Vender', 'Ana', false, false, false]);
  assert.match(tr.perfil, /^p-[0-9a-f]{20}$/);
  contar(tr, 'etapa', { etapa: 'na_sala' }); contar(tr, 'user', { text: 'Eu gosto de azul' }); contar(tr, 'memorias', { itens: [{ tipo: 'fato', texto: 'Ana gosta de azul' }] }); contar(tr, 'etapa', { etapa: 'fim', motivo: 'todos_sairam' });
  assert.equal(ps.memorias(p(), 'ana').itens.length, 0, 'sem autorização nada fica');
  ps.autorizar(p(), 'Ana', 'ana', true); relogio.t += 60_000; pulso();
  ps.conversar(p(), 'Ana', 'ana', undefined); tr = await trabalho();
  assert.equal(tr.personagem.conhece, true);
  contar(tr, 'etapa', { etapa: 'na_sala' }); contar(tr, 'memorias', { itens: [{ tipo: 'preferencia', texto: 'Ana gosta de azul' }, { tipo: 'x', texto: 'ana gosta de AZUL' }] }); contar(tr, 'etapa', { etapa: 'fim', motivo: 'todos_sairam' });
  assert.deepEqual(ps.memorias(p(), 'ana').itens.map((i) => [i.tipo, i.texto]), [['preferencia', 'Ana gosta de azul']]);
  assert.deepEqual(ps.memorias(p(), 'caio'), { ligada: false, itens: [] });
  relogio.t += 60_000; pulso(); ps.conversar(p(), 'Ana', 'ana', undefined); tr = await trabalho();
  assert.deepEqual(tr.clone.persona.remembered, ['Ana gosta de azul']);
  assert.deepEqual(ps.autorizar(p(), 'Ana', 'ana', false), { ligada: false, itens: [] });
  assert.equal(ps.historico(p(), 'ana').length, 3); assert.equal(ps.historico(p(), 'caio').length, 0);
  m.receber(tr.id, tr.chave, []);
  ps.apagarHistorico(p(), 'Ana', 'ana'); assert.equal(ps.historico(p(), 'ana').length, 1, 'a que ainda está acontecendo fica');
  await ps.apagar('a', 'Ana', id); assert.throws(p, erro(404));
});

test('liberar: só depois de conversar e avaliar; o link tem limite de gente e morre ao desligar', async (t) => {
  const { ps, pulso, trabalho, contar, helena } = novo(t); pulso();
  const h = helena(), id = ps.salvar('a', 'Ana', 'ana', null, { nome: 'Nina', rosto: h, voz: h, juntos: 1 }).id, p = () => ps.personagem('a', id), notas = { naturalidade: 4, voz: 4, respostas: 5, rapidez: 3 };
  assert.throws(() => ps.liberar('a', 'Ana', id, true, notas), erro(409, /Converse/));
  ps.conversar(p(), 'Ana', 'ana', undefined); const tr = await trabalho(); contar(tr, 'etapa', { etapa: 'na_sala' }); contar(tr, 'etapa', { etapa: 'fim', motivo: 'todos_sairam' });
  assert.throws(() => ps.liberar('a', 'Ana', id, true, {}), erro(400, /quatro notas/));
  const link = ps.liberar('a', 'Ana', id, true, notas).convidar!, convite = link.split('#')[1];
  assert.equal(ps.porConvite(convite)!.id, id);
  const um = ps.conversar(p(), 'Bruno', 'convidado-aaaaaaaa', undefined, 'convidado');
  assert.throws(() => ps.conversar(p(), 'Carla', 'convidado-bbbbbbbb', undefined, 'convidado'), erro(503, /outra pessoa/));
  assert.equal(ps.conversar(p(), 'Bruno', 'convidado-aaaaaaaa', undefined, 'convidado').reuniao.id, um.reuniao.id, 'quem caiu volta para a mesma conversa');
  ps.salvar('a', 'Ana', 'ana', id, { contexto: 'novo' }); assert.equal(ps.ver(p()).liberado, true, 'mudar um texto não tira do ar');
  ps.liberar('a', 'Ana', id, false); assert.equal(ps.porConvite(convite), undefined);
});

async function montar(t: { after: (f: () => unknown) => void }, over: Record<string, unknown> = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'pers-')), chave = 'chave-do-motor-de-teste-0123456789', nuance: { url: string; auth: string; corpo: any }[] = [], estado = { nuance: () => json({ token: 'st_passe', expires_at: '2026-01-01T00:00:00Z' }) };
  const motor = new Motor({ pasta, segredo: 'cofre-de-teste', livekit: { url: 'ws://sala', urlInterna: 'ws://sala', chave: 'k', segredo: 's' }, pontes: new Pontes(null), publico: 'https://cvs.example.com', corpos: CATALOGO, buscar: (async () => new Response('{}')) as typeof fetch });
  const srv = createServer(criarRotas(motor, { cvs: chave, trabalhador: 'trabalhador-de-teste' }, () => undefined));
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const s = await start({ motor: { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, chave }, nuance: { key: 'nk_segredo_do_servidor', base: 'https://nuance.example' }, ...over } as never, async (c: Call) => {
    if (c.url.includes('/motor/')) return fetch(c.url, { method: c.method, headers: c.headers, ...(c.body ? { body: c.body } : {}) });
    if (c.url.startsWith('https://nuance.example')) { nuance.push({ url: c.url, auth: String(new Headers(c.headers).get('authorization')), corpo: JSON.parse(c.body) }); return estado.nuance(); }
    return json({});
  });
  t.after(async () => { await s.close(); srv.closeAllConnections(); srv.close(); motor.db.close(); rmSync(pasta, { recursive: true, force: true }); });
  await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { name: 'Padaria', owner: 'Ana Lima' }, settings: {}, events: [], conversations: [] } }) });
  const pedir = async (metodo: string, p: string, b?: unknown, token = TOKEN) => { const r = await s.api(p, { method: metodo, headers: { Authorization: `Bearer ${token}` }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); return { status: r.status, corpo: await r.json() as any }; };
  const acesso = async (nome: string, papel = 'equipe') => (await pedir('POST', '/api/usuarios', { nome, papel })).corpo.token as string;
  return { ...s, motor, nuance, estado, pedir, acesso };
}

test('Nuance: a chave fica no servidor, a página recebe só o passe e os erros são explicados', async (t) => {
  const m = await montar(t);
  const p = (await m.pedir('POST', '/api/gemeo/personagens', { nome: 'Emma', motor: 'nuance', objetivo: 'Help customers', nuance: { persona_id: 'mira', expressiveness: 1.4 } })).corpo;
  assert.equal((await m.pedir('POST', '/api/gemeo/personagens', { nome: 'X1', motor: 'nuance', nuance: { persona_id: 'emma' } })).status, 400, 'só as três que existem');
  const r = await m.pedir('POST', `/api/gemeo/personagens/${p.id}/nuance`, { camera: true });
  assert.equal(r.corpo.token, 'st_passe');
  const [c] = m.nuance;
  assert.equal(c.url, 'https://nuance.example/session-tokens'); assert.equal(c.auth, 'Bearer nk_segredo_do_servidor');
  assert.deepEqual([c.corpo.personality.persona_id, c.corpo.expressiveness, c.corpo.interface_setup.video.input.camera], ['mira', 1.4, true]);
  assert.match(c.corpo.personality.system_prompt, /You are Emma, an artificial intelligence character/); assert.match(c.corpo.personality.system_prompt, /Help customers/);
  assert.match(c.corpo.end_user_id, /^[0-9a-f]{40}$/); assert.doesNotMatch(c.corpo.end_user_id, /ana/i);
  for (const caminho of ['/api/gemeo/personagens', '/api/status', '/api/credenciais', `/api/gemeo/personagens/${p.id}`]) assert.doesNotMatch(JSON.stringify((await m.pedir('GET', caminho)).corpo), /nk_segredo/, `${caminho} não mostra a chave`);
  assert.doesNotMatch(JSON.stringify(r.corpo), /nk_segredo/);
  m.estado.nuance = () => json({ code: 'credits_spent' }, 429); const sem = await m.pedir('POST', `/api/gemeo/personagens/${p.id}/nuance`, {}); assert.equal(sem.status, 429); assert.match(sem.corpo.mensagem, /créditos/);
  m.estado.nuance = () => json({}, 401); assert.match((await m.pedir('POST', `/api/gemeo/personagens/${p.id}/nuance`, {})).corpo.mensagem, /recusou a chave/);
  const reg = await m.pedir('POST', `/api/gemeo/personagens/${p.id}/registrar`, { comecou: Date.now() - 60_000, linhas: [{ de: 'pessoa', texto: 'Hello' }, { de: 'ela', texto: 'Hi' }], medidas: { rtt: 40 } });
  assert.equal(reg.corpo.linhas, 2); assert.equal((await m.pedir('GET', `/api/gemeo/personagens/${p.id}/conversas`)).corpo[0].linhas, 2);
  assert.equal((await m.pedir('POST', `/api/gemeo/personagens/${p.id}/conversar`)).status, 409, 'cada motor pela sua porta');
});

test('sem chave da Nuance: o app diz o que falta', async (t) => {
  const m = await montar(t, { nuance: { key: '', base: 'https://nuance.example' } });
  assert.equal((await m.pedir('GET', '/api/gemeo/personagens')).corpo.nuance.ligada, false);
  const p = (await m.pedir('POST', '/api/gemeo/personagens', { nome: 'Emma', motor: 'nuance' })).corpo, r = await m.pedir('POST', `/api/gemeo/personagens/${p.id}/nuance`, {});
  assert.equal(r.status, 409); assert.match(r.corpo.mensagem, /NUANCE_API_KEY/); assert.equal(m.nuance.length, 0);
});

test('no app: a conversa e a memória de cada um são só dele; o cliente entra só pelo link', async (t) => {
  const m = await montar(t), bia = await m.acesso('Bia'), caio = await m.acesso('Caio');
  m.motor.pulso({ id: 'maq1', nome: 'maq1', vagas: 5, medido: {}, sessoes: [] }); m.motor.personagens.instalarCorpo('revenda', 'Ana', CORPO);
  const h = m.motor.clones('revenda', true)[0].id, p = (await m.pedir('POST', '/api/gemeo/personagens', { nome: 'Nina', rosto: h, voz: h }, bia)).corpo;
  assert.equal(p.posso, true); assert.equal((await m.pedir('PUT', `/api/gemeo/personagens/${p.id}`, { nome: 'Outra' }, caio)).status, 403);
  const x = await m.pedir('POST', `/api/gemeo/personagens/${p.id}/conversar`, {}, caio);
  assert.equal(x.status, 200); assert.equal((await m.pedir('GET', `/api/gemeo/reunioes/${x.corpo.reuniao.id}`, undefined, caio)).status, 200);
  assert.equal((await m.pedir('GET', `/api/gemeo/reunioes/${x.corpo.reuniao.id}`, undefined, bia)).status, 403, 'nem quem criou lê a conversa do colega');
  assert.equal((await m.pedir('GET', `/api/gemeo/personagens/${p.id}/conversas`, undefined, bia)).corpo.length, 0);
  await m.pedir('POST', `/api/gemeo/personagens/${p.id}/memorias`, { ligada: true }, caio);
  assert.equal((await m.pedir('GET', `/api/gemeo/personagens/${p.id}/memorias`, undefined, bia)).corpo.ligada, false);
  m.motor.db.prepare("UPDATE personagens SET liberado = 1, convite = 'um-convite-bem-comprido-1' WHERE id = ?").run(p.id);
  const porta = async (b: unknown) => { const r = await fetch(`${m.url}/api/gemeo/convite/um-convite-bem-comprido-1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, corpo: await r.json() as any }; };
  const olhar = await porta({}); assert.deepEqual([olhar.corpo.personagem, olhar.corpo.clone, olhar.corpo.entrada], [true, 'Nina', null]);
  const entrou = await porta({ nome: 'Bruno', aparelho: 'aparelho-do-bruno' }); assert.ok(entrou.corpo.entrada.token);
  const conv = (await m.pedir('GET', `/api/gemeo/personagens/${p.id}/conversas`, undefined, bia)).corpo; assert.deepEqual([conv.length, conv[0].com], [1, 'Bruno']);
  assert.equal((await m.pedir('GET', `/api/gemeo/reunioes/${conv[0].id}`, undefined, bia)).status, 200); assert.equal((await m.pedir('GET', `/api/gemeo/reunioes/${conv[0].id}`, undefined, caio)).status, 403);
});

test('avaliação do teste: fica guardada para quem avaliou, e ninguém avalia a conversa do outro', async (t) => {
  const m = await montar(t), bia = await m.acesso('Bia'), caio = await m.acesso('Caio');
  m.motor.pulso({ id: 'maq1', nome: 'maq1', vagas: 5, medido: {}, sessoes: [] }); m.motor.personagens.instalarCorpo('revenda', 'Ana', CORPO);
  const h = m.motor.clones('revenda', true)[0].id, p = (await m.pedir('POST', '/api/gemeo/personagens', { nome: 'Nina', rosto: h, voz: h }, bia)).corpo;
  const rid = (await m.pedir('POST', `/api/gemeo/personagens/${p.id}/conversar`, {}, bia)).corpo.reuniao.id, nota = { medido: { resposta: 1200 }, notas: { rosto: 4 }, observacao: 'boa' };
  assert.equal((await m.pedir('POST', `/api/gemeo/reunioes/${rid}/avaliar`, nota, caio)).status, 403);
  assert.equal((await m.pedir('POST', `/api/gemeo/reunioes/${rid}/avaliar`, nota, bia)).status, 200);
  await m.pedir('POST', `/api/gemeo/reunioes/${rid}/avaliar`, { ...nota, notas: { rosto: 5 } }, bia);
  const dela = (await m.pedir('GET', '/api/gemeo/avaliacoes', undefined, bia)).corpo;
  assert.equal(dela.length, 1, 'avaliar de novo troca a nota'); assert.match(JSON.stringify(dela[0]), /"rosto":5/);
  assert.equal((await m.pedir('GET', '/api/gemeo/avaliacoes', undefined, caio)).corpo.length, 0);
});

test('voltar logo depois de fechar a página: espera o lugar da conversa que está acabando, em vez de recusar', async (t) => {
  const { m, ps, pulso, trabalho, contar, helena } = novo(t); pulso(1);
  const h = helena(), p = ps.salvar('a', 'Ana', 'ana', null, { nome: 'Nina', rosto: h, voz: h });
  ps.conversar(ps.personagem('a', p.id), 'Ana', 'ana', undefined);
  const um = await trabalho(); contar(um, 'etapa', { etapa: 'na_sala' });
  assert.throws(() => ps.conversar(ps.personagem('a', p.id), 'Bia', 'bia', undefined), erro(503, /ocupados/), 'lugar ocupado de verdade continua ocupado');
  const { reuniao } = ps.conversar(ps.personagem('a', p.id), 'Ana', 'ana', undefined);
  assert.equal(reuniao.estado, 'fila');
  assert.throws(() => ps.conversar(ps.personagem('a', p.id), 'Bia', 'bia', undefined), erro(503), 'o lugar que vai vagar já tem dono');
  contar(um, 'etapa', { etapa: 'fim', motivo: 'encerrada' });
  assert.equal(m.reuniao('a', reuniao.id).estado, 'preparando');
});
