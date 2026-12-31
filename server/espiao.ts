// Espião: anúncios que estão no ar, pela API oficial da Biblioteca de Anúncios da Meta (ads_archive).
// O que ela entrega: anúncios comuns que chegaram à União Europeia (com o alcance). Os que rodam só no Brasil ela não entrega:
// para esses o app abre a biblioteca pública e a pessoa manda o print ou o vídeo. Nada aqui copia o site da Meta.
// A chave é uma só, da revenda, e vale para todos os clientes. Nunca volta para o app.
import { randomBytes } from 'node:crypto';
import { limparNicho, organizar, termosDe, type Analise, type LinhaMeta, type Vistoria } from '../src/lib/espiao.ts';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import type { Chave } from './credenciais.ts';

const UE = ['PT', 'ES', 'FR', 'IE', 'DE', 'IT', 'NL', 'BE', 'LU', 'AT', 'DK', 'SE', 'FI', 'PL', 'CZ', 'SK', 'SI', 'HR', 'HU', 'RO', 'BG', 'GR', 'CY', 'MT', 'EE', 'LV', 'LT'];
const CAMPOS = 'id,page_id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_descriptions,ad_delivery_start_time,ad_delivery_stop_time,eu_total_reach,publisher_platforms';
const VALE = 6 * 3600_000, POR_DIA = 60;
/** a busca é pública e igual para todos: guardar por 6 horas poupa o limite da Meta */
const memoria = new Map<string, { em: number; v: Vistoria }>();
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

  const lista = (tipo: string, n: number) => (db.prepare('SELECT dados FROM espiao WHERE tipo = ? ORDER BY criado_em DESC, rowid DESC LIMIT ?').all(tipo, n) as { dados: string }[]).map((x) => JSON.parse(x.dados) as unknown);
  const guardar = (tipo: string, id: string, v: unknown, manter: number) => {
    db.prepare('INSERT INTO espiao (id, criado_em, tipo, dados) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados, criado_em = excluded.criado_em').run(id, new Date().toISOString(), tipo, JSON.stringify(v));
    db.prepare('DELETE FROM espiao WHERE tipo = ? AND id NOT IN (SELECT id FROM espiao WHERE tipo = ? ORDER BY criado_em DESC, rowid DESC LIMIT ?)').run(tipo, tipo, manter);
  };
  const situacao = () => ({ ligado: !!config.espiao?.token && !config.espiao.venceu, venceu: !!config.espiao?.token && !!config.espiao.venceu, ultima: (lista('busca', 1)[0] ?? null) as Vistoria | null, analises: lista('analise', 20) as Analise[] });
  router.add('GET', '/api/espiao', ({ res }) => send(res, 200, situacao()));

  router.add('POST', '/api/espiao/buscar', async ({ req, res }) => {
    const b = await readJson<{ nicho?: string; termos?: string[] }>(req), nicho = limparNicho(b.nicho);
    if (nicho.length < 3) throw new HttpError(400, 'Escreva o ramo. Ex.: clínica odontológica.');
    const token = config.espiao?.token;
    if (!token || config.espiao?.venceu) throw new HttpError(503, 'A busca automática ainda não foi ligada.');
    const termos = termosDe(nicho, Array.isArray(b.termos) ? b.termos.slice(0, 3).map(String) : []), k = termos.join('|').toLowerCase(), tem = memoria.get(k);
    let v = tem && Date.now() - tem.em < VALE ? { ...tem.v, nicho } : null;
    if (!v) {
      const dia = new Date().toISOString().slice(0, 10), usou = Number((db.prepare("SELECT dados FROM espiao WHERE id = ?").get(`conta-${dia}`) as { dados: string } | undefined)?.dados ?? 0);
      if (usou >= POR_DIA) throw new HttpError(429, 'Por hoje já são muitas buscas. Amanhã tem mais.');
      const antigos = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
      // o ramo da pessoa: os recentes e os que estão no ar há mais de 30 dias; os outros jeitos de falar: só os antigos
      const pedidos = [procurar(termos[0], token), ...termos.map((t) => procurar(t, token, { ad_delivery_date_max: antigos }))];
      const r = await Promise.allSettled(pedidos), bons = r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      if (!bons.length) throw (r[0] as PromiseRejectedResult).reason;
      const linhas = bons.flatMap((x) => x.data ?? []);
      v = { nicho, termos, quando: new Date().toISOString(), lidos: new Set(linhas.map((x) => x.id)).size, anuncios: organizar(linhas) };
      if (bons.length === r.length) { memoria.set(k, { em: Date.now(), v }); if (memoria.size > 200) memoria.delete(memoria.keys().next().value!); }
      db.prepare("INSERT INTO espiao (id, criado_em, tipo, dados) VALUES (?, ?, 'conta', ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados").run(`conta-${dia}`, new Date().toISOString(), String(usou + 1));
    }
    guardar('busca', 'busca', v, 1);
    log('espiao', `Busca "${nicho}": ${v.lidos} anúncios lidos, ${v.anuncios.length} mostrados.`);
    send(res, 200, v);
  });

  router.add('POST', '/api/espiao/analises', async ({ req, res }) => {
    const b = await readJson<Partial<Analise>>(req, 64 * 1024), s = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
    const a: Analise = { id: `es_${randomBytes(6).toString('hex')}`, quando: new Date().toISOString(), de: s(b.de, 80) || 'Anúncio', gancho: s(b.gancho, 300), oferta: s(b.oferta, 300), cuidado: s(b.cuidado, 300), ia: !!b.ia,
      porque: (Array.isArray(b.porque) ? b.porque : []).slice(0, 5).map((x) => s(x, 300)).filter(Boolean),
      ideias: (Array.isArray(b.ideias) ? b.ideias : []).slice(0, 4).map((i) => ({ titulo: s(i?.titulo, 90), formato: i?.formato === 'video' || i?.formato === 'carrossel' ? i.formato : 'foto' as const, frase: s(i?.frase, 160), legenda: s(i?.legenda, 700), cena: s(i?.cena, 500) })) };
    if (!a.gancho && !a.ideias.length) throw new HttpError(400, 'Nada para guardar.');
    guardar('analise', a.id, a, 20); send(res, 200, a);
  });
  router.add('DELETE', '/api/espiao/analises/:id', ({ res, params }) => { db.prepare("DELETE FROM espiao WHERE id = ? AND tipo = 'analise'").run(params.id); send(res, 200, situacao()); });

  // só a revenda liga a chave
  if (config.cliente) return;
  router.add('POST', '/api/espiao/ligar', async ({ req, res, user }) => {
    if (user && user.papel !== 'dono') throw new HttpError(403, 'Só quem é dono do painel liga a Meta.');
    const b = await readJson<{ token?: string; appId?: string; segredo?: string }>(req);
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
