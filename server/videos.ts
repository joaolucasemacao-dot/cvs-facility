// Vídeos que o cliente grava (sem edição) e manda para a revenda aprovar. O arquivo fica no disco, nunca no banco nem na memória.
import { createHmac, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, closeSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { lerRoteiro } from '../src/lib/campeao.ts';
import { capaValida, faixaDeBytes, MAX_MB, MAX_SEG, tipoDoVideo, type EstadoVideo, type VideoCliente } from '../src/lib/videos.ts';
import type { Deps } from './app.ts';
import { HttpError, readJson, safeEqual, send, type Router } from './http.ts';

interface L { id: string; tema: string; recado: string; trafego: number; roteiro: string; seg: number; tamanho: number; capa: string; estado: EstadoVideo; resposta: string; creditos: number; final: number; em: string; mudou_em: string }
const MAX = MAX_MB * 1048576, ESPACO = 600 * 1048576, NA_FILA = 10;
export const PREMIADOS = "creditos > 0 AND mudou_em LIKE ?";

export function registerVideos(router: Router, { config, db, log }: Deps) {
  db.exec(`CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, tema TEXT NOT NULL, recado TEXT NOT NULL DEFAULT '', trafego INTEGER NOT NULL DEFAULT 0, roteiro TEXT NOT NULL DEFAULT '[]', seg INTEGER NOT NULL DEFAULT 0, tamanho INTEGER NOT NULL DEFAULT 0, capa TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL, resposta TEXT NOT NULL DEFAULT '', creditos INTEGER NOT NULL DEFAULT 0, final INTEGER NOT NULL DEFAULT 0, em TEXT NOT NULL, mudou_em TEXT NOT NULL)`);
  let dir = '';
  const pasta = () => { if (!dir) { dir = config.dataDir === ':memory:' ? mkdtempSync(join(tmpdir(), 'cvs-videos-')) : join(config.dataDir, 'videos'); mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (f.endsWith('.tmp')) rmSync(join(dir, f), { force: true }); // pedaço de envio que ficou de quando o servidor caiu
  } return dir; };
  const recebendo = new Set<string>();
  const arq = (id: string, final = false) => join(pasta(), `${id}${final ? '-final' : ''}.bin`);
  const t = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);
  const linha = (id: string) => { const l = /^vd_[0-9a-f]{12}$/.test(id) ? db.prepare('SELECT * FROM videos WHERE id = ?').get(id) as L | undefined : undefined; if (!l) throw new HttpError(404, 'Não achei este vídeo.'); return l; };
  const ver = (l: L): VideoCliente => ({ id: l.id, tema: l.tema, recado: l.recado, querTrafego: !!l.trafego, roteiro: lerRoteiro(JSON.parse(l.roteiro)), seg: l.seg, tamanho: l.tamanho, capa: l.capa, estado: l.estado, resposta: l.resposta, creditos: l.creditos, editado: !!l.final, em: l.em, mudouEm: l.mudou_em });
  const todos = () => (db.prepare('SELECT * FROM videos ORDER BY em DESC LIMIT 60').all() as unknown as L[]).map(ver);
  const agora = () => new Date().toISOString();

  // o <video> não manda a senha no cabeçalho: o endereço leva uma assinatura que vale 2 horas e só para este arquivo
  const assina = (id: string, final: boolean, ate: number) => createHmac('sha256', config.cofre || config.token).update(`video|${config.cliente?.id ?? ''}|${id}|${final ? 1 : 0}|${ate}`).digest('hex').slice(0, 40);
  const endereco = (id: string, final: boolean) => { const ate = Date.now() + 2 * 3600_000; return `api/videos/${id}/arquivo?f=${final ? 1 : 0}&ate=${ate}&a=${assina(id, final, ate)}`; };

  async function receber(req: IncomingMessage, id: string, final: boolean): Promise<number> {
    const diz = Number(req.headers['content-length'] ?? 0);
    if (diz > MAX) throw new HttpError(413, `Este vídeo passa de ${MAX_MB} MB. Grave um mais curto.`);
    const usado = (db.prepare('SELECT COALESCE(SUM(tamanho), 0) n FROM videos').get() as { n: number }).n;
    if (usado + Math.max(diz, 1) > ESPACO) throw new HttpError(507, 'O espaço dos vídeos está cheio. Apague um vídeo antigo.');
    try { const d = statfsSync(pasta()); if (d.bavail * d.bsize < Math.max(diz, 1) + 150 * 1048576) throw new HttpError(507, 'O servidor está sem espaço para vídeos agora. Avise quem te vendeu o sistema.'); } catch (e) { if (e instanceof HttpError) throw e; }
    const temp = `${arq(id, final)}.${randomBytes(4).toString('hex')}.tmp`, w = createWriteStream(temp, { mode: 0o600 });
    let n = 0;
    try {
      for await (const p of req) {
        n += (p as Buffer).length; if (n > MAX) throw new HttpError(413, `Este vídeo passa de ${MAX_MB} MB. Grave um mais curto.`);
        if (!w.write(p)) await new Promise<void>((ok, no) => { w.once('drain', ok); w.once('error', no); });
      }
      await new Promise<void>((ok, no) => { w.once('error', no); w.end(() => ok()); });
      if (diz && n !== diz) throw new HttpError(400, 'O envio foi interrompido. Tente de novo.');
      const b = Buffer.alloc(16), fd = openSync(temp, 'r'); try { readSync(fd, b, 0, 16, 0); } finally { closeSync(fd); }
      if (n < 2000 || !tipoDoVideo(b)) throw new HttpError(400, 'Este arquivo não é um vídeo que abre no celular. Mande em MP4, MOV ou WEBM.');
      renameSync(temp, arq(id, final)); return n;
    } catch (e) { w.destroy(); rmSync(temp, { force: true }); throw e; }
  }
  function mostrar(req: IncomingMessage, res: ServerResponse, id: string, final: boolean) {
    const f = arq(linha(id).id, final); let total = 0; try { total = statSync(f).size; } catch { throw new HttpError(404, 'O arquivo deste vídeo não está mais no servidor.'); }
    const b = Buffer.alloc(16), fd = openSync(f, 'r'); try { readSync(fd, b, 0, 16, 0); } finally { closeSync(fd); }
    const cab = { 'Content-Type': tipoDoVideo(b) ?? 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=7200', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Robots-Tag': 'noindex' };
    const r = faixaDeBytes(req.headers.range, total);
    if (req.headers.range && !r) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); res.end(); return; }
    const [a, z] = r ?? [0, total - 1]; res.writeHead(r ? 206 : 200, { ...cab, 'Content-Length': z - a + 1, ...(r ? { 'Content-Range': `bytes ${a}-${z}/${total}` } : {}) });
    const s = createReadStream(f, { start: a, end: z }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
  }
  const apagar = (id: string) => { rmSync(arq(id), { force: true }); rmSync(arq(id, true), { force: true }); db.prepare('DELETE FROM videos WHERE id = ?').run(id); };

  router.add('GET', '/api/videos', ({ res }) => send(res, 200, { videos: todos(), premio: config.cliente?.premioVideo?.() ?? 0, revenda: !!config.cliente }));
  router.add('POST', '/api/videos', async ({ req, res }) => {
    const b = await readJson<Record<string, unknown>>(req, 256 * 1024), tema = t(b.tema, 120);
    if (tema.length < 3) throw new HttpError(400, 'Diga sobre o que é o vídeo.');
    const seg = Math.round(Number(b.seg) || 0); if (seg > MAX_SEG + 5) throw new HttpError(400, `O vídeo pode ter até ${MAX_SEG / 60} minutos.`);
    // quem começou a enviar e desistiu não ocupa lugar
    const soltos = (db.prepare("SELECT id, em FROM videos WHERE estado = 'subindo' ORDER BY em DESC").all() as { id: string; em: string }[]).filter((v) => !recebendo.has(v.id));
    for (const [k, v] of soltos.entries()) if (k >= 3 || Date.parse(v.em) < Date.now() - 2 * 3600_000) apagar(v.id);
    if ((db.prepare("SELECT COUNT(*) n FROM videos WHERE estado = 'enviado'").get() as { n: number }).n + recebendo.size >= NA_FILA) throw new HttpError(429, 'Já tem 10 vídeos esperando resposta. Espere um deles ser visto.');
    const id = `vd_${randomBytes(6).toString('hex')}`, q = agora();
    db.prepare('INSERT INTO videos (id, tema, recado, trafego, roteiro, seg, capa, estado, em, mudou_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, tema, t(b.recado, 500), b.querTrafego ? 1 : 0, JSON.stringify(lerRoteiro(b.roteiro)), Math.max(0, seg), capaValida(b.capa) ? b.capa : '', 'subindo', q, q);
    send(res, 200, ver(linha(id)));
  });
  router.add('PUT', '/api/videos/:id/arquivo', async ({ req, res, params }) => {
    const l = linha(params.id); if (l.estado !== 'subindo') throw new HttpError(409, 'Este vídeo já foi enviado.');
    if (recebendo.has(l.id)) throw new HttpError(409, 'Este vídeo ainda está chegando. Espere um pouco.');
    recebendo.add(l.id); let n = 0; try { n = await receber(req, l.id, false); } finally { recebendo.delete(l.id); }
    db.prepare("UPDATE videos SET tamanho = ?, estado = 'enviado', mudou_em = ? WHERE id = ?").run(n, agora(), l.id);
    log('videos', `Vídeo recebido: ${l.tema} (${Math.round(n / 1048576)} MB).`);
    config.cliente?.videoChegou?.(l.tema); send(res, 200, ver(linha(l.id)));
  });
  router.add('GET', '/api/videos/:id/ver', ({ res, params }) => { const l = linha(params.id); send(res, 200, { video: endereco(l.id, false), editado: l.final ? endereco(l.id, true) : '' }); });
  router.add('GET', '/api/videos/:id/arquivo', ({ req, res, params, url }) => {
    const f = url.searchParams.get('f') === '1', ate = Number(url.searchParams.get('ate')), a = url.searchParams.get('a') ?? '';
    if (!(ate > Date.now()) || !safeEqual(a, assina(params.id, f, ate))) throw new HttpError(403, 'Este endereço venceu. Abra o vídeo de novo pelo aplicativo.');
    mostrar(req, res, params.id, f);
  }, { auth: false });
  router.add('DELETE', '/api/videos/:id', ({ res, params }) => { const l = linha(params.id); if (l.estado === 'trafego') throw new HttpError(409, 'Este vídeo está em anúncio. Peça para quem cuida do anúncio tirar do ar primeiro.'); apagar(l.id); send(res, 200, { videos: todos() }); });

  return {
    todos, endereco,
    /** o arquivo que vale: o editado, se a revenda já devolveu */
    arquivo: (id: string) => { const l = linha(id), f = arq(l.id, !!l.final); try { statSync(f); return f; } catch { throw new HttpError(404, 'O arquivo deste vídeo não está mais no servidor.'); } }, linha: (id: string) => ver(linha(id)),
    premiadosNoMes: (mes: string) => (db.prepare(`SELECT COUNT(*) n FROM videos WHERE ${PREMIADOS}`).get(`${mes}%`) as { n: number }).n,
    responder(id: string, estado: EstadoVideo, resposta: string, creditos: number) { const l = linha(id); if (l.estado === 'subindo') throw new HttpError(409, 'O cliente ainda não terminou de enviar.'); db.prepare('UPDATE videos SET estado = ?, resposta = ?, creditos = creditos + ?, mudou_em = ? WHERE id = ?').run(estado, t(resposta, 500), creditos, agora(), id); return ver(linha(id)); },
    async editado(id: string, req: IncomingMessage) { const l = linha(id); if (l.estado === 'subindo') throw new HttpError(409, 'O cliente ainda não terminou de enviar.'); const n = await receber(req, l.id, true); let bruto = 0; try { bruto = statSync(arq(l.id)).size; } catch { /* só o editado */ } db.prepare('UPDATE videos SET final = 1, tamanho = ?, mudou_em = ? WHERE id = ?').run(bruto + n, agora(), id); return ver(linha(id)); },
  };
}
export type Videos = ReturnType<typeof registerVideos>;
