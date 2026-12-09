import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, json, start } from './helpers.ts';
import { calendarSecret } from '../../server/config.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';

test('saúde é pública; o resto exige o token', async () => {
  const s = await start();
  try {
    assert.equal((await fetch(s.url + '/api/health')).status, 200);
    assert.equal((await fetch(s.url + '/api/status')).status, 401);
    assert.equal((await fetch(s.url + '/api/status', { headers: { Authorization: 'Bearer errado-errado-errado-errado' } })).status, 401);
    const st = await (await s.api('/api/status')).json();
    assert.equal(st.ok, true);
    assert.match(st.calendarUrl, /^https:\/\/cvs\.example\.com\/cal\/[0-9a-f]{32}\.ics$/);
    assert.equal((await s.api('/api/nao-existe')).status, 404);
  } finally { await s.close(); }
});

test('sincronização: versão otimista e conflito', async () => {
  const s = await start();
  try {
    const g0 = await (await s.api('/api/sync')).json();
    assert.deepEqual([g0.version, g0.data], [0, null]);
    const p1 = await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'A' } } }) });
    assert.equal(p1.status, 200);
    assert.equal((await p1.json()).version, 1);
    // outro aparelho ainda acha que é a versão 0 → conflito com os dados atuais
    const p2 = await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'B' } } }) });
    assert.equal(p2.status, 409);
    const c = await p2.json();
    assert.equal(c.version, 1);
    assert.equal(c.data.company.tradeName, 'A');
    // nada mudou desde a versão 1
    assert.equal((await (await s.api('/api/sync?since=1')).json()).unchanged, true);
    assert.equal((await s.api('/api/sync', { method: 'PUT', body: '{"x":1}' })).status, 400);
  } finally { await s.close(); }
});

test('link da agenda (.ics) com fuso correto e segredo', async () => {
  const s = await start();
  try {
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: {
      company: { tradeName: 'Clínica, Vitta' },
      events: [
        { id: 'e1', title: 'Avaliação; Ana', start: '2026-12-10T10:00', durationMin: 60, status: 'confirmado', source: 'joe', phone: '11999990000' },
        { id: 'e2', title: 'Cancelada', start: '2026-12-10T11:00', durationMin: 60, status: 'cancelado', source: 'manual' },
      ],
      tasks: [{ id: 't1', title: 'Renovar alvará', due: '2026-12-15', status: 'todo' }],
    } }) });
    assert.equal((await fetch(`${s.url}/cal/errado.ics`)).status, 404);
    const r = await fetch(`${s.url}/cal/${calendarSecret(s.config)}.ics`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/calendar/);
    const ics = await r.text();
    assert.match(ics, /DTSTART:20261210T130000Z/); // 10h em São Paulo = 13h UTC
    assert.match(ics, /DTEND:20261210T140000Z/);
    assert.ok(ics.includes('SUMMARY:Avaliação\\; Ana'));
    assert.ok(ics.includes('X-WR-CALNAME:Lex · Clínica\\, Vitta'));
    assert.doesNotMatch(ics, /Cancelada/);
    assert.match(ics, /DTSTART;VALUE=DATE:20261215/);
    assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  } finally { await s.close(); }
});

test('ponte da IA: troca o token pela chave real e só libera /v1/messages', async () => {
  const s = await start({ anthropic: { key: 'sk-ant-real', base: 'https://api.anthropic.test' } }, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) return json({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'ok' }] });
  });
  try {
    const r = await fetch(`${s.url}/api/ai/v1/messages?beta=true`, {
      method: 'POST',
      headers: { 'x-api-key': TOKEN, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'oi' }] }),
    });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).content[0].text, 'ok');
    const call = s.calls[0];
    assert.equal(call.url, 'https://api.anthropic.test/v1/messages?beta=true');
    assert.equal(call.headers['x-api-key'], 'sk-ant-real');
    assert.equal(call.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    assert.equal((await fetch(`${s.url}/api/ai/v1/messages`, { method: 'POST', headers: { 'x-api-key': 'errado' } })).status, 401);
    assert.equal((await s.api('/api/ai/v1/models', { method: 'POST' })).status, 404);
  } finally { await s.close(); }
});

test('ponte de voz: repassa ao serviço Kokoro com o token dele', async () => {
  const s = await start({ voz: { url: 'http://voz.test', token: 'segredo-voz' } }, (c) => {
    if (c.url === 'http://voz.test/falar') {
      assert.equal(c.headers.authorization, 'Bearer segredo-voz');
      assert.equal(JSON.parse(c.body).voz, 'pm_alex');
      return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/wav', 'x-cache': 'miss' } });
    }
    if (c.url === 'http://voz.test/vozes') return json({ vozes: [{ id: 'pf_dora' }] });
  });
  try {
    assert.equal((await (await s.api('/api/status')).json()).features.voz, true);
    const r = await s.api('/api/voz/falar', { method: 'POST', body: JSON.stringify({ texto: 'Olá', voz: 'pm_alex' }) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'audio/wav');
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString(), 'RIFF');
    assert.equal((await (await s.api('/api/voz/vozes')).json()).vozes[0].id, 'pf_dora');
    assert.equal((await fetch(s.url + '/api/voz/falar', { method: 'POST' })).status, 401, 'precisa do token do Connector');
  } finally { await s.close(); }
  const sem = await start({ voz: { url: '', token: '' } });
  try { assert.equal((await sem.api('/api/voz/vozes')).status, 503); } finally { await sem.close(); }
});
