// Motor de Reuniões: agenda, conflito, capacidade, fila, quedas, isolamento e consentimento (sem vídeo: isso é provado à parte).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../../server/http.ts';
import { Motor, type Opcoes } from '../../server/motor/motor.ts';
import { Pontes, lerLink, type Provedor } from '../../server/motor/pontes.ts';

const MIN = 60_000, HORA = 60 * MIN;

function novo(t: { after: (f: () => void) => void }, provedor: Provedor | null = null, buscar: typeof fetch = (async () => new Response('{}')) as typeof fetch) {
  const pasta = mkdtempSync(join(tmpdir(), 'motor-')), relogio = { t: Date.UTC(2026, 11, 10, 12) };
  const o: Opcoes = { pasta, segredo: 'segredo-do-cofre-de-teste', livekit: { url: 'ws://sala', urlInterna: 'ws://sala', chave: 'k', segredo: 's' }, pontes: new Pontes(provedor, buscar), publico: 'https://cvs.example.com', buscar, agora: () => relogio.t };
  const m = new Motor(o);
  t.after(() => { m.db.close(); rmSync(pasta, { recursive: true, force: true }); });
  const pronto = (cliente: string, nome: string) => {
    const c = m.criarClone(cliente, 'dono', { nome, proprio: true, ciente: true, responsavel: true });
    m.db.prepare("UPDATE clones SET estado = 'aprovado', ativo = 1, versao = 1 WHERE id = ?").run(c.id);
    return c.id;
  };
  const pulso = (id: string, vagas: number, sessoes: string[] = [], saindo = false, guardados: string[] = []) => m.pulso({ id, nome: id, vagas, medido: {}, sessoes, saindo, guardados });
  /** o trabalho que o trabalhador recebeu por último */
  const trabalho = async (id: string) => { const o2 = await m.ordens(`t:${id}`, 0, 0); return o2.filter((x) => x.dado.type === 'assumir').at(-1)!.dado.trabalho as { id: string; chave: string; reuniao: string; linhas: unknown[]; clone: { id: string } }; };
  let n = 0;
  const contar = (tr: { id: string; chave: string }, tipo: string, dado: Record<string, unknown> = {}) => m.receber(tr.id, tr.chave, [{ n: ++n, em: relogio.t, tipo, ...dado }]);
  return { m, relogio, pasta, pronto, pulso, trabalho, contar, reabrir: () => new Motor(o) };
}
const erro = (status: number, re?: RegExp) => (e: unknown) => e instanceof HttpError && e.status === status && (!re || re.test(e.message));

test('consentimento: sem as três confirmações não existe clone, e a frase muda a cada pessoa', (t) => {
  const { m } = novo(t);
  for (const falta of ['proprio', 'ciente', 'responsavel']) assert.throws(() => m.criarClone('a', 'dono', { nome: 'Ana', proprio: true, ciente: true, responsavel: true, [falta]: false }), erro(400));
  const frases = new Set(Array.from({ length: 6 }, () => m.criarClone('a', 'dono', { nome: 'Ana', proprio: true, ciente: true, responsavel: true }).textos.autorizacao));
  assert.ok(frases.size > 1);
  assert.match([...frases][0], /^Eu, Ana, autorizo a CVS/);
});

test('só clone testado, aprovado e ativo vai a reuniões', (t) => {
  const { m, relogio, pulso } = novo(t);
  pulso('maq1', 2);
  const c = m.criarClone('a', 'dono', { nome: 'Ana', proprio: true, ciente: true, responsavel: true });
  const pedir = () => m.agendar('a', 'dono', { clone: c.id, inicio: relogio.t + HORA });
  assert.equal((pedir() as { codigo: string }).codigo, 'nao_aprovado');
  assert.throws(() => m.ativar('a', 'dono', c.id, true), erro(409));
  assert.throws(() => m.aprovar('a', 'dono', c.id, {}), erro(409));
  assert.throws(() => m.testar('a', 'dono', c.id, undefined), erro(409));
  m.db.prepare("UPDATE clones SET estado = 'pronto', relatorio = ? WHERE id = ?").run(JSON.stringify({ em: relogio.t }), c.id);
  assert.throws(() => m.aprovar('a', 'dono', c.id, {}), erro(409, /sala de testes/), 'aprovar exige ter conversado com ele');
  m.db.prepare("INSERT INTO reunioes (id, cliente, clone, tipo, titulo, plataforma, link, entrada, inicio, fim, fuso, modo, estado, convite, criado_em, comecou_em) VALUES ('x','a',?,'teste','t','cvs','','sala',1,2,'UTC','autonomo','concluida','c',1,?)").run(c.id, relogio.t + 1);
  m.aprovar('a', 'dono', c.id, { semelhanca: 5, voz: 9 });
  assert.equal((pedir() as { codigo: string }).codigo, 'desativado', 'aprovar não liga sozinho');
  m.ativar('a', 'dono', c.id, true);
  assert.equal(pedir().aceita, true);
  const av = m.verClone(m.clone('a', c.id)).avaliacao as unknown as { semelhanca: number; voz: null };
  assert.deepEqual([av.semelhanca, av.voz], [5, null]);
});

test('conflito: o mesmo clone não entra em duas reuniões no mesmo horário, e o aviso traz as saídas', (t) => {
  const { m, relogio, pronto, pulso } = novo(t);
  pulso('maq1', 3);
  const ana = pronto('a', 'Ana'), bia = pronto('a', 'Bia'), ini = relogio.t + 2 * HORA;
  assert.equal(m.agendar('a', 'dono', { clone: ana, titulo: 'Vendas', inicio: ini, minutos: 60 }).aceita, true);
  const r = m.agendar('a', 'dono', { clone: ana, inicio: ini + 30 * MIN, minutos: 60 });
  assert.equal(r.aceita, false);
  if (r.aceita || !('com' in r)) return assert.fail();
  assert.match(r.motivo, /Ana já tem “Vendas”/);
  assert.deepEqual(r.outros, [{ id: bia, nome: 'Bia' }]);
  assert.ok(r.livre! >= ini + 60 * MIN && r.livre! < ini + 75 * MIN, 'o primeiro horário livre, logo que a outra termina');
  const nova = m.agendar('a', 'dono', { clone: ana, inicio: r.livre!, minutos: 60 });
  if (!nova.aceita) return assert.fail();
  const mudar = m.disponibilidade('a', ana, ini + 30 * MIN, 60, nova.reuniao.id);
  assert.equal('livre' in mudar && mudar.livre, r.livre, 'a reunião que está mudando não ocupa o próprio horário');
  assert.equal(m.agendar('a', 'dono', { clone: bia, inicio: ini, minutos: 60 }).aceita, true, 'outro clone pode');
  assert.equal(m.agendar('a', 'dono', { clone: ana, inicio: r.livre! + 60 * MIN, minutos: 30 }).aceita, true, 'emendar uma na outra pode');
});

test('capacidade: nunca aceita além das vagas, e libera ao ligar outro servidor', (t) => {
  const { m, relogio, pronto, pulso } = novo(t);
  const [x, y, z] = [pronto('a', 'Ana'), pronto('b', 'Bruno'), pronto('c', 'Caio')], ini = relogio.t + HORA;
  assert.equal((m.agendar('a', 'd', { clone: x, inicio: ini }) as { codigo: string }).codigo, 'sem_servidor');
  assert.equal(m.reunioes('a').length, 0, 'recusada não fica na agenda');
  pulso('maq1', 2);
  assert.equal(m.agendar('a', 'd', { clone: x, inicio: ini }).aceita, true);
  assert.equal(m.agendar('b', 'd', { clone: y, inicio: ini }).aceita, true);
  assert.equal((m.agendar('c', 'd', { clone: z, inicio: ini }) as { codigo: string }).codigo, 'capacidade');
  assert.equal(m.agendar('c', 'd', { clone: z, inicio: ini + HORA }).aceita, true);
  pulso('maq2', 1);
  assert.equal(m.disponibilidade('c', z, ini, 60).pode, true);
});

test('capacidade: o servidor que reinicia não conta duas vezes, nem na hora nem para os próximos dias', (t) => {
  const { m, relogio, pronto, pulso } = novo(t);
  const [x, y] = [pronto('a', 'Ana'), pronto('b', 'Bruno')], amanha = relogio.t + 20 * HORA;
  for (const vez of ['aaaaaaaa', 'bbbbbbbb', 'cccccccc']) { pulso(`t-0123456789ab-${vez}`, 1); assert.equal(m.capacidade().vagas, 1); relogio.t += 5000; }
  assert.equal(m.agendar('a', 'd', { clone: x, inicio: amanha }).aceita, true);
  assert.equal((m.agendar('b', 'd', { clone: y, inicio: amanha }) as { codigo: string }).codigo, 'capacidade');
  relogio.t += HORA; // tudo desligado: vale a última capacidade real, com aviso
  assert.equal((m.agendar('b', 'd', { clone: y, inicio: amanha }) as { codigo: string }).codigo, 'capacidade');
  assert.match(String((m.disponibilidade('b', y, amanha + 2 * HORA, 60) as { aviso?: string }).aviso), /desligado/);
  pulso('t-ba9876543210-dddddddd', 2); // outra máquina, maior
  assert.equal(m.agendar('b', 'd', { clone: y, inicio: amanha }).aceita, true);
});

test('três reuniões de três clientes ao mesmo tempo: sessões, chaves e transcrições separadas', async (t) => {
  const { m, relogio, pronto, pulso, trabalho, contar } = novo(t);
  const trs = [];
  for (const [i, cli] of ['a', 'b', 'c'].entries()) {
    pulso(`maq${i}`, 1);
    const r = m.agendar(cli, 'dono', { clone: pronto(cli, `Clone ${cli}`), titulo: cli });
    assert.ok(r.aceita);
    const tr = await trabalho(`maq${i}`);
    assert.equal(tr.reuniao, r.reuniao.id);
    contar(tr, 'etapa', { etapa: 'na_sala' }); contar(tr, 'line', { who: 'Rui', text: `segredo de ${cli}` });
    trs.push({ cli, tr, id: r.reuniao.id });
  }
  assert.equal(m.capacidade().ativas, 3);
  assert.equal(m.capacidade().situacao, 'cheio');
  for (const { cli, id, tr } of trs) {
    const v = await m.acompanhar(m.reuniao(cli, id), 0, 0);
    assert.deepEqual(v.eventos.filter((e) => e.tipo === 'line').map((e) => (e as unknown as { text: string }).text), [`segredo de ${cli}`]);
    for (const outro of trs.filter((o) => o.cli !== cli)) {
      assert.throws(() => m.reuniao(outro.cli, id), erro(404));
      assert.throws(() => m.clone(outro.cli, tr.clone.id), erro(404));
      assert.throws(() => m.daSessao(tr.id, outro.tr.chave), erro(401));
      assert.throws(() => m.comando(outro.cli, 'x', id, { type: 'pause', on: true }), erro(404));
      assert.equal(m.avisos(outro.cli, 0).filter((a) => a.reuniao === id).length, 0);
    }
  }
  // uma cai: as outras nem percebem
  contar(trs[0].tr, 'etapa', { etapa: 'fim', motivo: 'todos_sairam' });
  assert.deepEqual(trs.map((x) => m.reuniao(x.cli, x.id).estado), ['concluida', 'ao_vivo', 'ao_vivo']);
  assert.ok(relogio.t);
});

test('servidor que cai no meio: outro assume a mesma reunião com a conversa até ali', async (t) => {
  const { m, relogio, pronto, pulso, trabalho, contar } = novo(t);
  pulso('maq1', 1);
  const r = m.agendar('a', 'dono', { clone: pronto('a', 'Ana') });
  assert.ok(r.aceita);
  const tr = await trabalho('maq1');
  contar(tr, 'etapa', { etapa: 'na_sala' }); contar(tr, 'line', { who: 'Rui', text: 'oi' });
  m.comando('a', 'dono', r.reuniao.id, { type: 'pause', on: true });
  relogio.t += 30_000; pulso('maq2', 1); relogio.t += 30_000; pulso('maq2', 1);
  m.passo(); relogio.t += 6000; pulso('maq2', 1); m.passo();
  const novoTr = await trabalho('maq2');
  assert.equal(novoTr.reuniao, r.reuniao.id);
  assert.equal(novoTr.linhas.length, 1);
  assert.equal((novoTr as unknown as { pausada: boolean }).pausada, true, 'o que o dono pausou continua pausado');
  assert.throws(() => contar(tr, 'line', { text: 'fantasma' }), erro(410), 'a sessão antiga não fala mais por esta reunião');
  contar(novoTr, 'etapa', { etapa: 'na_sala' });
  assert.equal(m.reuniao('a', r.reuniao.id).estado, 'ao_vivo');
  assert.deepEqual(pulso('maq1', 1, [tr.id]).largar, [tr.id], 'se a máquina antiga volta, larga a sessão que perdeu');
});

test('sem servidor na hora: a reunião falha com motivo e o dono é avisado', (t) => {
  const { m, relogio, pronto, pulso } = novo(t);
  pulso('maq1', 1);
  const r = m.agendar('a', 'dono', { clone: pronto('a', 'Ana'), inicio: relogio.t + 40 * MIN, minutos: 30 });
  assert.ok(r.aceita);
  relogio.t += 32 * MIN; m.passo();
  assert.ok(m.avisos('a', 0).some((a) => a.tipo === 'lembrete' && /desligado/.test(a.dado.problema)));
  relogio.t += 30 * MIN; m.passo(); m.passo();
  assert.equal(m.reuniao('a', r.reuniao.id).estado, 'falhou');
  assert.match(m.reuniao('a', r.reuniao.id).motivo!, /desligado/);
  assert.ok(m.avisos('a', 0).some((a) => a.tipo === 'terminou' && a.dado.estado === 'falhou'));
});

test('mesmo pedido reenviado não vira duas reuniões; cancelar libera o horário; reagendar respeita conflito', (t) => {
  const { m, relogio, pronto, pulso } = novo(t);
  pulso('maq1', 3);
  const c = pronto('a', 'Ana'), ini = relogio.t + 3 * HORA;
  const p = { clone: c, inicio: ini, pedido: 'pedido-123' };
  const um = m.agendar('a', 'd', p), dois = m.agendar('a', 'd', p);
  assert.ok(um.aceita && dois.aceita && um.reuniao.id === dois.reuniao.id);
  const outra = m.agendar('a', 'd', { clone: c, inicio: ini + 2 * HORA });
  assert.ok(outra.aceita);
  assert.equal(m.reagendar('a', 'd', outra.reuniao.id, ini + 30 * MIN).aceita, false);
  assert.equal(m.reuniao('a', outra.reuniao.id).inicio, ini + 2 * HORA, 'recusada não mexe na agenda');
  m.cancelar('a', 'd', um.reuniao.id);
  assert.equal(m.reagendar('a', 'd', outra.reuniao.id, ini + 30 * MIN).aceita, true);
  assert.throws(() => m.cancelar('a', 'd', um.reuniao.id), erro(409));
});

test('desativar ou apagar o clone para tudo e some com o rosto e a voz', async (t) => {
  const { m, relogio, pasta, pronto, pulso, trabalho, contar } = novo(t);
  pulso('maq1', 1);
  const c = pronto('a', 'Ana');
  m.gravarCaptura('a', c, 'frente', 0, Buffer.from('rosto da ana'.repeat(50)), 'video/webm');
  const guardado = readdirSync(join(pasta, 'cofre'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  assert.equal(guardado.length, 1);
  assert.ok(!readFileSync(join(guardado[0].parentPath, guardado[0].name)).includes('rosto da ana'), 'no disco, só cifrado');
  const viva = m.agendar('a', 'd', { clone: c }), futura = m.agendar('a', 'd', { clone: c, inicio: relogio.t + 5 * HORA });
  assert.ok(viva.aceita && futura.aceita);
  const tr = await trabalho('maq1'); contar(tr, 'etapa', { etapa: 'na_sala' });
  m.apagarClone('a', 'd', c, false);
  assert.equal(m.reuniao('a', futura.reuniao.id).estado, 'cancelada');
  assert.ok((await m.ordens(`s:${tr.id}`, 0, 0)).some((o) => o.dado.type === 'encerrar'));
  assert.equal(readdirSync(join(pasta, 'cofre'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length, 0);
  assert.throws(() => m.gravarCaptura('a', c, 'frente', 0, Buffer.from('x'), ''), erro(410));
  assert.equal((m.agendar('a', 'd', { clone: c, inicio: relogio.t + 9 * HORA }) as { codigo: string }).codigo, 'revogado');
  assert.deepEqual(pulso('maq1', 1, [tr.id], false, [c]).apagados, [c], 'os servidores também esquecem');
  relogio.t += 30 * 24 * HORA;
  assert.deepEqual(pulso('maq2', 1, [], false, [c]).apagados, [c], 'mesmo o que ficou um mês desligado');
});

test('gravação em pedaços: reenvio não duplica, falta de pedaço é recusada, passo ruim não conta', async (t) => {
  const { m, pulso } = novo(t);
  const c = m.criarClone('a', 'd', { nome: 'Ana', proprio: true, ciente: true, responsavel: true }).id, um = Buffer.alloc(100, 1);
  assert.deepEqual(m.gravarCaptura('a', c, 'frente', 0, um, 'video/webm'), { partes: 1 });
  assert.deepEqual(m.gravarCaptura('a', c, 'frente', 1, um, ''), { partes: 2 });
  assert.deepEqual(m.gravarCaptura('a', c, 'frente', 1, um, ''), { partes: 2 });
  assert.throws(() => m.gravarCaptura('a', c, 'frente', 3, um, ''), erro(409));
  assert.throws(() => m.gravarCaptura('a', c, 'cotovelo', 0, um, ''), erro(400));
  assert.throws(() => m.concluirCaptura('a', c, 'frente'), erro(503), 'sem servidor para conferir, avisa');
  pulso('maq1', 1);
  m.concluirCaptura('a', c, 'frente');
  const o = (await m.ordens('t:maq1', 0, 0))[0].dado as { id: string; chave: string };
  assert.throws(() => m.conferencia(o.id, 'errada'), erro(401));
  m.conferido(o.id, o.chave, { ok: false, dicas: ['Está escuro.'] } as never);
  assert.equal((m.verClone(m.clone('a', c)).passos as Record<string, { pronto: boolean }>).frente.pronto, false);
  assert.throws(() => m.pedirCriacao('a', 'd', c, null), erro(409, /frente/));
});

test('links: reconhece as plataformas pelo endereço verdadeiro e recusa os falsos', () => {
  const casos: [string, string][] = [['https://meet.google.com/abc-defg-hij', 'meet'], ['https://us02web.zoom.us/j/123?pwd=x', 'zoom'], ['https://teams.microsoft.com/l/meetup-join/abc', 'teams'], ['https://teams.live.com/meet/123', 'teams'], ['https://meet.google.com.golpe.com/abc-defg-hij', 'outra'], ['https://zoom.us.golpe.com/j/1', 'outra'], ['https://falsozoom.us/j/1', 'outra']];
  for (const [l, p] of casos) assert.equal(lerLink(l).plataforma, p, l);
  for (const l of ['http://meet.google.com/abc-defg-hij', 'javascript:alert(1)', 'reunião']) assert.throws(() => lerLink(l), erro(400));
});

test('sem ponte o sistema não promete entrar sozinho; com ponte, só diz que entrou se ela confirmar', async (t) => {
  const link = 'https://meet.google.com/abc-defg-hij';
  const sem = novo(t); sem.pulso('m-01', 1);
  const a = sem.m.agendar('a', 'd', { clone: sem.pronto('a', 'Ana'), link });
  assert.ok(a.aceita); assert.equal(a.reuniao.entrada, 'assistida');
  const b = sem.m.agendar('b', 'd', { clone: sem.pronto('b', 'Bia'), link: 'https://chamada.example.com/x', inicio: sem.relogio.t + 9 * HORA });
  assert.equal((b as { codigo: string }).codigo, 'sem_integracao');

  const pedidos: { url: string; corpo: Record<string, unknown> }[] = [];
  let cai = true;
  const com = novo(t, { tipo: 'attendee', url: 'https://ponte.example', chave: 'z', plataformas: ['meet'] }, (async (u: string, i: RequestInit) => {
    if (u.startsWith('https://ponte')) { pedidos.push({ url: u, corpo: JSON.parse(String(i.body)) }); return cai ? new Response('{}', { status: 500 }) : new Response('{"id":"bot_12345"}'); }
    return new Response('{}');
  }) as typeof fetch);
  com.pulso('m-01', 2);
  for (const nome of ['Ana', 'Bia']) {
    const r = com.m.agendar('a', 'd', { clone: com.pronto('a', nome), link });
    assert.ok(r.aceita); assert.equal(r.reuniao.entrada, 'ponte');
    com.contar(await com.trabalho('m-01'), 'etapa', { etapa: 'na_sala' });
    await new Promise((ok) => setTimeout(ok, 20));
    const av = com.m.avisos('a', 0).filter((x) => x.reuniao === r.reuniao.id && x.tipo === 'ponte');
    assert.equal(av.some((x) => x.dado.ok === false), cai);
    cai = false;
  }
  assert.match(String(pedidos.at(-1)!.corpo.bot_name), /IA/, 'na lista de participantes aparece que é IA');
});

test('a criação que cedeu a vez e terminou depois não desfaz a aprovação do dono', async (t) => {
  const { m, relogio, pronto, pulso, trabalho, contar } = novo(t);
  pulso('maq1', 1);
  const id = pronto('a', 'Ana');
  m.db.prepare("UPDATE clones SET estado = 'criando' WHERE id = ?").run(id);
  m.db.prepare("INSERT INTO reunioes (id, cliente, clone, tipo, titulo, plataforma, link, entrada, inicio, fim, fuso, modo, estado, convite, criado_em) VALUES ('cria','a',?,'criacao','t','cvs','','sala',1,?,'UTC','ouvir','fila','c',1)").run(id, relogio.t + 6 * HORA);
  m.distribuir();
  contar(await trabalho('maq1'), 'criado', { ok: true, segundos: 300, melhorando: true });
  assert.equal(m.clone('a', id).estado, 'pronto', 'clone novo precisa ser testado');
  m.db.prepare("UPDATE clones SET estado = 'aprovado', ativo = 1 WHERE id = ?").run(id);
  const antes = m.clone('a', id).versao;
  contar(await trabalho('maq1'), 'criado', { ok: true, segundos: 900, melhorando: false });
  const c = m.clone('a', id);
  assert.deepEqual([c.estado, c.ativo, c.versao], ['aprovado', 1, antes + 1]);
  assert.deepEqual([JSON.parse(c.relatorio!).segundos, JSON.parse(c.relatorio!).melhorando], [300, false]);
});

test('no fim, a sala fecha antes do resumo, e nada reabre uma reunião encerrada', async (t) => {
  const pedidos: string[] = [];
  const { m, relogio, pronto, pulso, trabalho, contar } = novo(t, null, (async (u: string | URL | Request) => { pedidos.push(String(u)); return new Response('{}'); }) as typeof fetch);
  pulso('maq1', 1);
  const r = m.agendar('a', 'dono', { clone: pronto('a', 'Ana') });
  assert.ok(r.aceita);
  const tr = await trabalho('maq1');
  contar(tr, 'etapa', { etapa: 'na_sala' });
  await m.encerrar(m.reuniao('a', r.reuniao.id), 'Encerrada pelo dono.', 'dono');
  contar(tr, 'etapa', { etapa: 'escrevendo_ata', motivo: 'encerrada' });
  assert.ok(pedidos.some((u) => u.endsWith('/DeleteRoom')), 'quem estava na sala sai na hora');
  assert.throws(() => m.entrar(m.reuniao('a', r.reuniao.id), { id: 'x', nome: 'Rui', papel: 'convidado' }), erro(409));
  const outra = m.agendar('a', 'dono', { clone: m.reuniao('a', r.reuniao.id).clone });
  assert.equal(outra.aceita, true, 'o horário fica livre assim que ela acaba');
  relogio.t += 60_000; pulso('maq2', 1); m.passo();
  assert.deepEqual([m.reuniao('a', r.reuniao.id).estado, m.reuniao('a', r.reuniao.id).motivo], ['concluida', 'Encerrada pelo dono.'], 'o servidor caiu escrevendo o resumo');
});
