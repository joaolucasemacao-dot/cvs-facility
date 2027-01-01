import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
test('fotos livres: só CC0 e domínio público, grandes, e a foto vem pelo servidor', async () => {
  const urls: string[] = [];
  const s = await start({}, async (c) => {
    urls.push(c.url);
    if (c.url.includes('/thumb/')) return new Response(new Uint8Array([255, 216, 255]), { headers: { 'content-type': c.url.includes(ID(9)) ? 'text/html' : 'image/jpeg' } });
    return json({ results: [{ id: ID(1), license: 'cc0', width: 1600, height: 1000, title: 'a' }, { id: ID(2), license: 'by', width: 1600, height: 1000 }, { id: ID(3), license: 'cc0', width: 300, height: 200 }, { id: '../x', license: 'cc0', width: 1600, height: 1000 }, { id: ID(4), license: 'pdm', width: 1600, height: 1000, mature: true }] });
  });
  try {
    const r = await (await s.api('/api/fotos', { method: 'POST', body: JSON.stringify({ termos: ['Dentist!!', 'dentist', 'smile'] }) })).json() as { fotos: { id: string }[] };
    assert.deepEqual(r.fotos.map((f) => f.id), [ID(1)]); assert.ok(urls.every((u) => u.startsWith('https://api.openverse.org/v1/images/') && u.includes('license=cc0,pdm')));
    const f = await s.api(`/api/fotos/${ID(1)}?grande=1`); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/jpeg');
    assert.equal((await s.api(`/api/fotos/${ID(9)}`)).status, 502); assert.equal((await s.api('/api/fotos/abc')).status, 404);
    assert.equal((await s.api('/api/fotos', { method: 'POST', body: '{"termos":[]}' })).status, 400);
    assert.equal((await fetch(`${s.url}/api/fotos/${ID(1)}`)).status, 401);
  } finally { await s.close(); }
});
