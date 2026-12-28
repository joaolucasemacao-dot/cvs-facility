// Clone digital (CVS Digital Twin) dentro do servidor da CVS.
//
// Aqui ficam as permissões, a ponte com o Motor de Reuniões, os pedidos feitos enquanto ele está fora do ar, os avisos ao
// dono e o vínculo do WhatsApp de quem pode dar ordens ao clone pelo Joe. O trabalho pesado (vídeo, voz, sala) é do motor,
// que é outro processo: se ele cair, a CVS e o Joe continuam funcionando e nada é confirmado sem ter sido aceito por ele.
import Anthropic from '@anthropic-ai/sdk';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Conversation } from '../src/store/types';
import { abrirPasse, NUANCE, type NaNuance } from './nuance.ts';
import type { Deps } from './app.ts';
import type { Atendimento } from './atendimento.ts';
import { registrarConsumo, type Uso } from './consumo.ts';
import { normPhone, samePhone, view } from './docops.ts';
import { HttpError, readJson, readRaw, safeEqual, send, tokenFrom, type Ctx, type Router } from './http.ts';
import { notificar } from './push.ts';
import { readState } from './state.ts';

const MODELO = 'claude-haiku-5-5';
const MIN = 60_000;

type Quem = { id: string; nome: string; papel: 'dono' | 'fiscal' | 'equipe' | 'consulta' };
export interface CloneResumo { id: string; nome: string; dono: string; estado: string; ativo: boolean; revogadoEm: number | null; permissoes: { usar?: string[] } }
export interface ReuniaoResumo {
  id: string; clone: string; cloneNome: string; titulo: string; plataforma: string; link: string; entrada: string; inicio: number; fim: number; fuso: string; modo: string; estado: string;
  motivo: string | null; convite: string; origem: string; ata: { resumo?: string; decisoes?: string[]; tarefas?: { o_que: string; quem?: string; prazo?: string }[]; pendencias?: string[] } | null;
}
export type Resultado =
  | { aceita: true; reuniao: ReuniaoResumo; aviso?: string }
  | { aceita: false; codigo: string; motivo: string; livre?: number | null; com?: { id: string; titulo: string; inicio: number; fim: number }; outros?: { id: string; nome: string }[]; pendente?: string };
export interface Pedido { clone: string; titulo?: string; inicio?: number; minutos?: number; link?: string; plataforma?: string; modo?: string; fuso?: string }

/** o motor não respondeu: diferente de ele ter respondido "não" */
export class MotorForaDoAr extends HttpError { constructor() { super(503, 'O servidor das reuniões não está respondendo agora. O resto da CVS continua funcionando.'); } }

/** "2026-12-10T14:00" no fuso dado → instante. Respeita horário de verão. */
export function instante(local: string, fuso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(local);
  if (!m) throw new HttpError(400, 'Data ou hora inválida.');
  const [a, me, d, h, mi] = m.slice(1).map(Number), alvo = Date.UTC(a, me - 1, d, h, mi);
  if (new Date(alvo).getUTCDate() !== d || h > 23 || mi > 59) throw new HttpError(400, 'Data ou hora inválida.');
  let t = alvo;
  for (let i = 0; i < 2; i++) t += alvo - Date.parse(`${noFuso(t, fuso)}Z`);
  return t;
}
/** instante → "2026-12-10T14:00" no fuso */
export function noFuso(t: number, fuso: string): string {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  } catch { throw new HttpError(400, 'Fuso horário inválido.'); }
}
export const falado = (t: number, fuso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(t).replace(',', '');

/** O cérebro local aceita limites de tamanho no formato; a API do Claude não, e exige dizer que não há campos a mais. */
function esquema(v: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (['maxLength', 'minLength', 'maxItems', 'minItems', 'minimum', 'maximum', 'pattern'].includes(k)) continue;
    o[k] = k === 'properties' ? Object.fromEntries(Object.entries(x as object).map(([n, y]) => [n, esquema(y as Record<string, unknown>)])) : k === 'items' ? esquema(x as Record<string, unknown>) : x;
  }
  return o.type === 'object' ? { ...o, additionalProperties: false } : o;
}

export type Gemeo = ReturnType<typeof registerGemeo>;

export function registerGemeo(router: Router, deps: Deps, atendimento: Atendimento) {
  const { config, db, log } = deps;
  const cliente = config.cliente?.id ?? 'revenda';
  const fusoPadrao = config.timezone || 'America/Sao_Paulo';
  db.exec(`CREATE TABLE IF NOT EXISTS gemeo_pedidos (id TEXT PRIMARY KEY, dado TEXT NOT NULL, quem TEXT NOT NULL, conversa TEXT, criado_em INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS gemeo_agenda (id TEXT PRIMARY KEY, titulo TEXT NOT NULL, clone TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER NOT NULL, link TEXT NOT NULL, conversa TEXT);
    CREATE TABLE IF NOT EXISTS gemeo_whats (usuario TEXT PRIMARY KEY, nome TEXT NOT NULL, papel TEXT NOT NULL, fone TEXT NOT NULL, codigo_meta TEXT NOT NULL, em INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS gemeo_kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
  const ler = (k: string) => (db.prepare('SELECT valor FROM gemeo_kv WHERE chave = ?').get(k) as { valor: string } | undefined)?.valor;
  const guardar = (k: string, v: string) => { db.prepare('INSERT INTO gemeo_kv (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor').run(k, v); };

  // ── conversa com o motor ────────────────────────────────────────────────

  async function pedir(metodo: string, caminho: string, quem: string, corpo?: { json?: unknown; bytes?: Uint8Array; tipo?: string }, limiteMs = 20_000): Promise<Response> {
    if (!config.motor) throw new MotorForaDoAr();
    if (!config.motor.url) config.motor.ligar?.();
    if (!config.motor.url) throw new MotorForaDoAr();
    let r: Response;
    try {
      r = await deps.fetch(config.motor.url + '/motor' + caminho, {
        method: metodo, signal: AbortSignal.timeout(limiteMs),
        headers: { Authorization: `Bearer ${config.motor.chave}`, 'x-cvs-cliente': cliente, 'x-cvs-quem': encodeURIComponent(quem), 'Content-Type': corpo?.tipo ?? 'application/json' },
        ...(corpo ? { body: (corpo.bytes ?? JSON.stringify(corpo.json ?? {})) as unknown as BodyInit } : {}),
      });
    } catch { throw new MotorForaDoAr(); }
    if (r.status === 502 || r.status === 504) throw new MotorForaDoAr();
    if (!r.ok) {
      const m = await r.json().catch(() => ({})) as { mensagem?: string };
      // 401 aqui é chave errada entre os dois servidores, não um problema de quem está usando o app
      if (r.status === 401) { log('gemeo', 'O motor de reuniões recusou a chave (MOTOR_CHAVE diferente nos dois lados).'); throw new MotorForaDoAr(); }
      throw new HttpError(r.status, m.mensagem || 'O motor de reuniões não conseguiu atender.');
    }
    return r;
  }
  const motor = async <T = Record<string, unknown>>(metodo: string, caminho: string, quem = 'CVS', json?: unknown, ms?: number): Promise<T> =>
    await (await pedir(metodo, caminho, quem, json === undefined ? undefined : { json }, ms)).json() as T;

  // ── inteligência da empresa ─────────────────────────────────────────────

  const assinar = (ate: number) => `${ate}.${createHmac('sha256', config.token).update(`gemeo-cerebro|${cliente}|${ate}`).digest('hex')}`;
  /** endereço e chave provisória para a sessão pensar com o Claude da empresa e falar com as vozes da nuvem; sem eles, o motor usa os dele */
  function cerebro(ate: number) {
    const local = !!config.motor?.ligar; // motor aberto por este servidor: fala por dentro da máquina
    const base = local || !config.publicUrl ? `http://127.0.0.1:${config.port}${config.cliente ? `/c/${config.cliente.id}` : ''}` : config.publicUrl;
    const voz = deps.vozes?.paraMotor(base, ate + 60 * MIN);
    if (!config.anthropic.key && !voz) return undefined;
    return { ...(config.anthropic.key ? { url: `${base}/api/gemeo/cerebro`, chave: assinar(ate + 60 * MIN) } : {}), voz };
  }

  router.add('POST', '/api/gemeo/cerebro', async ({ req, res }) => {
    const [ate, ...resto] = tokenFrom(req).split('.');
    if (!resto.length || !(Number(ate) > Date.now()) || !safeEqual(tokenFrom(req), assinar(Number(ate)))) throw new HttpError(401, 'Acesso negado.');
    if (config.agentes && !config.agentes.includes('gemeo')) throw new HttpError(403, 'O clone digital não faz parte do plano.');
    if (!config.anthropic.key) throw new HttpError(503, 'A inteligência da empresa não está ligada.');
    const b = await readJson<{ mensagens?: { role: string; content: string }[]; maximo?: number; formato?: Record<string, unknown> | null }>(req, 2 * 1024 * 1024);
    const todas = (Array.isArray(b.mensagens) ? b.mensagens : []).map((m) => ({ role: String(m.role), content: String(m.content ?? '') })).filter((m) => m.content);
    const conversa = todas.filter((m) => m.role === 'user' || m.role === 'assistant') as { role: 'user' | 'assistant'; content: string }[];
    while (conversa.length && conversa[conversa.length - 1].role !== 'user') conversa.pop(); // o modelo não aceita continuar uma fala começada
    if (!conversa.length) throw new HttpError(400, 'Conversa vazia.');
    const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch: deps.fetch, maxRetries: 1 });
    const fim = new AbortController();
    res.once('close', () => fim.abort()); // interromperam o clone: para de gastar na hora
    const fluxo = client.messages.stream({
      model: MODELO, max_tokens: Math.min(4000, Math.max(64, Number(b.maximo) || 600)), thinking: { type: 'disabled' },
      system: [{ type: 'text', text: todas.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n') || 'Responda em português do Brasil.', cache_control: { type: 'ephemeral' } }],
      messages: conversa,
      output_config: { effort: 'low', ...(b.formato ? { format: { type: 'json_schema' as const, schema: esquema(b.formato) } } : {}) },
    }, { signal: fim.signal });
    const mandar = (o: unknown) => { if (!res.writableEnded) res.write(`data:${JSON.stringify(o)}\n\n`); };
    try {
      for await (const e of fluxo) {
        if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') mandar({ t: e.delta.text });
      }
      const m = await fluxo.finalMessage();
      registrarConsumo(db, 'gemeo', m.model, m.usage as Uso);
      if (m.stop_reason === 'refusal') mandar({ erro: 'recusado' });
    } catch (e) {
      if (!fim.signal.aborted) log('gemeo', `A inteligência não respondeu ao clone: ${(e as Error).message}`);
      if (!res.headersSent) throw new HttpError(502, 'A inteligência não respondeu.');
      mandar({ erro: 'interrompido' });
    }
    res.end();
  }, { auth: false });

  // ── permissões ──────────────────────────────────────────────────────────

  /** a última lista fica guardada: com o motor fora do ar, o Joe ainda sabe de qual clone a pessoa fala e guarda o pedido */
  async function clones(): Promise<CloneResumo[]> {
    try {
      const l = (await motor<CloneResumo[]>('GET', '/clones')).map(({ id, nome, dono, estado, ativo, revogadoEm, permissoes }) => ({ id, nome, dono, estado, ativo, revogadoEm, permissoes }));
      guardar('clones', JSON.stringify(l));
      return l;
    } catch (e) {
      const l = e instanceof MotorForaDoAr ? ler('clones') : undefined;
      if (!l) throw e;
      return JSON.parse(l) as CloneResumo[];
    }
  }
  /** cuidar: gravar, treinar, testar, aprovar, ativar, apagar. usar: mandar para reuniões e acompanhar. */
  function podeNoClone(u: Quem, c: Pick<CloneResumo, 'dono' | 'permissoes'>, acao: 'cuidar' | 'usar'): boolean {
    if (c.dono === u.id || u.papel === 'dono') return true;
    return acao === 'usar' && u.papel !== 'consulta' && !!c.permissoes.usar?.includes('equipe');
  }
  async function exigirClone(u: Quem, id: string, acao: 'cuidar' | 'usar') {
    const c = await motor<CloneResumo>('GET', `/clones/${encodeURIComponent(id)}`);
    if (!podeNoClone(u, c, acao)) throw new HttpError(403, acao === 'cuidar' ? 'Só a pessoa do clone ou o dono da conta podem fazer isso.' : 'Você não tem permissão para usar este clone. Peça para a pessoa dona dele.');
    return c;
  }
  async function exigirReuniao(u: Quem, id: string) {
    const { reuniao } = await motor<{ reuniao: ReuniaoResumo & { tipo: string; personagem: string | null; pessoa: string | null } }>('GET', `/reunioes/${encodeURIComponent(id)}`);
    if (reuniao.personagem) { // conversa com uma personagem: é de quem conversou; as dos clientes, de quem cuida dela
      if (reuniao.pessoa === u.id) return reuniao;
      const p = await motor<{ dono: string }>('GET', `/personagens/${encodeURIComponent(reuniao.personagem)}`);
      if (reuniao.pessoa?.startsWith('convidado') && (p.dono === u.id || u.papel === 'dono')) return reuniao;
      throw new HttpError(403, 'Esta conversa é de outra pessoa.');
    }
    // a sala de testes é uma conversa particular com o próprio clone
    await exigirClone(u, reuniao.clone, reuniao.tipo === 'reuniao' ? 'usar' : 'cuidar');
    return reuniao;
  }

  // ── reuniões (as mesmas operações servem o app e o Joe) ─────────────────

  function espelhar(r: ReuniaoResumo, conversa?: string | null) {
    if (r.estado === 'cancelada') { db.prepare('DELETE FROM gemeo_agenda WHERE id = ?').run(r.id); return; }
    db.prepare('INSERT INTO gemeo_agenda (id, titulo, clone, inicio, fim, link, conversa) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET titulo = excluded.titulo, inicio = excluded.inicio, fim = excluded.fim')
      .run(r.id, r.titulo, r.cloneNome, r.inicio, r.fim, r.link, conversa ?? null);
  }

  const operacoes = {
    async clones(u: Quem) { return (await clones()).filter((c) => podeNoClone(u, c, 'usar')); },
    async agenda(u: Quem, de: number, ate: number) {
      const meus = new Set((await operacoes.clones(u)).map((c) => c.id));
      return (await motor<ReuniaoResumo[]>('GET', `/reunioes?de=${de}&ate=${ate}`)).filter((r) => meus.has(r.clone));
    },
    async disponibilidade(u: Quem, clone: string, inicio: number, minutos: number, menos = '') {
      await exigirClone(u, clone, 'usar');
      return motor<{ pode: boolean; codigo?: string; motivo?: string; livre?: number | null; aviso?: string; outros?: { id: string; nome: string }[] }>('GET', `/disponibilidade?clone=${encodeURIComponent(clone)}&inicio=${inicio}&minutos=${minutos}&menos=${encodeURIComponent(menos)}`);
    },
    /** `conversa`: pedido feito pelo WhatsApp; a confirmação final e os avisos voltam por lá */
    async agendar(u: Quem, p: Pedido, conversa: string | null = null, pedido: string = randomUUID(), guardarSeCair = true): Promise<Resultado> {
      const inicio = p.inicio ?? Date.now(), minutos = p.minutos ?? 60;
      try {
        await exigirClone(u, p.clone, 'usar');
        const r = await motor<Resultado>('POST', '/reunioes', u.nome, { ...p, fuso: p.fuso ?? fusoPadrao, inicio, minutos, pedido, origem: conversa ? 'whatsapp' : 'app', cerebro: cerebro(inicio + minutos * MIN) });
        if (r.aceita) { espelhar(r.reuniao, conversa); guardar('usado', '1'); }
        return r;
      } catch (e) {
        if (!(e instanceof MotorForaDoAr)) throw e;
        if (!guardarSeCair || !p.inicio || p.inicio < Date.now() + 5 * MIN) return { aceita: false, codigo: 'fora_do_ar', motivo: 'O servidor das reuniões não está respondendo agora. Nada foi agendado.' };
        db.prepare('INSERT OR REPLACE INTO gemeo_pedidos (id, dado, quem, conversa, criado_em) VALUES (?, ?, ?, ?, ?)').run(pedido, JSON.stringify(p), JSON.stringify(u), conversa, Date.now());
        guardar('usado', '1');
        return { aceita: false, codigo: 'fora_do_ar', pendente: pedido, motivo: 'O servidor das reuniões não está respondendo agora. A reunião AINDA NÃO está agendada: guardei o pedido, continuo tentando e aviso assim que der certo (ou se não der).' };
      }
    },
    async reagendar(u: Quem, id: string, inicio: number, minutos?: number): Promise<Resultado> {
      await exigirReuniao(u, id);
      const r = await motor<Resultado>('POST', `/reunioes/${encodeURIComponent(id)}/reagendar`, u.nome, { inicio, minutos });
      if (r.aceita) espelhar(r.reuniao);
      return r;
    },
    async cancelar(u: Quem, id: string) {
      await exigirReuniao(u, id);
      const r = await motor<ReuniaoResumo>('POST', `/reunioes/${encodeURIComponent(id)}/cancelar`, u.nome, {});
      espelhar(r);
      return r;
    },
    async encerrar(u: Quem, id: string) { await exigirReuniao(u, id); await motor('POST', `/reunioes/${encodeURIComponent(id)}/encerrar`, u.nome, {}); },
    async status(u: Quem, id: string) { return exigirReuniao(u, id); },
    capacidade: () => motor<{ vagas: number; ativas: number; livres: number; situacao: string; mensagem: string; plataformas: { plataforma: string; nome: string; forma: string; limite: string | null }[] }>('GET', '/capacidade'),
    fuso: fusoPadrao,
  };

  // ── rotas do app ────────────────────────────────────────────────────────

  const eu = (c: Ctx): Quem => c.user!;
  const quemE = (c: Ctx) => (eu(c).papel === 'dono' ? view(readState(db).data ?? {}).company.owner || 'Dono' : eu(c).nome);
  const rota = (metodo: string, caminho: string, f: (c: Ctx) => unknown) => router.add(metodo, caminho, async (c) => { const v = await f(c); if (!c.res.headersSent) send(c.res, 200, v ?? { ok: true }); });
  const cid = (c: Ctx) => encodeURIComponent(c.params.id);
  /** ação no clone: confere a permissão aqui e repassa */
  const cuidar = (metodo: string, sub: string, corpo?: (c: Ctx) => Promise<{ json?: unknown; bytes?: Uint8Array; tipo?: string }>) =>
    rota(metodo, `/api/gemeo/clones/:id${sub}`, async (c) => {
      await exigirClone(eu(c), c.params.id, 'cuidar');
      const destino = sub.replace(/:(\w+)/g, (_t, k: string) => encodeURIComponent(c.params[k]));
      const r = await pedir(metodo, `/clones/${cid(c)}${destino}${c.url.search}`, quemE(c), corpo ? await corpo(c) : metodo === 'POST' ? { json: {} } : undefined, 60_000);
      return r.json();
    });
  const json = async (c: Ctx) => ({ json: await readJson(c.req, 1024 * 1024) });

  rota('GET', '/api/gemeo', async (c) => {
    const u = eu(c), pendentes = (db.prepare('SELECT id, dado, quem FROM gemeo_pedidos ORDER BY criado_em').all() as { id: string; dado: string; quem: string }[])
      .filter((p) => u.papel === 'dono' || (JSON.parse(p.quem) as Quem).id === u.id).map((p) => ({ id: p.id, ...JSON.parse(p.dado) as Pedido }));
    const whats = db.prepare('SELECT fone, em FROM gemeo_whats WHERE usuario = ?').get(u.id) as { fone: string; em: number } | undefined;
    const base = { eu: { id: u.id, papel: u.papel }, fuso: fusoPadrao, pendentes, inteligencia: !!config.anthropic.key, whatsapp: { ligado: !!(config.whatsapp.token && config.whatsapp.phoneId && config.whatsapp.appSecret), fone: whats ? `•••• ${whats.fone.slice(-4)}` : null } };
    try {
      const [cap, todos] = await Promise.all([operacoes.capacidade(), clones()]);
      return { ...base, ligado: true, capacidade: cap, clones: todos.filter((x) => podeNoClone(u, x, 'usar')).map((x) => ({ ...x, posso: podeNoClone(u, x, 'cuidar') })) };
    } catch (e) {
      if (!(e instanceof MotorForaDoAr)) throw e;
      return { ...base, ligado: false, mensagem: e.message, clones: [], capacidade: null, agenda: db.prepare('SELECT id, titulo, clone, inicio, fim FROM gemeo_agenda WHERE fim > ? ORDER BY inicio LIMIT 50').all(Date.now()) };
    }
  });
  rota('POST', '/api/gemeo/clones', async (c) => {
    if (eu(c).papel === 'consulta') throw new HttpError(403, 'Seu acesso é só de consulta.');
    const b = await readJson<Record<string, unknown>>(c.req);
    guardar('usado', '1');
    return motor('POST', '/clones', quemE(c), { nome: b.nome, proprio: b.proprio, ciente: b.ciente, responsavel: b.responsavel, dono: eu(c).id });
  });
  rota('GET', '/api/gemeo/clones/:id', async (c) => { const x = await exigirClone(eu(c), c.params.id, 'usar'); return { ...x, posso: podeNoClone(eu(c), x, 'cuidar') }; });
  cuidar('PUT', '', json);
  cuidar('DELETE', '');
  cuidar('DELETE', '/gravacoes');
  cuidar('PUT', '/capturas/:passo/:parte', async (c) => ({ bytes: await readRaw(c.req, 8 * 1024 * 1024), tipo: String(c.req.headers['content-type'] ?? 'application/octet-stream') }));
  cuidar('POST', '/capturas/:passo');
  cuidar('POST', '/documentos', async (c) => ({ bytes: await readRaw(c.req, 15 * 1024 * 1024), tipo: 'application/octet-stream' }));
  cuidar('DELETE', '/documentos/:doc');
  cuidar('POST', '/criar', async () => ({ json: { cerebro: cerebro(Date.now() + 6 * 60 * MIN) } }));
  cuidar('POST', '/aprovar', json);
  cuidar('POST', '/ativar', json);
  cuidar('POST', '/teste', async () => ({ json: { cerebro: cerebro(Date.now() + 60 * MIN) } }));
  router.add('GET', '/api/gemeo/clones/:id/arquivo/:nome', async (c) => {
    await exigirClone(eu(c), c.params.id, c.params.nome === 'retrato' ? 'usar' : 'cuidar');
    const r = await pedir('GET', `/clones/${cid(c)}/arquivo/${encodeURIComponent(c.params.nome)}`, 'CVS', undefined, 60_000);
    const bytes = Buffer.from(await r.arrayBuffer());
    c.res.writeHead(200, { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'private, no-store' });
    c.res.end(bytes);
  });

  const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
  /** o app manda "quando" (hora local) + fuso, ou já o instante */
  const lerInicio = (b: { quando?: string; inicio?: number; fuso?: string }) => (b.quando ? instante(b.quando, b.fuso ?? fusoPadrao) : num(b.inicio));
  rota('GET', '/api/gemeo/capacidade', () => operacoes.capacidade());
  rota('GET', '/api/gemeo/auditoria', (c) => { if (eu(c).papel !== 'dono') throw new HttpError(403, 'Só o dono da conta vê o registro de atividades.'); return motor('GET', '/auditoria'); });
  rota('GET', '/api/gemeo/reunioes', (c) => operacoes.agenda(eu(c), Number(c.url.searchParams.get('de')) || 0, Number(c.url.searchParams.get('ate')) || 8e15));
  rota('GET', '/api/gemeo/disponibilidade', (c) => {
    const q = Object.fromEntries(c.url.searchParams) as Record<string, string>;
    return operacoes.disponibilidade(eu(c), q.clone ?? '', lerInicio({ quando: q.quando, inicio: num(q.inicio), fuso: q.fuso }) ?? Date.now(), num(q.minutos) ?? 60, q.menos);
  });
  rota('POST', '/api/gemeo/reunioes', async (c) => {
    if (eu(c).papel === 'consulta') throw new HttpError(403, 'Seu acesso é só de consulta.');
    const b = await readJson<Pedido & { quando?: string; pedido?: string }>(c.req);
    return operacoes.agendar(eu(c), { clone: String(b.clone ?? ''), titulo: b.titulo, inicio: lerInicio(b), minutos: num(b.minutos), link: b.link, plataforma: b.plataforma, modo: b.modo, fuso: b.fuso }, null, /^[\w-]{8,60}$/.test(b.pedido ?? '') ? b.pedido : undefined);
  });
  rota('DELETE', '/api/gemeo/pedidos/:id', (c) => { apagarPedido(c.params.id, eu(c)); });
  rota('GET', '/api/gemeo/reunioes/:id', async (c) => {
    const depois = Number(c.url.searchParams.get('depois')) || 0, espera = Math.min(20, Number(c.url.searchParams.get('espera')) || 0);
    await exigirReuniao(eu(c), c.params.id);
    return motor('GET', `/reunioes/${cid(c)}?depois=${depois}&espera=${espera}`, quemE(c), undefined, 30_000);
  });
  rota('POST', '/api/gemeo/reunioes/:id/reagendar', async (c) => { const b = await readJson<{ quando?: string; inicio?: number; minutos?: number; fuso?: string }>(c.req); return operacoes.reagendar(eu(c), c.params.id, lerInicio(b) ?? NaN, num(b.minutos)); });
  rota('POST', '/api/gemeo/reunioes/:id/cancelar', (c) => operacoes.cancelar(eu(c), c.params.id));
  rota('POST', '/api/gemeo/reunioes/:id/encerrar', (c) => operacoes.encerrar(eu(c), c.params.id));
  rota('POST', '/api/gemeo/reunioes/:id/comando', async (c) => { await exigirReuniao(eu(c), c.params.id); return motor('POST', `/reunioes/${cid(c)}/comando`, quemE(c), await readJson(c.req, 20_000)); });
  rota('POST', '/api/gemeo/reunioes/:id/entrada', async (c) => { await exigirReuniao(eu(c), c.params.id); return motor('POST', `/reunioes/${cid(c)}/entrada`, quemE(c), await readJson(c.req, 2000)); });

  // ── personagens ─────────────────────────────────────────────────────────
  // cuidar: quem criou ou o dono da conta. Conversar: quem tem acesso ao app (menos consulta). A memória e as conversas de cada
  // pessoa da equipe são só dela; quem cuida vê, além das próprias, as dos clientes que entraram pelo link.

  type Persona = NaNuance & { id: string; dono: string; rosto: string; motor: 'cvs' | 'nuance'; impedimento: string };
  const cuida = (u: Quem, p: { dono: string }) => p.dono === u.id || u.papel === 'dono';
  const soApp = (u: Quem) => { if (u.papel === 'consulta') throw new HttpError(403, 'Seu acesso é só de consulta.'); };
  const naPersonagem = async (c: Ctx, acao: 'cuidar' | 'usar') => {
    soApp(eu(c));
    const p = await motor<Persona>('GET', `/personagens/${cid(c)}`);
    if (acao === 'cuidar' && !cuida(eu(c), p)) throw new HttpError(403, 'Só quem criou esta personagem ou o dono da conta podem mudar.');
    return p;
  };
  const minha = (c: Ctx) => `pessoa=${encodeURIComponent(eu(c).id)}`;
  const verP = (c: Ctx, p: Persona) => ({ ...p, posso: cuida(eu(c), p) });
  const imagem = async (c: Ctx, clone: string) => {
    const r = await pedir('GET', `/clones/${encodeURIComponent(clone)}/arquivo/retrato`, 'CVS', undefined, 60_000), bytes = Buffer.from(await r.arrayBuffer());
    c.res.writeHead(200, { 'Content-Type': r.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'private, max-age=600' }); c.res.end(bytes);
  };

  rota('GET', '/api/gemeo/personagens', async (c) => {
    soApp(eu(c));
    const [l, corpos] = await Promise.all([motor<Persona[]>('GET', '/personagens'), motor('GET', `/corpos?${minha(c)}`)]);
    return { personagens: l.map((p) => verP(c, p)), ...corpos, nuance: { ligada: !!config.nuance?.key, ...NUANCE } };
  });
  rota('POST', '/api/gemeo/personagens', async (c) => { soApp(eu(c)); guardar('usado', '1'); return verP(c, await motor<Persona>('POST', `/personagens?${minha(c)}`, quemE(c), await readJson(c.req, 200_000))); });
  rota('POST', '/api/gemeo/corpos', async (c) => {
    if (eu(c).papel !== 'dono') throw new HttpError(403, 'Só o dono da conta instala corpos prontos.');
    return (await pedir('POST', '/corpos', quemE(c), { bytes: await readRaw(c.req, 60 * 1024 * 1024), tipo: 'application/octet-stream' }, 120_000)).json();
  });
  rota('GET', '/api/gemeo/corpos/:id/retrato', async (c) => {
    const { corpos } = await motor<{ corpos: { id: string }[] }>('GET', `/corpos?${minha(c)}`);
    if (!corpos.some((x) => x.id === c.params.id)) throw new HttpError(404, 'Imagem não encontrada.');
    await imagem(c, c.params.id);
  });
  rota('GET', '/api/gemeo/personagens/:id', async (c) => verP(c, await naPersonagem(c, 'usar')));
  rota('GET', '/api/gemeo/personagens/:id/retrato', async (c) => { const p = await naPersonagem(c, 'usar'); if (!p.rosto || p.impedimento) throw new HttpError(404, 'Imagem não encontrada.'); await imagem(c, p.rosto); });
  rota('PUT', '/api/gemeo/personagens/:id', async (c) => { await naPersonagem(c, 'cuidar'); return verP(c, await motor<Persona>('PUT', `/personagens/${cid(c)}?${minha(c)}`, quemE(c), await readJson(c.req, 200_000))); });
  rota('DELETE', '/api/gemeo/personagens/:id', async (c) => { await naPersonagem(c, 'cuidar'); await motor('DELETE', `/personagens/${cid(c)}`, quemE(c)); });
  rota('POST', '/api/gemeo/personagens/:id/liberar', async (c) => { await naPersonagem(c, 'cuidar'); return verP(c, await motor<Persona>('POST', `/personagens/${cid(c)}/liberar`, quemE(c), await readJson(c.req, 4000))); });
  rota('POST', '/api/gemeo/personagens/:id/conversar', async (c) => { await naPersonagem(c, 'usar'); return motor('POST', `/personagens/${cid(c)}/conversar?${minha(c)}`, quemE(c), { cerebro: cerebro(Date.now() + 60 * MIN) }); });
  rota('GET', '/api/gemeo/personagens/:id/conversas', async (c) => {
    const p = await naPersonagem(c, 'usar'), todas = await motor<{ pessoa: string | null }[]>('GET', `/personagens/${cid(c)}/conversas${cuida(eu(c), p) ? '' : `?${minha(c)}`}`);
    return todas.filter((r) => r.pessoa === eu(c).id || r.pessoa?.startsWith('convidado'));
  });
  rota('DELETE', '/api/gemeo/personagens/:id/conversas', async (c) => {
    await naPersonagem(c, 'usar');
    const qual = c.url.searchParams.get('qual');
    if (!qual) return motor('DELETE', `/personagens/${cid(c)}/conversas?${minha(c)}`, quemE(c));
    const r = await exigirReuniao(eu(c), qual);
    return motor('DELETE', `/personagens/${cid(c)}/conversas?qual=${encodeURIComponent(r.id)}`, quemE(c));
  });
  rota('GET', '/api/gemeo/personagens/:id/memorias', async (c) => { await naPersonagem(c, 'usar'); return motor('GET', `/personagens/${cid(c)}/memorias?${minha(c)}`); });
  rota('POST', '/api/gemeo/personagens/:id/memorias', async (c) => { await naPersonagem(c, 'usar'); return motor('POST', `/personagens/${cid(c)}/memorias?${minha(c)}`, quemE(c), await readJson(c.req, 1000)); });
  rota('DELETE', '/api/gemeo/personagens/:id/memorias/:mem', async (c) => { await naPersonagem(c, 'usar'); return motor('DELETE', `/personagens/${cid(c)}/memorias/${encodeURIComponent(c.params.mem)}?${minha(c)}`, quemE(c)); });
  /** Nuance: o servidor pede o passe com a chave dele; a página só recebe o passe */
  rota('POST', '/api/gemeo/personagens/:id/nuance', async (c) => {
    const p = await naPersonagem(c, 'usar'), { camera } = await readJson<{ camera?: boolean }>(c.req, 1000);
    if (p.motor !== 'nuance') throw new HttpError(409, 'Esta personagem usa o motor da CVS.');
    const m = await motor<{ ligada: boolean; itens: { texto: string }[] }>('GET', `/personagens/${cid(c)}/memorias?${minha(c)}`);
    return abrirPasse(config, deps.fetch, p, { id: eu(c).id, nome: quemE(c) }, m.ligada ? m.itens.map((i) => i.texto) : [], camera === true);
  });
  rota('POST', '/api/gemeo/personagens/:id/registrar', async (c) => { await naPersonagem(c, 'usar'); return motor('POST', `/personagens/${cid(c)}/registrar?${minha(c)}`, quemE(c), await readJson(c.req, 2 * 1024 * 1024)); });

  rota('GET', '/api/gemeo/avaliacoes', (c) => { soApp(eu(c)); return motor('GET', `/avaliacoes?${minha(c)}`); });
  rota('POST', '/api/gemeo/reunioes/:id/avaliar', async (c) => { await exigirReuniao(eu(c), c.params.id); return motor('POST', `/reunioes/${cid(c)}/avaliar?${minha(c)}`, quemE(c), await readJson(c.req, 20_000)); });

  // convidado da Sala CVS: só tem o link. Limite por endereço para ninguém ficar tentando convites.
  const tentativas = new Map<string, { n: number; ate: number }>();
  const freio = (req: IncomingMessage) => {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim(), t = tentativas.get(ip), agora = Date.now();
    if (tentativas.size > 5000) for (const [k, v] of tentativas) if (v.ate < agora) tentativas.delete(k);
    if (!t || t.ate < agora) tentativas.set(ip, { n: 1, ate: agora + 10 * MIN });
    else if (++t.n > 200) throw new HttpError(429, 'Muitas tentativas. Espere alguns minutos.');
  };
  router.add('POST', '/api/gemeo/convite/:convite', async ({ req, res, params }) => {
    freio(req);
    const b = await readJson<{ nome?: string; aparelho?: string }>(req, 2000);
    send(res, 200, await motor('POST', `/convites/${encodeURIComponent(params.convite)}`, 'convidado', b.nome ? { nome: String(b.nome), aparelho: String(b.aparelho ?? ''), cerebro: cerebro(Date.now() + 60 * MIN) } : {}));
  }, { auth: false });

  // ── WhatsApp de quem manda no clone ─────────────────────────────────────
  // Só um número confirmado pelo app dá ordens. Quem escreve para a empresa sem isso é cliente, por mais que diga ser o dono.

  const codigos = new Map<string, { quem: Quem; ate: number; erros: number }>();
  rota('POST', '/api/gemeo/whatsapp', (c) => {
    if (eu(c).papel === 'consulta') throw new HttpError(403, 'Seu acesso é só de consulta.');
    if (!config.whatsapp.token || !config.whatsapp.phoneId) throw new HttpError(409, 'Primeiro ligue o WhatsApp do Joe em Integrações.');
    if (!config.whatsapp.appSecret) throw new HttpError(409, 'Falta a chave secreta do WhatsApp em Integrações. Sem ela não dá para garantir que a mensagem é sua mesmo.');
    for (const [k, v] of codigos) if (v.quem.id === eu(c).id || v.ate < Date.now()) codigos.delete(k);
    const codigo = String(randomInt(100_000, 1_000_000));
    codigos.set(codigo, { quem: { ...eu(c), nome: quemE(c) }, ate: Date.now() + 10 * MIN, erros: 0 });
    return { codigo, mensagem: `Clone ${codigo}`, validade: 10 };
  });
  rota('DELETE', '/api/gemeo/whatsapp', (c) => { db.prepare('DELETE FROM gemeo_whats WHERE usuario = ?').run(eu(c).id); });

  const doContato = (c: Pick<Conversation, 'phone' | 'waUser'>, l: { fone: string; codigo_meta: string }) => (l.codigo_meta && c.waUser ? l.codigo_meta === c.waUser : !!c.phone && samePhone(c.phone, l.fone));
  const errosDeCodigo = new Map<string, { n: number; ate: number }>();
  /** a mensagem é o código do app? Então liga este WhatsApp à pessoa e devolve o que responder */
  function vincular(conv: Conversation): string | null {
    if (conv.channel !== 'whatsapp') return null;
    const ultima = [...conv.messages].reverse().find((m) => m.from !== 'sistema');
    const codigo = ultima?.from === 'cliente' ? /^\s*clone\s+(\d{6})\s*$/i.exec(ultima.text)?.[1] : undefined;
    if (!codigo) return null;
    const e = errosDeCodigo.get(conv.id);
    if (e && e.ate > Date.now() && e.n >= 5) return 'Muitos códigos errados. Espere 15 minutos e peça um código novo no app.';
    const v = codigos.get(codigo);
    if (!v || v.ate < Date.now()) {
      errosDeCodigo.set(conv.id, e && e.ate > Date.now() ? { n: e.n + 1, ate: e.ate } : { n: 1, ate: Date.now() + 15 * MIN });
      return 'Esse código não vale mais. Abra Clone digital no app da CVS e peça um novo.';
    }
    codigos.delete(codigo);
    db.prepare('INSERT OR REPLACE INTO gemeo_whats (usuario, nome, papel, fone, codigo_meta, em) VALUES (?, ?, ?, ?, ?, ?)').run(v.quem.id, v.quem.nome, v.quem.papel, normPhone(conv.phone), conv.waUser ?? '', Date.now());
    log('gemeo', `WhatsApp ligado ao acesso de ${v.quem.nome}.`);
    void notificar(deps, 'WhatsApp ligado ao seu clone', 'A partir de agora esse número pode mandar o clone para reuniões. Se não foi você, desligue em Clone digital.', '#/clone');
    return `Pronto, ${v.quem.nome.split(' ')[0]}! Reconheci o seu WhatsApp. Agora é só me pedir: "manda meu clone para uma reunião amanhã às 14h" ou colar o link da reunião.`;
  }
  /** quem está nesta conversa, se for alguém que confirmou o número e ainda tem acesso */
  function donoDaConversa(conv: Pick<Conversation, 'channel' | 'phone' | 'waUser'>): Quem | null {
    if (conv.channel !== 'whatsapp' || !config.whatsapp.appSecret || (config.agentes && !config.agentes.includes('gemeo'))) return null;
    const l = (db.prepare('SELECT * FROM gemeo_whats').all() as { usuario: string; nome: string; papel: Quem['papel']; fone: string; codigo_meta: string }[]).find((x) => doContato(conv, x));
    if (!l) return null;
    if (l.usuario === 'dono') return { id: 'dono', nome: l.nome, papel: 'dono' };
    const u = db.prepare('SELECT papel FROM usuarios WHERE id = ? AND ativo = 1').get(l.usuario) as { papel: Quem['papel'] } | undefined;
    return u ? { id: l.usuario, nome: l.nome, papel: u.papel } : null; // perdeu o acesso ao app, perdeu o clone
  }

  // ── tarefas de fundo ────────────────────────────────────────────────────

  function apagarPedido(id: string, u: Quem) {
    const p = db.prepare('SELECT quem FROM gemeo_pedidos WHERE id = ?').get(id) as { quem: string } | undefined;
    if (!p) throw new HttpError(404, 'Pedido não encontrado.');
    if (u.papel !== 'dono' && (JSON.parse(p.quem) as Quem).id !== u.id) throw new HttpError(403, 'Este pedido é de outra pessoa.');
    db.prepare('DELETE FROM gemeo_pedidos WHERE id = ?').run(id);
  }

  async function avisar(conversa: string | null | undefined, titulo: string, texto: string) {
    void notificar(deps, titulo, texto, '#/clone');
    if (!conversa) return;
    const conv = view(readState(db).data ?? {}).conversations.find((c) => c.id === conversa);
    // só para quem ainda é dono do clone, e pelo mesmo caminho do Joe (que grava na conversa)
    if (conv && donoDaConversa(conv)) await atendimento.dizer(conversa, `${titulo}\n${texto}`);
  }

  let trabalhando = false;
  async function tick() {
    if (trabalhando || ler('usado') !== '1' || !config.motor) return;
    trabalhando = true;
    try {
      for (const p of db.prepare('SELECT * FROM gemeo_pedidos ORDER BY criado_em LIMIT 20').all() as { id: string; dado: string; quem: string; conversa: string | null }[]) {
        const dado = JSON.parse(p.dado) as Pedido, u = JSON.parse(p.quem) as Quem, nome = dado.titulo || 'Reunião', quando = falado(dado.inicio!, dado.fuso ?? fusoPadrao);
        if (dado.inicio! < Date.now()) {
          db.prepare('DELETE FROM gemeo_pedidos WHERE id = ?').run(p.id);
          await avisar(p.conversa, '⚠️ Reunião não agendada', `“${nome}” (${quando}) passou da hora e o servidor das reuniões não voltou a tempo. O clone não participou.`);
          continue;
        }
        let r: Resultado;
        try { r = await operacoes.agendar(u, dado, p.conversa, p.id, false); } catch (e) { r = { aceita: false, codigo: 'erro', motivo: (e as Error).message }; }
        if (!r.aceita && r.codigo === 'fora_do_ar') break;
        db.prepare('DELETE FROM gemeo_pedidos WHERE id = ?').run(p.id);
        if (r.aceita) await avisar(p.conversa, '✅ Agora está agendada', `“${r.reuniao.titulo}”, ${quando}, com o clone ${r.reuniao.cloneNome}.${textoDaEntrada(r.reuniao)}`);
        else await avisar(p.conversa, '⚠️ Reunião não agendada', `“${nome}” (${quando}): ${r.motivo}`);
      }
      await lerAvisos();
    } catch (e) { if (!(e instanceof MotorForaDoAr)) log('gemeo', `Avisos do clone: ${(e as Error).message}`); } finally { trabalhando = false; }
  }

  async function lerAvisos() {
    const depois = Number(ler('aviso') ?? 0);
    const lista = await motor<{ n: number; reuniao: string; tipo: string; dado: Record<string, unknown> }[]>('GET', `/avisos?depois=${depois}`);
    for (const a of lista) {
      guardar('aviso', String(a.n)); // antes de avisar: numa falha, melhor perder um aviso do que repetir para sempre
      const d = a.dado, na = db.prepare('SELECT * FROM gemeo_agenda WHERE id = ?').get(a.reuniao) as { titulo: string; conversa: string | null } | undefined;
      const nome = `“${String(d.titulo ?? na?.titulo ?? 'Reunião')}”`;
      if (a.tipo === 'criado') void notificar(deps, d.ok === false ? '⚠️ O clone precisa de atenção' : '✨ Seu clone ficou pronto', d.ok === false ? 'A criação não terminou. Abra o app para ver o que refazer.' : 'Abra a sala de testes, converse com ele e aprove.', '#/clone');
      else if (a.tipo === 'lembrete') await avisar(na?.conversa, d.problema ? '⚠️ Reunião em instantes com problema' : '⏰ Reunião em instantes', `${nome} começa às ${falado(Number(d.inicio), fusoPadrao).split(' ').pop()}.${d.problema ? ` ${String(d.problema)}` : ' O clone vai entrar na hora.'}`);
      else if (a.tipo === 'ponte' && d.ok === false) await avisar(na?.conversa, '⚠️ O clone não entrou na reunião', `${nome}: a entrada automática falhou. Dá para abrir a reunião no app e usar o modo assistido.`);
      else if (a.tipo === 'etapa' && d.etapa === 'na_sala') await avisar(na?.conversa, '🟢 O clone está na sala', `${nome} começou. Acompanhe ou assuma pelo app.`);
      else if (a.tipo === 'terminou') {
        const { reuniao } = await motor<{ reuniao: ReuniaoResumo }>('GET', `/reunioes/${encodeURIComponent(a.reuniao)}`).catch(() => ({ reuniao: null }));
        if (d.estado === 'falhou') await avisar(na?.conversa, '🔴 A reunião não aconteceu como devia', `${nome}: ${String(d.motivo ?? 'o clone não conseguiu participar.')}`);
        else await avisar(na?.conversa, '🏁 Reunião encerrada', textoDaAta(nome, reuniao?.ata ?? null));
      }
    }
  }

  return { ...operacoes, vincular, donoDaConversa, tick };
}

/** o que a pessoa ainda precisa fazer para o clone chegar lá — nunca dar a entender que ele entra sozinho quando não entra */
export function textoDaEntrada(r: Pick<ReuniaoResumo, 'entrada' | 'plataforma'> & { convidar?: string }): string {
  if (r.entrada === 'sala') return r.convidar ? ` Mande este link para os participantes: ${r.convidar}` : '';
  if (r.entrada === 'ponte') return ' Ele pede para entrar pelo link na hora marcada; se a reunião tiver sala de espera, alguém precisa aceitar.';
  return ' Atenção: nessa plataforma ele não entra sozinho. Alguém que esteja na reunião precisa abrir a tela do clone no app e compartilhar.';
}

export function textoDaAta(nome: string, ata: ReuniaoResumo['ata']): string {
  if (!ata) return `${nome} terminou. Não houve conversa suficiente para um resumo.`;
  const lista = (t: string, l: string[]) => (l.length ? `\n${t}:\n${l.slice(0, 8).map((x) => `• ${x}`).join('\n')}` : '');
  const tarefas = (ata.tarefas ?? []).map((t) => [t.o_que, t.quem && `(${t.quem})`, t.prazo && `prazo: ${t.prazo}`].filter(Boolean).join(' '));
  return `${nome} terminou. ${ata.resumo ?? ''}${lista('Decisões', ata.decisoes ?? [])}${lista('Tarefas', tarefas)}${lista('Ficou em aberto', ata.pendencias ?? [])}`.trim().slice(0, 1500);
}
