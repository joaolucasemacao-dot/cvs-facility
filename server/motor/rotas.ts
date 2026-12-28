// Portas de entrada do motor. Três crachás diferentes: a CVS, os trabalhadores e cada sessão (só vale para ela).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, Router, readJson, readRaw, safeEqual, send, tokenFrom, type Ctx } from '../http.ts';
import type { Motor } from './motor.ts';

export interface Chaves { cvs: string; trabalhador: string }

const num = (v: string | null, padrao: number) => { const n = Number(v ?? NaN); return Number.isFinite(n) ? n : padrao; };

export function criarRotas(motor: Motor, chaves: Chaves, log: (t: string) => void) {
  const r = new Router();
  const semLogin = { auth: false };
  /** pedidos da CVS: dizem de qual cliente são e quem pediu; a CVS já conferiu a pessoa */
  const cvs = (f: (c: Ctx, cliente: string, quem: string) => unknown) => async (c: Ctx) => {
    if (!safeEqual(tokenFrom(c.req), chaves.cvs)) throw new HttpError(401, 'Acesso negado.');
    const cliente = String(c.req.headers['x-cvs-cliente'] ?? '');
    if (!/^[\w-]{1,40}$/.test(cliente)) throw new HttpError(400, 'Falta dizer o cliente.');
    const quem = decodeURIComponent(String(c.req.headers['x-cvs-quem'] ?? 'dono')).slice(0, 80);
    const v = await f(c, cliente, quem);
    if (!c.res.headersSent) send(c.res, 200, v ?? { ok: true });
  };
  const trabalhador = (f: (c: Ctx) => unknown) => async (c: Ctx) => {
    if (!safeEqual(tokenFrom(c.req), chaves.trabalhador)) throw new HttpError(401, 'Acesso negado.');
    send(c.res, 200, await f(c) ?? { ok: true });
  };
  const fluxo = async (c: Ctx, partes: AsyncGenerator<Buffer>, mime: string, tamanho?: number) => {
    c.res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store', ...(tamanho ? { 'Content-Length': String(tamanho) } : {}) });
    for await (const p of partes) {
      if (c.res.destroyed) return;
      if (!c.res.write(p)) await new Promise<void>((ok) => { const ir = () => { c.res.off('drain', ir); c.res.off('close', ir); ok(); }; c.res.on('drain', ir); c.res.on('close', ir); });
    }
    c.res.end();
  };

  r.add('GET', '/motor/saude', ({ res }) => send(res, 200, { ok: true }), semLogin);

  // ── CVS ──────────────────────────────────────────────────────────────────
  r.add('GET', '/motor/capacidade', cvs(() => ({ ...motor.capacidade(), plataformas: motor.o.pontes.resumo() })), semLogin);
  r.add('GET', '/motor/auditoria', cvs((_c, cl) => motor.auditoria(cl)), semLogin);
  r.add('GET', '/motor/avisos', cvs(({ url }, cl) => motor.avisos(cl, num(url.searchParams.get('depois'), 0))), semLogin);
  r.add('GET', '/motor/clones', cvs((_c, cl) => motor.clones(cl).map((x) => motor.verClone(x))), semLogin);
  r.add('POST', '/motor/clones', cvs(async ({ req }, cl, quem) => motor.criarClone(cl, quem, await readJson(req))), semLogin);
  r.add('GET', '/motor/clones/:id', cvs(({ params }, cl) => motor.verClone(motor.clone(cl, params.id))), semLogin);
  r.add('PUT', '/motor/clones/:id', cvs(async ({ req, params }, cl, quem) => motor.mudarClone(cl, quem, params.id, await readJson(req))), semLogin);
  r.add('DELETE', '/motor/clones/:id', cvs(({ params, url }, cl, quem) => { motor.apagarClone(cl, quem, params.id, url.searchParams.get('tudo') === '1'); }), semLogin);
  r.add('DELETE', '/motor/clones/:id/gravacoes', cvs(({ params }, cl, quem) => motor.apagarGravacoes(cl, quem, params.id)), semLogin);
  r.add('PUT', '/motor/clones/:id/capturas/:passo/:parte', cvs(async ({ req, params }, cl) =>
    motor.gravarCaptura(cl, params.id, params.passo, num(params.parte, -1), await readRaw(req, 8 * 1024 * 1024), String(req.headers['content-type'] ?? ''))), semLogin);
  r.add('POST', '/motor/clones/:id/capturas/:passo', cvs(({ params }, cl) => motor.concluirCaptura(cl, params.id, params.passo)), semLogin);
  r.add('POST', '/motor/clones/:id/documentos', cvs(async ({ req, params, url }, cl, quem) => motor.novoDocumento(cl, quem, params.id, url.searchParams.get('nome') ?? '', await readRaw(req, 15 * 1024 * 1024))), semLogin);
  r.add('DELETE', '/motor/clones/:id/documentos/:doc', cvs(({ params }, cl, quem) => motor.apagarDocumento(cl, quem, params.id, params.doc)), semLogin);
  r.add('POST', '/motor/clones/:id/criar', cvs(async ({ req, params }, cl, quem) => motor.pedirCriacao(cl, quem, params.id, (await readJson<{ cerebro?: unknown }>(req)).cerebro)), semLogin);
  r.add('POST', '/motor/clones/:id/aprovar', cvs(async ({ req, params }, cl, quem) => motor.aprovar(cl, quem, params.id, await readJson(req))), semLogin);
  r.add('POST', '/motor/clones/:id/ativar', cvs(async ({ req, params }, cl, quem) => motor.ativar(cl, quem, params.id, (await readJson<{ ligado?: boolean }>(req)).ligado === true)), semLogin);
  r.add('POST', '/motor/clones/:id/teste', cvs(async ({ req, params }, cl, quem) => motor.testar(cl, quem, params.id, (await readJson<{ cerebro?: unknown }>(req)).cerebro)), semLogin);
  r.add('GET', '/motor/clones/:id/arquivo/:nome', cvs(async (c, cl) => {
    const nomes: Record<string, string> = { retrato: 'image/jpeg', demonstracao: 'audio/wav' };
    const clone = motor.clone(cl, c.params.id), mime = nomes[c.params.nome];
    if (!mime || !motor.cofre.existe(clone.id, c.params.nome)) throw new HttpError(404, 'Ainda não existe.');
    await fluxo(c, motor.arquivo(clone, c.params.nome), mime);
  }), semLogin);

  r.add('GET', '/motor/reunioes', cvs(({ url }, cl) => motor.reunioes(cl, num(url.searchParams.get('de'), 0), num(url.searchParams.get('ate'), 8.64e15))), semLogin);
  r.add('POST', '/motor/reunioes', cvs(async ({ req }, cl, quem) => motor.agendar(cl, quem, await readJson(req))), semLogin);
  r.add('GET', '/motor/disponibilidade', cvs(({ url }, cl) => motor.disponibilidade(cl, url.searchParams.get('clone') ?? '', num(url.searchParams.get('inicio'), NaN), num(url.searchParams.get('minutos'), 60), url.searchParams.get('menos') ?? '')), semLogin);
  r.add('GET', '/motor/reunioes/:id', cvs(({ params, url }, cl) => motor.acompanhar(motor.reuniao(cl, params.id), num(url.searchParams.get('depois'), 0), num(url.searchParams.get('espera'), 0))), semLogin);
  r.add('POST', '/motor/reunioes/:id/reagendar', cvs(async ({ req, params }, cl, quem) => { const d = await readJson<{ inicio?: number; minutos?: number }>(req); return motor.reagendar(cl, quem, params.id, Number(d.inicio), d.minutos); }), semLogin);
  r.add('POST', '/motor/reunioes/:id/cancelar', cvs(({ params }, cl, quem) => motor.cancelar(cl, quem, params.id)), semLogin);
  r.add('POST', '/motor/reunioes/:id/encerrar', cvs(async ({ params }, cl, quem) => { await motor.encerrar(motor.reuniao(cl, params.id), 'Encerrada pelo dono.', quem); }), semLogin);
  r.add('POST', '/motor/reunioes/:id/comando', cvs(async ({ req, params }, cl, quem) => { motor.comando(cl, quem, params.id, await readJson(req, 20_000)); }), semLogin);
  r.add('POST', '/motor/reunioes/:id/entrada', cvs(async ({ req, params }, cl, quem) => {
    const { papel } = await readJson<{ papel?: string }>(req), m = motor.reuniao(cl, params.id);
    const p = (['dono', 'observador', 'ponte'] as const).find((x) => x === papel) ?? 'observador';
    return motor.entrar(m, { id: p === 'ponte' ? 'ponte' : `${p}-${Math.random().toString(36).slice(2, 8)}`, nome: p === 'ponte' ? 'Reunião' : quem, papel: p });
  }), semLogin);
  // ── personagens ──────────────────────────────────────────────────────────
  const ps = motor.personagens, alguem = (c: Ctx) => String(c.url.searchParams.get('pessoa') ?? '').slice(0, 80) || 'dono';
  r.add('GET', '/motor/corpos', cvs((c, cl) => ps.corpos(cl, alguem(c))), semLogin);
  r.add('POST', '/motor/corpos', cvs(async ({ req }, cl, quem) => ps.instalarCorpo(cl, quem, await readRaw(req, 60 * 1024 * 1024))), semLogin);
  r.add('GET', '/motor/personagens', cvs((_c, cl) => ps.listar(cl)), semLogin);
  r.add('POST', '/motor/personagens', cvs(async (c, cl, quem) => ps.salvar(cl, quem, alguem(c), null, await readJson(c.req))), semLogin);
  r.add('GET', '/motor/personagens/:id', cvs(({ params }, cl) => ps.ver(ps.personagem(cl, params.id))), semLogin);
  r.add('PUT', '/motor/personagens/:id', cvs(async (c, cl, quem) => ps.salvar(cl, quem, alguem(c), c.params.id, await readJson(c.req))), semLogin);
  r.add('DELETE', '/motor/personagens/:id', cvs(async ({ params }, cl, quem) => { await ps.apagar(cl, quem, params.id); }), semLogin);
  r.add('POST', '/motor/personagens/:id/liberar', cvs(async ({ req, params }, cl, quem) => { const d = await readJson<{ ligado?: boolean; notas?: Record<string, unknown> }>(req); return ps.liberar(cl, quem, params.id, d.ligado === true, d.notas); }), semLogin);
  r.add('POST', '/motor/personagens/:id/conversar', cvs(async (c, cl, quem) => ps.conversar(ps.personagem(cl, c.params.id), quem, alguem(c), (await readJson<{ cerebro?: unknown }>(c.req)).cerebro)), semLogin);
  r.add('POST', '/motor/personagens/:id/registrar', cvs(async (c, cl, quem) => ps.registrar(ps.personagem(cl, c.params.id), quem, alguem(c), await readJson(c.req, 2 * 1024 * 1024))), semLogin);
  /** sem `pessoa`: de todo mundo (a CVS só pede assim para quem cuida da personagem) */
  r.add('GET', '/motor/personagens/:id/conversas', cvs(({ params, url }, cl) => ps.historico(ps.personagem(cl, params.id), url.searchParams.get('pessoa'))), semLogin);
  r.add('DELETE', '/motor/personagens/:id/conversas', cvs(({ params, url }, cl, quem) => ps.apagarHistorico(ps.personagem(cl, params.id), quem, url.searchParams.get('pessoa'), url.searchParams.get('qual') ?? undefined)), semLogin);
  r.add('GET', '/motor/personagens/:id/memorias', cvs((c, cl) => ps.memorias(ps.personagem(cl, c.params.id), alguem(c))), semLogin);
  r.add('POST', '/motor/personagens/:id/memorias', cvs(async (c, cl, quem) => ps.autorizar(ps.personagem(cl, c.params.id), quem, alguem(c), (await readJson<{ ligada?: boolean }>(c.req)).ligada === true)), semLogin);
  r.add('DELETE', '/motor/personagens/:id/memorias/:mem', cvs((c, cl) => ps.esquecer(ps.personagem(cl, c.params.id), alguem(c), c.params.mem)), semLogin);

  r.add('GET', '/motor/avaliacoes', cvs((c, cl) => motor.avaliacoes(cl, alguem(c))), semLogin);
  r.add('POST', '/motor/reunioes/:id/avaliar', cvs(async (c, cl) => motor.avaliar(cl, alguem(c), c.params.id, await readJson(c.req, 20_000))), semLogin);

  /** convidado: só o link, sem conta. Quem repassa é a CVS. */
  r.add('POST', '/motor/convites/:convite', cvs(async ({ req, params }) => {
    const { nome, cerebro, aparelho } = await readJson<{ nome?: string; cerebro?: unknown; aparelho?: string }>(req), p = ps.porConvite(params.convite);
    if (p) { // o link de uma personagem liberada: cada pessoa que entra tem a conversa dela
      const agora = motor.agora(), porque = ps.impedimento(p), base = { personagem: true, titulo: p.nome, clone: p.nome, inicio: agora, fim: agora + p.minutos * 60_000, estado: porque ? 'falhou' : 'ao_vivo', minutos: p.minutos };
      if (!nome || porque) return { ...base, entrada: null };
      const quem = /^[\w-]{8,40}$/.test(aparelho ?? '') ? aparelho : Math.random().toString(36).slice(2, 12);
      const { entrada, reuniao } = ps.conversar(p, String(nome).trim().slice(0, 40) || 'Convidado', `convidado-${quem}`, cerebro, 'convidado');
      return { ...base, fim: reuniao.fim, entrada };
    }
    const m = motor.porConvite(params.convite), v = motor.verReuniao(m);
    const resumo = { titulo: v.titulo, inicio: v.inicio, fim: v.fim, estado: v.estado, clone: v.cloneNome };
    if (motor.acabou(m)) return { ...resumo, estado: m.estado === 'ao_vivo' ? 'concluida' : m.estado, entrada: null };
    if (!nome) return { ...resumo, entrada: null };
    return { ...resumo, entrada: motor.entrar(m, { id: `convidado-${Math.random().toString(36).slice(2, 10)}`, nome: String(nome).trim().slice(0, 40) || 'Convidado', papel: 'convidado' }) };
  }), semLogin);

  // ── trabalhadores ────────────────────────────────────────────────────────
  r.add('POST', '/motor/trabalhadores/pulso', trabalhador(async ({ req }) => motor.pulso(await readJson(req))), semLogin);
  r.add('GET', '/motor/trabalhadores/:id/ordens', trabalhador(async ({ params, url }) => ({ ordens: await motor.ordens(`t:${params.id}`, num(url.searchParams.get('depois'), 0), num(url.searchParams.get('espera'), 20)) })), semLogin);

  /** um arquivo só, com uma chave que só vale para ele */
  r.add('GET', '/motor/conferencias/:id', async (c) => {
    const f = motor.conferencia(c.params.id, tokenFrom(c.req)), clone = motor.clone(f.cliente, f.clone);
    if (!motor.cofre.existe(clone.id, f.arquivo)) throw new HttpError(404, 'Não existe.');
    await fluxo(c, motor.arquivo(clone, f.arquivo), 'application/octet-stream');
  }, semLogin);
  r.add('POST', '/motor/conferencias/:id', async ({ req, res, params }) => {
    const chave = tokenFrom(req);
    motor.conferencia(params.id, chave);
    motor.conferido(params.id, chave, await readJson(req, 4 * 1024 * 1024));
    send(res, 200, { ok: true });
  }, semLogin);

  // ── sessões ──────────────────────────────────────────────────────────────
  r.add('POST', '/motor/sessoes/:id/eventos', async ({ req, res, params }) => {
    const chave = tokenFrom(req);
    motor.daSessao(params.id, chave);
    motor.receber(params.id, chave, (await readJson<{ eventos?: [] }>(req, 4 * 1024 * 1024)).eventos ?? []);
    send(res, 200, { ok: true });
  }, semLogin);
  r.add('GET', '/motor/sessoes/:id/ordens', async ({ req, res, params, url }) => {
    motor.daSessao(params.id, tokenFrom(req));
    const ordens = await motor.ordens(`s:${params.id}`, num(url.searchParams.get('depois'), 0), num(url.searchParams.get('espera'), 20));
    motor.daSessao(params.id, tokenFrom(req)); // pode ter deixado de valer durante a espera
    send(res, 200, { ordens });
  }, semLogin);
  r.add('GET', '/motor/sessoes/:id/arquivo/:nome', async (c) => {
    const m = motor.daSessao(c.params.id, tokenFrom(c.req)), daVoz = c.params.nome === 'pacote-voz' ? ps.daVoz(m) : undefined, clone = daVoz ?? motor.clone(m.cliente, m.clone), nome = daVoz ? 'pacote' : c.params.nome;
    const pode = nome === 'pacote' || /^doc-\w+$/.test(nome) || (m.tipo === 'criacao' && (nome === 'andamento' || nome.startsWith('captura-')));
    if (!pode || !motor.cofre.existe(clone.id, nome)) throw new HttpError(404, 'Não existe.');
    await fluxo(c, motor.arquivo(clone, nome), 'application/octet-stream', motor.cofre.tamanho(clone.id, nome));
  }, semLogin);
  /** resultado da criação: só a sessão que está criando pode gravar */
  r.add('PUT', '/motor/sessoes/:id/arquivo/:nome', async ({ req, res, params }) => {
    const m = motor.daSessao(params.id, tokenFrom(req)), clone = motor.clone(m.cliente, m.clone);
    if (m.tipo !== 'criacao' || !['pacote', 'andamento', 'retrato', 'demonstracao'].includes(params.nome) || !clone.chave) throw new HttpError(403, 'Não permitido.');
    const temporario = `${params.nome}.novo`, chave = motor.cofre.chave(clone.cliente, clone.chave);
    motor.cofre.apagar(clone.id, temporario);
    let total = 0;
    for await (const p of req) {
      total += (p as Buffer).length;
      if (total > 400 * 1024 * 1024) { motor.cofre.apagar(clone.id, temporario); throw new HttpError(413, 'Grande demais.'); }
      motor.cofre.acrescentar(clone.id, temporario, chave, p as Buffer);
    }
    motor.daSessao(params.id, tokenFrom(req));
    motor.cofre.trocar(clone.id, temporario, params.nome);
    send(res, 200, { ok: true });
  }, semLogin);

  return async function atender(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      const m = r.match(req.method ?? 'GET', url.pathname);
      if (m === 'method') throw new HttpError(405, 'Método não permitido.');
      if (!m) throw new HttpError(404, 'Não encontrado.');
      await m.route.handler({ req, res, url, params: m.params });
      if (!res.headersSent) send(res, 204, '');
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log(`erro em ${req.method} ${url.pathname}: ${(e as Error).stack ?? e}`);
      if (res.headersSent) res.destroy(); else send(res, status, { erro: true, mensagem: status === 500 ? 'Erro interno no motor.' : (e as Error).message });
    }
  };
}
