// Fotos livres para o site do cliente: Openverse (da WordPress), só obras em domínio público ou CC0, que podem ser usadas no comércio sem pagar e sem citar.
// Nunca busca em outro endereço: a miniatura e a foto grande vêm do próprio Openverse.
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';

const API = 'https://api.openverse.org/v1/images/', POR_DIA = 40, GUARDA = 24 * 3600_000;
interface Achada { id: string; title?: string; creator?: string; foreign_landing_url?: string; source?: string; width?: number; height?: number; license?: string; mature?: boolean }
export interface FotoLivre { id: string; titulo: string; autor: string; pagina: string }
const cache = new Map<string, { em: number; l: FotoLivre[] }>();

export function registerFotos(router: Router, { db, fetch, log }: Deps) {
  db.exec('CREATE TABLE IF NOT EXISTS fotos_uso (dia TEXT PRIMARY KEY, n INTEGER NOT NULL)');
  const pegar = async (url: string, ms: number) => { try { return await fetch(url, { headers: { 'User-Agent': 'FotosLivres/1.0', Accept: '*/*' }, signal: AbortSignal.timeout(ms) }); } catch { throw new HttpError(502, 'O banco de fotos não respondeu agora. Tente de novo ou use as suas fotos.'); } };
  async function buscar(termo: string): Promise<FotoLivre[]> {
    const g = cache.get(termo); if (g && Date.now() - g.em < GUARDA) return g.l;
    const ver = async (extra: string) => {
      const r = await pegar(`${API}?q=${encodeURIComponent(termo)}&license=cc0,pdm&category=photograph&page_size=20&mature=false${extra}`, 12_000);
      if (r.status === 429) throw new HttpError(429, 'O banco de fotos pediu uma pausa. Tente de novo em alguns minutos.');
      if (!r.ok) { log('fotos', `Openverse: ${r.status}`); throw new HttpError(502, 'O banco de fotos não respondeu agora. Tente de novo ou use as suas fotos.'); }
      return ((await r.json() as { results?: Achada[] }).results ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x.id) && !x.mature && /^(cc0|pdm)$/.test(x.license ?? '') && (x.width ?? 0) >= 1000 && (x.height ?? 0) >= 660);
    };
    // StockSnap tem as fotos mais bem feitas; o resto completa
    let l = await ver('&source=stocksnap'); if (l.length < 6) l = [...l, ...(await ver('')).filter((x) => !l.some((y) => y.id === x.id))];
    const f = l.slice(0, 12).map((x) => ({ id: x.id, titulo: String(x.title ?? '').slice(0, 80), autor: String(x.creator ?? '').slice(0, 60), pagina: /^https:\/\//.test(x.foreign_landing_url ?? '') ? x.foreign_landing_url! : '' }));
    if (cache.size > 300) cache.clear(); cache.set(termo, { em: Date.now(), l: f }); return f;
  }
  router.add('POST', '/api/fotos', async ({ req, res }) => {
    const b = await readJson<{ termos?: unknown }>(req), termos = [...new Set((Array.isArray(b.termos) ? b.termos : []).map((t) => String(t).replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40)).filter((t) => t.length > 1))].slice(0, 3);
    if (!termos.length) throw new HttpError(400, 'Diga o que a foto precisa mostrar.');
    const dia = new Date().toISOString().slice(0, 10), n = (db.prepare('SELECT n FROM fotos_uso WHERE dia = ?').get(dia) as { n: number } | undefined)?.n ?? 0;
    if (n >= POR_DIA) throw new HttpError(429, 'Chega de buscas por hoje. Amanhã tem mais, ou use as suas fotos.');
    db.prepare('INSERT INTO fotos_uso (dia, n) VALUES (?, 1) ON CONFLICT(dia) DO UPDATE SET n = n + 1').run(dia);
    const r = await Promise.allSettled(termos.map(buscar)), listas = r.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
    if (!listas.length) throw (r[0] as PromiseRejectedResult).reason;
    const fotos: FotoLivre[] = []; for (let i = 0; i < 12; i++) for (const l of listas) if (l[i] && !fotos.some((f) => f.id === l[i].id)) fotos.push(l[i]); // alterna os assuntos: cena, lugar, detalhe
    send(res, 200, { fotos: fotos.slice(0, 18) });
  });
  router.add('GET', '/api/fotos/:id', async ({ res, params, url }) => {
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new HttpError(404, 'Não encontrado.');
    const grande = url.searchParams.get('grande') === '1', r = await pegar(`${API}${params.id}/thumb/${grande ? '?full_size=true&compressed=true' : ''}`, 25_000), tipo = (r.headers.get('content-type') ?? '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) throw new HttpError(502, 'Esta foto não abriu. Escolha outra.');
    const dados = Buffer.from(await r.arrayBuffer()); if (dados.length > 12_000_000) throw new HttpError(502, 'Esta foto é grande demais. Escolha outra.');
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': dados.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }); res.end(dados);
  });
}
