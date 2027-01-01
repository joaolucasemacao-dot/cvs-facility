// Conversas antigas saem do "documento" que vai para o celular e ficam guardadas aqui, inteiras.
// Sem isto, uma empresa com 20 pessoas por dia enchia o espaço do celular em um ou dois meses. Nada se perde:
// quem volta a falar traz a conversa de volta, e o app mostra as mensagens antigas quando a pessoa pede.
import { diaDe } from '../src/lib/dates.ts';
import type { Conversation } from '../src/store/types';
import type { Deps } from './app.ts';
import type { DB } from './db.ts';
import { HttpError, send, type Router } from './http.ts';
import { mutateState, type Doc } from './state.ts';
import { samePhone } from '../src/lib/telefone.ts';

/** a partir deste tamanho (letras) começa a enxugar; empresas pequenas nunca chegam aqui */
export const TETO = 600_000;
/** quantas mensagens ficam no celular, conforme a conversa é mais ou menos recente */
const DEGRAUS = [{ ate: 40, msgs: 60 }, { ate: 150, msgs: 20 }, { ate: 400, msgs: 8 }], DIAS_NO_APP = 15, DIA = 86_400_000;
export type Guardado = Record<string, { respostas: number; pessoas: number; fechados: number }>;

/** o que uma conversa conta em cada mês (as mesmas contas de "Meu resultado") */
function contas(c: Conversation | null): Guardado {
  const o: Guardado = {}; if (!c || c.channel === 'simulacao') return o;
  const no = (m: string) => (o[m] ??= { respostas: 0, pessoas: 0, fechados: 0 });
  for (const m of c.messages) { if (m.from === 'agente') no(diaDe(m.at).slice(0, 7)).respostas++; else if (m.from === 'cliente') no(diaDe(m.at).slice(0, 7)).pessoas = 1; }
  if (c.stage === 'fechado') no(diaDe(c.messages.at(-1)?.at ?? c.updatedAt).slice(0, 7)).fechados = 1;
  return o;
}
/** o que sai da conversa continua contado no mês certo */
function acertarContas(d: Doc, antes: Conversation | null, depois: Conversation | null) {
  const a = contas(antes), b = contas(depois), g = { ...(d.joeGuardado as Guardado ?? {}) };
  for (const m of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[m], y = b[m], v = { ...(g[m] ?? { respostas: 0, pessoas: 0, fechados: 0 }) };
    for (const k of ['respostas', 'pessoas', 'fechados'] as const) v[k] = Math.max(0, v[k] + (x?.[k] ?? 0) - (y?.[k] ?? 0));
    if (v.respostas || v.pessoas || v.fechados) g[m] = v; else delete g[m];
  }
  d.joeGuardado = Object.fromEntries(Object.entries(g).sort().slice(-24));
}

const tabelas = (db: DB) => db.exec(`
  CREATE TABLE IF NOT EXISTS conversas_guardadas (id TEXT PRIMARY KEY, nome TEXT NOT NULL, phone TEXT NOT NULL, quem TEXT NOT NULL, at TEXT NOT NULL, dados TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS mensagens_guardadas (conv TEXT NOT NULL, id TEXT NOT NULL, at TEXT NOT NULL, dados TEXT NOT NULL, PRIMARY KEY (conv, id));
  CREATE INDEX IF NOT EXISTS guardadas_phone ON conversas_guardadas (phone);`);
const quemE = (c: Conversation) => c.igsid || c.waUser || '', digitos = (p: string) => p.replace(/\D/g, '');

export function enxugar(db: DB, agora = Date.now(), teto = TETO): { mensagens: number; conversas: number } {
  const conta = db.prepare('SELECT COUNT(*) n FROM mensagens_guardadas WHERE conv = ?'), n = { mensagens: 0, conversas: 0 }, tam = (db.prepare('SELECT LENGTH(data) n FROM state WHERE id = 1').get() as { n: number } | undefined)?.n ?? 0;
  if (tam <= teto) return n;
  const gm = db.prepare('INSERT OR IGNORE INTO mensagens_guardadas (conv, id, at, dados) VALUES (?, ?, ?, ?)'), gc = db.prepare('INSERT OR REPLACE INTO conversas_guardadas (id, nome, phone, quem, at, dados) VALUES (?, ?, ?, ?, ?, ?)');
  // arquivo e documento mudam juntos (mutateState é tudo ou nada): uma queda no meio não perde nem repete nada
  mutateState(db, (d) => {
    const l = [...((d.conversations ?? []) as Conversation[])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), fica: Conversation[] = [];
    l.forEach((c, i) => {
      const velha = agora - Date.parse(c.updatedAt) > DIAS_NO_APP * DIA;
      // quem pediu para parar e quem espera uma pessoa nunca saem: o Joe precisa lembrar
      if (i >= 400 && velha && !c.parouEm && !c.needsHuman && !c.unread) {
        const novas = c.messages.filter((m) => Number(gm.run(c.id, m.id, m.at, JSON.stringify(m)).changes) > 0);
        gc.run(c.id, c.contactName, digitos(c.phone), quemE(c), c.updatedAt, JSON.stringify({ ...c, messages: [] }));
        acertarContas(d, { ...c, messages: novas }, null); n.conversas++; return;
      }
      const max = DEGRAUS.find((g) => i < g.ate)?.msgs ?? 4;
      if (c.messages.length <= max) { fica.push(c); return; }
      const sai = c.messages.slice(0, -max), novas = sai.filter((m) => Number(gm.run(c.id, m.id, m.at, JSON.stringify(m)).changes) > 0), resto = c.messages.slice(-max);
      const novo = { ...c, messages: resto, antigas: (conta.get(c.id) as { n: number }).n };
      acertarContas(d, { ...c, messages: [...novas, ...resto] }, novo); n.mensagens += sai.length; fica.push(novo);
    });
    if (!n.mensagens && !n.conversas) return false;
    d.conversations = fica;
  });
  return n;
}

/** a pessoa voltou a falar: a conversa guardada volta com as últimas mensagens (chamar dentro de mutateState) */
export function trazerDeVolta(db: DB, d: Doc, quem: { phone?: string; user?: string }): Conversation | undefined {
  const fim = digitos(quem.phone ?? '').slice(-8);
  const l = (fim ? db.prepare("SELECT dados FROM conversas_guardadas WHERE phone LIKE '%' || ? ORDER BY at DESC LIMIT 20").all(fim) : []) as { dados: string }[];
  const u = quem.user ? db.prepare('SELECT dados FROM conversas_guardadas WHERE quem = ? LIMIT 1').get(quem.user) as { dados: string } | undefined : undefined;
  const c = [u, ...l].filter((x): x is { dados: string } => !!x).map((x) => JSON.parse(x.dados) as Conversation).find((x) => x.channel !== 'simulacao' && ((quem.user && quemE(x) === quem.user) || (quem.phone && samePhone(x.phone, quem.phone))));
  if (!c) return undefined;
  const m = (db.prepare('SELECT id, dados FROM mensagens_guardadas WHERE conv = ? ORDER BY at DESC LIMIT 12').all(c.id) as { id: string; dados: string }[]).reverse();
  const total = (db.prepare('SELECT COUNT(*) n FROM mensagens_guardadas WHERE conv = ?').get(c.id) as { n: number }).n;
  const volta: Conversation = { ...c, messages: m.map((x) => JSON.parse(x.dados) as Conversation['messages'][number]), antigas: Math.max(0, total - m.length) };
  for (const x of m) db.prepare('DELETE FROM mensagens_guardadas WHERE conv = ? AND id = ?').run(c.id, x.id);
  db.prepare('DELETE FROM conversas_guardadas WHERE id = ?').run(c.id);
  acertarContas(d, null, volta);
  return volta;
}

/** apagou a conversa no app (ou a pessoa pediu a exclusão dos dados): some daqui também, com as fotos dela */
export function limparApagadas(db: DB) {
  const tem = db.prepare('SELECT 1 FROM mensagens_guardadas LIMIT 1').get(), fotos = db.prepare("SELECT key FROM blobs WHERE key LIKE 'wa_in_%' AND created_at < ?").all(new Date(Date.now() - DIA).toISOString()) as { key: string }[];
  if (!tem && !fotos.length) return;
  const txt = (db.prepare('SELECT data FROM state WHERE id = 1').get() as { data: string } | undefined)?.data; if (!txt) return;
  const vivas = new Set(((JSON.parse(txt) as Doc).conversations as Conversation[] ?? []).map((c) => c.id));
  for (const r of db.prepare('SELECT id FROM conversas_guardadas').all() as { id: string }[]) vivas.add(r.id);
  for (const r of db.prepare('SELECT DISTINCT conv FROM mensagens_guardadas').all() as { conv: string }[]) if (!vivas.has(r.conv)) db.prepare('DELETE FROM mensagens_guardadas WHERE conv = ?').run(r.conv);
  const usada = db.prepare('SELECT 1 FROM mensagens_guardadas WHERE INSTR(dados, ?) > 0 LIMIT 1');
  for (const f of fotos) if (!txt.includes(f.key) && !usada.get(f.key)) db.prepare('DELETE FROM blobs WHERE key = ?').run(f.key);
}

export function registerArquivo(router: Router, { db, log }: Deps) {
  tabelas(db);
  router.add('GET', '/api/conversas/:id/antigas', ({ res, params }) => {
    if (!/^[\w-]{3,80}$/.test(params.id)) throw new HttpError(400, 'Conversa inválida.');
    send(res, 200, { mensagens: (db.prepare('SELECT dados FROM mensagens_guardadas WHERE conv = ? ORDER BY at DESC LIMIT 500').all(params.id) as { dados: string }[]).reverse().map((x) => JSON.parse(x.dados)) });
  });
  router.add('GET', '/api/conversas-guardadas', ({ res, url }) => {
    const q = (url.searchParams.get('busca') ?? '').trim().slice(0, 60), d = /[a-z]/i.test(q) || digitos(q).length < 4 ? '' : digitos(q); // só números compridos procuram no telefone
    const l = db.prepare("SELECT id, nome, phone, at FROM conversas_guardadas WHERE ? = '' OR INSTR(LOWER(nome), LOWER(?)) > 0 OR (? <> '' AND INSTR(phone, ?) > 0) ORDER BY at DESC LIMIT 60").all(q, q, d, d);
    send(res, 200, { conversas: l, total: (db.prepare('SELECT COUNT(*) n FROM conversas_guardadas').get() as { n: number }).n });
  });
  let ultima = 0;
  /** chamado a cada 30 s; a conta de tamanho é barata e só trabalha quando passa do teto */
  return () => {
    try {
      const n = enxugar(db); if (n.mensagens || n.conversas) log('arquivo', `Guardei ${n.mensagens} mensagens e ${n.conversas} conversas antigas para o app continuar leve.`);
      if (Date.now() - ultima > 3600_000) { ultima = Date.now(); limparApagadas(db); }
    } catch (e) { log('erro', `Arquivo de conversas: ${(e as Error).message}`); }
  };
}
