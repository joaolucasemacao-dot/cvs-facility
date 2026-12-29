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

test('Muse (Meta): gera com /images/generations, usa as fotos de referência em /images/edits, cobra US$ 0,01 por imagem e cai para o Google se o Muse estiver fora', async () => {
  const MUSE = 'https://muse.test/v1';
  let fora = false;
  const s = await start({
    muse: { key: 'LLM|chave-de-teste-1234567890', base: MUSE, modelo: 'muse-image-1.0' },
    gemini: { key: 'AIzaChaveDeTesteComMaisDe20', base: BASE, modelo: 'gemini-3.1-flash-image-preview', modeloAudio: 'gemini-2.5-flash' },
  }, (c) => {
    if (c.url.startsWith(MUSE)) return fora ? json({ error: { message: 'indisponível' } }, 503) : json({ created: 1, data: [{ b64_json: 'iVBORmuse=' }], output_format: 'png' });
    if (c.url.startsWith(BASE)) return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORgoogle=' } }] } }] });
    return undefined;
  });
  try {
    const st = (await (await s.api('/api/status')).json()).features;
    assert.equal(st.imagem, true); assert.equal(st.muse, true);
    // só texto → generations
    let r = await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'pizza artesanal na mesa de madeira, luz natural', aspecto: '4:5' }) });
    assert.equal(r.status, 200);
    let d = await r.json();
    assert.deepEqual([d.mime, d.data, d.gerador], ['image/png', 'iVBORmuse=', 'muse']);
    let call = s.calls.filter((c) => c.url.startsWith(MUSE)).at(-1)!;
    assert.equal(call.url, `${MUSE}/images/generations`);
    assert.equal(call.headers.authorization, 'Bearer LLM|chave-de-teste-1234567890');
    let body = JSON.parse(call.body);
    assert.deepEqual([body.model, body.size, body.n, body.output_format, body.response_format, body.images], ['muse-image-1.0', '1229x1536', 1, 'jpeg', 'b64_json', undefined]);
    // com a foto do produto → edits (JSON com data URL)
    r = await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'a pizza da foto numa mesa de festa', aspecto: '9:16', referencias: [{ mime: 'image/jpeg', data: '/9j/AA==' }] }) });
    assert.equal(r.status, 200);
    call = s.calls.filter((c) => c.url.startsWith(MUSE)).at(-1)!;
    assert.equal(call.url, `${MUSE}/images/edits`);
    body = JSON.parse(call.body);
    assert.deepEqual(body.images, [{ image_url: 'data:image/jpeg;base64,/9j/AA==' }]);
    assert.equal(body.size, '864x1536');
    assert.equal(s.calls.filter((c) => c.url.startsWith(BASE)).length, 0, 'com o Muse ligado o Google não é usado');
    // consumo: 2 imagens do Muse = US$ 0,02
    const c = await (await s.api('/api/consumo')).json();
    const linha = c.linhas.find((l: { origem: string; modelo: string }) => l.origem === 'jesse-imagem' && l.modelo === 'muse-image-1.0');
    assert.equal(linha.chamadas, 2);
    // Muse fora do ar → Google nesta imagem
    fora = true;
    r = await s.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'pizza artesanal na mesa de madeira, luz natural' }) });
    assert.equal(r.status, 200);
    d = await r.json();
    assert.deepEqual([d.data, d.gerador], ['iVBORgoogle=', 'google']);
  } finally { await s.close(); }

  // chave recusada: mensagem clara, sem cair para o Google
  const s2 = await start({ muse: { key: 'LLM|chave-errada-1234567890', base: MUSE, modelo: 'muse-image-1.0' } }, (c) => (c.url.startsWith(MUSE) ? json({ error: { message: 'invalid key' } }, 401) : undefined));
  try {
    const r = await s2.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'pizza artesanal na mesa de madeira' }) });
    assert.equal(r.status, 400);
    assert.match((await r.json()).mensagem, /chave do Muse/);
  } finally { await s2.close(); }

  // conta sem cobrança ativa (resposta real da Meta: 402): diz o que fazer
  let cartao = false;
  const s3 = await start({ muse: { key: 'LLM_1234567890_chaveSemCobranca', base: MUSE, modelo: 'muse-image-1.0' } }, (c) => (c.url.startsWith(MUSE) ? cartao ? json({ data: [{ b64_json: 'iVBORok=' }], output_format: 'jpeg' }) : json({ error: { message: 'Billing verification failed. go here: https://dev.meta.ai/billing/?team_id=123' } }, 402) : undefined));
  try {
    const r = await s3.api('/api/imagem/gerar', { method: 'POST', body: JSON.stringify({ prompt: 'pizza artesanal na mesa de madeira' }) });
    assert.equal(r.status, 402);
    assert.match((await r.json()).mensagem, /cobrança do Muse.*Billing/);
    // enquanto isso a Jesse nem tenta (a arte sai sem imagem nova) e o painel mostra o caminho para o cartão
    assert.equal((await (await s3.api('/api/status')).json()).features.imagem, false);
    const m = await (await s3.api('/api/muse')).json(); assert.deepEqual([m.chave, m.semCobranca, m.link], [true, true, 'https://dev.meta.ai/billing/?team_id=123']);
    const t = await (await s3.api('/api/muse/testar', { method: 'POST' })).json(); assert.equal(t.ok, false); assert.ok(!JSON.stringify(t).includes('chaveSemCobranca'));
    cartao = true;
    const t2 = await (await s3.api('/api/muse/testar', { method: 'POST' })).json(); assert.deepEqual([t2.ok, t2.semCobranca, t2.imagem.data], [true, false, 'iVBORok=']);
    assert.equal((await (await s3.api('/api/status')).json()).features.imagem, true);
  } finally { await s3.close(); }
});
