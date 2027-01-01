import { normPhone } from '../src/lib/telefone.ts';
import { toYMD } from '../src/lib/dates.ts';
import { contador, criarLimite, ipDe } from './protecao.ts';
import { creditosDoCliente, MARGEM_PADRAO } from '../src/lib/creditos.ts';
import { mesAtual, saldo, semCreditos } from './creditos.ts';
// Clientes da revenda: cada cliente ganha um espaço próprio no MESMO servidor, em /c/<id>/,
// com banco de dados separado (nada se mistura), só os agentes que a revenda liberou e a chave
// do Claude da revenda (o cliente usa, mas não vê nem troca). O cliente instala o app pelo link.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { cifrar, decifrar } from './credenciais.ts';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { museEstado, type Config } from './config.ts';
import { openDb, type DB } from './db.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { readState } from './state.ts';
import type { Fetch } from './app.ts';
import { criarDominios } from './dominios.ts';
import { registrarSolicitacoes } from './solicitacoes.ts';
import type { Videos } from './videos.ts';
import { FERRAMENTA_IDS, POSICAO_NO_SELO, FERRAMENTAS_ANTES, lerFerramentas } from '../src/lib/ferramentas.ts';

export const AGENTES = ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'espiao'] as const;
const ID = /^[a-z0-9]{8,32}$/;

interface Linha { id: string; nome: string; agentes: string; versao: number; ativo: number; criado_em: string; usuario: string | null; senha_hash: string | null; senha_cifrada: string | null; limite_reais: number | null; cotacao: number | null; alerta: string | null; telefone: string | null; custo_us: number | null; margem: number | null; extra_us: number | null; extra_mes: string | null; pedido: string | null; revivido: number | null; ferramentas: string | null; perfil: string | null }
/** o que a revenda anota do cliente (o app do cliente completa o resto) e os dados para anunciar por ele */
export interface PerfilCliente { faz?: string; cidade?: string; uf?: string; pagina?: string; whats?: string }
const lerPerfil = (l: { perfil: string | null }): PerfilCliente => { try { return JSON.parse(l.perfil ?? '{}') as PerfilCliente; } catch { return {}; } };
const ferramentasDe = (l: { ferramentas: string | null }) => { try { return lerFerramentas(l.ferramentas ? JSON.parse(l.ferramentas) : null); } catch { return FERRAMENTAS_ANTES; } };

// senha fácil de ditar por telefone: sem letras/números que confundem (0/O, 1/l/I)
const ALFA = 'abcdefghjkmnpqrstuvwxyz23456789';
export const novaSenha = () => Array.from({ length: 8 }, (_, i) => (i === 4 ? '-' : '') + ALFA[randomInt(ALFA.length)]).join('');
/** o teclado troca o traço por "–", põe espaço ou maiúscula: as mesmas 8 letras continuam valendo */
const senhaDigitada = (s: unknown) => { const t = String(s ?? '').normalize('NFKC').trim().toLowerCase(), l = t.replace(/[^a-z0-9]/g, ''); return l.length === 8 ? `${l.slice(0, 4)}-${l.slice(4)}` : t; };
const hashSenha = (senha: string, sal = randomBytes(16).toString('hex')) => `${sal}:${scryptSync(senha, sal, 32).toString('hex')}`;
export function senhaConfere(senha: string, guardado: string | null): boolean {
  if (!guardado) return false;
  const [sal, h] = guardado.split(':');
  const a = Buffer.from(h ?? '', 'hex'), b = scryptSync(senha, sal ?? '', 32);
  return a.length === b.length && timingSafeEqual(a, b);
}
const usuarioDe = (nome: string) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'cliente';

export type AppCliente = { videos: Videos; site: (req: IncomingMessage, res: ServerResponse, resto: string, base?: string, url?: string) => void; handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>; db: DB; config: Config; tarefas: () => void; avisarDono?: (titulo: string, corpo: string, rota?: string) => void };

/** Celular do cliente no formato do wa.me (só números, com 55). Vazio = sem celular; null = número inválido. */
export function telefoneBR(v: unknown): string | null {
  const d = normPhone(String(v ?? ''));
  if (!d) return '';
  return /^\d{12,15}$/.test(d) ? d : null;
}

// ---- selo do link (só na demonstração): o plano grátis esquece os clientes quando dorme. O link leva, cifrado,
// o necessário para o servidor recriar o acesso sozinho, sem ninguém precisar abrir o painel.
interface Selo { nome: string; agentes: string[]; ferramentas?: string[]; usuario: string; senha: string; versao: number; custoUS?: number | null; margem?: number | null }
const chaveSelo = (token: string, id: string) => createHmac('sha256', token).update(`selo|${id}`).digest();
export function fazerSelo(token: string, id: string, s: Selo): string {
  const k = chaveSelo(token, id);
  // agentes nos primeiros números; ferramentas a partir do 8; o 20 diz que as ferramentas foram escolhidas (link antigo não tem)
  const mascara = AGENTES.reduce((a, x, i) => a | (s.agentes.includes(x) ? 1 << i : 0), 0)
    | (s.ferramentas ? POSICAO_NO_SELO.reduce((a, x, i) => a | (s.ferramentas!.includes(x) ? 1 << (8 + i) : 0), 1 << 20) : 0);
  const claro = Buffer.from([mascara, s.custoUS ? `${s.versao}~${s.custoUS}~${s.margem ?? MARGEM_PADRAO}` : s.versao, s.senha, s.usuario, s.nome.slice(0, 40)].join('|'), 'utf8');
  const iv = createHmac('sha256', k).update(claro).digest().subarray(0, 12); // mesmo conteúdo = mesmo link
  const c = createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([c.update(claro), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}
export function abrirSelo(token: string, id: string, selo: string): Selo | null {
  try {
    const raw = Buffer.from(selo, 'base64url');
    const d = createDecipheriv('aes-256-gcm', chaveSelo(token, id), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const [m, versao, senha, usuario, ...nome] = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8').split('|');
    const agentes = AGENTES.filter((_, i) => Number(m) & (1 << i));
    const ferramentas = Number(m) & (1 << 20) ? lerFerramentas(POSICAO_NO_SELO.filter((_, i) => Number(m) & (1 << (8 + i)))) : undefined;
    const [v, custo, margem] = versao.split('~').map(Number);
    return agentes.length ? { agentes, versao: v || 1, senha, usuario, nome: nome.join('|'), ...(ferramentas ? { ferramentas } : {}), ...(custo > 0 ? { custoUS: custo, margem: Number.isFinite(margem) ? margem : MARGEM_PADRAO } : {}) } : null;
  } catch { return null; }
}

/** O "token do servidor" do cliente: derivado do token da revenda (nada de segredo guardado). Trocar a versão = link novo. */
export const tokenDoCliente = (tokenRevenda: string, id: string, versao: number) =>
  'cvsc_' + createHmac('sha256', tokenRevenda).update(`cliente|${id}|${versao}`).digest('hex').slice(0, 48);

/** Configuração do espaço do cliente: herda só a chave do Claude (sempre a atual) e a voz; canais começam vazios. */
export function configDoCliente(principal: Config, l: Linha): Config {
  const agentes = (JSON.parse(l.agentes) as string[]).filter((a) => (AGENTES as readonly string[]).includes(a));
  return {
    port: principal.port,
    dataDir: principal.dataDir === ':memory:' ? ':memory:' : join(principal.dataDir, 'clientes', l.id),
    publicUrl: principal.publicUrl ? `${principal.publicUrl}/c/${l.id}` : '',
    token: tokenDoCliente(principal.token, l.id, l.versao),
    cofre: createHmac('sha256', principal.token).update(`cofre|${l.id}`).digest('hex'),
    staticDir: principal.staticDir,
    // a chave do Claude é a da revenda e acompanha qualquer troca feita lá; aqui não dá para mudar
    anthropic: {
      get key() { return principal.anthropic.key; }, set key(_v: string) { /* cuidado pela revenda */ },
      get base() { return principal.anthropic.base; }, set base(_v: string) { /* cuidado pela revenda */ },
    },
    whatsapp: { token: '', phoneId: '', verifyToken: '', appSecret: '' },
    instagram: { token: '', userId: '', appSecret: '', verifyToken: '' },
    graphBase: principal.graphBase,
    focus: { token: '', env: 'homologacao', base: 'https://homologacao.focusnfe.com.br', extra: {} },
    voz: {
      get url() { return principal.voz.url; }, set url(_v: string) { /* revenda */ },
      get token() { return principal.voz.token; }, set token(_v: string) { /* revenda */ },
    },
    // a chave do Google é a da revenda (transcrever os áudios dos clientes do Joe); a Jesse só usa se estiver no plano
    gemini: {
      get key() { return principal.gemini.key; }, set key(_v: string) { /* revenda */ },
      base: principal.gemini.base, modelo: principal.gemini.modelo, modeloAudio: principal.gemini.modeloAudio,
    },
    muse: {
      get key() { return principal.muse?.key ?? ''; }, set key(_v: string) { /* revenda */ },
      base: principal.muse?.base ?? 'https://api.meta.ai/v1', modelo: principal.muse?.modelo ?? 'muse-image-2.0',
    },
    demo: principal.demo,
    mapa: { get key() { return principal.mapa?.key ?? ''; }, set key(_v: string) { /* revenda */ } },
    espiao: { get token() { return principal.espiao?.token ?? ''; }, set token(_v: string) { /* revenda */ }, get venceu() { return principal.espiao?.venceu; }, set venceu(v: boolean | undefined) { if (v && principal.espiao) principal.espiao.venceu = true; },
      get br() { return principal.espiao?.br ?? ''; }, set br(_v: string) { /* revenda */ }, get brProblema() { return principal.espiao?.brProblema ?? ''; }, set brProblema(v: '' | 'chave' | 'credito') { if (principal.espiao) principal.espiao.brProblema = v; }, get brSaldo() { return principal.espiao?.brSaldo; }, set brSaldo(v: number | undefined) { if (principal.espiao) principal.espiao.brSaldo = v; } },
    google: {
      get id() { return principal.google?.id ?? ''; }, set id(_v: string) { /* revenda */ },
      get secret() { return principal.google?.secret ?? ''; }, set secret(_v: string) { /* revenda */ },
      get volta() { return principal.google?.volta ?? ''; },
    },
    timezone: principal.timezone,
    agentes,
    ferramentas: ferramentasDe(l),
    cliente: { id: l.id, nome: l.nome },
  };
}

interface Saude { joeSeg: number | null; erros: number; alerta: string; ultimaMensagem: string | null }
/** como está o espaço de um cliente: rapidez do Joe, falhas do último dia e aviso do WhatsApp */
function saudeDe(db: DB): Saude {
  const s: Saude = { joeSeg: null, erros: 0, alerta: '', ultimaMensagem: null };
  const ler = (sql: string, ...p: string[]) => { try { return (db.prepare(sql).get(...p) as { v: string | number } | undefined)?.v; } catch { return undefined; } }; // tabela que ainda não existe
  try { const t = (JSON.parse(String(ler("SELECT valor v FROM kv WHERE chave = 'joe-tempos'") ?? '[]')) as number[]).sort((a, b) => a - b); if (t.length) s.joeSeg = Math.round(t[Math.floor(t.length / 2)] / 100) / 10; } catch { /* sem tempos */ }
  s.erros = Number(ler("SELECT COUNT(*) v FROM log WHERE kind = 'erro' AND at > ?", new Date(Date.now() - 86_400_000).toISOString()) ?? 0);
  try { s.alerta = (JSON.parse(String(ler("SELECT valor v FROM wa_conexao WHERE chave = 'alerta'") || '{}')) as { titulo?: string }).titulo ?? ''; } catch { /* sem aviso */ }
  s.ultimaMensagem = String(ler("SELECT valor v FROM wa_conexao WHERE chave = 'recebida'") ?? '') || null;
  return s;
}

/** Qual agente uma rota usa (para bloquear o que não está no plano do cliente). */
export function agenteDaRota(path: string, agenteIa: string): string | null {
  if (path.startsWith('/api/nfse')) return 'hamilton';
  if (/^\/api\/espiao(\/|$)/.test(path)) return 'espiao';
  if (/^\/api\/mapa(\/|$)/.test(path) || path === '/api/joe/mandar') return 'joe';
  if (path.startsWith('/api/instagram/agendar') || path.startsWith('/api/instagram/agendados') || path.startsWith('/api/imagem')) return 'mac';
  if (path.startsWith('/api/ai/') && (AGENTES as readonly string[]).includes(agenteIa)) return agenteIa;
  return null;
}

export function registrarClientes(router: Router, principal: Config, db: DB, fetch: Fetch, criar: (c: Config, db: DB, fetch: Fetch) => AppCliente, log: (k: string, t: string) => void, avisar: (titulo: string, corpo: string, rota?: string) => void = () => undefined, medidas: () => unknown = () => null) {
  db.exec(`CREATE TABLE IF NOT EXISTS clientes (
    id TEXT PRIMARY KEY, nome TEXT NOT NULL, agentes TEXT NOT NULL, versao INTEGER NOT NULL DEFAULT 1,
    ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL)`);
  const cols = (db.prepare('PRAGMA table_info(clientes)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('usuario')) db.exec('ALTER TABLE clientes ADD COLUMN usuario TEXT; ALTER TABLE clientes ADD COLUMN senha_hash TEXT; ALTER TABLE clientes ADD COLUMN senha_cifrada TEXT;');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS clientes_usuario ON clientes (usuario)');
  if (!cols.includes('limite_reais')) db.exec('ALTER TABLE clientes ADD COLUMN limite_reais REAL; ALTER TABLE clientes ADD COLUMN cotacao REAL; ALTER TABLE clientes ADD COLUMN alerta TEXT;');
  if (!cols.includes('telefone')) db.exec('ALTER TABLE clientes ADD COLUMN telefone TEXT; ALTER TABLE clientes ADD COLUMN revivido INTEGER;');
  if (!cols.includes('ferramentas')) db.exec('ALTER TABLE clientes ADD COLUMN ferramentas TEXT; ALTER TABLE clientes ADD COLUMN perfil TEXT;');
  if (!cols.includes('custo_us')) {
    db.exec('ALTER TABLE clientes ADD COLUMN custo_us REAL; ALTER TABLE clientes ADD COLUMN margem REAL; ALTER TABLE clientes ADD COLUMN extra_us REAL; ALTER TABLE clientes ADD COLUMN extra_mes TEXT; ALTER TABLE clientes ADD COLUMN pedido TEXT;');
    db.exec('UPDATE clientes SET custo_us = ROUND(limite_reais / COALESCE(cotacao, 5.5), 2) WHERE limite_reais > 0'); // o limite antigo, em reais, vira créditos
  }
  /** créditos do cliente neste mês: o combinado (com a folga) mais o extra que a revenda deu */
  const creditosDaLinha = (l: Linha | undefined) => {
    if (!l?.custo_us) return null;
    const extra = l.extra_mes === mesAtual() ? creditosDoCliente(l.extra_us ?? 0, l.margem ?? MARGEM_PADRAO) : 0;
    return { total: creditosDoCliente(l.custo_us, l.margem ?? MARGEM_PADRAO) + extra, extra, pedido: l.pedido ?? null };
  };
  const validarCusto = (v: unknown) => { const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > 5000) throw new HttpError(400, 'Valor inválido: use dólares por mês, de 0 (sem limite) a 5.000.'); return x ? Math.round(x * 100) / 100 : null; };
  const validarMargem = (v: unknown) => { const x = Number(v ?? MARGEM_PADRAO); if (!Number.isFinite(x) || x < 0 || x > 90) throw new HttpError(400, 'A sua folga vai de 0% a 90%.'); return x; };
  const dominios = criarDominios(db, fetch, avisar, log);
  // por aparelho E por empresa: um estranho errando a senha não tranca o dono de verdade para fora
  const tentativas = criarLimite(10, 15 * 60_000), tentativasGeral = criarLimite(400, 15 * 60_000);
  /** define usuário (se ainda não tem) e uma senha nova; guarda a senha cifrada para o painel poder mostrar de novo */
  function darAcesso(id: string, nome: string, escolhido?: string, senhaPronta?: string): void {
    const l = linha(id)!;
    let usuario = l.usuario || escolhido;
    if (!usuario) {
      const base = usuarioDe(nome);
      usuario = base;
      for (let i = 2; db.prepare('SELECT 1 FROM clientes WHERE usuario = ?').get(usuario); i++) usuario = `${base}${i}`;
    }
    const senha = senhaPronta || novaSenha();
    db.prepare('UPDATE clientes SET usuario = ?, senha_hash = ?, senha_cifrada = ? WHERE id = ?').run(usuario, hashSenha(senha), cifrar(principal.token, senha), id);
  }
  const abertos = new Map<string, AppCliente>();
  const linha = (id: string) => db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as Linha | undefined;

  function abrir(l: Linha): AppCliente {
    const ja = abertos.get(l.id);
    if (ja) return ja;
    const cfg = configDoCliente(principal, l);
    if (cfg.dataDir !== ':memory:') mkdirSync(cfg.dataDir, { recursive: true });
    const cdb = openDb(cfg.dataDir);
    cfg.cliente!.creditos = () => creditosDaLinha(linha(l.id));
    cfg.cliente!.site = dominios.para(l.id, () => linha(l.id)?.nome ?? 'Um cliente');
    cfg.cliente!.ativo = () => !!linha(l.id)?.ativo;
    cfg.cliente!.temIa = () => !!principal.anthropic.key;
    cfg.cliente!.premioVideo = () => pedidos.premioDe(l.id);
    cfg.cliente!.videoChegou = (tema) => avisar(`🎥 Vídeo novo de ${linha(l.id)?.nome ?? 'um cliente'}`, tema, '#/pedidos');
    cfg.cliente!.pedirCreditos = (recado) => {
      const antes = linha(l.id)?.pedido;
      db.prepare('UPDATE clientes SET pedido = ? WHERE id = ?').run(JSON.stringify({ em: new Date().toISOString(), recado }), l.id);
      if (!antes) avisar(`⚡ ${linha(l.id)?.nome ?? 'Um cliente'} pediu mais créditos`, recado || 'Abra o painel para liberar.');
      log('clientes', `${linha(l.id)?.nome}: pediu mais créditos.`);
    };
    // sem créditos, a IA para (como se não houvesse chave); o resto do app continua funcionando
    const ia = { get key() { return !linha(l.id)?.ativo || semCreditos(cfg, cdb) ? '' : principal.anthropic.key; }, set key(_v: string) { /* revenda */ }, get base() { return principal.anthropic.base; }, set base(_v: string) { /* revenda */ } };
    cfg.anthropic = ia;
    const app = criar(cfg, cdb, fetch);
    abertos.set(l.id, app);
    return app;
  }
  /** Aplica a mudança de plano/nome no espaço aberto (sem reiniciar o servidor). */
  function atualizarAberto(l: Linha) {
    const app = abertos.get(l.id);
    if (!app) return;
    const novo = configDoCliente(principal, l);
    app.config.agentes = novo.agentes;
    app.config.ferramentas = novo.ferramentas;
    app.config.cliente = { ...app.config.cliente, ...novo.cliente! };
    app.config.token = novo.token;
  }

  const base = (req: IncomingMessage) => {
    if (principal.publicUrl) return principal.publicUrl;
    const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
    return `${proto}://${req.headers.host ?? 'localhost'}`;
  };
  const link = (req: IncomingMessage, l: Linha) => `${base(req)}/c/${l.id}/#/entrar/${tokenDoCliente(principal.token, l.id, l.versao)}`;

  function resumo(req: IncomingMessage, l: Linha) {
    const app = abrir(l); // desativada também: a revenda continua vendo o que ela já usou
    let consumo = { chamadas: 0, entrada: 0, saida: 0, cacheLido: 0, cacheCriado: 0, porModelo: [] as { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number }[] };
    let canais = { whatsapp: false, instagram: false };
    let empresa = '';
    const saude: Saude = { joeSeg: null, erros: 0, alerta: '', ultimaMensagem: null };
    let conversas = 0;
    const nota = lerPerfil(l);
    const perfil = { faz: nota.faz ?? '', cidade: nota.cidade ?? '', uf: nota.uf ?? '', pagina: nota.pagina ?? '', whats: nota.whats ?? '', segmento: '', instagram: '', vende: [] as string[], cores: null as unknown, fechados: 0 };
    if (app) {
      const mes = toYMD(new Date()).slice(0, 7);
      try {
        const rows = app.db.prepare("SELECT modelo, SUM(entrada) entrada, SUM(saida) saida, SUM(cache_lido) cache_lido, SUM(cache_criado) cache_criado, SUM(chamadas) chamadas FROM consumo WHERE dia LIKE ? GROUP BY modelo").all(`${mes}%`) as { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number; chamadas: number }[];
        consumo = {
          chamadas: rows.reduce((a, r) => a + r.chamadas, 0), entrada: rows.reduce((a, r) => a + r.entrada, 0), saida: rows.reduce((a, r) => a + r.saida, 0),
          cacheLido: rows.reduce((a, r) => a + r.cache_lido, 0), cacheCriado: rows.reduce((a, r) => a + r.cache_criado, 0), porModelo: rows,
        };
      } catch { /* sem consumo ainda */ }
      Object.assign(saude, saudeDe(app.db));
      canais = { whatsapp: !!(app.config.whatsapp.token && app.config.whatsapp.phoneId), instagram: !!(app.config.instagram.token && app.config.instagram.userId) };
      const d = readState(app.db).data as { company?: { tradeName?: string; name?: string; segment?: string; city?: string; uf?: string; sobre?: string; instagram?: string; phone?: string }; conversations?: { stage?: string }[]; produtos?: { nome?: string; preco?: number; ativo?: boolean }[]; brand?: { cores?: unknown } } | null;
      empresa = d?.company?.tradeName || d?.company?.name || '';
      conversas = d?.conversations?.length ?? 0;
      const e = d?.company ?? {};
      // o que o próprio cliente contou no app; a anotação da revenda só completa o que falta
      Object.assign(perfil, {
        faz: perfil.faz || String(e.sobre ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 160), segmento: String(e.segment ?? '').slice(0, 60),
        cidade: perfil.cidade || String(e.city ?? '').slice(0, 60), uf: perfil.uf || String(e.uf ?? '').slice(0, 2), whats: perfil.whats || telefoneBR(e.phone) || l.telefone || '',
        instagram: String(e.instagram ?? '').slice(0, 40), cores: d?.brand?.cores ?? null,
        vende: (d?.produtos ?? []).filter((x) => x.ativo !== false && x.nome).slice(0, 6).map((x) => String(x.nome).slice(0, 60) + (x.preco ? ` · R$ ${Number(x.preco).toFixed(2).replace('.', ',')}` : '')),
        fechados: (d?.conversations ?? []).filter((c) => c.stage === 'fechado').length,
      });
    }
    const senhaClara = l.senha_cifrada ? decifrar(principal.token, l.senha_cifrada) : null;
    const selo = principal.demo && l.usuario && senhaClara ? `?a=${fazerSelo(principal.token, l.id, { nome: l.nome, agentes: JSON.parse(l.agentes) as string[], ...(l.ferramentas ? { ferramentas: ferramentasDe(l) } : {}), usuario: l.usuario, senha: senhaClara, versao: l.versao, custoUS: l.custo_us, margem: l.margem })}` : '';
    return {
      id: l.id, nome: l.nome, agentes: JSON.parse(l.agentes) as string[], ativo: !!l.ativo, criadoEm: l.criado_em, link: l.ativo ? link(req, l) : null, consumo, canais, empresa, conversas, saude, ferramentas: ferramentasDe(l), perfil, site: { slug: dominios.slugDe(l.id), dominio: dominios.dominioDe(l.id) },
      // o que a revenda manda para o cliente: o link para baixar/abrir o app, o usuário e a senha
      instalar: `${base(req)}/c/${l.id}/${selo}`, telefone: l.telefone ?? '', versao: l.versao, revivido: !!l.revivido, custoUS: l.custo_us ?? 0, margem: l.margem ?? MARGEM_PADRAO, extraUS: l.extra_mes === mesAtual() ? l.extra_us ?? 0 : 0, extraMes: l.extra_mes ?? '', saldo: app ? saldo(app.config, app.db) : null, pedido: l.pedido ? JSON.parse(l.pedido) as { em: string; recado: string } : null, usuario: l.usuario ?? '', senha: l.senha_cifrada ? decifrar(principal.token, l.senha_cifrada) ?? '' : '',
    };
  }

  const pedidos = registrarSolicitacoes(router, db, { linhas: () => db.prepare('SELECT * FROM clientes').all() as unknown as Linha[], linha, abrir: (l) => abrir(linha(l.id)!), log });

  const validarPerfil = (v: unknown, calado = false): PerfilCliente => {
    const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const t = (k: string, n: number) => String(p[k] ?? '').trim().slice(0, n);
    const pagina = t('pagina', 40), whats = telefoneBR(p.whats);
    if (!calado && pagina && !/^\d{5,25}$/.test(pagina)) throw new HttpError(400, 'O número da Página do Facebook tem só números.');
    if (!calado && whats === null) throw new HttpError(400, 'Confira o WhatsApp do anúncio: DDD + número.');
    return { faz: t('faz', 200), cidade: t('cidade', 60), uf: t('uf', 2).toUpperCase(), pagina: /^\d{5,25}$/.test(pagina) ? pagina : '', whats: whats ?? '' };
  };
  const validarTelefone = (v: unknown): string => {
    const t = telefoneBR(v);
    if (t === null) throw new HttpError(400, 'Confira o WhatsApp do cliente: DDD + número, ex.: (13) 99999-0000.');
    return t;
  };

  /** usuário escolhido pela revenda (opcional): minúsculo, sem espaço nem acento, e sem repetir */
  const validarUsuario = (v: unknown): string | undefined => {
    const u = String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (!u) return undefined;
    if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(u)) throw new HttpError(400, 'O usuário precisa ter de 3 a 24 letras ou números, sem espaço.');
    if (db.prepare('SELECT 1 FROM clientes WHERE usuario = ?').get(u)) throw new HttpError(409, `Já existe um cliente com o usuário "${u}". Escolha outro.`);
    return u;
  };

  // demonstração: o plano grátis apaga tudo quando o servidor dorme. Os exemplos voltam sempre com o mesmo link, usuário e senha.
  const inserir = (id: string, nome: string, agentes: string[], usuario: string, senha: string, versao = 1, revivido = 0, ferramentas?: string[]) => {
    if (linha(id) || db.prepare('SELECT 1 FROM clientes WHERE usuario = ?').get(usuario)) return false;
    db.prepare('INSERT INTO clientes (id, nome, agentes, versao, ativo, criado_em) VALUES (?, ?, ?, ?, 1, ?)').run(id, nome, JSON.stringify(agentes), versao, new Date().toISOString());
    if (ferramentas) db.prepare('UPDATE clientes SET ferramentas = ? WHERE id = ?').run(JSON.stringify(ferramentas), id);
    if (revivido) db.prepare('UPDATE clientes SET revivido = 1 WHERE id = ?').run(id);
    darAcesso(id, nome, usuario, senha);
    return true;
  };
  if (principal.demo) {
    const fixo = (k: string) => createHmac('sha256', principal.token).update(`demo|${k}`).digest();
    const senhaFixa = (k: string) => [...fixo(`senha|${k}`).subarray(0, 8)].map((b, i) => (i === 4 ? '-' : '') + ALFA[b % ALFA.length]).join('');
    for (const [k, nome, ag] of [['joe', 'Exemplo só Joe', ['joe']], ['joejesse', 'Exemplo Joe e Jesse', ['joe', 'mac']], ['espiao', 'Exemplo com o Espião', ['joe', 'mac', 'espiao']]] as [string, string, string[]][]) { const id = fixo(k).toString('hex').slice(0, 12); if (inserir(id, nome, ag, k, senhaFixa(k), 1, 0, [...FERRAMENTA_IDS])) db.prepare('UPDATE clientes SET custo_us = 20, margem = ? WHERE id = ?').run(MARGEM_PADRAO, id); }
    // o painel guarda no aparelho da revenda o que foi criado e devolve aqui quando o servidor acorda vazio
    router.add('POST', '/api/clientes/restaurar', async ({ req, res }) => {
      const b = await readJson<{ clientes?: { id?: string; nome?: string; agentes?: unknown; usuario?: string; senha?: string; versao?: number; ativo?: boolean; telefone?: string; custoUS?: number; margem?: number; extraUS?: number; extraMes?: string; ferramentas?: unknown; perfil?: unknown; site?: { slug?: unknown; dominio?: unknown } }[]; venda?: Record<string, never> }>(req);
      let n = 0;
      if (b.venda && !db.prepare("SELECT 1 FROM kv WHERE chave = 'venda-dominio'").get()) try { dominios.salvarVenda(b.venda); } catch { /* o que estava guardado não serve mais */ }
      for (const c of (Array.isArray(b.clientes) ? b.clientes : []).slice(0, 50)) {
        const id = String(c.id ?? ''), usuario = String(c.usuario ?? ''), senha = String(c.senha ?? '');
        if (!/^[0-9a-f]{12}$/.test(id) || !/^[a-z0-9][a-z0-9._-]{0,23}$/.test(usuario) || senha.length < 8) continue;
        const agentes = (Array.isArray(c.agentes) ? c.agentes.map(String) : []).filter((x) => (AGENTES as readonly string[]).includes(x));
        if (!agentes.length) continue;
        const nome = String(c.nome ?? 'Cliente').slice(0, 80);
        const versao = Number.isInteger(c.versao) && Number(c.versao) > 0 ? Number(c.versao) : 1;
        // o cliente abriu o link antes do painel: o acesso já voltou pelo link, mas quem manda é o que está no painel
        const ja = linha(id);
        if (ja?.revivido) {
          db.prepare('UPDATE clientes SET nome = ?, agentes = ?, versao = ? WHERE id = ?').run(nome, JSON.stringify(agentes), versao, id);
          darAcesso(id, nome, undefined, senha);
        } else if (ja || !inserir(id, nome, agentes, usuario, senha, versao)) continue;
        db.prepare('UPDATE clientes SET revivido = 0, ativo = ?, telefone = ?, custo_us = ?, margem = ?, extra_us = ?, extra_mes = ? WHERE id = ?').run(c.ativo === false ? 0 : 1, telefoneBR(c.telefone) || null, validarCusto(c.custoUS ?? 0), validarMargem(c.margem), Number(c.extraUS) > 0 ? Math.min(5000, Number(c.extraUS)) : null, String(c.extraMes ?? '').slice(0, 7) || null, id);
        if (Array.isArray(c.ferramentas)) db.prepare('UPDATE clientes SET ferramentas = ? WHERE id = ?').run(JSON.stringify(lerFerramentas(c.ferramentas)), id);
        if (c.perfil) db.prepare('UPDATE clientes SET perfil = ? WHERE id = ?').run(JSON.stringify(validarPerfil(c.perfil, true)), id);
        if (c.site) dominios.restaurar(id, c.site.slug, c.site.dominio);
        atualizarAberto(linha(id)!);
        n++;
      }
      send(res, 200, { restaurados: n });
    });
  }

  const validarAgentes = (v: unknown): string[] => {
    const a = Array.isArray(v) ? [...new Set(v.map(String))].filter((x) => (AGENTES as readonly string[]).includes(x)) : [];
    if (!a.length) throw new HttpError(400, 'Escolha pelo menos um agente.');
    return a;
  };

  router.add('GET', '/api/clientes', ({ req, res }) => {
    for (const r of db.prepare('SELECT id, nome FROM clientes WHERE usuario IS NULL').all() as { id: string; nome: string }[]) darAcesso(r.id, r.nome); // clientes antigos ganham usuário e senha
    const rows = db.prepare('SELECT * FROM clientes ORDER BY criado_em DESC').all() as unknown as Linha[];
    send(res, 200, { clientes: rows.map((l) => resumo(req, l)), servidor: medidas(), ligacoes: { ia: !!principal.anthropic.key, servidor: !principal.demo, anuncios: !!principal.espiao?.br && !principal.espiao.brProblema, mapa: !!principal.mapa?.key, imagens: !!principal.gemini.key || (!!principal.muse?.key && museEstado.ok && !museEstado.parado), gmail: !!(principal.google?.id && principal.google?.secret) }, ia: !!principal.anthropic.key, publico: !!principal.publicUrl, demo: !!principal.demo, venda: dominios.venda(), ondeSite: process.env.RENDER_SERVICE_ID ? `https://dashboard.render.com/web/${process.env.RENDER_SERVICE_ID}/settings#custom-domains` : '', host: process.env.RENDER_EXTERNAL_HOSTNAME || String(req.headers.host ?? ''), ondeChave: process.env.RENDER_SERVICE_ID ? `https://dashboard.render.com/web/${process.env.RENDER_SERVICE_ID}/env` : '' });
  });

  router.add('POST', '/api/clientes', async ({ req, res }) => {
    const b = await readJson<{ nome?: string; agentes?: unknown; usuario?: string; telefone?: string; custoUS?: number; margem?: number; ferramentas?: unknown }>(req);
    const custo = validarCusto(b.custoUS ?? 0), margem = validarMargem(b.margem);
    const nome = String(b.nome ?? '').trim().slice(0, 80);
    if (!nome) throw new HttpError(400, 'Dê um nome ao cliente.');
    const agentes = validarAgentes(b.agentes);
    const usuario = validarUsuario(b.usuario);
    const telefone = validarTelefone(b.telefone);
    const id = randomBytes(6).toString('hex'); // 12 caracteres: o endereço do cliente
    db.prepare('INSERT INTO clientes (id, nome, agentes, versao, ativo, criado_em) VALUES (?, ?, ?, 1, 1, ?)').run(id, nome, JSON.stringify(agentes), new Date().toISOString());
    darAcesso(id, nome, usuario);
    db.prepare('UPDATE clientes SET telefone = ?, custo_us = ?, margem = ?, ferramentas = ? WHERE id = ?').run(telefone || null, custo, margem, JSON.stringify(lerFerramentas(b.ferramentas)), id);
    log('clientes', `Cliente criado: ${nome} (${agentes.join(', ')}).`);
    send(res, 200, resumo(req, linha(id)!));
  });

  // endereço do site: o preço e o Pix da revenda, e o andamento do pedido de cada cliente
  router.add('PUT', '/api/clientes/venda-dominio', async ({ req, res }) => send(res, 200, dominios.salvarVenda(await readJson(req))));
  router.add('POST', '/api/clientes/:id/dominio', async ({ req, res, params }) => {
    const l = linha(params.id);
    if (!l) throw new HttpError(404, 'Cliente não encontrado.');
    const acao = String((await readJson<{ acao?: string }>(req)).acao ?? ''), antes = dominios.dominioDe(l.id), r = await dominios.andar(l.id, acao), d = r.dominio;
    if (d && antes?.estado !== d.estado) {
      if (d.estado === 'pago') abrir(l).avisarDono?.('🌐 Pagamento recebido!', `Estamos ligando ${d.nome} no seu site.`);
      if (d.estado === 'noar') abrir(l).avisarDono?.('🎉 Seu endereço está no ar!', `Seu site já abre em ${d.nome}.`);
      log('site', `${l.nome}: ${d.nome} ${d.estado === 'noar' ? 'está no ar' : 'pagamento confirmado'}.`);
    }
    send(res, 200, { ...resumo(req, l), recado: r.recado ?? '' });
  });

  router.add('PUT', '/api/clientes/:id', async ({ req, res, params }) => {
    const l = linha(params.id);
    if (!l) throw new HttpError(404, 'Cliente não encontrado.');
    const b = await readJson<{ nome?: string; agentes?: unknown; ativo?: boolean; custoUS?: number; margem?: number; telefone?: string; ferramentas?: unknown; perfil?: unknown }>(req);
    if (Array.isArray(b.ferramentas)) db.prepare('UPDATE clientes SET ferramentas = ? WHERE id = ?').run(JSON.stringify(lerFerramentas(b.ferramentas)), l.id);
    if (b.perfil) db.prepare('UPDATE clientes SET perfil = ? WHERE id = ?').run(JSON.stringify(validarPerfil({ ...lerPerfil(l), ...(b.perfil as object) })), l.id);
    if (b.telefone !== undefined) db.prepare('UPDATE clientes SET telefone = ? WHERE id = ?').run(validarTelefone(b.telefone) || null, l.id);
    if (b.custoUS !== undefined) db.prepare('UPDATE clientes SET custo_us = ?, margem = ?, alerta = NULL WHERE id = ?').run(validarCusto(b.custoUS), validarMargem(b.margem ?? l.margem), l.id);
    const nome = b.nome !== undefined ? String(b.nome).trim().slice(0, 80) || l.nome : l.nome;
    const agentes = b.agentes !== undefined ? JSON.stringify(validarAgentes(b.agentes)) : l.agentes;
    const ativo = b.ativo === undefined ? l.ativo : b.ativo ? 1 : 0;
    db.prepare('UPDATE clientes SET nome = ?, agentes = ?, ativo = ? WHERE id = ?').run(nome, agentes, ativo, l.id);
    const n = linha(l.id)!;
    atualizarAberto(n);
    log('clientes', `Cliente ${nome} atualizado (${JSON.parse(agentes).join(', ')}${ativo ? '' : ', desativado'}).`);
    send(res, 200, resumo(req, n));
  });

  // mais créditos só neste mês (o pedido do cliente sai da lista); 0 = só dispensar o pedido
  router.add('POST', '/api/clientes/:id/creditos', async ({ req, res, params }) => {
    const l = linha(params.id);
    if (!l) throw new HttpError(404, 'Cliente não encontrado.');
    const us = validarCusto((await readJson<{ us?: number }>(req)).us ?? 0) ?? 0;
    if (us && !l.custo_us) throw new HttpError(400, 'Este cliente não tem limite de créditos.');
    const antes = l.extra_mes === mesAtual() ? l.extra_us ?? 0 : 0;
    db.prepare('UPDATE clientes SET extra_us = ?, extra_mes = ?, pedido = NULL, alerta = CASE WHEN ? > 0 THEN NULL ELSE alerta END WHERE id = ?').run(antes + us, mesAtual(), us, l.id);
    if (us) { abrir(linha(l.id)!).avisarDono?.('⚡ Chegaram mais créditos!', 'Os seus agentes já voltaram a trabalhar com força total.'); log('clientes', `${l.nome}: mais US$ ${us} em créditos neste mês.`); }
    send(res, 200, resumo(req, linha(l.id)!));
  });

  // link novo: o anterior para de funcionar (ex.: o link vazou ou o cliente trocou de pessoa)
  router.add('POST', '/api/clientes/:id/novo-link', ({ req, res, params }) => {
    const l = linha(params.id);
    if (!l) throw new HttpError(404, 'Cliente não encontrado.');
    db.prepare('UPDATE clientes SET versao = versao + 1 WHERE id = ?').run(l.id);
    const n = linha(l.id)!;
    atualizarAberto(n);
    log('clientes', `Link novo gerado para ${n.nome}; o anterior foi desligado.`);
    send(res, 200, resumo(req, n));
  });

  // senha nova: a antiga deixa de valer e os aparelhos conectados saem (entram de novo com a senha nova)
  router.add('POST', '/api/clientes/:id/nova-senha', ({ req, res, params }) => {
    const l = linha(params.id);
    if (!l) throw new HttpError(404, 'Cliente não encontrado.');
    darAcesso(l.id, l.nome);
    db.prepare('UPDATE clientes SET versao = versao + 1 WHERE id = ?').run(l.id);
    const n = linha(l.id)!;
    atualizarAberto(n);
    log('clientes', `Senha nova gerada para ${n.nome}.`);
    send(res, 200, resumo(req, n));
  });

  /** Encaminha /c/<id>/... para o espaço do cliente. Devolve false se não for desse caminho. */
  async function encaminhar(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const m = pathname.match(/^\/c\/([^/]+)(\/.*)?$/);
    if (!m) return false;
    let l = ID.test(m[1]) ? linha(m[1]) : undefined;
    if (principal.demo && ID.test(m[1])) {
      const url = new URL(req.url ?? '/', 'http://x');
      const noLink = url.searchParams.get('a') ?? '';
      const selo = noLink || (String(req.headers.cookie ?? '').match(/(?:^|;\s*)cvs_a=([\w-]+)/)?.[1] ?? '');
      const s = selo && selo.length < 600 ? abrirSelo(principal.token, m[1], selo) : null;
      if (s && !l) { inserir(m[1], s.nome, s.agentes, s.usuario, s.senha, s.versao, 1, s.ferramentas); if (s.custoUS) db.prepare('UPDATE clientes SET custo_us = ?, margem = ? WHERE id = ?').run(s.custoUS, s.margem ?? MARGEM_PADRAO, m[1]); l = linha(m[1]); }
      if (s && noLink) res.setHeader('Set-Cookie', `cvs_a=${noLink}; Path=/c/${m[1]}/; Max-Age=34560000; SameSite=Lax${/^https/.test(base(req)) ? '; Secure' : ''}`);
      // o app instalado abre sempre com o selo (no iPhone ele não enxerga o que o Safari guardou)
      if (s && noLink && l?.ativo && m[2] === '/manifest.webmanifest' && principal.staticDir) {
        try {
          const man = JSON.parse(readFileSync(join(principal.staticDir, 'manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
          res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
          res.end(JSON.stringify({ ...man, id: `/c/${m[1]}/`, start_url: `./?a=${noLink}` }));
          return true;
        } catch { /* sem o arquivo: segue o normal */ }
      }
    }
    if (l && !l.ativo && req.method === 'POST' && (m[2] ?? '').startsWith('/webhooks/')) { req.resume(); send(res, 200, { ok: true }); return true; } // a Meta desliga o aviso de quem responde erro: recebe e joga fora
    if (!l || !l.ativo) {
      const api = (m[2] ?? '').startsWith('/api/') || (m[2] ?? '').startsWith('/webhooks/');
      if (api) send(res, l ? 403 : 404, { erro: true, mensagem: l ? 'Este acesso está suspenso. Fale com quem te vendeu o sistema.' : 'Endereço não encontrado.' });
      else { res.writeHead(l ? 403 : 404, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CVS Facility</title>${l ? '<meta http-equiv="refresh" content="30">' : ''}<body style="font-family:system-ui;margin:0;min-height:90vh;display:grid;place-content:center;padding:32px;text-align:center;color:#0f1b2d"><h1 style="font-size:26px;margin:0 0 10px">${l ? 'Acesso pausado' : 'Endereço não encontrado'}</h1><p style="font-size:17px;line-height:1.5;max-width:340px;margin:0;color:#475569">${l ? 'Fale com quem te vendeu o aplicativo. Os seus dados estão guardados e tudo volta assim que o acesso for religado.' : 'Confira o link que você recebeu.'}</p></body></html>`); }
      return true;
    }
    if (!m[2]) { res.writeHead(301, { Location: `/c/${l.id}/` }); res.end(); return true; } // sem a barra, os arquivos do app não carregam
    // a tela de entrada mostra a cara dos agentes contratados (só isso é público, e só para quem tem o link)
    if (m[2] === '/api/convite' && req.method === 'GET') { send(res, 200, { agentes: JSON.parse(l.agentes), nome: l.nome }); return true; }
    // entrar com usuário e senha (o app instalado guarda o acesso; nada de senha no link)
    if (m[2] === '/api/entrar' && req.method === 'POST') {
      const quem = `${l.id}|${ipDe(req)}`;
      if (tentativas.passou(quem) || tentativasGeral.passou(l.id)) { contador.barradas++; send(res, 429, { erro: true, mensagem: 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.' }); return true; }
      let b: { usuario?: string; senha?: string } = {};
      try { b = await readJson(req, 4096); } catch { /* corpo inválido */ }
      const quemE = typeof b.usuario === 'string' ? b.usuario : '';
      const ok = /[a-z0-9]/i.test(quemE) && !!l.usuario && usuarioDe(quemE) === usuarioDe(l.usuario) && senhaConfere(senhaDigitada(b.senha), l.senha_hash);
      if (!ok) {
        tentativas.somar(quem); contador.barradas++; if (tentativasGeral.somar(l.id) === 30) log('clientes', `${l.nome}: muitas senhas erradas em pouco tempo. O acesso foi protegido.`);
        send(res, 401, { erro: true, mensagem: 'Usuário ou senha incorretos. Confira o que você recebeu.' });
        return true;
      }
      tentativas.zerar(quem);
      send(res, 200, { ok: true, token: tokenDoCliente(principal.token, l.id, l.versao), cliente: l.nome });
      return true;
    }
    const app = abrir(l);
    const q = (req.url ?? '').indexOf('?');
    req.url = m[2] + (q >= 0 ? (req.url ?? '').slice(q) : '');
    await app.handle(req, res);
    return true;
  }

  /** /s/<nome> e o endereço próprio do cliente. Devolve false quando não é site de ninguém. */
  function abrirSite(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
    const host = String(req.headers.host ?? ''), dono = dominios.porHost(host), curto = dono ? null : pathname.match(/^\/s\/([a-z0-9-]{3,46})(?:\/(.*))?$/);
    if (!dono && !curto) return false;
    if (dono && pathname.startsWith('/fontes/')) return false; // as letras do site
    const l = linha(dono ?? dominios.porSlug(curto![1]) ?? ''), resto = (dono ? pathname.slice(1) : curto![2] ?? '').replace(/\/$/, '');
    const nada = (t: string) => { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }); res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${t}</title><body style="font-family:system-ui;padding:60px 24px;text-align:center"><h1 style="font-size:26px">${t}</h1></body></html>`); return true; };
    if (dono && pathname === '/cvs-site') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); res.end(dono); return true; }
    if (!l?.ativo) return nada('Site não encontrado');
    if (req.method !== 'GET' && req.method !== 'HEAD') return nada('Página não encontrada');
    try { abrir(l).site(req, res, resto, dono ? '' : `/s/${curto![1]}`, dono ? `https://${dominios.dominioDe(l.id)!.nome}/` : `${base(req)}/s/${curto![1]}`); }
    catch (e) { if (res.headersSent) throw e; return nada('Página não encontrada'); }
    return true;
  }

  return {
    encaminhar, abrirSite,
    /** o espaço de um cliente (para anunciar por ele) */
    umCliente: (id: string) => { const l = linha(id); return l ? { id, nome: l.nome, ativo: !!l.ativo, perfil: lerPerfil(l), app: abrir(l) } : null; },
    /** tarefas de fundo (publicações agendadas, limpeza) de cada espaço aberto */
    tarefas: () => {
      for (const [id, a] of abertos) {
        const l = linha(id);
        if (!l?.ativo) continue; // suspenso: nada roda (nem posts agendados, nem avisos)
        try { a.tarefas(); } catch (e) { log('erro', `${l.nome}: ${(e as Error).message}`); continue; }
        // créditos do mês: avisa a revenda e o cliente em 80% e quando acabam (uma vez cada)
        const s = saldo(a.config, a.db);
        if (!s) continue;
        const nivel = s.restam <= 0 ? 100 : s.usados >= s.total * 0.8 ? 80 : 0;
        const marca = `${mesAtual()}:${String(nivel).padStart(3, '0')}`;
        if (nivel && (l.alerta ?? '') < marca) {
          db.prepare('UPDATE clientes SET alerta = ? WHERE id = ?').run(marca, id);
          avisar(nivel === 100 ? `⚡ Acabaram os créditos de ${l.nome}` : `⚡ ${l.nome} já usou 80% dos créditos`, nivel === 100 ? 'Os agentes dele pararam. Abra o painel para liberar mais.' : 'Fique de olho: pode ser hora de combinar mais créditos.');
          a.avisarDono?.(nivel === 100 ? '⚡ Os seus créditos acabaram' : '⚡ Você já usou 80% dos créditos', nivel === 100 ? 'Os agentes pararam de responder. Toque para pedir mais.' : 'Eles se renovam no dia 1º. Se precisar, peça mais.');
          log('clientes', `${l.nome}: ${nivel}% dos créditos do mês.`);
        }
      }
    },
    abrirTodos: () => {
      for (const l of db.prepare('SELECT * FROM clientes WHERE ativo = 1').all() as unknown as Linha[]) {
        try { abrir(l); } catch (e) { log('erro', `Não consegui abrir ${l.nome}: ${(e as Error).message}`); } // um cliente com problema nunca derruba os outros
      }
    },
  };
}
