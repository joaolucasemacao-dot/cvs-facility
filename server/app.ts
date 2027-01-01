import { arrumar } from '../src/lib/arrumar.ts';
import { contador, ipDe, porPedido, protegerResposta } from './protecao.ts';
import { notificar } from './push.ts';
import { registerArquivo } from './arquivo.ts';
import { registerPrivacidade } from './privacidade.ts';
import { registerPush, resumoDoDia } from './push.ts';
// Monta o servidor: rotas de cada parte + arquivos do app.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Config, calendarSecret, features } from './config.ts';
import { type DB, epocaDe, writeLog } from './db.ts';
import { copiarHoje, copiei, vezDaCopia } from './copia.ts';
import { HttpError, Router, authOk, cors, readJson, readRaw, send, serveStatic, type Ctx } from './http.ts';
import { putState, readState, type Doc } from './state.ts';
import { registerNfse } from './nfse.ts';
import { registerWhatsApp } from './whatsapp.ts';
import { registerInstagram } from './instagram.ts';
import { registerInstagramDm } from './igdm.ts';
import { criarAtendimento } from './atendimento.ts';
import { registerCalendar } from './calendar.ts';
import { registerAiProxy } from './aiproxy.ts';
import { registerVoz } from './vozproxy.ts';
import { registerCredenciais } from './credenciais.ts';
import { prepararConsumo, registerConsumo } from './consumo.ts';
import { registerMapa } from './mapa.ts';
import { criarRotinas } from './rotinas.ts';
import { registerEspiao } from './espiao.ts';
import { registerSeguranca } from './seguranca.ts';
import { registerProspeccao } from './prospeccao.ts';
import { registerGoogle } from './google.ts';
import { registerCreditos, saldo } from './creditos.ts';
import { transcrever } from './transcricao.ts';
import { registerAnuncios } from './anuncios.ts';
import { registerFotos } from './fotos.ts';
import { registerLoja } from './loja.ts';
import { registerVideos, type Videos } from './videos.ts';
import { registerImagem } from './imagem.ts';
import { identificar, permitido, prepararUsuarios, registerUsuarios, type Usuario } from './usuarios.ts';
import { ferramentaDaRota } from '../src/lib/ferramentas.ts';
import { agenteDaRota, registrarClientes, type AppCliente } from './clientes.ts';

export type Fetch = typeof fetch;

export interface Deps {
  config: Config;
  db: DB;
  fetch: Fetch;
  log: (kind: string, text: string) => void;
}

export function createApp(config: Config, db: DB, opts: { fetch?: Fetch } = {}): ReturnType<typeof criarApp> {
  return criarApp(config, db, opts);
}

function criarApp(config: Config, db: DB, opts: { fetch?: Fetch } = {}) {
  const deps: Deps = {
    config,
    db,
    fetch: opts.fetch ?? fetch,
    log: (kind, text) => {
      writeLog(db, kind, text);
      if (process.env.NODE_ENV !== 'test') console.log(`[${config.cliente ? `cliente ${config.cliente.id} · ` : ''}${kind}] ${text}`);
    },
  };
  const router = new Router();

  // --- núcleo ---
  router.add('GET', '/api/health', ({ res }) => send(res, 200, { ok: true }), { auth: false });

  router.add('GET', '/api/status', ({ res, user }) => {
    const st = readState(db);
    send(res, 200, {
      ok: true,
      app: 'CVS Connector',
      version: st.version,
      updatedAt: st.updatedAt,
      eu: user ? { nome: user.nome, papel: user.papel } : null,
      features: { ...features(config), ia: features(config).ia || !!config.cliente?.temIa?.() },
      // espaço de um cliente da revenda: só estes agentes aparecem e funcionam
      plano: config.agentes ? { agentes: config.agentes, ferramentas: config.ferramentas ?? null, cliente: config.cliente?.nome ?? '', ...(config.cliente?.creditos?.() ? { creditos: saldo(config, db)! } : {}) } : null,
      calendarUrl: config.publicUrl ? `${config.publicUrl}/cal/${calendarSecret(config)}.ics` : null,
    });
  });

  router.add('GET', '/api/sync', ({ res, url }) => {
    const st = readState(db);
    const since = Number(url.searchParams.get('since') ?? '-1');
    const epoca = epocaDe(db), dele = url.searchParams.get('epoca');
    if (since === st.version && (!dele || dele === epoca)) return send(res, 200, { version: st.version, epoca, unchanged: true });
    send(res, 200, { ...st, epoca });
  });

  router.add('PUT', '/api/sync', async ({ req, res }) => {
    const body = await readJson<{ baseVersion?: number; epoca?: string; data?: Doc }>(req, 25 * 1024 * 1024), epoca = epocaDe(db);
    if (typeof body.baseVersion !== 'number' || !body.data || typeof body.data !== 'object') throw new HttpError(400, 'Envie baseVersion e data.');
    if (body.epoca && body.epoca !== epoca) return send(res, 409, { conflict: true, epoca, ...readState(db) });
    const r = putState(db, body.baseVersion, arrumar(body.data));
    if (!r.ok) return send(res, 409, { conflict: true, epoca, ...r.current });
    send(res, 200, { version: r.version, updatedAt: r.updatedAt, epoca });
  });

  // o que o dono fala no app vira texto aqui, quando há chave do Google
  router.add('POST', '/api/transcrever', async ({ req, res }) => {
    if (!config.gemini.key) throw new HttpError(503, 'A transcrição pelo servidor não está ligada.');
    const mime = String(req.headers['content-type'] ?? '');
    if (!/^audio\//.test(mime)) throw new HttpError(400, 'Envie um áudio.');
    send(res, 200, { texto: (await transcrever(deps, await readRaw(req, 15 * 1024 * 1024), mime, 20000)) ?? '' });
  });

  // fotos, áudios e documentos: um aparelho envia, o outro baixa quando precisar
  router.add('PUT', '/api/blobs/:key', async ({ req, res, params }) => {
    if (!/^[\w-]{3,80}$/.test(params.key)) throw new HttpError(400, 'Chave inválida.');
    const bytes = await readRaw(req, 30 * 1024 * 1024);
    if (!bytes.length) throw new HttpError(400, 'O arquivo chegou vazio.');
    if (config.cliente && (db.prepare('SELECT COALESCE(SUM(LENGTH(bytes)), 0) n FROM blobs').get() as { n: number }).n + bytes.length > 800 * 1048576) throw new HttpError(413, 'O espaço de fotos está cheio. Apague artes antigas.');
    const mime = String(req.headers['content-type'] ?? 'application/octet-stream').slice(0, 100);
    db.prepare('INSERT INTO blobs (key, mime, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO NOTHING').run(params.key, mime, bytes, new Date().toISOString());
    send(res, 200, { ok: true });
  });
  router.add('GET', '/api/blobs/:key', ({ res, params }) => {
    const row = db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(params.key) as { mime: string; bytes: Uint8Array } | undefined;
    if (!row) throw new HttpError(404, 'Arquivo não encontrado no servidor.');
    // só imagem, áudio e vídeo saem com o próprio tipo; o resto vira download (uma página enviada aqui nunca abre como página)
    const seguro = /^(image\/(jpeg|png|webp|gif|heic|avif)|audio\/[\w.+-]+|video\/[\w.+-]+)$/.test(row.mime.split(';')[0].trim());
    res.writeHead(200, { 'Content-Type': seguro ? row.mime : 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.end(Buffer.from(row.bytes));
  });
  router.add('DELETE', '/api/blobs/:key', ({ res, params }) => {
    db.prepare('DELETE FROM blobs WHERE key = ?').run(params.key);
    send(res, 200, { ok: true });
  });

  // o que protege os dados desta empresa, conferido na hora (nada aqui é promessa: cada item é um fato)
  router.add('GET', '/api/protecao', ({ req, res }) => {
    const cadeado = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
    send(res, 200, { cadeado, separado: !!config.cliente, barradas: contador.barradas, itens: [
      ...(cadeado ? ['A conexão tem cadeado: ninguém lê no caminho'] : []),
      config.cliente ? 'Os seus dados ficam em um arquivo só seu, separado das outras empresas' : 'Cada empresa tem o próprio arquivo, separado das outras',
      'As senhas de WhatsApp, Instagram e banco ficam cifradas e nunca voltam para a tela',
      'Quem erra a senha várias vezes é bloqueado',
      'Você pode baixar uma cópia dos seus dados quando quiser',
    ] });
  });
  router.add('GET', '/api/log', ({ res }) => {
    send(res, 200, db.prepare('SELECT at, kind, text FROM log ORDER BY id DESC LIMIT 100').all());
  });

  // --- partes ---
  prepararUsuarios(db);
  registerUsuarios(router, db, deps.log);
  const credenciais = registerCredenciais(router, config, db, deps.log);
  prepararConsumo(db);
  registerConsumo(router, db);
  registerCreditos(router, deps);
  registerImagem(router, deps);
  const notas = registerNfse(router, deps);
  const atendimento = criarAtendimento(deps);
  const whatsapp = registerWhatsApp(router, deps, atendimento, credenciais.salvar);
  const instagram = registerInstagram(router, deps);
  const instagramDm = registerInstagramDm(router, deps, atendimento);
  // o dono manda uma foto do catálogo numa conversa real (o app já gravou a mensagem; aqui só envia)
  router.add('POST', '/api/joe/enviar-foto', async ({ req, res }) => {
    const b = await readJson<{ convId?: string; key?: string; legenda?: string; produtoId?: string }>(req);
    if (!b.convId || !b.key) throw new HttpError(400, 'Informe a conversa e a foto.');
    const conv = (((readState(db).data ?? {}).conversations ?? []) as { id: string; channel: string }[]).find((c) => c.id === b.convId);
    if (!conv) throw new HttpError(404, 'Conversa não encontrada no servidor (aguarde a sincronização).');
    const canal = atendimento.canal(conv.channel);
    if (!canal?.pronto()) throw new HttpError(503, conv.channel === 'instagram' ? 'Instagram não configurado no servidor.' : 'WhatsApp não configurado no servidor.');
    const row = db.prepare('SELECT mime FROM blobs WHERE key = ?').get(b.key) as { mime: string } | undefined;
    if (!row) throw new HttpError(409, 'A foto ainda está subindo do aparelho para o servidor. Tente de novo em alguns segundos.');
    const r = await canal.enviarFoto(conv as never, { key: b.key, legenda: String(b.legenda ?? '').slice(0, 900), produtoId: String(b.produtoId ?? ''), mime: row.mime });
    if (!r.ok) throw new HttpError(502, r.message);
    send(res, 200, r);
  });
  registerCalendar(router, deps);
  registerAiProxy(router, deps);
  registerVoz(router, deps);
  registerPush(router, deps);
  if (!config.cliente) registerGoogle(router, config, deps.fetch, deps.log);
  registerSeguranca(router, deps);
  registerEspiao(router, deps, credenciais.salvar);
  registerMapa(router, deps, credenciais.salvar);
  const rotinas = criarRotinas(deps, atendimento, whatsapp.modelos, whatsapp.enviarModelo);
  whatsapp.aoReceber(rotinas.aoReceber);
  router.add('POST', '/api/joe/mandar', async ({ req, res }) => send(res, 200, await rotinas.mandarAgora(await readJson(req))));
  const prospeccao = registerProspeccao(router, deps);
  registerPrivacidade(router, deps);
  const arquivar = registerArquivo(router, deps);
  registerFotos(router, deps);
  const loja = registerLoja(router, deps), videos = registerVideos(router, deps);
  // tráfego pago: só no painel da revenda, com a Página de cada cliente
  if (!config.cliente) registerAnuncios(router, deps, (id) => { const c = clientes?.umCliente(id); return c ? { nome: c.nome, pagina: c.perfil.pagina ?? '', ativo: c.ativo, video: (v) => c.app.videos.arquivo(v) } : null; });
  // revenda: espaços dos clientes em /c/<id>/ (só no servidor principal, nunca dentro de um cliente)
  // saúde do servidor para o painel: tempo das últimas respostas e falhas na última hora
  const medidor = { desde: Date.now(), tempos: [] as number[], falhas: [] as number[], contar(ms: number, status: number) { if (ms) this.tempos.push(ms); if (this.tempos.length > 200) this.tempos.shift(); if (status >= 500) { this.falhas.push(Date.now()); if (this.falhas.length > 200) this.falhas.shift(); } },
    ver() { const t = [...this.tempos].sort((a, b) => a - b), h = Date.now() - 3_600_000; return { ms: t.length ? Math.round(t[Math.floor(t.length / 2)]) : 0, falhas: this.falhas.filter((x) => x > h).length, ligadoHa: Math.round((Date.now() - this.desde) / 60_000), memoriaMB: Math.round(process.memoryUsage().rss / 1048576) }; } };
  type Espaco = { videos: Videos; site: AppCliente['site']; handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>; tarefas: () => void; avisarDono: (t: string, c: string, rota?: string) => void };
  const clientes: ReturnType<typeof registrarClientes> | null = config.cliente ? null : registrarClientes(router, config, db, deps.fetch,
    (c, cdb, f) => { const a = criarApp(c, cdb, { fetch: f }) as Espaco; return { handle: a.handle, site: a.site, videos: a.videos, db: cdb, config: c, tarefas: a.tarefas, avisarDono: a.avisarDono }; }, deps.log,
    (t, corpo, rota) => { void notificar(deps, t, corpo, rota ?? '#/clientes'); }, () => medidor.ver());

  async function handle(req: IncomingMessage, res: ServerResponse) {
    try { await atender(req, res); } catch (e) { const st = e instanceof HttpError ? e.status : 500; if (st === 500) deps.log('erro', (e as Error).message); if (!res.headersSent) send(res, st, { erro: true, mensagem: st === 500 ? 'Erro interno no CVS Connector.' : (e as Error).message }); else res.destroy(); }
  }
  async function atender(req: IncomingMessage, res: ServerResponse) {
    let url: URL; try { url = new URL(req.url?.startsWith('/') ? `http://localhost${req.url.replace(/^\/+/, '/')}` : 'http://localhost/'); } catch { throw new HttpError(400, 'Endereço inválido.'); }
    if (clientes) { // só na porta de entrada: o espaço do cliente já passou por aqui
      protegerResposta(req, res);
      const api = /\/(api|webhooks)\//.test(url.pathname), ip = ipDe(req);
      if (api && !/\/webhooks\//.test(url.pathname)) { if (porPedido.passou(ip)) { contador.barradas++; res.setHeader('Retry-After', '60'); throw new HttpError(429, 'Pedidos demais em pouco tempo. Espere um minuto.'); } porPedido.somar(ip); }
      if (api) res.setHeader('X-Robots-Tag', 'noindex');
    }
    // o que depende da IA, de fotos ou de sites de fora demora por natureza: não conta como servidor lento
    if (clientes && /\/api\//.test(url.pathname)) { const t0 = performance.now(), lento = /\/api\/(ai|imagem|prospeccao|seguranca|espiao|mapa|transcrever|voz|blobs|anuncios|videos|clientes\/solicitacoes)/.test(url.pathname); res.once('finish', () => medidor.contar(lento ? 0 : performance.now() - t0, res.statusCode)); }
    // site do cliente no endereço curto (/s/nome) ou no próprio (nome.com.br): por ali só abre o site, nunca o app
    if (clientes && clientes.abrirSite(req, res, url.pathname)) return;
    if (clientes && url.pathname.startsWith('/c/')) {
      try { if (await clientes.encaminhar(req, res, url.pathname)) return; }
      catch (e) { deps.log('erro', `Espaço de cliente: ${(e as Error).message}`); if (!res.headersSent) send(res, 500, { erro: true, mensagem: 'Erro interno no espaço do cliente.' }); return; }
    }
    const isApi = url.pathname.startsWith('/api/') || url.pathname.startsWith('/webhooks/') || url.pathname.startsWith('/media/') || url.pathname.startsWith('/cal/');
    if (isApi) cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    try {
      const m = router.match(req.method ?? 'GET', url.pathname);
      if (m === 'method') throw new HttpError(405, 'Método não permitido.');
      if (m) {
        let user: Usuario | null = null;
        if (m.route.auth) {
          if (!authOk(req, () => !!(user = identificar(db, req, config.token)))) throw new HttpError(401, 'Token do CVS Connector inválido.');
          if (!permitido(user!, req.method ?? 'GET', url.pathname)) throw new HttpError(403, user!.papel === 'consulta' ? 'Seu acesso é só de consulta: você pode ver, mas não alterar.' : 'Seu acesso não permite esta operação. Peça ao dono.');
          // plano do cliente: agente que não foi contratado não funciona (nem pelo servidor)
          if (config.agentes) {
            const ag = agenteDaRota(url.pathname, String(req.headers['x-cvs-agente'] ?? '').toLowerCase());
            if (ag && !config.agentes.includes(ag)) throw new HttpError(403, 'Este agente não faz parte do seu plano. Fale com quem te vendeu o sistema.');
          }
          if (config.ferramentas) {
            const f = ferramentaDaRota(url.pathname, String(req.headers['x-cvs-agente'] ?? '').toLowerCase());
            if (f && !config.ferramentas.includes(f)) throw new HttpError(403, 'Esta ferramenta não faz parte do seu plano. Fale com quem te vendeu o sistema.');
          }
        }
        const ctx: Ctx = { req, res, url, params: m.params, user: user ?? undefined };
        await m.route.handler(ctx);
        if (!res.headersSent) send(res, 204, '');
        return;
      }
      if (isApi) throw new HttpError(404, 'Não encontrado.');
      if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic(config.staticDir, url.pathname, res, req)) return;
      throw new HttpError(404, 'Não encontrado.');
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) deps.log('erro', e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e));
      send(res, status, { erro: true, mensagem: status === 500 ? 'Erro interno no CVS Connector.' : (e as Error).message });
    }
  }

  const caiu = (e: unknown) => { try { writeLog(db, 'erro', `Tarefa de fundo: ${(e as Error)?.message ?? e}`); } catch { /* arquivo indisponível */ } };
  let semEspaco = false;
  const copiar = () => {
    if (!vezDaCopia()) return; // uma empresa por vez: o servidor não para
    try { const r = copiarHoje(db, config.dataDir); if (r === 'feita') copiei(); else if (r === 'sem-espaco' && !semEspaco) { semEspaco = true; writeLog(db, 'erro', 'Sem espaço no disco para a cópia de segurança.'); } }
    catch (e) { copiei(); throw new Error(`cópia de segurança não saiu: ${(e as Error).message}`); }
  };
  const tarefas = () => {
    // cada tarefa por si: uma que falhe não impede as outras
    const cada = [() => instagram.tick(), () => instagramDm.limpar(), () => resumoDoDia(deps), () => atendimento.retomarParados(),
      () => whatsapp.esvaziarFila(), () => atendimento.retomarPendentes(), () => whatsapp.conexao.vigiar(),
      () => prospeccao.tique(), () => atendimento.pedirAvaliacoes(), () => rotinas.tique(), () => arquivar(), () => notas.tique(), copiar, () => clientes?.tarefas()];
    for (const t of cada) { try { void Promise.resolve(t()).catch(caiu); } catch (e) { caiu(e); } }
  };
  return { handle, videos, site: loja.servir, deps, router, whatsapp, instagram, instagramDm, atendimento, clientes, rotinas, tarefas, tiqueProspeccao: prospeccao.tique, avisarDono: (t: string, c: string, rota = '#/creditos') => { void notificar(deps, t, c, rota); } };
}
