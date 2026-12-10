import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';

process.env.NODE_ENV = 'test';

test('a ponte /api/ai repassa a resposta e anota o consumo de tokens', async () => {
  const s = await start({ anthropic: { key: 'sk-ant-servidor', base: 'https://api.anthropic.test' } }, (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') return json({ id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'oi' }], usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 800, cache_creation_input_tokens: 0 } });
    return undefined;
  });
  try {
    for (let i = 0; i < 2; i++) {
      const r = await s.api('/api/ai/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'claude-opus-5-5', messages: [] }) });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).content[0].text, 'oi');
    }
    assert.equal(s.calls[0].headers['x-api-key'], 'sk-ant-servidor');
    const c = await (await s.api('/api/consumo')).json();
    assert.equal(c.linhas.length, 1);
    assert.deepEqual([c.linhas[0].origem, c.linhas[0].modelo, c.linhas[0].entrada, c.linhas[0].saida, c.linhas[0].cache_lido, c.linhas[0].chamadas], ['app', 'claude-opus-5-5', 2400, 600, 1600, 2]);
    assert.equal((await fetch(s.url + '/api/consumo')).status, 401);
  } finally { await s.close(); }
});
