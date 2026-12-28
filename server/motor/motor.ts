// Motor de Reuniões: sessões, fila, trabalhadores, capacidade, conexões e recuperação de falhas.
// Não sabe nada de WhatsApp nem de Joe: recebe pedidos estruturados da CVS e responde com o que aconteceu de verdade.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../http.ts';
import { calcular, type Capacidade, type Medido } from './capacidade.ts';
import { Cofre } from './cofre.ts';
import { administrar, cracha, type LiveKit, type Papel } from './salas.ts';
import { Personagens } from './personagens.ts';
import { lerLink, type Pontes, type Plataforma } from './pontes.ts';

export const PASSOS = ['frente', 'esquerda', 'direita', 'cima', 'baixo', 'centro', 'sorriso'] as const;
/** o que a pessoa lê. A autorização é gravada com a câmera ligada e tem palavras sorteadas. */
export const TEXTOS: Record<string, string> = {
  natural: 'Olá, tudo bem? Hoje estou gravando a minha voz para criar uma representação digital minha. Quero que essa voz soe exatamente como eu converso normalmente.',
  explicacao: 'Imagine que estou explicando um produto para um cliente. Vou explicar todos os detalhes com calma, clareza e segurança, como faria em uma reunião profissional.',
  entusiasmo: 'Essa é uma oportunidade muito interessante! Quero mostrar para você tudo o que podemos construir e como essa solução pode facilitar o seu dia a dia.',
};
export const VOZES = ['autorizacao', ...Object.keys(TEXTOS)];
type Analise = { ok: boolean; nota?: number; dicas: string[]; medidas?: Record<string, number>; ouviu?: string };
type Passos = Record<string, { partes: number; bytes: number; mime: string; em: number; pronto?: boolean; conferindo?: number; analise?: Analise }>;
type Documento = { id: string; nome: string; bytes: number; estado: 'lendo' | 'pronto' | 'falhou'; letras?: number; erro?: string };
interface Conferencia { cliente: string; clone: string; arquivo: string; passo?: string; doc?: string; chave: string; em: number }
const MINUTO = 60_000;
/** o trabalhador que não dá sinal por este tempo é dado como caído */
const SINAL = 30_000;
/** quanto antes do horário o clone entra na sala */
const ANTECEDENCIA = 2 * MINUTO;
/** depois do horário, quanto a fila ainda tenta achar vaga antes de avisar que não deu */
const TOLERANCIA = 10 * MINUTO;
const TENTATIVAS = 4;
/** ocupa o horário: a que já acabou e só escreve o resumo não ocupa mais */
const ACONTECE = "estado IN ('agendada','fila','preparando','ao_vivo','reconectando') AND NOT (estado = 'ao_vivo' AND motivo IS NOT NULL)";
const VIVAS = ['preparando', 'ao_vivo', 'reconectando'];

const FINS: Record<string, string> = { todos_sairam: 'Todos saíram.', ninguem_entrou: 'Ninguém entrou na sala.', tempo_esgotado: 'O tempo marcado acabou.' };
export type Estado = 'agendada' | 'fila' | 'preparando' | 'ao_vivo' | 'reconectando' | 'concluida' | 'cancelada' | 'falhou';
export type Modo = 'ouvir' | 'participar' | 'autonomo';

export interface Clone {
  id: string; cliente: string; nome: string; dono: string; estado: 'rascunho' | 'criando' | 'falhou' | 'pronto' | 'aprovado'; ativo: number;
  persona: string; fala: string; permissoes: string; consentimento: string; passos: string; documentos: string; relatorio: string | null; avaliacao: string | null;
  chave: Uint8Array | null; versao: number; criado_em: number; aprovado_em: number | null; revogado_em: number | null; frase: string; origem: 'pessoa' | 'sintetico';
}
export interface Reuniao {
  id: string; cliente: string; clone: string; tipo: 'reuniao' | 'teste' | 'conversa' | 'criacao'; titulo: string; plataforma: Plataforma; link: string; entrada: string;
  inicio: number; fim: number; fuso: string; modo: Modo; estado: Estado; motivo: string | null; trabalhador: string | null; sessao: string | null; chave: string | null;
  tentativas: number; convite: string; cerebro: string | null; pessoas: string; medidas: string; ata: string | null; origem: string; criado_em: number;
  comecou_em: number | null; terminou_em: number | null; ponte: string | null; pausada: number; assumida: number; lembrada: number; tentar_em: number | null;
  /** conversa com uma personagem: qual, e quem é a pessoa */
  personagem: string | null; pessoa: string | null;
}
interface Trabalhador { id: string; nome: string; vagas: number; medido: string; visto_em: number; saindo: number }

export interface Opcoes {
  db?: DatabaseSync; pasta: string; segredo: string; livekit: LiveKit; pontes: Pontes; publico: string; corpos?: Personagens['catalogo']; buscar?: typeof fetch; agora?: () => number; log?: (t: string) => void;
}

const id = (n = 10) => randomBytes(n).toString('hex');
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const j = <T>(t: string | null | undefined, padrao: T): T => { try { return t ? JSON.parse(t) as T : padrao; } catch { return padrao; } };

export class Motor {
  db: DatabaseSync;
  cofre: Cofre;
  o: Opcoes;
  agora: () => number;
  private esperas = new Map<string, Set<() => void>>();
  private comecou: number;
  private conferencias = new Map<string, Conferencia>();
  personagens: Personagens;

  constructor(o: Opcoes) {
    this.o = o;
    this.agora = o.agora ?? Date.now;
    this.comecou = this.agora();
    if (o.db) this.db = o.db;
    else { mkdirSync(o.pasta, { recursive: true, mode: 0o700 }); this.db = new DatabaseSync(join(o.pasta, 'motor.db')); }
    this.cofre = new Cofre(join(o.pasta, 'cofre'), o.segredo);
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS clones (id TEXT PRIMARY KEY, cliente TEXT NOT NULL, nome TEXT NOT NULL, dono TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'rascunho',
        ativo INTEGER NOT NULL DEFAULT 0, persona TEXT NOT NULL DEFAULT '{}', fala TEXT NOT NULL DEFAULT '{}', permissoes TEXT NOT NULL DEFAULT '{}', consentimento TEXT NOT NULL,
        passos TEXT NOT NULL DEFAULT '{}', documentos TEXT NOT NULL DEFAULT '[]', relatorio TEXT, avaliacao TEXT, chave BLOB, versao INTEGER NOT NULL DEFAULT 0, criado_em INTEGER NOT NULL, aprovado_em INTEGER, revogado_em INTEGER, frase TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS clones_cliente ON clones (cliente);
      CREATE TABLE IF NOT EXISTS reunioes (id TEXT PRIMARY KEY, cliente TEXT NOT NULL, clone TEXT NOT NULL, tipo TEXT NOT NULL, titulo TEXT NOT NULL, plataforma TEXT NOT NULL, link TEXT NOT NULL DEFAULT '',
        entrada TEXT NOT NULL DEFAULT 'sala', inicio INTEGER NOT NULL, fim INTEGER NOT NULL, fuso TEXT NOT NULL, modo TEXT NOT NULL, estado TEXT NOT NULL, motivo TEXT, trabalhador TEXT, sessao TEXT, chave TEXT,
        tentativas INTEGER NOT NULL DEFAULT 0, convite TEXT NOT NULL UNIQUE, cerebro TEXT, pessoas TEXT NOT NULL DEFAULT '[]', medidas TEXT NOT NULL DEFAULT '{}', ata TEXT, origem TEXT NOT NULL DEFAULT 'app',
        criado_em INTEGER NOT NULL, comecou_em INTEGER, terminou_em INTEGER, ponte TEXT, pausada INTEGER NOT NULL DEFAULT 0, assumida INTEGER NOT NULL DEFAULT 0, lembrada INTEGER NOT NULL DEFAULT 0, tentar_em INTEGER);
      CREATE INDEX IF NOT EXISTS reunioes_cliente ON reunioes (cliente, inicio);
      CREATE INDEX IF NOT EXISTS reunioes_estado ON reunioes (estado, inicio);
      CREATE TABLE IF NOT EXISTS eventos (n INTEGER PRIMARY KEY AUTOINCREMENT, cliente TEXT NOT NULL, reuniao TEXT NOT NULL, em INTEGER NOT NULL, tipo TEXT NOT NULL, dado TEXT NOT NULL, aviso INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS eventos_reuniao ON eventos (reuniao, n);
      CREATE INDEX IF NOT EXISTS eventos_aviso ON eventos (cliente, aviso, n);
      CREATE TABLE IF NOT EXISTS vistos (sessao TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (sessao, n)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS ordens (n INTEGER PRIMARY KEY AUTOINCREMENT, alvo TEXT NOT NULL, dado TEXT NOT NULL, em INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ordens_alvo ON ordens (alvo, n);
      CREATE TABLE IF NOT EXISTS trabalhadores (id TEXT PRIMARY KEY, nome TEXT NOT NULL, vagas INTEGER NOT NULL, medido TEXT NOT NULL, visto_em INTEGER NOT NULL, saindo INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS oferta (id INTEGER PRIMARY KEY CHECK (id = 1), vagas INTEGER NOT NULL, em INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS avaliacoes (reuniao TEXT PRIMARY KEY, cliente TEXT NOT NULL, pessoa TEXT NOT NULL, com TEXT NOT NULL, dado TEXT NOT NULL, em INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS auditoria (n INTEGER PRIMARY KEY AUTOINCREMENT, em INTEGER NOT NULL, cliente TEXT NOT NULL, quem TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT NOT NULL);
    `);
    this.personagens = new Personagens(this, o.corpos);
  }

  // ── apoio ───────────────────────────────────────────────────────────────

  um<T>(sql: string, ...v: unknown[]): T | undefined { return this.db.prepare(sql).get(...v as never[]) as T | undefined; }
  muitos<T>(sql: string, ...v: unknown[]): T[] { return this.db.prepare(sql).all(...v as never[]) as T[]; }
  rodar(sql: string, ...v: unknown[]) { return this.db.prepare(sql).run(...v as never[]); }

  auditar(cliente: string, quem: string, acao: string, alvo: string) {
    this.rodar('INSERT INTO auditoria (em, cliente, quem, acao, alvo) VALUES (?, ?, ?, ?, ?)', this.agora(), cliente, quem.slice(0, 80), acao, alvo.slice(0, 200));
  }

  /** `aviso`: também interessa a quem não está olhando a tela (vira notificação na CVS) */
  evento(r: Reuniao, tipo: string, dado: Record<string, unknown> = {}, aviso = false) {
    this.rodar('INSERT INTO eventos (cliente, reuniao, em, tipo, dado, aviso) VALUES (?, ?, ?, ?, ?, ?)', r.cliente, r.id, this.agora(), tipo, JSON.stringify(dado), aviso ? 1 : 0);
    this.acordar(`r:${r.id}`); this.acordar(`c:${r.cliente}`);
  }

  private ordenar(alvo: string, dado: Record<string, unknown>) {
    this.rodar('INSERT INTO ordens (alvo, dado, em) VALUES (?, ?, ?)', alvo, JSON.stringify(dado), this.agora());
    this.acordar(alvo);
  }

  private acordar(chave: string) { const s = this.esperas.get(chave); this.esperas.delete(chave); s?.forEach((f) => f()); }

  /** espera até algo novo acontecer com `chave` (ou o tempo acabar) */
  esperar(chave: string, ms: number): Promise<void> {
    return new Promise((ok) => {
      const s = this.esperas.get(chave) ?? new Set();
      const t = setTimeout(() => { s.delete(fim); ok(); }, ms);
      const fim = () => { clearTimeout(t); ok(); };
      s.add(fim);
      this.esperas.set(chave, s);
    });
  }

  async ordens(alvo: string, depois: number, espera: number) {
    const buscar = () => this.muitos<{ n: number; dado: string }>('SELECT n, dado FROM ordens WHERE alvo = ? AND n > ? ORDER BY n LIMIT 100', alvo, depois).map((l) => ({ n: l.n, dado: JSON.parse(l.dado) }));
    let achadas = buscar();
    if (!achadas.length && espera > 0) { await this.esperar(alvo, Math.min(espera, 25) * 1000); achadas = buscar(); }
    return achadas;
  }

  // ── clones ──────────────────────────────────────────────────────────────

  clone(cliente: string, cid: string): Clone {
    const c = this.um<Clone>('SELECT * FROM clones WHERE id = ? AND cliente = ?', cid, cliente);
    if (!c) throw new HttpError(404, 'Clone não encontrado.');
    return c;
  }

  /** as pessoas clonadas; `todos` inclui os corpos sintéticos das personagens */
  clones(cliente: string, todos = false) { return this.muitos<Clone>(`SELECT * FROM clones WHERE cliente = ? ${todos ? '' : "AND origem = 'pessoa'"} ORDER BY criado_em`, cliente); }

  verClone(c: Clone) {
    const criacao = this.um<Reuniao>("SELECT * FROM reunioes WHERE clone = ? AND tipo = 'criacao' ORDER BY criado_em DESC LIMIT 1", c.id);
    return {
      id: c.id, nome: c.nome, dono: c.dono, estado: c.estado, ativo: !!c.ativo && !c.revogado_em, persona: j(c.persona, {}), fala: j(c.fala, {}), permissoes: j(c.permissoes, {}),
      consentimento: j(c.consentimento, null), passos: j(c.passos, {}), documentos: j(c.documentos, []), relatorio: j(c.relatorio, null), avaliacao: j(c.avaliacao, null), versao: c.versao, criadoEm: c.criado_em,
      aprovadoEm: c.aprovado_em, revogadoEm: c.revogado_em, textos: { autorizacao: c.frase, ...TEXTOS },
      criacao: criacao ? { estado: criacao.estado, motivo: criacao.motivo, progresso: this.progresso(criacao.id) } : null,
      reunioes: this.um<{ n: number }>("SELECT count(*) n FROM reunioes WHERE clone = ? AND tipo = 'reuniao' AND estado = 'concluida'", c.id)!.n,
    };
  }

  /** o último aviso de cada parte (rosto e voz andam juntos) */
  private progresso(rid: string) {
    const p: Record<string, { valor: number; detalhe: string }> = {};
    for (const parte of ['rosto', 'voz']) {
      const e = this.um<{ dado: string }>("SELECT dado FROM eventos WHERE reuniao = ? AND tipo = 'progresso' AND dado LIKE ? ORDER BY n DESC LIMIT 1", rid, `{"parte":"${parte}"%`);
      if (e) { const { valor, detalhe } = JSON.parse(e.dado); p[parte] = { valor, detalhe }; }
    }
    return p;
  }

  /** O clone é sempre de quem está gravando: a pessoa declara isso, lê uma frase sorteada na câmera e a voz é conferida. */
  criarClone(cliente: string, quem: string, d: { nome?: string; dono?: string; proprio?: boolean; ciente?: boolean; responsavel?: boolean; limite?: number }) {
    const nome = String(d.nome ?? '').trim().slice(0, 60);
    if (nome.length < 2) throw new HttpError(400, 'Escreva o seu nome.');
    if (d.proprio !== true || d.ciente !== true || d.responsavel !== true) throw new HttpError(400, 'Para criar o clone é preciso confirmar as três autorizações.');
    if (this.clones(cliente).length >= (d.limite ?? 20)) throw new HttpError(409, 'O limite de clones desta conta foi atingido.');
    const palavras = ['girassol', 'cadeira', 'montanha', 'violão', 'janela', 'laranja', 'relógio', 'caderno', 'farol', 'ponte', 'chuva', 'padaria', 'estrada', 'martelo', 'sorvete', 'biblioteca'];
    const sorteio = [...palavras].sort(() => randomInt(3) - 1).slice(0, 3);
    const c = { id: id(), frase: `Eu, ${nome}, autorizo a CVS a criar o meu clone digital com o meu rosto e a minha voz. As palavras de hoje são ${sorteio[0]}, ${sorteio[1]} e ${sorteio[2]}.` };
    this.rodar('INSERT INTO clones (id, cliente, nome, dono, consentimento, chave, criado_em, frase, permissoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', c.id, cliente, nome, String(d.dono ?? quem).slice(0, 80),
      JSON.stringify({ em: this.agora(), por: quem, proprio: true, ciente: true, responsavel: true, vozConferida: false }), this.cofre.novaChave(cliente), this.agora(), c.frase, JSON.stringify({ usar: ['dono'] }));
    this.auditar(cliente, quem, 'clone.criado', c.id);
    return this.verClone(this.clone(cliente, c.id));
  }

  mudarClone(cliente: string, quem: string, cid: string, d: { persona?: Record<string, unknown>; fala?: Record<string, unknown>; permissoes?: Record<string, unknown> }) {
    const c = this.clone(cliente, cid);
    if (d.persona) {
      const texto = JSON.stringify(d.persona);
      if (texto.length > 400_000) throw new HttpError(413, 'Conhecimentos demais. Remova algum documento.');
      this.rodar('UPDATE clones SET persona = ? WHERE id = ?', texto, c.id);
    }
    if (d.fala) this.rodar('UPDATE clones SET fala = ? WHERE id = ?', JSON.stringify(d.fala), c.id);
    if (d.permissoes) { this.rodar('UPDATE clones SET permissoes = ? WHERE id = ?', JSON.stringify(d.permissoes), c.id); this.personagens.conferirCorpo(c.id); }
    this.auditar(cliente, quem, `clone.mudou:${Object.keys(d).join(',')}`, c.id);
    return this.verClone(this.clone(cliente, cid));
  }

  private chaveDe(c: Clone): Buffer {
    if (!c.chave || c.revogado_em) throw new HttpError(410, 'A autorização deste clone foi retirada.');
    return this.cofre.chave(c.cliente, c.chave);
  }

  /** Um pedaço da gravação de um passo. `parte` 0 recomeça o passo do zero. */
  gravarCaptura(cliente: string, cid: string, passo: string, parte: number, bytes: Buffer, mime: string) {
    const c = this.clone(cliente, cid);
    if (![...PASSOS, ...VOZES].includes(passo as never)) throw new HttpError(400, 'Passo desconhecido.');
    if (c.estado === 'criando') throw new HttpError(409, 'O clone está sendo criado agora. Espere terminar.');
    const chave = this.chaveDe(c), nome = `captura-${passo}`, passos = j<Passos>(c.passos, {});
    const atual = passos[passo];
    if (parte === 0) { this.cofre.apagar(cid, nome); passos[passo] = { partes: 0, bytes: 0, mime: mime.slice(0, 80), em: this.agora() }; }
    else if (!atual || atual.pronto) throw new HttpError(409, 'Recomece este passo.');
    else if (parte < atual.partes) return { partes: atual.partes }; // reenvio de um pedaço que já chegou
    else if (parte > atual.partes) throw new HttpError(409, 'Faltou um pedaço da gravação.');
    const p = passos[passo];
    if (p.bytes + bytes.length > 80 * 1024 * 1024) throw new HttpError(413, 'Gravação longa demais.');
    this.cofre.acrescentar(cid, nome, chave, bytes);
    p.partes += 1; p.bytes += bytes.length;
    this.rodar('UPDATE clones SET passos = ? WHERE id = ?', JSON.stringify(passos), cid);
    return { partes: p.partes };
  }

  /** Terminou de gravar um passo: um trabalhador confere na hora (rosto visível, luz, leitura certa) e o passo só vale se servir. */
  concluirCaptura(cliente: string, cid: string, passo: string) {
    const c = this.clone(cliente, cid), passos = j<Passos>(c.passos, {}), p = passos[passo];
    if (!p?.bytes) throw new HttpError(409, 'Nada foi gravado neste passo.');
    const palavras = c.frase.match(/hoje são (.+), (.+) e (.+)\.$/)?.slice(1) ?? [];
    this.pedirConferencia(c, `captura-${passo}`, (PASSOS as readonly string[]).includes(passo)
      ? { o_que: 'rosto', passo, frente: passos.frente?.analise?.medidas ?? null }
      : { o_que: 'voz', passo, texto: passo === 'autorizacao' ? c.frase : TEXTOS[passo], palavras }, { passo });
    delete p.analise; p.pronto = false; p.conferindo = this.agora();
    this.rodar('UPDATE clones SET passos = ? WHERE id = ?', JSON.stringify(passos), cid);
    return this.verClone(this.clone(cliente, cid));
  }

  private pedirConferencia(c: Clone, arquivo: string, dado: Record<string, unknown>, alvo: { passo?: string; doc?: string }) {
    const t = this.vivos().filter((x) => !x.saindo).sort((a, b) => (j<Medido>(a.medido, {}).carga ?? 0) - (j<Medido>(b.medido, {}).carga ?? 0))[0];
    if (!t) throw new HttpError(503, 'O servidor que prepara os clones está desligado agora. O que você gravou está guardado; tente de novo em alguns minutos.');
    const qual = id(8), chave = randomBytes(24).toString('base64url');
    for (const [k, v] of this.conferencias) if (this.agora() - v.em > 5 * MINUTO) this.conferencias.delete(k);
    this.conferencias.set(qual, { cliente: c.cliente, clone: c.id, arquivo, ...alvo, chave: hash(chave), em: this.agora() });
    this.ordenar(`t:${t.id}`, { type: 'conferir', id: qual, chave, ...dado });
  }

  conferencia(qual: string, chave: string): Conferencia {
    const c = this.conferencias.get(qual);
    if (!c || c.chave !== hash(chave)) throw new HttpError(401, 'Acesso negado.');
    return c;
  }

  conferido(qual: string, chave: string, d: Analise & { texto?: string }) {
    const f = this.conferencia(qual, chave), c = this.clone(f.cliente, f.clone);
    this.conferencias.delete(qual);
    if (f.passo) {
      const passos = j<Passos>(c.passos, {}), p = passos[f.passo];
      if (!p) return;
      delete p.conferindo;
      p.analise = { ok: d.ok === true, nota: d.nota, dicas: (d.dicas ?? []).slice(0, 5), medidas: d.medidas, ouviu: d.ouviu };
      p.pronto = d.ok === true;
      this.rodar('UPDATE clones SET passos = ? WHERE id = ?', JSON.stringify(passos), c.id);
    } else if (f.doc) {
      const docs = j<Documento[]>(c.documentos, []), doc = docs.find((x) => x.id === f.doc);
      this.cofre.apagar(c.id, f.arquivo);
      if (!doc) return;
      if (d.ok && d.texto) {
        this.cofre.apagar(c.id, `doc-${doc.id}`);
        this.cofre.acrescentar(c.id, `doc-${doc.id}`, this.chaveDe(c), Buffer.from(d.texto));
        Object.assign(doc, { estado: 'pronto', letras: d.texto.length });
      } else Object.assign(doc, { estado: 'falhou', erro: d.dicas?.[0] ?? 'Não consegui ler o arquivo.' });
      this.rodar('UPDATE clones SET documentos = ? WHERE id = ?', JSON.stringify(docs), c.id);
    }
  }

  // ── documentos que o clone conhece ──────────────────────────────────────

  novoDocumento(cliente: string, quem: string, cid: string, nome: string, bytes: Buffer) {
    const c = this.clone(cliente, cid), docs = j<Documento[]>(c.documentos, []), limpo = nome.replace(/[\\/\0]/g, '_').trim().slice(0, 100);
    if (!/\.(txt|md|docx|pdf)$/i.test(limpo)) throw new HttpError(400, 'Mande um arquivo .pdf, .docx, .txt ou .md.');
    if (!bytes.length) throw new HttpError(400, 'O arquivo está vazio.');
    if (docs.length >= 30) throw new HttpError(409, 'Já há 30 documentos. Remova algum.');
    const doc: Documento = { id: id(5), nome: limpo, bytes: bytes.length, estado: 'lendo' };
    this.cofre.acrescentar(cid, `lendo-${doc.id}`, this.chaveDe(c), bytes);
    try { this.pedirConferencia(c, `lendo-${doc.id}`, { o_que: 'documento', nome: limpo }, { doc: doc.id }); } catch (e) { this.cofre.apagar(cid, `lendo-${doc.id}`); throw e; }
    this.rodar('UPDATE clones SET documentos = ? WHERE id = ?', JSON.stringify([...docs, doc]), cid);
    this.auditar(cliente, quem, 'clone.documento', cid);
    return this.verClone(this.clone(cliente, cid));
  }

  apagarDocumento(cliente: string, quem: string, cid: string, doc: string) {
    const c = this.clone(cliente, cid), docs = j<Documento[]>(c.documentos, []);
    if (!docs.some((d) => d.id === doc)) throw new HttpError(404, 'Documento não encontrado.');
    this.cofre.apagar(cid, `doc-${doc}`); this.cofre.apagar(cid, `lendo-${doc}`);
    this.rodar('UPDATE clones SET documentos = ? WHERE id = ?', JSON.stringify(docs.filter((d) => d.id !== doc)), cid);
    this.auditar(cliente, quem, 'clone.documento_apagado', cid);
    return this.verClone(this.clone(cliente, cid));
  }

  pedirCriacao(cliente: string, quem: string, cid: string, cerebro: unknown) {
    const c = this.clone(cliente, cid), passos = j<Passos>(c.passos, {});
    const faltam = [...PASSOS, 'autorizacao', 'natural'].filter((p) => !passos[p]?.pronto);
    if (faltam.length) throw new HttpError(409, `Ainda falta gravar: ${faltam.join(', ')}.`);
    if (c.estado === 'criando') throw new HttpError(409, 'O clone já está sendo criado.');
    if (!this.vivos().length) throw new HttpError(503, 'O servidor que cria os clones está desligado. As suas gravações estão guardadas; tente de novo mais tarde.');
    this.cofre.apagar(cid, 'andamento');
    this.rodar("UPDATE clones SET estado = 'criando', relatorio = NULL WHERE id = ?", cid);
    const r = this.novaSessao({ cliente, clone: cid, tipo: 'criacao', titulo: 'Criação do clone', plataforma: 'cvs', link: '', entrada: 'sala', inicio: this.agora(), fim: this.agora() + 6 * 3600_000, fuso: 'UTC', modo: 'ouvir', origem: quem, cerebro, estado: 'fila' });
    this.auditar(cliente, quem, 'clone.criacao', cid);
    this.distribuir();
    return { criacao: r.id };
  }

  aprovar(cliente: string, quem: string, cid: string, notas: { semelhanca?: number; voz?: number; naturalidade?: number }) {
    const c = this.clone(cliente, cid);
    if (c.estado !== 'pronto' && c.estado !== 'aprovado') throw new HttpError(409, 'O clone ainda não está pronto para ser aprovado.');
    const testou = this.um<{ n: number }>("SELECT count(*) n FROM reunioes WHERE clone = ? AND tipo = 'teste' AND comecou_em IS NOT NULL AND comecou_em > ?", cid, (j<{ em?: number }>(c.relatorio, {}).em ?? 0))!.n;
    if (!testou) throw new HttpError(409, 'Converse com o seu clone na sala de testes antes de aprovar.');
    const nota = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? v : null);
    this.rodar("UPDATE clones SET estado = 'aprovado', aprovado_em = ?, avaliacao = ? WHERE id = ?", this.agora(), JSON.stringify({ semelhanca: nota(notas.semelhanca), voz: nota(notas.voz), naturalidade: nota(notas.naturalidade), por: quem }), cid);
    this.auditar(cliente, quem, 'clone.aprovado', cid);
    return this.verClone(this.clone(cliente, cid));
  }

  ativar(cliente: string, quem: string, cid: string, ligado: boolean) {
    const c = this.clone(cliente, cid);
    if (ligado && c.estado !== 'aprovado') throw new HttpError(409, 'Teste e aprove o clone antes de ativar.');
    if (ligado && c.revogado_em) throw new HttpError(410, 'A autorização deste clone foi retirada.');
    this.rodar('UPDATE clones SET ativo = ? WHERE id = ?', ligado ? 1 : 0, cid);
    this.auditar(cliente, quem, ligado ? 'clone.ativado' : 'clone.desativado', cid);
    if (!ligado) this.pararTudo(c, quem, 'O clone foi desativado.');
    return this.verClone(this.clone(cliente, cid));
  }

  /** O dono desiste: nada mais usa o rosto e a voz dele, e os arquivos deixam de existir. */
  apagarClone(cliente: string, quem: string, cid: string, tudo: boolean) {
    const c = this.clone(cliente, cid);
    this.pararTudo(c, quem, 'A autorização do clone foi retirada.');
    this.cofre.apagar(cid);
    if (tudo) {
      const ids = this.muitos<{ id: string }>('SELECT id FROM reunioes WHERE clone = ?', cid);
      for (const r of ids) this.rodar('DELETE FROM eventos WHERE reuniao = ?', r.id);
      this.rodar('DELETE FROM reunioes WHERE clone = ?', cid);
      this.rodar('DELETE FROM clones WHERE id = ?', cid);
    } else this.rodar("UPDATE clones SET chave = NULL, ativo = 0, revogado_em = ?, estado = 'rascunho', passos = '{}', persona = '{}', documentos = '[]', relatorio = NULL WHERE id = ?", this.agora(), cid);
    this.auditar(cliente, quem, tudo ? 'clone.apagado' : 'clone.revogado', cid);
  }

  /** guarda a transcrição e a ata, mas apaga vídeo e áudio originais */
  apagarGravacoes(cliente: string, quem: string, cid: string) {
    const c = this.clone(cliente, cid);
    if (c.estado === 'criando') throw new HttpError(409, 'Espere a criação terminar.');
    for (const p of [...PASSOS, ...VOZES]) this.cofre.apagar(cid, `captura-${p}`);
    this.rodar("UPDATE clones SET passos = '{}' WHERE id = ?", cid);
    this.auditar(cliente, quem, 'clone.gravacoes_apagadas', cid);
    return this.verClone(this.clone(cliente, cid));
  }

  private pararTudo(c: Clone, quem: string, motivo: string) {
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE (clone = ? OR personagem IN (SELECT id FROM personagens WHERE rosto = ? OR voz = ?)) AND estado IN ('agendada','fila','preparando','ao_vivo','reconectando')", c.id, c.id, c.id)) {
      if (VIVAS.includes(r.estado)) void this.encerrar(r, motivo, quem); else this.terminar(r, 'cancelada', motivo);
    }
  }

  async *arquivo(c: Clone, nome: string) { yield* this.cofre.ler(c.id, nome, this.chaveDe(c)); }

  // ── agenda ──────────────────────────────────────────────────────────────

  reuniao(cliente: string, rid: string): Reuniao {
    const r = this.um<Reuniao>('SELECT * FROM reunioes WHERE id = ? AND cliente = ?', rid, cliente);
    if (!r) throw new HttpError(404, 'Reunião não encontrada.');
    return r;
  }

  verReuniao(r: Reuniao) {
    const c = this.um<Clone>('SELECT nome FROM clones WHERE id = ?', r.clone);
    return {
      id: r.id, clone: r.clone, cloneNome: (r.personagem ? this.um<{ nome: string }>('SELECT nome FROM personagens WHERE id = ?', r.personagem)?.nome : c?.nome) ?? '', tipo: r.tipo, titulo: r.titulo, plataforma: r.plataforma, link: r.link, entrada: r.entrada, inicio: r.inicio, fim: r.fim, fuso: r.fuso, modo: r.modo,
      estado: r.estado, motivo: r.motivo, tentativas: r.tentativas, convite: r.convite, convidar: `${this.o.publico}/sala.html#${r.convite}`, pessoas: j(r.pessoas, []), medidas: j(r.medidas, {}), ata: j(r.ata, null), origem: r.origem,
      criadoEm: r.criado_em, comecouEm: r.comecou_em, terminouEm: r.terminou_em, personagem: r.personagem, pessoa: r.pessoa, pausada: !!r.pausada, assumida: !!r.assumida,
    };
  }

  reunioes(cliente: string, de = 0, ate = 8.64e15, tipo = 'reuniao') {
    return this.muitos<Reuniao>('SELECT * FROM reunioes WHERE cliente = ? AND tipo = ? AND fim >= ? AND inicio <= ? ORDER BY inicio DESC LIMIT 200', cliente, tipo, de, ate).map((r) => this.verReuniao(r));
  }

  conflitos(cid: string, inicio: number, fim: number, menos = ''): Reuniao[] {
    return this.muitos<Reuniao>(`SELECT * FROM reunioes WHERE clone = ? AND tipo = 'reuniao' AND id <> ? AND ${ACONTECE} AND inicio < ? AND fim > ? ORDER BY inicio`, cid, menos, fim, inicio);
  }

  /** Pode ou não pode, com o motivo e as saídas. Não grava nada. */
  disponibilidade(cliente: string, cid: string, inicio: number, minutos: number, menos = '') {
    const c = this.clone(cliente, cid), fim = inicio + minutos * MINUTO;
    if (!Number.isFinite(inicio) || !(minutos >= 5 && minutos <= 480)) throw new HttpError(400, 'Data ou duração inválida (de 5 minutos a 8 horas).');
    if (fim < this.agora()) return { pode: false as const, codigo: 'passado', motivo: 'Esse horário já passou.' };
    if (c.revogado_em) return { pode: false as const, codigo: 'revogado', motivo: 'A autorização deste clone foi retirada.' };
    if (c.estado !== 'aprovado') return { pode: false as const, codigo: 'nao_aprovado', motivo: 'O clone ainda não foi testado e aprovado.' };
    if (!c.ativo) return { pode: false as const, codigo: 'desativado', motivo: 'O clone está desativado.' };
    const choque = this.conflitos(cid, inicio, fim, menos)[0];
    if (choque) {
      const outros = this.clones(cliente).filter((x) => x.id !== cid && x.ativo && !x.revogado_em && x.estado === 'aprovado' && !this.conflitos(x.id, inicio, fim).length);
      return { pode: false as const, codigo: 'conflito', motivo: `${c.nome} já tem “${choque.titulo}” nesse horário.`, com: { id: choque.id, titulo: choque.titulo, inicio: choque.inicio, fim: choque.fim }, livre: this.proximoLivre(cid, inicio, minutos, menos), outros: outros.map((x) => ({ id: x.id, nome: x.nome })) };
    }
    // para daqui a pouco, vale quem está ligado agora; para depois, quem esteve ligado no último dia (com aviso se está desligado)
    const agoraMesmo = this.capacidade().vagas, vagas = inicio - this.agora() < 30 * MINUTO ? agoraMesmo : Math.max(agoraMesmo, this.vagasRecentes());
    if (!vagas) return { pode: false as const, codigo: 'sem_servidor', motivo: 'O servidor das reuniões está desligado ou ainda ligando. Nada foi agendado.' };
    const juntas = this.pico(inicio, fim, menos);
    if (juntas >= vagas) return { pode: false as const, codigo: 'capacidade', motivo: `Nesse horário o servidor já está com ${juntas === 1 ? 'a única reunião que aguenta' : `as ${juntas} reuniões que aguenta`} ao mesmo tempo.`, livre: this.proximoLivre(cid, inicio, minutos, menos) };
    if (!agoraMesmo) return { pode: true as const, aviso: 'O servidor das reuniões está desligado agora. Ele precisa estar ligado na hora da reunião.' };
    return { pode: true as const };
  }

  /** a última capacidade que esteve ligada de verdade, toda ao mesmo tempo: somar quem passou no dia contaria o mesmo servidor a cada reinício */
  private vagasRecentes(): number {
    return this.um<{ vagas: number }>('SELECT vagas FROM oferta WHERE em > ?', this.agora() - 24 * 3600_000)?.vagas ?? 0;
  }

  /** maior número de reuniões ao mesmo tempo dentro do intervalo, somando todos os clientes */
  private pico(inicio: number, fim: number, menos = ''): number {
    const l = this.muitos<{ inicio: number; fim: number }>(`SELECT inicio, fim FROM reunioes WHERE tipo = 'reuniao' AND id <> ? AND ${ACONTECE} AND inicio < ? AND fim > ?`, menos, fim, inicio);
    return Math.max(0, ...[inicio, ...l.map((r) => Math.max(inicio, r.inicio))].map((t) => l.filter((r) => r.inicio <= t && r.fim > t).length));
  }

  private proximoLivre(cid: string, desde: number, minutos: number, menos = ''): number | null {
    const vagas = Math.max(this.capacidade().vagas, this.vagasRecentes());
    for (let t = Math.ceil(desde / (15 * MINUTO)) * 15 * MINUTO, i = 0; i < 4 * 24 * 3; i++, t += 15 * MINUTO) {
      if (!this.conflitos(cid, t, t + minutos * MINUTO, menos).length && (!vagas || this.pico(t, t + minutos * MINUTO, menos) < vagas)) return t;
    }
    return null;
  }

  private novaSessao(d: { cliente: string; clone: string; tipo: Reuniao['tipo']; titulo: string; plataforma: Plataforma; link: string; entrada: string; inicio: number; fim: number; fuso: string; modo: Modo; origem: string; cerebro: unknown; estado: Estado }) {
    const rid = id();
    this.rodar('INSERT INTO reunioes (id, cliente, clone, tipo, titulo, plataforma, link, entrada, inicio, fim, fuso, modo, estado, convite, origem, cerebro, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      rid, d.cliente, d.clone, d.tipo, d.titulo, d.plataforma, d.link, d.entrada, d.inicio, d.fim, d.fuso, d.modo, d.estado, randomBytes(18).toString('base64url'), d.origem.slice(0, 40), d.cerebro ? JSON.stringify(d.cerebro) : null, this.agora());
    return this.um<Reuniao>('SELECT * FROM reunioes WHERE id = ?', rid)!;
  }

  /**
   * Só devolve uma reunião se ela foi mesmo aceita: clone aprovado e ativo, sem conflito, com servidor e vaga no horário,
   * e com um jeito real de entrar. Em qualquer outro caso, explica por quê.
   */
  agendar(cliente: string, quem: string, d: { clone: string; titulo?: string; inicio?: number; minutos?: number; link?: string; plataforma?: string; modo?: string; fuso?: string; origem?: string; cerebro?: unknown; pedido?: string }) {
    if (d.pedido) { // o mesmo pedido reenviado (a resposta se perdeu na rede) não vira duas reuniões
      const antes = this.um<Reuniao>('SELECT r.* FROM reunioes r JOIN auditoria a ON a.alvo = r.id WHERE a.cliente = ? AND a.acao = ?', cliente, `reuniao.pedido:${d.pedido.slice(0, 60)}`);
      if (antes) return { aceita: true as const, reuniao: this.verReuniao(antes) };
    }
    const agora = this.agora(), inicio = d.inicio ?? agora, minutos = d.minutos ?? 60;
    const local = lerLink(d.link ?? '', d.plataforma);
    const pode = this.disponibilidade(cliente, d.clone, inicio, minutos);
    if (!pode.pode) return { aceita: false as const, ...pode };
    const forma = this.o.pontes.forma(local.plataforma);
    if (forma === 'nenhuma') return { aceita: false as const, pode: false as const, codigo: 'sem_integracao', motivo: this.o.pontes.limite(local.plataforma), plataforma: local.plataforma };
    const c = this.clone(cliente, d.clone);
    const r = this.novaSessao({
      cliente, clone: c.id, tipo: 'reuniao', titulo: String(d.titulo ?? '').trim().slice(0, 120) || `Reunião de ${c.nome}`, plataforma: local.plataforma, link: local.link, entrada: forma, inicio, fim: inicio + minutos * MINUTO,
      fuso: d.fuso ?? 'America/Sao_Paulo', modo: (['ouvir', 'participar', 'autonomo'] as const).find((m) => m === d.modo) ?? 'autonomo', origem: d.origem ?? 'app', cerebro: d.cerebro, estado: inicio - ANTECEDENCIA <= agora ? 'fila' : 'agendada',
    });
    this.auditar(cliente, quem, 'reuniao.agendada', r.id);
    if (d.pedido) this.auditar(cliente, quem, `reuniao.pedido:${d.pedido.slice(0, 60)}`, r.id);
    this.evento(r, 'agendada', { titulo: r.titulo, inicio: r.inicio });
    this.distribuir();
    return { aceita: true as const, aviso: 'aviso' in pode ? pode.aviso : undefined, reuniao: this.verReuniao(this.reuniao(cliente, r.id)) };
  }

  reagendar(cliente: string, quem: string, rid: string, inicio: number, minutos?: number) {
    const r = this.reuniao(cliente, rid);
    if (r.estado !== 'agendada' && r.estado !== 'fila') throw new HttpError(409, 'Só dá para reagendar uma reunião que ainda não começou.');
    const dura = minutos ?? Math.round((r.fim - r.inicio) / MINUTO);
    const pode = this.disponibilidade(cliente, r.clone, inicio, dura, r.id);
    if (!pode.pode) return { aceita: false as const, ...pode };
    this.rodar("UPDATE reunioes SET inicio = ?, fim = ?, estado = 'agendada', lembrada = 0, motivo = NULL WHERE id = ?", inicio, inicio + dura * MINUTO, rid);
    this.auditar(cliente, quem, 'reuniao.reagendada', rid);
    this.evento(r, 'reagendada', { inicio });
    this.passo();
    return { aceita: true as const, reuniao: this.verReuniao(this.reuniao(cliente, rid)) };
  }

  cancelar(cliente: string, quem: string, rid: string) {
    const r = this.reuniao(cliente, rid);
    if (VIVAS.includes(r.estado)) throw new HttpError(409, 'A reunião já começou. Use “encerrar”.');
    if (r.estado !== 'agendada' && r.estado !== 'fila') throw new HttpError(409, 'Essa reunião já terminou.');
    this.terminar(r, 'cancelada', 'Cancelada pelo dono.');
    this.auditar(cliente, quem, 'reuniao.cancelada', rid);
    return this.verReuniao(this.reuniao(cliente, rid));
  }

  /** conversa particular do dono com o próprio clone */
  testar(cliente: string, quem: string, cid: string, cerebro: unknown) {
    const c = this.clone(cliente, cid);
    if (c.estado !== 'pronto' && c.estado !== 'aprovado') throw new HttpError(409, 'O clone ainda não foi criado.');
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE clone = ? AND tipo = 'teste' AND estado IN ('fila','preparando','ao_vivo','reconectando')", cid)) void this.encerrar(r, 'Outro teste foi aberto.', quem);
    this.temVaga();
    const r = this.novaSessao({ cliente, clone: cid, tipo: 'teste', titulo: 'Sala de testes', plataforma: 'cvs', link: '', entrada: 'sala', inicio: this.agora(), fim: this.agora() + 45 * MINUTO, fuso: 'UTC', modo: 'autonomo', origem: quem, cerebro, estado: 'fila' });
    this.auditar(cliente, quem, 'clone.teste', cid);
    this.distribuir();
    return { reuniao: this.verReuniao(this.reuniao(cliente, r.id)), entrada: this.entrar(r, { id: 'dono', nome: quem, papel: 'dono' }) };
  }

  private temVaga() {
    const cap = this.capacidade();
    if (!cap.trabalhadores.length) throw new HttpError(503, 'O servidor dos clones está desligado agora. Tente de novo em alguns minutos.');
    // quem já está de saída devolve o lugar em segundos: a conversa nova espera esse instante em vez de ser recusada
    const saindo = this.um<{ n: number }>("SELECT count(*) n FROM reunioes WHERE estado IN ('ao_vivo','preparando','reconectando') AND motivo IS NOT NULL AND trabalhador IS NOT NULL")!.n, esperando = this.um<{ n: number }>("SELECT count(*) n FROM reunioes WHERE estado = 'fila' AND tipo IN ('teste','conversa')")!.n;
    if (cap.livres + saindo - esperando < 1) throw new HttpError(503, 'Todos os lugares do servidor estão ocupados agora. Tente de novo em alguns minutos.');
  }

  /** uma pessoa e uma personagem; `personagens.ts` já conferiu quem pode */
  abrirConversa(d: { cliente: string; clone: string; personagem: string; pessoa: string; titulo: string; minutos: number; quem: string; cerebro: unknown }): Reuniao {
    this.temVaga();
    const r = this.novaSessao({ cliente: d.cliente, clone: d.clone, tipo: 'conversa', titulo: d.titulo, plataforma: 'cvs', link: '', entrada: 'sala', inicio: this.agora(), fim: this.agora() + d.minutos * MINUTO, fuso: 'UTC', modo: 'autonomo', origem: d.quem, cerebro: d.cerebro, estado: 'fila' });
    this.rodar('UPDATE reunioes SET personagem = ?, pessoa = ? WHERE id = ?', d.personagem, d.pessoa, r.id);
    this.auditar(d.cliente, d.quem, 'personagem.conversa', d.personagem);
    this.distribuir();
    return this.reuniao(d.cliente, r.id);
  }

  /** uma conversa que já aconteceu em outro motor, só para o histórico */
  guardarConversa(d: { cliente: string; personagem: string; pessoa: string; titulo: string; quem: string; comecou: number; medidas: Record<string, unknown> }): Reuniao {
    const r = this.novaSessao({ cliente: d.cliente, clone: '', tipo: 'conversa', titulo: d.titulo, plataforma: 'cvs', link: '', entrada: 'nuance', inicio: d.comecou, fim: this.agora(), fuso: 'UTC', modo: 'autonomo', origem: d.quem, cerebro: null, estado: 'concluida' });
    this.rodar('UPDATE reunioes SET personagem = ?, pessoa = ?, comecou_em = ?, terminou_em = ?, medidas = ? WHERE id = ?', d.personagem, d.pessoa, d.comecou, this.agora(), JSON.stringify(d.medidas).slice(0, 4000), r.id);
    return this.reuniao(d.cliente, r.id);
  }

  /** o relatório de um teste: o que o aparelho mediu e as notas que a pessoa deu */
  avaliar(cliente: string, pessoa: string, rid: string, d: Record<string, unknown>) {
    const r = this.reuniao(cliente, rid), t = JSON.stringify({ medido: d.medido ?? {}, notas: d.notas ?? {}, observacao: String(d.observacao ?? '').slice(0, 1000) });
    if (t.length > 8000) throw new HttpError(413, 'Relatório grande demais.');
    this.rodar('INSERT OR REPLACE INTO avaliacoes (reuniao, cliente, pessoa, com, dado, em) VALUES (?, ?, ?, ?, ?, ?)', r.id, cliente, pessoa, r.titulo.slice(0, 120), t, this.agora());
    return this.avaliacoes(cliente, pessoa);
  }

  avaliacoes(cliente: string, pessoa: string) {
    return this.muitos<{ reuniao: string; com: string; dado: string; em: number }>('SELECT reuniao, com, dado, em FROM avaliacoes WHERE cliente = ? AND pessoa = ? ORDER BY em DESC LIMIT 30', cliente, pessoa).map((a) => ({ id: a.reuniao, com: a.com, em: a.em, ...j<Record<string, unknown>>(a.dado, {}) }));
  }

  // ── salas ───────────────────────────────────────────────────────────────

  /** acabou, ou só falta o resumo dela */
  acabou(r: Reuniao) { return ['concluida', 'cancelada', 'falhou'].includes(r.estado) || (r.estado === 'ao_vivo' && !!r.motivo); }

  entrar(r: Reuniao, quem: { id: string; nome: string; papel: Papel }) {
    if (this.acabou(r)) throw new HttpError(409, 'Essa reunião já terminou.');
    return { url: this.o.livekit.url, token: cracha(this.o.livekit, r.id, quem) };
  }

  porConvite(convite: string): Reuniao {
    const r = /^[\w-]{20,40}$/.test(convite) ? this.um<Reuniao>("SELECT * FROM reunioes WHERE convite = ? AND tipo = 'reuniao'", convite) : undefined;
    if (!r) throw new HttpError(404, 'Este convite não existe. Confira o link.');
    return r;
  }

  comando(cliente: string, quem: string, rid: string, d: Record<string, unknown>) {
    const r = this.reuniao(cliente, rid);
    if (!VIVAS.includes(r.estado)) throw new HttpError(409, 'Esta reunião não está acontecendo agora.');
    const tipo = String(d.type ?? '');
    if (!['mode', 'preview', 'pause', 'take', 'instruction', 'say', 'approve', 'reject', 'correct', 'interrupt', 'minutes', 'text', 'fala'].includes(tipo)) throw new HttpError(400, 'Comando desconhecido.');
    if (tipo === 'pause') this.rodar('UPDATE reunioes SET pausada = ? WHERE id = ?', d.on ? 1 : 0, rid);
    if (tipo === 'take') this.rodar('UPDATE reunioes SET assumida = ? WHERE id = ?', d.on ? 1 : 0, rid);
    if (tipo === 'mode' && ['ouvir', 'participar', 'autonomo'].includes(String(d.mode))) this.rodar('UPDATE reunioes SET modo = ? WHERE id = ?', String(d.mode), rid);
    this.ordenar(`s:${r.sessao}`, d);
    if (r.tipo === 'reuniao') this.auditar(cliente, quem, `reuniao.comando:${tipo}`, rid);
  }

  async encerrar(r: Reuniao, motivo: string, quem: string) {
    this.auditar(r.cliente, quem, 'reuniao.encerrada', r.id);
    if (!r.sessao || !VIVAS.includes(r.estado)) return this.terminar(r, r.tipo === 'reuniao' ? 'cancelada' : 'concluida', motivo);
    this.rodar('UPDATE reunioes SET motivo = ?, fim = min(fim, ?) WHERE id = ?', motivo, this.agora() + 3 * MINUTO, r.id);
    this.ordenar(`s:${r.sessao}`, { type: 'encerrar', motivo: 'encerrada' });
  }

  private terminar(r: Reuniao, estado: Estado, motivo: string | null) {
    this.rodar('UPDATE reunioes SET estado = ?, motivo = ?, terminou_em = ?, sessao = NULL, chave = NULL, trabalhador = NULL WHERE id = ?', estado, motivo, this.agora(), r.id);
    if (r.sessao) { this.rodar('DELETE FROM ordens WHERE alvo = ?', `s:${r.sessao}`); this.rodar('DELETE FROM vistos WHERE sessao = ?', r.sessao); }
    this.evento(r, 'terminou', { estado, motivo, titulo: r.titulo, tipo: r.tipo }, r.tipo === 'reuniao' && (estado === 'falhou' || estado === 'concluida'));
    if (r.tipo === 'criacao' && estado !== 'concluida') this.rodar("UPDATE clones SET estado = CASE WHEN versao > 0 THEN 'pronto' ELSE 'falhou' END, relatorio = coalesce(relatorio, ?) WHERE id = ? AND estado = 'criando'", JSON.stringify({ ok: false, motivo }), r.clone);
    this.fecharSala(r);
    this.distribuir();
  }

  private fecharSala(r: Reuniao) {
    if (r.tipo !== 'criacao') void administrar(this.o.livekit, this.o.buscar ?? fetch, 'DeleteRoom', { room: r.id }).catch(() => undefined);
    if (r.ponte) void this.o.pontes.sair(r.ponte).catch(() => undefined);
  }

  // ── trabalhadores ───────────────────────────────────────────────────────

  private vivos() { return this.muitos<Trabalhador>('SELECT * FROM trabalhadores WHERE visto_em > ? ORDER BY id', this.agora() - SINAL); }

  capacidade(): Capacidade {
    const ativas = this.muitos<{ trabalhador: string }>("SELECT trabalhador FROM reunioes WHERE tipo <> 'criacao' AND estado IN ('preparando','ao_vivo','reconectando') AND trabalhador IS NOT NULL");
    const fila = this.um<{ n: number }>("SELECT count(*) n FROM reunioes WHERE tipo <> 'criacao' AND estado = 'fila'")!.n;
    return calcular(this.vivos().map((t) => ({ id: t.id, nome: t.nome, vagas: t.vagas, medido: j<Medido>(t.medido, {} as Medido), saindo: !!t.saindo })), ativas, fila);
  }

  pulso(d: { id: string; nome: string; vagas: number; medido: unknown; sessoes: string[]; saindo?: boolean; guardados?: string[] }) {
    if (!/^[\w-]{4,64}$/.test(d.id)) throw new HttpError(400, 'Trabalhador inválido.');
    const novo = !this.um('SELECT 1 FROM trabalhadores WHERE id = ? AND visto_em > ?', d.id, this.agora() - SINAL);
    this.rodar('INSERT INTO trabalhadores (id, nome, vagas, medido, visto_em, saindo) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET nome = excluded.nome, vagas = excluded.vagas, medido = excluded.medido, visto_em = excluded.visto_em, saindo = excluded.saindo',
      d.id, String(d.nome).slice(0, 60), Math.max(0, Math.min(64, Math.floor(Number(d.vagas) || 0))), JSON.stringify(d.medido ?? {}), this.agora(), d.saindo ? 1 : 0);
    // o mesmo servidor que reiniciou: o registro anterior dele não vale mais como vaga
    const maquina = /^t-[0-9a-f]{12}-/.exec(d.id)?.[0];
    if (novo && maquina) this.rodar('UPDATE trabalhadores SET visto_em = 0 WHERE substr(id, 1, ?) = ? AND id <> ?', maquina.length, maquina, d.id);
    const ligadas = this.capacidade().vagas;
    if (ligadas) this.rodar('INSERT INTO oferta (id, vagas, em) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET vagas = excluded.vagas, em = excluded.em', ligadas, this.agora());
    if (novo) this.o.log?.(`trabalhador ${d.nome} entrou com ${d.vagas} vagas`);
    // sessões que o trabalhador não tem mais: o processo morreu sem avisar
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE trabalhador = ? AND estado IN ('preparando','ao_vivo','reconectando')", d.id)) {
      if (!d.sessoes.includes(r.sessao ?? '') && this.agora() - (r.tentar_em ?? 0) > 8000) this.perdeu(r, 'O processo da reunião parou.');
    }
    // sessões que não são mais dele (outra máquina assumiu enquanto ele estava sem rede)
    const dele = new Set(this.muitos<{ sessao: string }>('SELECT sessao FROM reunioes WHERE trabalhador = ? AND sessao IS NOT NULL', d.id).map((r) => r.sessao));
    this.distribuir();
    // Ele diz de quais clones ainda guarda alguma leitura; os que perderam a autorização saem, mesmo que ele tenha ficado dias desligado.
    const vale = (id: string) => !!this.um<{ id: string }>('SELECT id FROM clones WHERE id = ? AND chave IS NOT NULL AND revogado_em IS NULL UNION SELECT id FROM personagens WHERE id = ?', id, id);
    const apagados = (Array.isArray(d.guardados) ? d.guardados : []).slice(0, 5000).filter((id) => typeof id === 'string' && !vale(id));
    return { largar: d.sessoes.filter((s) => !dele.has(s)), apagados };
  }

  /** Entrega o que está na fila a quem tem vaga. Reuniões na frente; criação de clone só com máquina folgada. */
  distribuir() {
    const agora = this.agora();
    const fila = this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado = 'fila' AND (tentar_em IS NULL OR tentar_em <= ?) ORDER BY CASE tipo WHEN 'reuniao' THEN 0 WHEN 'criacao' THEN 2 ELSE 1 END, inicio", agora);
    for (const r of fila) {
      const ativas = this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado IN ('preparando','ao_vivo','reconectando') AND trabalhador IS NOT NULL");
      const livres = this.vivos().filter((t) => !t.saindo).map((t) => {
        const dele = ativas.filter((a) => a.trabalhador === t.id), usadas = dele.filter((a) => a.tipo !== 'criacao').length;
        return { t, usadas, livres: t.vagas - usadas, criacao: dele.find((a) => a.tipo === 'criacao') };
      }).sort((a, b) => Number(!!a.criacao) - Number(!!b.criacao) || b.livres - a.livres);
      const alvo = r.tipo === 'criacao' ? livres.find((l) => l.t.vagas > 0 && !l.usadas && !l.criacao && !this.logo(agora)) : livres.find((l) => l.livres > 0);
      if (!alvo) continue;
      const sessao = id(8), chave = randomBytes(24).toString('base64url');
      this.rodar("UPDATE reunioes SET estado = ?, trabalhador = ?, sessao = ?, chave = ?, tentativas = tentativas + 1, tentar_em = ? WHERE id = ?", r.comecou_em && r.tipo !== 'criacao' ? 'reconectando' : 'preparando', alvo.t.id, sessao, hash(chave), agora, r.id);
      // a criação de um clone usa a máquina toda: guarda o que fez, dá lugar a quem tem hora e continua depois
      if (alvo.criacao && alvo.criacao.motivo !== 'cedendo') { this.rodar("UPDATE reunioes SET motivo = 'cedendo' WHERE id = ?", alvo.criacao.id); this.ordenar(`s:${alvo.criacao.sessao}`, { type: 'encerrar', motivo: 'trocou' }); }
      this.ordenar(`t:${alvo.t.id}`, { type: 'assumir', trabalho: this.trabalho(this.um<Reuniao>('SELECT * FROM reunioes WHERE id = ?', r.id)!, sessao, chave) });
      this.evento(r, 'etapa', { etapa: 'preparando' });
    }
  }

  /** há reunião começando nos próximos minutos? */
  private logo(agora: number) { return !!this.um("SELECT 1 FROM reunioes WHERE tipo = 'reuniao' AND estado IN ('agendada','fila') AND inicio < ?", agora + 10 * MINUTO); }

  private trabalho(r: Reuniao, sessao: string, chave: string) {
    const c = this.um<Clone>('SELECT * FROM clones WHERE id = ?', r.clone)!;
    const p = r.personagem ? this.personagens.paraSessao(r) : null;
    const linhas = this.muitos<{ dado: string }>("SELECT dado FROM eventos WHERE reuniao = ? AND tipo = 'line' ORDER BY n", r.id).map((l) => JSON.parse(l.dado)).slice(-400);
    return {
      id: sessao, reuniao: r.id, chave, tipo: r.tipo, titulo: r.titulo, modo: r.modo, fim_em: r.fim + 15 * MINUTO, linhas, pausada: !!r.pausada, assumida: !!r.assumida, versao: c.versao,
      clone: { id: c.id, nome: c.nome, persona: j(c.persona, {}), fala: j(c.fala, {}), textos: { autorizacao: c.frase, ...TEXTOS } }, documentos: j<Documento[]>(p ? '[]' : c.documentos, []).filter((d) => d.estado === 'pronto').map((d) => ({ id: d.id, nome: d.nome })), ...this.deFora(r.cerebro),
      sala: r.tipo === 'criacao' ? null : { url: this.o.livekit.urlInterna, token: cracha(this.o.livekit, r.id, { id: `clone-${sessao}`, nome: p ? `${p.clone.nome} (IA)` : `${c.nome} (clone de IA)`, papel: 'clone' }, 9 * 3600) },
      ...(p ? { ...p, falas: this.falas(r.id) } : {}),
    };
  }

  /** o que a empresa empresta à sessão: a inteligência e a voz, cada uma com o seu endereço */
  private deFora(dado: string | null) {
    const { voz, ...c } = j<{ url?: string; chave?: string; voz?: { url: string; chave: string } }>(dado, {});
    return { cerebro: c.url ? c : null, voz_nuvem: voz ?? null };
  }

  /** o que já foi dito numa conversa, para outra máquina continuar de onde esta parou */
  private falas(rid: string) {
    return this.muitos<{ tipo: string; dado: string }>("SELECT tipo, dado FROM eventos WHERE reuniao = ? AND tipo IN ('user','assistant_done') ORDER BY n DESC LIMIT 200", rid).reverse()
      .map((e) => ({ role: e.tipo === 'user' ? 'user' : 'assistant', content: String(JSON.parse(e.dado).text ?? '') })).filter((l) => l.content);
  }

  /** confere a chave de quem diz ser a sessão */
  daSessao(sessao: string, chave: string): Reuniao {
    const r = this.um<Reuniao>('SELECT * FROM reunioes WHERE sessao = ?', sessao);
    if (!r) throw new HttpError(410, 'Esta sessão não vale mais.');
    if (!r.chave || r.chave !== hash(chave)) throw new HttpError(401, 'Chave de sessão inválida.');
    return r;
  }

  receber(sessao: string, chave: string, eventos: { n: number; em: number; tipo: string }[]) {
    for (const e of eventos) {
      const r = this.daSessao(sessao, chave);
      if (!this.rodar('INSERT OR IGNORE INTO vistos (sessao, n) VALUES (?, ?)', sessao, e.n).changes) continue; // já tinha chegado
      const { n: _n, em: _em, tipo, ...dado } = e as { n: number; em: number; tipo: string } & Record<string, unknown>;
      if (tipo === 'medidas') { this.rodar('UPDATE reunioes SET medidas = ? WHERE id = ?', JSON.stringify(dado), r.id); this.acordar(`r:${r.id}`); }
      else if (tipo === 'pessoas') { this.rodar('UPDATE reunioes SET pessoas = ? WHERE id = ?', JSON.stringify(dado.pessoas ?? []), r.id); this.evento(r, tipo, dado); }
      else if (tipo === 'etapa') this.etapa(r, dado);
      else if (tipo === 'minutes') { if (dado.minutes) this.rodar('UPDATE reunioes SET ata = ? WHERE id = ?', JSON.stringify(dado.minutes), r.id); this.evento(r, 'ata', dado); }
      else if (tipo === 'memorias') { const n = this.personagens.aprender(r, dado.itens); if (n) this.evento(r, tipo, { n }); }
      else if (tipo === 'criado') this.criado(r, dado);
      else if (tipo === 'melhorado') { this.melhorado(r); this.evento(r, tipo, dado); }
      else if (tipo === 'progresso') { // só o último de cada parte interessa
        this.rodar("DELETE FROM eventos WHERE reuniao = ? AND tipo = 'progresso' AND dado LIKE ?", r.id, `{"parte":"${dado.parte === 'voz' ? 'voz' : 'rosto'}"%`);
        this.evento(r, tipo, dado);
      } else this.evento(r, tipo, dado, tipo === 'attention');
    }
  }

  private etapa(r: Reuniao, d: Record<string, unknown>) {
    const agora = this.agora();
    if (d.etapa === 'na_sala') {
      this.rodar("UPDATE reunioes SET estado = 'ao_vivo', comecou_em = coalesce(comecou_em, ?) WHERE id = ?", agora, r.id);
      this.evento(r, 'etapa', { etapa: r.comecou_em ? 'voltou' : 'na_sala', titulo: r.titulo }, r.tipo === 'reuniao');
      if (r.pausada) this.ordenar(`s:${r.sessao}`, { type: 'pause', on: true });
      if (r.assumida) this.ordenar(`s:${r.sessao}`, { type: 'take', on: true });
      if (r.entrada === 'ponte' && !r.ponte) void this.abrirPonte(this.um<Reuniao>('SELECT * FROM reunioes WHERE id = ?', r.id)!);
    } else if (d.etapa === 'fim') {
      const motivo = String(d.motivo ?? '');
      if (motivo === 'erro' || motivo === 'sala_caiu') return this.perdeu(r, motivo === 'erro' ? 'A sessão teve um erro.' : 'A conexão com a sala caiu.');
      if (motivo === 'trocou') return this.devolver(r, r.motivo === 'cedendo' ? 'Uma reunião precisou do servidor; a criação continua em seguida.' : 'O servidor foi reiniciado.', r.tipo === 'criacao' ? 5000 : 0, true);
      this.terminar(r, 'concluida', r.motivo ?? FINS[motivo] ?? null);
    } else if (d.etapa === 'escrevendo_ata') { // a reunião acabou: a sala fecha já, o resumo sai em seguida
      if (!r.motivo) this.rodar('UPDATE reunioes SET motivo = ? WHERE id = ?', FINS[String(d.motivo ?? '')] ?? 'A reunião terminou.', r.id);
      this.fecharSala(r);
      this.evento(r, 'etapa', d);
    } else this.evento(r, 'etapa', d);
  }

  private async abrirPonte(r: Reuniao) {
    try {
      const pagina = `${this.o.publico}/sala.html#ponte=${cracha(this.o.livekit, r.id, { id: 'ponte', nome: 'Reunião', papel: 'ponte' }, 9 * 3600)}&em=${encodeURIComponent(this.o.livekit.url)}`;
      const c = this.um<Clone>('SELECT * FROM clones WHERE id = ?', r.clone)!;
      const ponte = await this.o.pontes.entrar({ plataforma: r.plataforma, link: r.link, nome: `${c.nome} (clone de IA)`, pagina });
      this.rodar('UPDATE reunioes SET ponte = ? WHERE id = ?', ponte, r.id);
      this.evento(r, 'ponte', { ok: true, plataforma: r.plataforma });
    } catch (e) {
      this.evento(r, 'ponte', { ok: false, plataforma: r.plataforma, mensagem: (e as Error).message }, true);
      await this.encerrar(r, `Não consegui entrar no ${r.plataforma}: ${(e as Error).message}`, 'motor');
    }
  }

  private criado(r: Reuniao, d: Record<string, unknown>) {
    const ok = d.ok === true;
    // a criação cedeu a vez a uma reunião e continuou: são as mesmas gravações com mais detalhe, então a aprovação do dono vale
    if (ok && this.um("SELECT 1 FROM eventos WHERE reuniao = ? AND tipo = 'criado' AND dado LIKE '%\"ok\":true%'", r.id)) {
      this.rodar('UPDATE clones SET versao = versao + 1 WHERE id = ?', r.clone);
      if (!d.melhorando) this.melhorado(r);
      return;
    }
    this.rodar(`UPDATE clones SET estado = ?, relatorio = ?, versao = versao + ?, ativo = 0, aprovado_em = NULL, consentimento = ? WHERE id = ?`, ok ? 'pronto' : 'falhou', JSON.stringify({ ...d, em: this.agora() }), ok ? 1 : 0,
      JSON.stringify({ ...j<Record<string, unknown>>(this.um<Clone>('SELECT * FROM clones WHERE id = ?', r.clone)!.consentimento, {}), vozConferida: ok }), r.clone);
    this.evento(r, 'criado', d, true);
  }

  private melhorado(r: Reuniao) { this.rodar("UPDATE clones SET relatorio = json_set(relatorio, '$.melhorando', json('false')) WHERE id = ? AND relatorio IS NOT NULL", r.clone); }

  /** O trabalhador caiu no meio: outra vaga assume, com a transcrição já feita. */
  private perdeu(r: Reuniao, porque: string) {
    if (r.tipo !== 'criacao' && r.estado === 'ao_vivo' && r.motivo) return this.terminar(r, 'concluida', r.motivo); // já tinha acabado: só faltava o resumo
    this.evento(r, 'alerta', { mensagem: `${porque} Estou reconectando.`, tentativa: r.tentativas }, r.tipo === 'reuniao' && r.tentativas === 1);
    if (r.tentativas >= TENTATIVAS) return this.terminar(r, 'falhou', `${porque} Tentei ${r.tentativas} vezes e não consegui continuar.`);
    this.devolver(r, porque, 1000 * 2 ** (r.tentativas - 1));
    this.distribuir();
  }

  private devolver(r: Reuniao, motivo: string, espera: number, normal = false) {
    if (r.sessao) this.rodar('DELETE FROM vistos WHERE sessao = ?', r.sessao);
    this.rodar("UPDATE reunioes SET estado = 'fila', trabalhador = NULL, sessao = NULL, chave = NULL, motivo = NULL, tentativas = tentativas - ?, tentar_em = ? WHERE id = ?", normal ? 1 : 0, this.agora() + espera, r.id);
    this.evento(r, 'etapa', { etapa: 'fila', motivo });
  }

  // ── relógio ─────────────────────────────────────────────────────────────

  /** roda a cada poucos segundos */
  passo() {
    const agora = this.agora();
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado = 'agendada' AND inicio <= ?", agora + ANTECEDENCIA)) {
      const c = this.um<Clone>('SELECT * FROM clones WHERE id = ?', r.clone);
      if (!c?.ativo || c.revogado_em) { this.terminar(r, 'falhou', 'O clone está desativado.'); continue; }
      this.rodar("UPDATE reunioes SET estado = 'fila' WHERE id = ?", r.id);
      this.evento(r, 'etapa', { etapa: 'fila' });
    }
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado = 'agendada' AND lembrada = 0 AND tipo = 'reuniao' AND inicio <= ?", agora + 10 * MINUTO)) {
      this.rodar('UPDATE reunioes SET lembrada = 1 WHERE id = ?', r.id);
      const cap = this.capacidade();
      this.evento(r, 'lembrete', { titulo: r.titulo, inicio: r.inicio, problema: cap.trabalhadores.length ? null : 'O servidor das reuniões está desligado: o clone não vai conseguir entrar se ele não voltar.' }, true);
    }
    // quem coordena acabou de abrir: dá tempo de os trabalhadores se apresentarem antes de declarar alguém perdido
    if (agora - this.comecou > SINAL) {
      for (const r of this.muitos<Reuniao>("SELECT r.* FROM reunioes r LEFT JOIN trabalhadores t ON t.id = r.trabalhador WHERE r.estado IN ('preparando','ao_vivo','reconectando') AND (t.id IS NULL OR t.visto_em < ?)", agora - SINAL)) this.perdeu(r, 'O computador que rodava esta reunião parou de responder.');
    }
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado = 'fila' AND tipo <> 'criacao'")) {
      const limite = r.tipo !== 'reuniao' ? (r.comecou_em ? r.fim : r.criado_em + 2 * MINUTO) : (r.comecou_em ? r.fim : Math.min(r.fim, Math.max(r.inicio, r.criado_em) + TOLERANCIA));
      if (agora > limite) this.terminar(r, 'falhou', this.vivos().length ? 'Não houve vaga no servidor a tempo.' : 'O servidor das reuniões estava desligado.');
    }
    for (const r of this.muitos<Reuniao>("SELECT * FROM reunioes WHERE estado IN ('preparando','ao_vivo','reconectando') AND fim + ? < ?", 20 * MINUTO, agora)) this.terminar(r, 'concluida', r.motivo ?? 'O tempo marcado acabou.');
    this.rodar('DELETE FROM ordens WHERE em < ?', agora - 3600_000);
    this.distribuir();
  }

  // ── acompanhar ──────────────────────────────────────────────────────────

  async acompanhar(r: Reuniao, depois: number, espera: number) {
    const buscar = () => this.muitos<{ n: number; em: number; tipo: string; dado: string }>('SELECT n, em, tipo, dado FROM eventos WHERE reuniao = ? AND n > ? ORDER BY n LIMIT 500', r.id, depois).map((e) => ({ n: e.n, em: e.em, tipo: e.tipo, ...JSON.parse(e.dado) }));
    let eventos = buscar();
    if (!eventos.length && espera > 0) { await this.esperar(`r:${r.id}`, Math.min(espera, 20) * 1000); eventos = buscar(); }
    return { reuniao: this.verReuniao(this.um<Reuniao>('SELECT * FROM reunioes WHERE id = ?', r.id) ?? r), eventos };
  }

  avisos(cliente: string, depois: number) {
    return this.muitos<{ n: number; cliente: string; reuniao: string; tipo: string; dado: string }>('SELECT n, cliente, reuniao, tipo, dado FROM eventos WHERE aviso = 1 AND cliente = ? AND n > ? ORDER BY n LIMIT 200', cliente, depois).map((e) => ({ ...e, dado: JSON.parse(e.dado) }));
  }

  auditoria(cliente: string) { return this.muitos('SELECT em, quem, acao, alvo FROM auditoria WHERE cliente = ? ORDER BY n DESC LIMIT 200', cliente); }
}
