import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';
import { readState } from '../../server/state.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.IG_POLL_MS = '1';

const GRAPH = 'https://graph.test/v23.0';
const cfg = { instagram: { token: 'ig-token', userId: '1789', appSecret: '', verifyToken: '' }, graphBase: GRAPH };
// JPEG mínimo válido o bastante para a checagem (começa com FF D8)
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]).toString('base64');

test('agenda, publica no horário e marca o post como publicado', async () => {
  const published: string[] = [];
  let imageUrl = '';
  const s = await start(cfg, (c) => {
    if (c.method === 'POST' && c.url === `${GRAPH}/1789/media`) {
      const b = JSON.parse(c.body);
      assert.equal(b.access_token, 'ig-token');
      imageUrl = b.image_url;
      return json({ id: b.media_type === 'STORIES' ? 'cont-story' : 'cont-feed' });
    }
    if (c.method === 'GET' && c.url.startsWith(`${GRAPH}/cont-`)) return json({ status_code: 'FINISHED' });
    if (c.method === 'POST' && c.url === `${GRAPH}/1789/media_publish`) {
      published.push(JSON.parse(c.body).creation_id);
      return json({ id: 'ig-' + published.length });
    }
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { posts: [{ id: 'po_1', status: 'agendado', format: 'feed' }], activity: [] } }) });
    const bad = await s.api('/api/instagram/agendar', { method: 'POST', body: JSON.stringify({ postId: 'po_1', image: Buffer.from('png?').toString('base64') }) });
    assert.equal(bad.status, 400);
    const past = '2020-01-01T10:00';
    const r = await s.api('/api/instagram/agendar', { method: 'POST', body: JSON.stringify({ postId: 'po_1', kind: 'feed', caption: 'Bastidores #clinica', publishAt: past, image: jpeg }) });
    assert.equal(r.status, 200);
    const future = await s.api('/api/instagram/agendar', { method: 'POST', body: JSON.stringify({ postId: 'po_2', kind: 'story', publishAt: '2099-01-01T10:00', image: jpeg }) });
    assert.equal(future.status, 200);

    await s.app.instagram.tick();
    assert.deepEqual(published, ['cont-feed'], 'só o post vencido sai; o futuro espera');
    // a Meta baixa a imagem pelo link público
    assert.match(imageUrl, /^https:\/\/cvs\.example\.com\/media\/[0-9a-f]{36}\.jpg$/);
    const img = await fetch(s.url + new URL(imageUrl).pathname);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal(Buffer.from(await img.arrayBuffer()).toString('base64'), jpeg);

    const d = readState(s.db).data as { posts: { id: string; status: string }[]; activity: { text: string }[] };
    assert.equal(d.posts[0].status, 'publicado');
    assert.match(d.activity[0].text, /Jesse publicou um post/);
    const list = await (await s.api('/api/instagram/agendados')).json();
    assert.deepEqual(list.map((x: { post_id: string; status: string }) => `${x.post_id}:${x.status}`).sort(), ['po_1:publicado', 'po_2:agendado']);
    // cancelar o futuro
    await s.api('/api/instagram/agendar/po_2', { method: 'DELETE' });
    await s.app.instagram.tick();
    assert.equal(published.length, 1);
  } finally { await s.close(); }
});

test('falha do Instagram: tenta de novo e, na 3ª, avisa o dono', async () => {
  const s = await start(cfg, (c) => {
    if (c.url === `${GRAPH}/1789/media`) return json({ error: { message: 'Only photo or video can be accepted as media type.', error_user_msg: 'Formato de imagem inválido' } }, 400);
  });
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { posts: [], activity: [] } }) });
    await s.api('/api/instagram/agendar', { method: 'POST', body: JSON.stringify({ postId: 'po_x', publishAt: '2020-01-01T10:00', image: jpeg }) });
    for (let i = 0; i < 3; i++) {
      s.db.prepare("UPDATE ig_posts SET publish_at = '2000-01-01T00:00:00.000Z' WHERE status = 'agendado'").run();
      await s.app.instagram.tick();
    }
    const row = s.db.prepare('SELECT status, attempts, error FROM ig_posts').get() as { status: string; attempts: number; error: string };
    assert.deepEqual([row.status, row.attempts, row.error], ['erro', 3, 'Formato de imagem inválido']);
    const d = readState(s.db).data as { activity: { text: string }[] };
    assert.match(d.activity[0].text, /não conseguiu publicar/);
  } finally { await s.close(); }
});

test('servidor caiu no meio de publicar: não fica preso nem sai duas vezes', async () => {
  const published: string[] = []; let situacao = 'PUBLISHED';
  const s = await start(cfg, (c) => {
    if (c.method === 'POST' && c.url === `${GRAPH}/1789/media`) return json({ id: 'cont-novo' });
    if (c.method === 'GET' && c.url.startsWith(`${GRAPH}/cont-velho`)) return json({ status_code: situacao });
    if (c.method === 'GET' && c.url.startsWith(`${GRAPH}/cont-`)) return json({ status_code: 'FINISHED' });
    if (c.method === 'POST' && c.url === `${GRAPH}/1789/media_publish`) { published.push(JSON.parse(c.body).creation_id); return json({ id: 'ig-x' }); }
  });
  try {
    for (const [id, cont] of [['saiu', 'cont-velho'], ['nemComecou', null]] as const) {
      const r = await s.api('/api/instagram/agendar', { method: 'POST', body: JSON.stringify({ postId: id, kind: 'feed', publishAt: '2020-01-01T10:00', image: jpeg }) });
      assert.equal(r.status, 200);
      s.db.prepare("UPDATE ig_posts SET status = 'publicando', container = ? WHERE post_id = ?").run(cont, id);
    }
    await s.app.instagram.tick();
    const st = Object.fromEntries((s.db.prepare('SELECT post_id, status FROM ig_posts').all() as { post_id: string; status: string }[]).map((x) => [x.post_id, x.status]));
    assert.deepEqual(st, { saiu: 'publicado', nemComecou: 'publicado' });
    assert.deepEqual(published, ['cont-novo'], 'o que já tinha saído não sai de novo');
  } finally { situacao = ''; await s.close(); }
});
