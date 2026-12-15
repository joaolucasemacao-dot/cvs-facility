import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, start } from './helpers.ts';

process.env.NODE_ENV = 'test';
const BASE = 'https://gemini.test';

test('gerador de imagens: sem chave avisa; com chave pede sem texto, devolve a imagem e anota o consumo', async () => {
  const sem = await start({});
  try {
    const r = await sem.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'uma foto de clínica odontológica clara' }) });
    assert.equal(r.status, 503);
    assert.match((await r.json()).mensagem, /Gerador de imagens/);
    assert.equal((await (await sem.api('/api/status')).json()).features.imagem, false);
  } finally { await sem.close(); }

  const s = await start({ gemini: { key: 'AIzaChaveDeTesteComMaisDe20', base: BASE, modelo: 'gemini-3.1-flash-image-preview', modeloAudio: 'gemini-2.5-flash' } }, (c) => {
    if (c.url === `${BASE}/v1beta/models/gemini-3.1-flash-image-preview:generateContent`) {
      return json({ candidates: [{ content: { parts: [{ text: 'aqui está' }, { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 1290 } });
    }
    return undefined;
  });
  try {
    assert.equal((await (await s.api('/api/status')).json()).features.imagem, true);
    const r = await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'consultório odontológico claro, luz natural', aspecto: '9:16', referencias: [{ mime: 'image/jpeg', data: '/9j/AA==' }] }) });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.deepEqual([d.mime, d.data, d.aspecto], ['image/png', 'iVBORw0KGgo=', '9:16']);
    const call = s.calls.find((c) => c.url.startsWith(BASE))!;
    assert.equal(call.headers['x-goog-api-key'], 'AIzaChaveDeTesteComMaisDe20');
    const body = JSON.parse(call.body);
    assert.deepEqual(body.generationConfig, { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '9:16' } });
    assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/jpeg');
    const c = await (await s.api('/api/consumo')).json();
    assert.equal(c.linhas.find((l: { origem: string }) => l.origem === 'jesse-imagem').chamadas, 1);
    // validação
    assert.equal((await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'curto' }) })).status, 400);
    assert.equal((await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'uma foto bonita de produto', referencias: [{ mime: 'text/html', data: 'x' }] }) })).status, 400);
    assert.equal((await fetch(s.url + '/api/imagem/gerar', { method: 'POST' })).status, 401);
  } finally { await s.close(); }
});

test('a ponte /api/ai anota o consumo por agente', async () => {
  const s = await start({ anthropic: { key: 'sk-ant-servidor', base: 'https://api.anthropic.test' } }, (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') return json({ model: 'claude-opus-5-5', content: [], usage: { input_tokens: 10, output_tokens: 5 } });
    return undefined;
  });
  try {
    await s.api('/api/ai/v1/messages', { method: 'POST', headers: { 'x-cvs-agente': 'mac' }, body: '{}' });
    const call = s.calls.find((c) => c.url.includes('anthropic'))!;
    assert.equal(call.headers['x-cvs-agente'], undefined, 'não vai para a Anthropic');
    const c = await (await s.api('/api/consumo')).json();
    assert.equal(c.linhas[0].origem, 'app:mac');
  } finally { await s.close(); }
});
