// Personagens: gente que não existe, com nome, jeito, objetivo, histórico e memória. O rosto e a voz vêm de um corpo
// sintético conferido (ninguém de verdade) ou de um clone cuja pessoa permitiu. A memória é de cada pessoa que conversa, só
// existe se ela autorizar, e ela mesma vê e apaga.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpError } from '../http.ts';
import type { Clone, Motor, Reuniao } from './motor.ts';

export interface Personagem {
  id: string; cliente: string; dono: string; nome: string; objetivo: string; contexto: string; persona: string; fala: string; rosto: string; voz: string; motor: 'cvs' | 'nuance'; nuance: string;
  liberado: number; convite: string | null; minutos: number; juntos: number; avaliacao: string | null; criado_em: number; mudou_em: number;
}
export interface Memoria { id: string; tipo: string; texto: string; em: number }
interface Corpo { arquivo: string; nome: string; sha256: string; descricao: string; origem: string }

/** corpos prontos: só entram os arquivos cuja conta bate com esta lista, que acompanha o código */
export const CATALOGO = JSON.parse(readFileSync(new URL('./corpos.json', import.meta.url), 'utf8')) as Corpo[];
/** vozes de ninguém, muito rápidas (motor/dhs_voice/ready.py); a clonada leva dez vezes mais trabalho */
export const VOZES_PRONTAS = Object.entries({
  F1: 'Feminina, média e calma', F2: 'Feminina, aguda e ligeira', F3: 'Feminina, média e pausada', F4: 'Feminina, clara e ligeira', F5: 'Feminina, grave',
  M1: 'Masculina, clara', M2: 'Masculina, bem grave', M3: 'Masculina, grave', M4: 'Masculina, média', M5: 'Masculina, grave e pausada',
}).map(([v, nome]) => ({ id: `pronta:${v}`, nome }));
const pronta = (voz: string) => (VOZES_PRONTAS.some((v) => v.id === voz) ? voz.slice(7) : null);
export const PERSONAS_NUANCE = ['sam', 'sonia', 'mira'];
const TIPOS = ['fato', 'opiniao', 'preferencia', 'pessoa', 'decisao', 'tarefa'];
const MINUTO = 60_000;
const id = () => randomBytes(10).toString('hex');
const j = <T>(t: string | null | undefined, padrao: T): T => { try { return t ? JSON.parse(t) as T : padrao; } catch { return padrao; } };
const texto = (v: unknown, n: number) => String(v ?? '').replace(/\0/g, '').trim().slice(0, n);

/** um arquivo de dentro do pacote .tar, sem abrir o resto */
export function doTar(tar: Buffer, nome: string): Buffer | null {
  for (let i = 0; i + 512 <= tar.length;) {
    const este = tar.toString('utf8', i, i + 100).replace(/\0.*$/s, ''), n = parseInt(tar.toString('ascii', i + 124, i + 136), 8) || 0;
    if (!este) return null;
    if (este.replace(/^\.\//, '') === nome) return tar.subarray(i + 512, i + 512 + n);
    i += 512 + Math.ceil(n / 512) * 512;
  }
  return null;
}

export class Personagens {
  private m: Motor;
  catalogo: Corpo[];

  constructor(m: Motor, catalogo = CATALOGO) {
    this.m = m; this.catalogo = catalogo;
    m.db.exec(`
      CREATE TABLE IF NOT EXISTS personagens (id TEXT PRIMARY KEY, cliente TEXT NOT NULL, dono TEXT NOT NULL, nome TEXT NOT NULL, objetivo TEXT NOT NULL DEFAULT '', contexto TEXT NOT NULL DEFAULT '',
        persona TEXT NOT NULL DEFAULT '{}', fala TEXT NOT NULL DEFAULT '{}', rosto TEXT NOT NULL DEFAULT '', voz TEXT NOT NULL DEFAULT '', motor TEXT NOT NULL DEFAULT 'cvs', nuance TEXT NOT NULL DEFAULT '{}',
        liberado INTEGER NOT NULL DEFAULT 0, convite TEXT UNIQUE, minutos INTEGER NOT NULL DEFAULT 15, juntos INTEGER NOT NULL DEFAULT 1, avaliacao TEXT, criado_em INTEGER NOT NULL, mudou_em INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS personagens_cliente ON personagens (cliente);
      CREATE TABLE IF NOT EXISTS memorias (id TEXT PRIMARY KEY, personagem TEXT NOT NULL, pessoa TEXT NOT NULL, tipo TEXT NOT NULL, texto TEXT NOT NULL, em INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS memorias_de ON memorias (personagem, pessoa, em);
      CREATE TABLE IF NOT EXISTS lembrar (personagem TEXT NOT NULL, pessoa TEXT NOT NULL, em INTEGER NOT NULL, PRIMARY KEY (personagem, pessoa)) WITHOUT ROWID;
    `);
    for (const [tabela, coluna] of [['clones', "origem TEXT NOT NULL DEFAULT 'pessoa'"], ['reunioes', 'personagem TEXT'], ['reunioes', 'pessoa TEXT']]) {
      const nome = coluna.split(' ')[0];
      if (!m.muitos<{ name: string }>(`PRAGMA table_info(${tabela})`).some((c) => c.name === nome)) m.db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna}`);
    }
    m.db.exec('CREATE INDEX IF NOT EXISTS reunioes_personagem ON reunioes (personagem, criado_em)');
  }

  // ── corpos ──────────────────────────────────────────────────────────────

  /** o que esta pessoa pode dar a uma personagem: os corpos prontos e os clones que ela pode usar para isso */
  corpos(cliente: string, pessoa: string) {
    const todos = this.m.clones(cliente, true), prontos = todos.filter((c) => c.origem === 'sintetico');
    return {
      vozes: VOZES_PRONTAS,
      corpos: todos.filter((c) => this.serve(c, pessoa)).map((c) => ({ id: c.id, nome: c.nome, sintetico: c.origem === 'sintetico' })).sort((a, b) => Number(b.sintetico) - Number(a.sintetico)),
      faltam: this.catalogo.filter((k) => !prontos.some((c) => c.frase === k.sha256)).map(({ sha256: _s, ...k }) => k),
    };
  }

  /** o rosto e a voz de alguém só viram personagem pela própria pessoa ou com a permissão dela */
  private serve(c: Clone, pessoa: string) {
    if (c.revogado_em || !c.chave || !c.ativo || c.estado !== 'aprovado') return false;
    return c.origem === 'sintetico' || c.dono === pessoa || !!j<{ usar?: string[] }>(c.permissoes, {}).usar?.includes('personagens');
  }

  instalarCorpo(cliente: string, quem: string, bytes: Buffer) {
    const sha = createHash('sha256').update(bytes).digest('hex'), k = this.catalogo.find((x) => x.sha256 === sha);
    if (!k) throw new HttpError(400, 'Este arquivo não é um corpo pronto da CVS. Só entram os arquivos originais: assim ninguém usa o rosto de outra pessoa sem autorização.');
    if (this.m.clones(cliente, true).some((c) => c.frase === sha && !c.revogado_em)) return this.corpos(cliente, '');
    const cid = id(), chave = this.m.cofre.novaChave(cliente), aberta = this.m.cofre.chave(cliente, chave), retrato = doTar(bytes, 'retrato.jpg');
    for (let i = 0; i < bytes.length; i += 4 << 20) this.m.cofre.acrescentar(cid, 'pacote', aberta, bytes.subarray(i, i + (4 << 20)));
    if (retrato) this.m.cofre.acrescentar(cid, 'retrato', aberta, retrato);
    this.m.rodar(`INSERT INTO clones (id, cliente, nome, dono, estado, ativo, consentimento, chave, versao, criado_em, aprovado_em, frase, origem) VALUES (?, ?, ?, 'cvs', 'aprovado', 1, ?, ?, 1, ?, ?, ?, 'sintetico')`,
      cid, cliente, k.nome, JSON.stringify({ sintetico: true, origem: k.origem }), chave, this.m.agora(), this.m.agora(), sha);
    this.m.auditar(cliente, quem, 'corpo.instalado', cid);
    return this.corpos(cliente, '');
  }

  // ── cadastro ────────────────────────────────────────────────────────────

  personagem(cliente: string, pid: string): Personagem {
    const p = this.m.um<Personagem>('SELECT * FROM personagens WHERE id = ? AND cliente = ?', pid, cliente);
    if (!p) throw new HttpError(404, 'Personagem não encontrada.');
    return p;
  }

  listar(cliente: string) { return this.m.muitos<Personagem>('SELECT * FROM personagens WHERE cliente = ? ORDER BY criado_em', cliente).map((p) => this.ver(p)); }

  /** por que ela não pode conversar agora; vazio quando pode */
  impedimento(p: Personagem): string {
    if (p.motor === 'nuance') return '';
    const corpo = (cid: string) => this.m.um<Clone>('SELECT * FROM clones WHERE id = ? AND cliente = ?', cid, p.cliente);
    const rosto = corpo(p.rosto), voz = corpo(p.voz);
    if (!rosto || !this.serve(rosto, p.dono)) return 'Escolha um rosto. O que ela usava não está mais disponível.';
    if (!pronta(p.voz) && (!voz || !this.serve(voz, p.dono))) return 'Escolha uma voz. A que ela usava não está mais disponível.';
    return '';
  }

  ver(p: Personagem) {
    const n = this.m.um<{ n: number; ultima: number | null }>("SELECT count(*) n, max(comecou_em) ultima FROM reunioes WHERE personagem = ? AND comecou_em IS NOT NULL", p.id)!;
    return {
      id: p.id, dono: p.dono, nome: p.nome, objetivo: p.objetivo, contexto: p.contexto, persona: j(p.persona, {}), fala: j(p.fala, {}), rosto: p.rosto, voz: p.voz, motor: p.motor, nuance: j(p.nuance, {}),
      liberado: !!p.liberado, convidar: p.liberado && p.convite ? `${this.m.o.publico}/sala.html#${p.convite}` : null, minutos: p.minutos, juntos: p.juntos, avaliacao: j(p.avaliacao, null), conversas: n.n, ultima: n.ultima, impedimento: this.impedimento(p),
    };
  }

  salvar(cliente: string, quem: string, pessoa: string, pid: string | null, d: Record<string, unknown>) {
    const antes = pid ? this.personagem(cliente, pid) : null;
    const nome = 'nome' in d || !antes ? texto(d.nome, 40) : antes.nome;
    if (nome.length < 2) throw new HttpError(400, 'Dê um nome à personagem.');
    if (!antes && this.m.um<{ n: number }>('SELECT count(*) n FROM personagens WHERE cliente = ?', cliente)!.n >= 50) throw new HttpError(409, 'O limite de personagens desta conta foi atingido.');
    const pega = <T>(k: string, f: (v: unknown) => T, padrao: T): T => (k in d ? f(d[k]) : padrao);
    const objeto = (v: unknown, n: number) => { const t = JSON.stringify(v && typeof v === 'object' ? v : {}); if (t.length > n) throw new HttpError(413, 'Texto demais. Resuma um pouco.'); return t; };
    const p = {
      objetivo: pega('objetivo', (v) => texto(v, 600), antes?.objetivo ?? ''), contexto: pega('contexto', (v) => texto(v, 4000), antes?.contexto ?? ''), persona: pega('persona', (v) => objeto(v, 60_000), antes?.persona ?? '{}'),
      fala: pega('fala', (v) => objeto(v, 2000), antes?.fala ?? '{}'), rosto: pega('rosto', (v) => texto(v, 40), antes?.rosto ?? ''), voz: pega('voz', (v) => texto(v, 40), antes?.voz ?? ''),
      motor: pega('motor', (v) => (v === 'nuance' ? 'nuance' : 'cvs') as Personagem['motor'], antes?.motor ?? 'cvs'),
      nuance: pega('nuance', (v) => {
        const x = (v ?? {}) as { persona_id?: string; expressiveness?: number }, e = Number(x.expressiveness ?? 1);
        if (!PERSONAS_NUANCE.includes(x.persona_id ?? 'sam')) throw new HttpError(400, 'A Nuance só oferece Sam, Sonia e Mira.');
        if (!(e >= 0 && e <= 2)) throw new HttpError(400, 'A expressividade vai de 0 a 2.');
        return JSON.stringify({ persona_id: x.persona_id ?? 'sam', expressiveness: e });
      }, antes?.nuance ?? '{"persona_id":"sam","expressiveness":1}'),
      minutos: pega('minutos', (v) => Math.min(45, Math.max(5, Math.round(Number(v)) || 15)), antes?.minutos ?? 15), juntos: pega('juntos', (v) => Math.min(10, Math.max(1, Math.round(Number(v)) || 1)), antes?.juntos ?? 1),
    };
    if (p.motor === 'cvs') for (const parte of ['rosto', 'voz'] as const) {
      const c = p[parte] && this.m.um<Clone>('SELECT * FROM clones WHERE id = ? AND cliente = ?', p[parte], cliente);
      const mudou = p[parte] !== antes?.[parte] && !(parte === 'voz' && pronta(p.voz));
      if (mudou && (!c || !this.serve(c, pessoa))) throw new HttpError(403, parte === 'rosto' ? 'Você não tem permissão para usar este rosto.' : 'Você não tem permissão para usar esta voz.');
    }
    const agora = this.m.agora(), novo = pid ?? id();
    if (antes) this.m.rodar('UPDATE personagens SET nome = ?, objetivo = ?, contexto = ?, persona = ?, fala = ?, rosto = ?, voz = ?, motor = ?, nuance = ?, minutos = ?, juntos = ?, mudou_em = ? WHERE id = ?', nome, p.objetivo, p.contexto, p.persona, p.fala, p.rosto, p.voz, p.motor, p.nuance, p.minutos, p.juntos, agora, novo);
    else this.m.rodar('INSERT INTO personagens (id, cliente, dono, nome, objetivo, contexto, persona, fala, rosto, voz, motor, nuance, minutos, juntos, criado_em, mudou_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', novo, cliente, pessoa, nome, p.objetivo, p.contexto, p.persona, p.fala, p.rosto, p.voz, p.motor, p.nuance, p.minutos, p.juntos, agora, agora);
    // quem já foi avaliada e muda de rosto, voz ou motor volta para os testes: o cliente não encontra alguém que ninguém experimentou
    if (antes?.liberado && (antes.rosto !== p.rosto || antes.voz !== p.voz || antes.motor !== p.motor)) this.m.rodar('UPDATE personagens SET liberado = 0 WHERE id = ?', novo);
    this.m.auditar(cliente, quem, antes ? 'personagem.mudou' : 'personagem.criada', novo);
    return this.ver(this.personagem(cliente, novo));
  }

  async apagar(cliente: string, quem: string, pid: string) {
    const p = this.personagem(cliente, pid);
    for (const r of this.vivas(p)) await this.m.encerrar(r, 'A personagem foi apagada.', quem);
    this.m.rodar('DELETE FROM eventos WHERE reuniao IN (SELECT id FROM reunioes WHERE personagem = ?)', pid);
    this.m.rodar("DELETE FROM reunioes WHERE personagem = ? AND estado IN ('concluida','cancelada','falhou')", pid);
    this.m.rodar('DELETE FROM memorias WHERE personagem = ?', pid); this.m.rodar('DELETE FROM lembrar WHERE personagem = ?', pid); this.m.rodar('DELETE FROM personagens WHERE id = ?', pid);
    this.m.auditar(cliente, quem, 'personagem.apagada', pid);
  }

  /** Só chega ao cliente quem já conversou com alguém da equipe e recebeu nota. */
  liberar(cliente: string, quem: string, pid: string, ligado: boolean, notas: Record<string, unknown> = {}) {
    const p = this.personagem(cliente, pid);
    if (ligado) {
      if (p.motor === 'nuance') throw new HttpError(409, 'O link para clientes funciona com o motor da CVS. A Nuance cobra por minuto e só fala inglês: ela fica na área de testes.');
      const porque = this.impedimento(p);
      if (porque) throw new HttpError(409, porque);
      if (!this.m.um('SELECT 1 FROM reunioes WHERE personagem = ? AND comecou_em IS NOT NULL AND criado_em >= ?', pid, 0)) throw new HttpError(409, 'Converse com ela na área de testes antes de liberar para clientes.');
      const nota = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? v as number : null);
      const a = { naturalidade: nota(notas.naturalidade), voz: nota(notas.voz), respostas: nota(notas.respostas), rapidez: nota(notas.rapidez), em: this.m.agora(), por: quem };
      if ([a.naturalidade, a.voz, a.respostas, a.rapidez].some((n) => n === null) && !p.avaliacao) throw new HttpError(400, 'Dê as quatro notas da avaliação antes de liberar.');
      this.m.rodar('UPDATE personagens SET liberado = 1, convite = coalesce(convite, ?), avaliacao = ? WHERE id = ?', randomBytes(18).toString('base64url'), a.naturalidade ? JSON.stringify(a) : p.avaliacao, pid);
    } else {
      this.m.rodar('UPDATE personagens SET liberado = 0, convite = NULL WHERE id = ?', pid); // um link desligado não volta a valer
      for (const r of this.vivas(p)) if (r.pessoa?.startsWith('convidado')) void this.m.encerrar(r, 'O atendimento foi desligado.', quem);
    }
    this.m.auditar(cliente, quem, ligado ? 'personagem.liberada' : 'personagem.recolhida', pid);
    return this.ver(this.personagem(cliente, pid));
  }

  /** a pessoa do clone mudou de ideia: as personagens que usavam o rosto ou a voz dela param na hora */
  conferirCorpo(cid: string) {
    for (const p of this.m.muitos<Personagem>("SELECT * FROM personagens WHERE motor = 'cvs' AND (rosto = ? OR voz = ?)", cid, cid)) if (this.impedimento(p)) for (const r of this.vivas(p)) void this.m.encerrar(r, 'O rosto ou a voz desta personagem deixou de estar disponível.', 'CVS');
  }

  // ── conversas ───────────────────────────────────────────────────────────

  private vivas(p: Personagem) { return this.m.muitos<Reuniao>("SELECT * FROM reunioes WHERE personagem = ? AND estado IN ('fila','preparando','ao_vivo','reconectando') AND NOT (estado = 'ao_vivo' AND motivo IS NOT NULL)", p.id); }

  conversar(p: Personagem, quem: string, pessoa: string, cerebro: unknown, papel: 'dono' | 'convidado' = 'dono') {
    if (p.motor === 'nuance') throw new HttpError(409, 'Esta personagem usa o motor da Nuance.');
    const porque = this.impedimento(p);
    if (porque) throw new HttpError(409, porque);
    const minhas = this.vivas(p).filter((r) => r.pessoa === pessoa), entrar = (r: Reuniao) => ({ reuniao: this.m.verReuniao(r), entrada: this.m.entrar(r, { id: `${papel}-${randomBytes(4).toString('hex')}`, nome: quem, papel }) });
    if (papel === 'convidado' && minhas[0]) return entrar(minhas[0]); // a internet dele caiu: volta para a mesma conversa
    for (const r of minhas) void this.m.encerrar(r, 'Outra conversa foi aberta.', quem);
    if (papel === 'convidado' && this.vivas(p).filter((r) => r.pessoa?.startsWith('convidado')).length >= p.juntos) throw new HttpError(503, `${p.nome} está conversando com outra pessoa agora. Tente de novo em alguns minutos.`);
    const r = this.m.abrirConversa({ cliente: p.cliente, clone: p.rosto, personagem: p.id, pessoa, titulo: papel === 'convidado' ? `${p.nome} com ${quem}` : `Teste de ${p.nome}`, minutos: papel === 'convidado' ? p.minutos : 45, quem, cerebro });
    return entrar(r);
  }

  porConvite(convite: string): Personagem | undefined { return this.m.um<Personagem>('SELECT * FROM personagens WHERE convite = ? AND liberado = 1', convite); }

  historico(p: Personagem, pessoa: string | null) {
    return this.m.muitos<Reuniao & { linhas: number }>(`SELECT r.*, (SELECT count(*) FROM eventos e WHERE e.reuniao = r.id AND e.tipo IN ('user','assistant_done')) linhas FROM reunioes r
      WHERE r.personagem = ? AND (? IS NULL OR r.pessoa = ?) ORDER BY r.criado_em DESC LIMIT 100`, p.id, pessoa, pessoa)
      .map((r) => ({ id: r.id, com: r.origem, pessoa: r.pessoa, em: r.comecou_em ?? r.criado_em, minutos: r.comecou_em && r.terminou_em ? Math.max(1, Math.round((r.terminou_em - r.comecou_em) / MINUTO)) : 0, linhas: r.linhas, estado: r.estado, motivo: r.motivo }));
  }

  apagarHistorico(p: Personagem, quem: string, pessoa: string | null, rid?: string) {
    const alvo = this.m.muitos<{ id: string }>("SELECT id FROM reunioes WHERE personagem = ? AND (? IS NULL OR pessoa = ?) AND (? IS NULL OR id = ?) AND estado IN ('concluida','cancelada','falhou')", p.id, pessoa, pessoa, rid ?? null, rid ?? null);
    for (const r of alvo) { this.m.rodar('DELETE FROM eventos WHERE reuniao = ?', r.id); this.m.rodar('DELETE FROM reunioes WHERE id = ?', r.id); }
    this.m.auditar(p.cliente, quem, `personagem.historico_apagado:${alvo.length}`, p.id);
    return { apagadas: alvo.length };
  }

  /** conversa que aconteceu fora do motor da CVS (na Nuance): o app entrega o que foi dito */
  registrar(p: Personagem, quem: string, pessoa: string, d: { comecou?: number; linhas?: { de?: string; texto?: string; em?: number }[]; medidas?: Record<string, unknown> }) {
    const linhas = (Array.isArray(d.linhas) ? d.linhas : []).slice(0, 1000).map((l) => ({ de: l.de === 'pessoa' ? 'user' : 'assistant_done', texto: texto(l.texto, 2000), em: Number(l.em) || this.m.agora() })).filter((l) => l.texto);
    const agora = this.m.agora(), comecou = Math.min(agora, Math.max(agora - 90 * MINUTO, Number(d.comecou) || agora));
    const r = this.m.guardarConversa({ cliente: p.cliente, personagem: p.id, pessoa, quem, titulo: `Teste de ${p.nome}`, comecou, medidas: d.medidas ?? {} });
    for (const l of linhas) this.m.evento(r, l.de, { text: l.texto });
    return { id: r.id, linhas: linhas.length };
  }

  // ── memória ─────────────────────────────────────────────────────────────

  lembra(p: { id: string }, pessoa: string | null) { return !!pessoa && !!this.m.um('SELECT 1 FROM lembrar WHERE personagem = ? AND pessoa = ?', p.id, pessoa); }

  memorias(p: { id: string }, pessoa: string) {
    return { ligada: this.lembra(p, pessoa), itens: this.m.muitos<Memoria>('SELECT id, tipo, texto, em FROM memorias WHERE personagem = ? AND pessoa = ? ORDER BY em DESC, rowid DESC LIMIT 200', p.id, pessoa) };
  }

  /** Quem autoriza é a pessoa que conversa. Ao desligar, o que ela tinha contado é apagado. */
  autorizar(p: Personagem, quem: string, pessoa: string, ligada: boolean) {
    if (ligada) this.m.rodar('INSERT OR IGNORE INTO lembrar (personagem, pessoa, em) VALUES (?, ?, ?)', p.id, pessoa, this.m.agora());
    else { this.m.rodar('DELETE FROM lembrar WHERE personagem = ? AND pessoa = ?', p.id, pessoa); this.m.rodar('DELETE FROM memorias WHERE personagem = ? AND pessoa = ?', p.id, pessoa); }
    this.m.auditar(p.cliente, quem, ligada ? 'memoria.autorizada' : 'memoria.apagada', p.id);
    return this.memorias(p, pessoa);
  }

  esquecer(p: Personagem, pessoa: string, mid: string) { this.m.rodar('DELETE FROM memorias WHERE id = ? AND personagem = ? AND pessoa = ?', mid, p.id, pessoa); return this.memorias(p, pessoa); }

  /** o que a conversa que acabou deixou para lembrar; a autorização é conferida de novo na hora de guardar */
  aprender(r: Reuniao, itens: unknown): number {
    if (!r.personagem || !this.lembra({ id: r.personagem }, r.pessoa)) return 0;
    const jaSei = new Set(this.m.muitos<{ texto: string }>('SELECT texto FROM memorias WHERE personagem = ? AND pessoa = ?', r.personagem, r.pessoa).map((m) => m.texto.toLowerCase()));
    let n = 0;
    for (const i of (Array.isArray(itens) ? itens : []).slice(0, 40) as { tipo?: string; texto?: string }[]) {
      const t = texto(i.texto, 300);
      if (t.length < 4 || jaSei.has(t.toLowerCase())) continue;
      jaSei.add(t.toLowerCase());
      this.m.rodar('INSERT INTO memorias (id, personagem, pessoa, tipo, texto, em) VALUES (?, ?, ?, ?, ?, ?)', id(), r.personagem, r.pessoa, TIPOS.includes(i.tipo ?? '') ? i.tipo : 'fato', t, this.m.agora()); n++;
    }
    this.m.rodar('DELETE FROM memorias WHERE personagem = ? AND pessoa = ? AND id NOT IN (SELECT id FROM memorias WHERE personagem = ? AND pessoa = ? ORDER BY em DESC, rowid DESC LIMIT 200)', r.personagem, r.pessoa, r.personagem, r.pessoa);
    return n;
  }

  /** o que a sessão precisa saber para ser esta personagem com esta pessoa */
  paraSessao(r: Reuniao) {
    const p = this.m.um<Personagem>('SELECT * FROM personagens WHERE id = ?', r.personagem);
    if (!p) return null;
    const c = (cid: string) => this.m.um<Clone>('SELECT versao FROM clones WHERE id = ?', cid)?.versao ?? 0, lembra = this.lembra(p, r.pessoa);
    const antes = this.m.um<{ n: number; ultima: number | null }>("SELECT count(*) n, max(comecou_em) ultima FROM reunioes WHERE personagem = ? AND pessoa = ? AND id <> ? AND comecou_em IS NOT NULL", p.id, r.pessoa, r.id)!;
    const itens = lembra ? this.memorias(p, r.pessoa!).itens : [], origem = r.origem.split('@')[0], nome = origem === 'Dono' ? '' : origem; // “Dono” é o papel, não o nome: a conta ainda não diz como a pessoa se chama
    return {
      perfil: `p-${createHash('sha256').update(`${p.rosto}.${c(p.rosto)}.${p.voz}.${c(p.voz)}`).digest('hex').slice(0, 20)}`, voz_separada: p.voz !== p.rosto && !pronta(p.voz), voz_pronta: pronta(p.voz),
      clone: { id: p.id, nome: p.nome, fala: j(p.fala, {}), persona: { ...j<Record<string, unknown>>(p.persona, {}), character: true, purpose: p.objetivo, context: p.contexto, partner: nome, remembered: itens.slice(0, 24).map((m) => m.texto).reverse() } },
      personagem: { pessoa: nome, lembrar: lembra, conhece: lembra && antes.n > 0, memorias: itens.map((m) => m.texto) },
    };
  }

  /** o arquivo da voz, quando ela não é a do rosto */
  daVoz(r: Reuniao): Clone | undefined {
    const p = this.m.um<Personagem>('SELECT * FROM personagens WHERE id = ?', r.personagem);
    return p && this.m.um<Clone>('SELECT * FROM clones WHERE id = ? AND cliente = ?', p.voz, r.cliente);
  }
}
