// Espião: vai sozinho atrás dos anúncios que estão no ar.
// 1) Brasil: a API oficial da Meta (ads_archive) não entrega os anúncios comuns que rodam só no Brasil. Quem entrega é um serviço de terceiros,
//    o ScrapeCreators, que lê a biblioteca pública. A revenda contrata, cola a chave e pode desligar quando quiser. Só dados públicos do anúncio.
// 2) Sem ele, a API oficial da Meta, com os anúncios em português que chegaram à União Europeia.
// Nada aqui raspa o site da Meta. As chaves são da revenda, valem para todos os clientes e nunca voltam para o app.
import { lerRoteiro } from '../src/lib/campeao.ts';
import { randomBytes } from 'node:crypto';
import { doBrasil, exemploDeBusca, limparNicho, limparPedido, organizar, resumirPedido, termosDe, type Analise, type AnuncioVisto, type LinhaMeta, type Vistoria } from '../src/lib/espiao.ts';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import type { Chave } from './credenciais.ts';

const UE = ['PT', 'ES', 'FR', 'IE', 'DE', 'IT', 'NL', 'BE', 'LU', 'AT', 'DK', 'SE', 'FI', 'PL', 'CZ', 'SK', 'SI', 'HR', 'HU', 'RO', 'BG', 'GR', 'CY', 'MT', 'EE', 'LV', 'LT'];
const CAMPOS = 'id,page_id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_descriptions,ad_delivery_start_time,ad_delivery_stop_time,eu_total_reach,publisher_platforms';
const VALE = 6 * 3600_000, VALE_BR = 24 * 3600_000, POR_DIA = 60, POR_DIA_BR = 20;
/** a busca é pública e igual para todos: guardar por 6 horas poupa o limite da Meta */
const memoria = new Map<string, { em: number; v: Vistoria; fotos?: [string, string][] }>();
export const esquecerBuscas = () => memoria.clear();

export function registerEspiao(router: Router, deps: Deps, salvar: (p: [Chave, string][]) => void) {
  const { db, config, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS espiao (id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, tipo TEXT NOT NULL, dados TEXT NOT NULL)');
  const base = () => config.graphBase.replace(/\/v[\d.]+$/, `/${/^v\d+\.\d+$/.test(process.env.ADS_GRAPH_VERSION ?? '') ? process.env.ADS_GRAPH_VERSION : 'v27.0'}`);

  async function meta<T>(caminho: string, token?: string): Promise<T> {
    let r: Response;
    try { r = await fetch(`${base()}${caminho}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(25_000) }); }
    catch { throw new HttpError(502, 'A Meta não respondeu agora. Tente de novo em instantes.'); }
    const d = await r.json().catch(() => ({})) as T & { error?: { code?: number; error_subcode?: number; message?: string } };
    if (r.ok && !d.error) return d;
    const c = d.error?.code, m = d.error?.message ?? '';
    log('espiao', `A Meta recusou a busca de anúncios: ${c ?? r.status}${d.error?.error_subcode ? `/${d.error.error_subcode}` : ''} ${m.slice(0, 160)}`);
    if (c === 190) { if (config.espiao && token === config.espiao.token) config.espiao.venceu = true; throw new HttpError(503, config.cliente ? 'A ligação com a Meta venceu. Avise quem te vendeu o sistema.' : 'A chave da Meta venceu. Gere outra e cole em Ligações.'); }
    if (c === 613 || c === 4 || c === 17) throw new HttpError(429, 'A Meta pediu uma pausa. Tente de novo em uma hora.');
    if (c === 10 || c === 200 || /permission|confirm|identity|not.*access/i.test(m)) throw new HttpError(502, config.cliente ? 'A busca automática ainda não foi liberada pela Meta.' : 'A Meta ainda não liberou a biblioteca para esta conta. Confirme a sua identidade em facebook.com/ID e aceite os termos da biblioteca de anúncios.');
    throw new HttpError(502, 'A Meta não aceitou a busca agora. Tente de novo mais tarde.');
  }
  const procurar = (termo: string, token: string, extra: Record<string, string> = {}) => meta<{ data?: LinhaMeta[] }>(`/ads_archive?${new URLSearchParams({
    search_terms: termo.slice(0, 100), ad_type: 'ALL', ad_active_status: 'ACTIVE', ad_reached_countries: JSON.stringify(UE), languages: '["pt"]', fields: CAMPOS, limit: '100', ...extra })}`, token);

  let saldo: number | undefined; // o que o serviço disse na última busca
  /** uma busca no Brasil: ativos, dos mais vistos para os menos vistos. Custa 1 crédito da revenda. */
  async function brasil(termo: string, chave: string): Promise<LinhaMeta[]> {
    const u = `${process.env.ANUNCIOS_BRASIL_URL || 'https://api.scrapecreators.com'}/v1/facebook/adLibrary/search/ads?${new URLSearchParams({ query: termo.slice(0, 100), country: 'BR', status: 'ACTIVE', ad_type: 'all', sort_by: 'total_impressions', search_type: 'keyword_unordered', media_type: 'ALL' })}`;
    let r: Response | undefined;
    for (let i = 0; i < 2; i++) {
      try { r = await fetch(u, { headers: { 'x-api-key': chave }, signal: AbortSignal.timeout(40_000) }); } catch { r = undefined; }
      if (r && r.status < 500) break; // só tenta de novo quando o serviço caiu
    }
    if (!r) throw new HttpError(502, 'A busca de anúncios não respondeu agora. Tente de novo em instantes.');
    const d = await r.json().catch(() => ({})) as { searchResults?: unknown[]; credits_remaining?: number; message?: string }, atual = config.espiao?.br === chave ? config.espiao : undefined;
    if (r.ok && Array.isArray(d.searchResults)) { saldo = Number.isFinite(d.credits_remaining) ? d.credits_remaining : undefined; if (atual) { atual.brProblema = ''; atual.brSaldo = saldo ?? atual.brSaldo; } return d.searchResults.map((x, n) => doBrasil(x, n + 1)); }
    log('espiao', `A busca de anúncios do Brasil respondeu ${r.status}${typeof d.message === 'string' ? `: ${d.message.slice(0, 120)}` : ''}.`);
    if (r.status === 401 || r.status === 403) { if (atual) atual.brProblema = 'chave'; throw new HttpError(503, config.cliente ? 'A busca de anúncios parou. Avise quem te vendeu o sistema.' : 'A chave não foi aceita. Copie de novo, inteira.'); }
    if (r.status === 402) { if (atual) { atual.brProblema = 'credito'; atual.brSaldo = 0; } throw new HttpError(503, config.cliente ? 'As buscas do mês acabaram. Avise quem te vendeu o sistema.' : 'Acabaram os créditos da busca de anúncios. Coloque mais em app.scrapecreators.com/billing.'); }
    if (r.status === 429) throw new HttpError(429, 'Muitas buscas ao mesmo tempo. Tente de novo em um minuto.');
    throw new HttpError(502, 'A busca de anúncios falhou agora. Tente de novo em instantes.');
  }

  const lista = (tipo: string, n: number) => (db.prepare('SELECT dados FROM espiao WHERE tipo = ? ORDER BY criado_em DESC, rowid DESC LIMIT ?').all(tipo, n) as { dados: string }[]).map((x) => JSON.parse(x.dados) as unknown);
  const guardar = (tipo: string, id: string, v: unknown, manter: number) => {
    db.prepare('INSERT INTO espiao (id, criado_em, tipo, dados) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados, criado_em = excluded.criado_em').run(id, new Date().toISOString(), tipo, JSON.stringify(v));
    db.prepare('DELETE FROM espiao WHERE tipo = ? AND id NOT IN (SELECT id FROM espiao WHERE tipo = ? ORDER BY criado_em DESC, rowid DESC LIMIT ?)').run(tipo, tipo, manter);
  };
  const temBR = () => !!config.espiao?.br && config.espiao.brProblema !== 'chave', temUE = () => !!config.espiao?.token && !config.espiao.venceu;
  const situacao = () => ({ ligado: temBR() || temUE() || !!config.demo, fonte: temBR() ? 'brasil' as const : temUE() ? 'europa' as const : null, exemplo: !temBR() && !temUE() && !!config.demo,
    ...(config.cliente ? {} : { brasil: { ligado: temBR(), problema: config.espiao?.brProblema ?? '', saldo: config.espiao?.brSaldo ?? null }, meta: temUE() }), venceu: !!config.espiao?.token && !!config.espiao.venceu, ultima: (lista('busca', 1)[0] ?? null) as Vistoria | null, analises: lista('analise', 20) as Analise[] });
  router.add('GET', '/api/espiao', ({ res }) => send(res, 200, situacao()));

  /** quantas buscas novas hoje (o que já está guardado não conta) */
  function contar(limite: number) {
    const id = `conta-${new Date().toISOString().slice(0, 10)}`, usou = Number((db.prepare('SELECT dados FROM espiao WHERE id = ?').get(id) as { dados: string } | undefined)?.dados ?? 0);
    if (usou >= limite) throw new HttpError(429, 'Por hoje já são muitas buscas. Amanhã tem mais.');
    return () => { db.prepare("INSERT INTO espiao (id, criado_em, tipo, dados) VALUES (?, ?, 'conta', ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados").run(id, new Date().toISOString(), String(usou + 1)); };
  }
  function lembrar(k: string, v: Vistoria, fotos?: [string, string][]) { memoria.set(k, { em: Date.now(), v, fotos }); if (memoria.size > 200) memoria.delete(memoria.keys().next().value!); }

  async function noBrasil(nicho: string, termos: string[]): Promise<Vistoria> {
    const k = `br|${termos.join('|').toLowerCase()}`, tem = memoria.get(k);
    let v = tem && Date.now() - tem.em < VALE_BR ? { ...tem.v, nicho } : null, fotos = tem?.fotos ?? [];
    if (!v) {
      const conta = contar(POR_DIA_BR), r = await Promise.allSettled(termos.map((t) => brasil(t, config.espiao!.br!))), bons = r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      if (!bons.length) throw (r[0] as PromiseRejectedResult).reason;
      conta();
      const linhas = bons.flat(), urls = new Map(linhas.filter((x) => x.id && x.foto).map((x) => [x.id!, x.foto!]));
      v = { nicho, termos, quando: new Date().toISOString(), lidos: new Set(linhas.map((x) => x.id)).size, anuncios: organizar(linhas), fonte: 'brasil' };
      fotos = v.anuncios.flatMap((a) => (urls.has(a.id) ? [[a.id, urls.get(a.id)!] as [string, string]] : []));
      if (bons.length === r.length) lembrar(k, v, fotos);
    }
    for (const [id, u] of fotos) guardar('foto', `foto-${id}`, u, 200);
    return v;
  }
  async function naEuropa(nicho: string, termos: string[]): Promise<Vistoria> {
    const token = config.espiao!.token, k = termos.join('|').toLowerCase(), tem = memoria.get(k);
    if (tem && Date.now() - tem.em < VALE) return { ...tem.v, nicho };
    const conta = contar(POR_DIA), antigos = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    // o ramo da pessoa: os recentes e os que estão no ar há mais de 30 dias; os outros jeitos de falar: só os antigos
    const r = await Promise.allSettled([procurar(termos[0], token), ...termos.map((t) => procurar(t, token, { ad_delivery_date_max: antigos }))]), bons = r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
    if (!bons.length) throw (r[0] as PromiseRejectedResult).reason;
    const linhas = bons.flatMap((x) => x.data ?? []), v: Vistoria = { nicho, termos, quando: new Date().toISOString(), lidos: new Set(linhas.map((x) => x.id)).size, anuncios: organizar(linhas), fonte: 'europa' };
    if (bons.length === r.length) lembrar(k, v);
    conta(); return v;
  }

  router.add('POST', '/api/espiao/buscar', async ({ req, res }) => {
    const b = await readJson<{ nicho?: string; termos?: string[] }>(req), pedido = limparPedido(b.nicho), nicho = limparNicho(pedido);
    if (nicho.length < 3) throw new HttpError(400, 'Diga o que você vende. Ex.: clareamento dental.');
    const meus = (Array.isArray(b.termos) ? b.termos : []).slice(0, 3).map((t) => limparNicho(t)).filter((t) => t.length > 2), termos = [...new Set(meus.length ? meus : resumirPedido(pedido))];
    if (!termos.length) throw new HttpError(400, 'Não entendi o que procurar. Diga o que você vende. Ex.: clareamento dental.');
    let v: Vistoria | null = null, falha: unknown = null;
    if (temBR()) try { v = await noBrasil(nicho, termos); } catch (e) { falha = e; if (!temUE()) throw e; }
    if (!v && temUE()) v = await naEuropa(nicho, meus.length ? termos : termosDe(termos[0]));
    if (!v && config.demo && !falha) v = exemploDeBusca(nicho, termos); // o servidor de demonstração mostra um exemplo, sempre com aviso na tela
    if (!v) throw new HttpError(503, 'A busca automática ainda não foi ligada.');
    // termos específicos demais: tenta uma vez com a palavra mais comum do ramo
    if (!v.anuncios.length && meus.length && v.fonte === 'brasil') { const outros = resumirPedido(pedido).filter((t) => !termos.some((x) => x.toLowerCase() === t.toLowerCase())); if (outros.length) try { v = await noBrasil(nicho, outros); } catch { /* fica o resultado vazio */ } }
    guardar('busca', 'busca', v, 1);
    log('espiao', `Busca "${termos.join(', ')}": ${v.lidos} anúncios lidos, ${v.anuncios.length} mostrados.`);
    send(res, 200, v);
  });

  /** a foto do anúncio passa por aqui: o endereço da Meta não vai para o app, e só imagem do servidor de fotos dela é aceita */
  router.add('GET', '/api/espiao/foto/:id', async ({ res, params }) => {
    const l = db.prepare("SELECT dados FROM espiao WHERE id = ? AND tipo = 'foto'").get(`foto-${params.id}`) as { dados: string } | undefined, u = l && URL.canParse(JSON.parse(l.dados) as string) ? new URL(JSON.parse(l.dados) as string) : null;
    if (!u || u.protocol !== 'https:' || !/(^|\.)fbcdn\.net$/.test(u.hostname) || u.port) throw new HttpError(404, 'Sem foto.');
    let r: Response;
    try { r = await fetch(u.href, { redirect: 'error', signal: AbortSignal.timeout(12_000) }); } catch { throw new HttpError(404, 'A foto não abriu.'); }
    const tipo = (r.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo) || Number(r.headers.get('content-length') ?? 0) > 4e6) throw new HttpError(404, 'A foto não abriu.');
    const dados = Buffer.from(await r.arrayBuffer()); if (!dados.length || dados.length > 4e6) throw new HttpError(404, 'A foto não abriu.');
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': dados.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }); res.end(dados);
  });

  /** só os anúncios que esta busca achou mesmo (o app manda os números, o servidor confere) */
  const anunciosLimpos = (l: unknown): AnuncioVisto[] => { const vi = new Map(((lista('busca', 1)[0] as Vistoria | undefined)?.anuncios ?? []).map((a) => [a.id, a])); return (Array.isArray(l) ? l : []).slice(0, 4).flatMap((x) => vi.get(String((x as { id?: unknown })?.id)) ?? []); };
  router.add('POST', '/api/espiao/analises', async ({ req, res }) => {
    const b = await readJson<Partial<Analise>>(req, 64 * 1024), s = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
    const a: Analise = { id: `es_${randomBytes(6).toString('hex')}`, quando: new Date().toISOString(), de: s(b.de, 80) || 'Anúncio', gancho: s(b.gancho, 300), oferta: s(b.oferta, 300), cuidado: s(b.cuidado, 300), ia: !!b.ia,
      porque: (Array.isArray(b.porque) ? b.porque : []).slice(0, 5).map((x) => s(x, 300)).filter(Boolean),
      ideias: (Array.isArray(b.ideias) ? b.ideias : []).slice(0, 4).map((i) => ({ titulo: s(i?.titulo, 90), formato: i?.formato === 'video' || i?.formato === 'carrossel' ? i.formato : 'foto' as const, frase: s(i?.frase, 160), legenda: s(i?.legenda, 700), cena: s(i?.cena, 500) })) };
    if (b.achado && typeof b.achado === 'object') { const x = b.achado; a.achado = { pedido: s(x.pedido, 500), termos: (Array.isArray(x.termos) ? x.termos : []).slice(0, 3).map((t) => s(t, 60)), lidos: Math.max(0, Math.round(Number(x.lidos) || 0)), frase: s(x.frase, 300), base: anunciosLimpos(x.base), ...(x.exemplo === true ? { exemplo: true } : {}), ...(x.fonte === 'brasil' || x.fonte === 'europa' ? { fonte: x.fonte } : {}) };
      const k = x.campeao, dele = anunciosLimpos([k?.a])[0], roteiro = lerRoteiro(k?.roteiro); if (dele && roteiro.length) a.achado.campeao = { a: dele, porque: (Array.isArray(k!.porque) ? k!.porque : []).slice(0, 5).map((t) => s(t, 300)).filter(Boolean), roteiro, texto: s(k!.texto, 700) }; }
    if (!a.gancho && !a.ideias.length) throw new HttpError(400, 'Nada para guardar.');
    guardar('analise', a.id, a, 20); send(res, 200, a);
  });
  /** a arte que a Jesse fez desta ideia, para achar em qualquer aparelho */
  router.add('POST', '/api/espiao/analises/:id/arte', async ({ req, res, params }) => {
    const b = await readJson<{ post?: string }>(req), a = (lista('analise', 20) as Analise[]).find((x) => x.id === params.id), post = String(b.post ?? '');
    if (!a?.achado) throw new HttpError(404, 'Não achei esta recomendação.');
    if (!/^[\w-]{1,60}$/.test(post)) throw new HttpError(400, 'Arte inválida.');
    a.achado.arte = post; db.prepare('UPDATE espiao SET dados = ? WHERE id = ?').run(JSON.stringify(a), a.id); send(res, 200, a);
  });
  router.add('DELETE', '/api/espiao/analises/:id', ({ res, params }) => { db.prepare("DELETE FROM espiao WHERE id = ? AND tipo = 'analise'").run(params.id); send(res, 200, situacao()); });

  // só a revenda liga a chave
  if (config.cliente) return;
  router.add('POST', '/api/espiao/ligar', async ({ req, res, user }) => {
    if (user && user.papel !== 'dono') throw new HttpError(403, 'Só quem é dono do painel liga a busca.');
    const b = await readJson<{ token?: string; appId?: string; segredo?: string; brasil?: string }>(req);
    if (typeof b.brasil === 'string') {
      const chave = b.brasil.trim();
      if (chave && !/^[\w.-]{12,300}$/.test(chave)) throw new HttpError(400, 'Copie de novo: a chave não tem espaços.');
      const antes = config.espiao?.br ?? '', achou = chave ? (await brasil('restaurante', chave)).length : 0; // busca de verdade: só guarda se funcionar
      if (chave !== antes) { salvar([['ANUNCIOS_BRASIL_KEY', chave]]); memoria.clear(); }
      if (config.espiao) { config.espiao.brProblema = ''; config.espiao.brSaldo = chave ? saldo : undefined; }
      log('espiao', chave ? 'Busca de anúncios do Brasil ligada.' : 'Busca de anúncios do Brasil desligada.');
      return send(res, 200, { ...situacao(), achou, ...(config.demo && chave ? { guardar: chave } : {}) });
    }
    if (b.token === '') { salvar([['META_BIBLIOTECA_TOKEN', '']]); return send(res, 200, situacao()); }
    let token = String(b.token ?? '').trim(), dias = 0;
    if (!/^[\w|.-]{30,1000}$/.test(token)) throw new HttpError(400, 'Copie de novo: a chave da Meta é comprida e não tem espaços.');
    const appId = String(b.appId ?? '').trim(), segredo = String(b.segredo ?? '').trim();
    if (appId || segredo) {
      if (!/^\d{8,25}$/.test(appId) || !/^[a-f0-9]{32}$/i.test(segredo)) throw new HttpError(400, 'Confira o número do app e a chave secreta. A chave secreta tem 32 letras e números.');
      const r = await meta<{ access_token?: string; expires_in?: number }>(`/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: segredo, fb_exchange_token: token })}`);
      if (r.access_token) { token = r.access_token; dias = Math.round((r.expires_in ?? 0) / 86_400); }
    }
    const t = await procurar('restaurante', token, { limit: '5' }); // busca de verdade: só guarda se a Meta responder
    salvar([['META_BIBLIOTECA_TOKEN', token]]);
    if (config.espiao) config.espiao.venceu = false;
    log('espiao', `Biblioteca de anúncios da Meta ligada${dias ? ` por ${dias} dias` : ''}.`);
    // no servidor grátis, que esquece quando dorme, o próprio aparelho da revenda guarda a chave dela para religar
    send(res, 200, { ...situacao(), dias, achou: t.data?.length ?? 0, ...(config.demo ? { guardar: token } : {}) });
  });
}
