// Jesse → Instagram: o servidor guarda a arte e publica sozinho no horário (feed ou story),
// mesmo com o app fechado. A Meta exige um link público da imagem: servimos em /media/<id>.jpg.
import { randomBytes } from 'node:crypto';
import type { Post } from '../src/store/types';
import type { Deps } from './app.ts';
import { igBase } from './config.ts';
import { addActivity } from './docops.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { mutateState } from './state.ts';

const iso = () => new Date().toISOString();

interface Row { id: string; post_id: string; media_id: string; kind: string; caption: string; publish_at: string; status: string; attempts: number; error: string | null }

/** "2026-12-10T19:00" no fuso do servidor → ISO UTC */
export function localToUtcIso(s: string): string {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) throw new HttpError(400, 'Horário de publicação inválido.');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Horário de publicação inválido.');
  return d.toISOString();
}

export function registerInstagram(router: Router, deps: Deps) {
  const { config, db, fetch, log } = deps;
  const ready = () => {
    if (!config.instagram.token || !config.instagram.userId) throw new HttpError(503, 'Instagram não configurado no servidor (INSTAGRAM_TOKEN e INSTAGRAM_USER_ID).');
    if (!config.publicUrl) throw new HttpError(503, 'Defina PUBLIC_URL no servidor: a Meta precisa baixar a imagem por um link público.');
  };

  router.add('GET', '/media/:file', ({ res, params }) => {
    const id = params.file.replace(/\.(jpg|jpeg|png)$/, '');
    const row = db.prepare('SELECT mime, bytes FROM media WHERE id = ?').get(id) as { mime: string; bytes: Uint8Array } | undefined;
    if (!row) throw new HttpError(404, 'Não encontrado.');
    res.writeHead(200, { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.from(row.bytes));
  }, { auth: false });

  router.add('POST', '/api/instagram/agendar', async ({ req, res }) => {
    ready();
    const b = await readJson<{ postId?: string; kind?: string; caption?: string; publishAt?: string; image?: string }>(req, 20 * 1024 * 1024);
    if (!b.postId || !b.image) throw new HttpError(400, 'Envie o post e a imagem.');
    const kind = b.kind === 'story' ? 'story' : 'feed';
    const bytes = Buffer.from(b.image.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    if (bytes.length < 1000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, 'A imagem precisa ser JPEG (o Instagram só aceita JPEG).');
    const caption = (b.caption ?? '').slice(0, 2200);
    if ((caption.match(/#/g) ?? []).length > 30) throw new HttpError(400, 'O Instagram aceita no máximo 30 hashtags.');
    const publishAt = b.publishAt ? localToUtcIso(b.publishAt) : new Date().toISOString();
    const mediaId = randomBytes(18).toString('hex');
    const now = iso();
    db.prepare('INSERT INTO media (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)').run(mediaId, 'image/jpeg', bytes, now);
    // reagendar o mesmo post substitui o agendamento anterior (se ainda não saiu)
    db.prepare("UPDATE ig_posts SET status = 'cancelado', updated_at = ? WHERE post_id = ? AND status = 'agendado'").run(now, b.postId);
    const id = `ig_${randomBytes(8).toString('hex')}`;
    db.prepare('INSERT INTO ig_posts (id, post_id, media_id, kind, caption, publish_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, b.postId, mediaId, kind, kind === 'story' ? '' : caption, publishAt, 'agendado', now, now);
    log('instagram', `Agendado ${kind} ${b.postId} para ${publishAt}.`);
    send(res, 200, { ok: true, id, publishAt });
  });

  router.add('DELETE', '/api/instagram/agendar/:postId', ({ res, params }) => {
    const r = db.prepare("UPDATE ig_posts SET status = 'cancelado', updated_at = ? WHERE post_id = ? AND status = 'agendado'").run(iso(), params.postId);
    send(res, 200, { ok: true, cancelados: Number(r.changes) });
  });

  router.add('GET', '/api/instagram/agendados', ({ res }) => {
    send(res, 200, db.prepare("SELECT id, post_id, kind, publish_at, status, error FROM ig_posts WHERE status != 'cancelado' ORDER BY publish_at DESC LIMIT 200").all());
  });

  router.add('GET', '/api/instagram/test', async ({ res }) => {
    ready();
    const r = await fetch(`${igBase(config)}/${config.instagram.userId}?fields=username,name&access_token=${encodeURIComponent(config.instagram.token)}`)
      .catch((e: Error) => { throw new HttpError(502, `Sem conexão com a Meta (${e.message}).`); });
    const data = await r.json().catch(() => ({})) as { username?: string; error?: { message?: string } };
    if (!r.ok) throw new HttpError(502, data.error?.message ?? `Erro do Instagram (${r.status}).`);
    send(res, 200, { ok: true, usuario: data.username });
  });

  // ------------------- publicação -------------------
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pollMs = Number(process.env.IG_POLL_MS ?? 3000);

  async function graph(path: string, body?: Record<string, string>) {
    const r = await fetch(`${igBase(config)}${path}`, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, access_token: config.instagram.token }) }
      : { method: 'GET' });
    const data = await r.json().catch(() => ({})) as Record<string, unknown> & { error?: { message?: string; error_user_msg?: string } };
    if (!r.ok || data.error) throw new Error(data.error?.error_user_msg || data.error?.message || `Erro do Instagram (${r.status}).`);
    return data;
  }

  async function publish(row: Row): Promise<string> {
    const imageUrl = `${config.publicUrl}/media/${row.media_id}.jpg`;
    const created = await graph(`/${config.instagram.userId}/media`, row.kind === 'story'
      ? { image_url: imageUrl, media_type: 'STORIES' }
      : { image_url: imageUrl, caption: row.caption });
    const creationId = String(created.id ?? '');
    if (!creationId) throw new Error('O Instagram não devolveu o identificador do post.');
    db.prepare('UPDATE ig_posts SET container = ? WHERE id = ?').run(creationId, row.id); // se o servidor cair agora, dá para saber depois se saiu
    for (let i = 0; i < 20; i++) {
      const st = await graph(`/${creationId}?fields=status_code,status&access_token=${encodeURIComponent(config.instagram.token)}`);
      if (st.status_code === 'FINISHED') break;
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error(`O Instagram recusou a imagem (${String(st.status ?? st.status_code)}).`);
      await sleep(pollMs);
    }
    const pub = await graph(`/${config.instagram.userId}/media_publish`, { creation_id: creationId });
    return String(pub.id ?? '');
  }

  function saiu(row: Row, igId: string) {
    db.prepare("UPDATE ig_posts SET status = 'publicado', ig_media_id = ?, error = NULL, updated_at = ? WHERE id = ?").run(igId, iso(), row.id);
    mutateState(db, (d) => {
      d.posts = ((d.posts ?? []) as Post[]).map((p) => (p.id === row.post_id ? { ...p, status: 'publicado' as const } : p));
      addActivity(d, 'mac', `Jesse publicou ${row.kind === 'story' ? 'um story' : 'um post'} no Instagram.`, '#/agente/mac');
    });
    log('instagram', `Publicado ${row.kind} ${row.post_id} (${igId}).`);
  }
  /** O servidor caiu no meio de publicar: pergunta ao Instagram se saiu. Saiu: anota. Não saiu: publica agora. Nunca sai duas vezes. */
  async function retomarPresos() {
    for (const row of db.prepare("SELECT * FROM ig_posts WHERE status = 'publicando'").all() as unknown as (Row & { container: string | null })[]) {
      if (row.container) {
        const st = await graph(`/${row.container}?fields=status_code&access_token=${encodeURIComponent(config.instagram.token)}`).catch((e: Error) => ({ status_code: /conex|fetch|network|tempo/i.test(e.message) ? 'SEM_REDE' : 'SUMIU' }));
        if (st.status_code === 'SEM_REDE') return false;
        if (st.status_code === 'PUBLISHED') { saiu(row, row.container); continue; }
      }
      db.prepare("UPDATE ig_posts SET status = 'agendado', updated_at = ? WHERE id = ? AND status = 'publicando'").run(iso(), row.id);
    }
    return true;
  }
  let busy = false, conferi = false;
  async function tick() {
    if (busy || !config.instagram.token || !config.instagram.userId || !config.publicUrl) return;
    busy = true;
    try {
      if (!conferi) conferi = await retomarPresos();
      const due = db.prepare("SELECT * FROM ig_posts WHERE status = 'agendado' AND publish_at <= ? ORDER BY publish_at LIMIT 5").all(new Date().toISOString()) as unknown as Row[];
      for (const row of due) {
        // trava a linha: se outro processo pegou, pula
        const lock = db.prepare("UPDATE ig_posts SET status = 'publicando', updated_at = ? WHERE id = ? AND status = 'agendado'").run(iso(), row.id);
        if (Number(lock.changes) === 0) continue;
        try {
          const igId = await publish(row);
          saiu(row, igId);
        } catch (e) {
          const attempts = row.attempts + 1;
          const msg = (e as Error).message;
          const final = attempts >= 3;
          db.prepare('UPDATE ig_posts SET status = ?, attempts = ?, error = ?, publish_at = ?, updated_at = ? WHERE id = ?')
            .run(final ? 'erro' : 'agendado', attempts, msg, final ? row.publish_at : new Date(Date.now() + attempts * 5 * 60_000).toISOString(), iso(), row.id);
          log('instagram', `Falha ao publicar ${row.post_id} (tentativa ${attempts}): ${msg}`);
          if (final) mutateState(db, (d) => { addActivity(d, 'mac', `Jesse não conseguiu publicar no Instagram: ${msg}`, '#/agente/mac'); });
        }
      }
      // limpa imagens já publicadas há mais de 7 dias
      db.prepare("DELETE FROM media WHERE id IN (SELECT media_id FROM ig_posts WHERE status IN ('publicado','cancelado') AND updated_at < ?)")
        .run(new Date(Date.now() - 7 * 86_400_000).toISOString());
    } finally {
      busy = false;
    }
  }

  return { tick };
}
