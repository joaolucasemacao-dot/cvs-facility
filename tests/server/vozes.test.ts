// Vozes na nuvem: a chave nunca sai do servidor, o som sai aos pedaços, interromper para o fornecedor, e nada é recomendado sem teste.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fragmentar } from '../../server/voz/fornecedores.ts';
import { recomendar, type Resumo } from '../../server/voz/laboratorio.ts';
import { Router } from '../../server/http.ts';
import { registerVozes } from '../../server/voz/rotas.ts';
import { json, start, until, wait, type Call } from './helpers.ts';

const CHAVES = { cartesia: { key: 'chave-secreta-cartesia', base: 'https://cartesia.teste', modelo: 'sonic-3.6' }, elevenlabs: { key: 'chave-secreta-eleven', base: 'https://eleven.teste', modelo: 'eleven_v4_turbo' } };
const VOZ_C = 'voz-cartesia-01', VOZ_E = 'vozElevenLabs02';
const som = (n: number) => Buffer.alloc(n, 1);
const sse = (l: unknown[]) => new Response(l.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
let cortou = 0, quebrada = false;
const lento = () => new Response(new ReadableStream({ async pull(c) { await wait(20); c.enqueue(new Uint8Array(4801)); }, cancel() { cortou++; } }));
const falso = (c: Call): Response | undefined => {
  if (c.url.startsWith('https://cartesia.teste/tts/sse')) return quebrada ? json({ error: 'x' }, 500) : sse([{ type: 'chunk', data: som(4801).toString('base64') }, { type: 'chunk', data: som(4799).toString('base64') }, { type: 'done', history: `fio-de-${JSON.parse(c.body).transcript.slice(0, 6)}` }]);
  if (c.url.includes('/stream?')) return JSON.parse(c.body).text.startsWith('Longa') ? lento() : new Response(new Uint8Array(som(9600)));
  if (c.url.endsWith('/voices/clone')) return json({ id: 'clonada-na-cartesia' });
  if (c.url.includes('/voices?')) return c.url.includes('cartesia') ? json({ data: [{ id: VOZ_C, name: 'Rafael', language: 'pt', gender: 'masculine', locales: [{ locale: 'pt-BR', is_native: true }] }, { id: 'inglesa-0001', name: 'Tom', language: 'en', locales: [{ locale: 'en-US' }] }], has_more: false })
    : json({ voices: [{ voice_id: VOZ_E, name: 'Bia', labels: { gender: 'female' }, verified_languages: [{ language: 'pt', locale: 'pt-BR' }] }], has_more: false });
  if (c.method === 'DELETE') return new Response(null, { status: 204 });
};
const s = await start(CHAVES, falso);
after(() => s.close());
const put = (p: string, b: unknown) => s.api(p, { method: 'PUT', body: JSON.stringify(b) });
const post = (p: string, b: unknown) => s.api(p, { method: 'POST', body: JSON.stringify(b) });

test('a primeira frase sai sozinha e nenhuma palavra é cortada', () => {
  const t = 'Olha, sinceramente, pelo que você me contou da sua empresa, com três pessoas atendendo ao mesmo tempo e o telefone tocando o dia todo, eu acho que o plano do meio resolve. Ele custa menos. E dá para mudar depois.';
  const p = fragmentar(t);
  assert.equal(p.join(' '), t);
  assert.ok(p[0].length <= 90 && p[0].endsWith(','));
  assert.deepEqual(fragmentar('Oi! Tudo bem? Vamos lá.'), ['Oi!', 'Tudo bem? Vamos lá.']);
  assert.deepEqual(fragmentar('   '), []);
  const semVirgula = 'palavra '.repeat(80).trim();
  assert.equal(fragmentar(semVirgula).join(' '), semVirgula);
});

test('sem voz escolhida ninguém fala pela nuvem, e as chaves não aparecem em lugar nenhum', async () => {
  const r = await post('/api/vozes/falar', { agente: 'joe', texto: 'Oi!' });
  assert.equal(r.status, 409);
  const t = await (await s.api('/api/vozes')).text() + await (await s.api('/api/credenciais')).text();
  assert.ok(!t.includes('chave-secreta'));
  assert.equal((JSON.parse(await (await s.api('/api/vozes')).text()) as { agentes: { joe: { fornecedor: string } } }).agentes.joe.fornecedor, '');
});

test('o catálogo mostra as vozes brasileiras, sem as de outros idiomas', async () => {
  const c = await (await s.api('/api/vozes/catalogo/cartesia')).json() as { id: string; brasileira: boolean }[];
  assert.deepEqual(c.map((v) => [v.id, v.brasileira]), [[VOZ_C, true]]);
  const e = await (await s.api('/api/vozes/catalogo/elevenlabs?genero=feminina')).json() as { genero: string }[];
  assert.equal(e[0].genero, 'feminina');
  assert.equal((await s.api('/api/vozes/catalogo/outro')).status, 400);
});

test('o Joe fala com a voz e o jeito dele, em português, e a entonação continua de uma frase para a outra', async () => {
  assert.equal((await put('/api/vozes/agentes/joe', { fornecedor: 'cartesia' })).status, 400, 'primeiro escolhe a voz');
  assert.equal((await put('/api/vozes/agentes/joe', { fornecedor: 'cartesia', vozes: { cartesia: { id: VOZ_C, nome: 'Rafael' }, elevenlabs: { id: VOZ_E, nome: 'Bia' } } })).status, 200);
  s.calls.length = 0;
  const r = await post('/api/vozes/falar', { agente: 'joe', texto: 'Oi! O plano custa R$ 1.250,00 no WhatsApp.' });
  assert.equal(r.headers.get('content-type'), 'audio/pcm;rate=24000');
  assert.ok(Number(r.headers.get('x-voz-primeiro-ms')) >= 0);
  assert.equal((await r.arrayBuffer()).byteLength, 2 * 9600, 'nenhuma amostra se perde, mesmo com pedaço ímpar');
  const [a, b] = s.calls.map((c) => JSON.parse(c.body) as { transcript: string; locale: string; history?: string; voice: string; generation_config: { emotion: string } });
  assert.equal(s.calls[0].headers.authorization, 'Bearer chave-secreta-cartesia');
  assert.equal(a.transcript, 'Oi!');
  assert.equal(b.transcript, 'O plano custa mil duzentos e cinquenta reais no WhatsApp.');
  assert.equal(b.history, 'fio-de-Oi!');
  assert.deepEqual([a.locale, a.voice, a.generation_config.emotion], ['pt-BR', VOZ_C, 'confident']);
});

test('se um fornecedor cai antes do primeiro som, o outro fala no lugar', async () => {
  quebrada = true;
  const r = await post('/api/vozes/falar', { agente: 'joe', texto: 'Tudo certo?' });
  quebrada = false;
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-voz-fornecedor'), 'elevenlabs');
  await r.arrayBuffer();
});

test('interromper a fala faz o fornecedor parar de gerar', async () => {
  await put('/api/vozes/agentes/mac', { fornecedor: 'elevenlabs', vozes: { elevenlabs: { id: VOZ_E, nome: 'Bia' } } });
  const corte = new AbortController(), antes = cortou;
  const r = await s.api('/api/vozes/falar', { method: 'POST', body: JSON.stringify({ agente: 'mac', texto: 'Longa história essa.' }), signal: corte.signal });
  await r.body!.getReader().read();
  corte.abort();
  await until(() => cortou > antes);
});

test('laboratório: mede, recebe a nota e só recomenda quando há o que comparar', async () => {
  const ver = async () => (await (await s.api('/api/vozes')).json() as { laboratorio: { recomendado: { fornecedor: string | null }; testes: unknown[] } }).laboratorio;
  assert.equal((await ver()).recomendado.fornecedor, null);
  for (const [fornecedor, voz, nota] of [['cartesia', VOZ_C, 4], ['elevenlabs', VOZ_E, 5]] as const) for (let i = 0; i < 3; i++) {
    const r = await post('/api/vozes/testes', { fornecedor, voz, frase: 'Posso te fazer um preço melhor.' });
    await r.arrayBuffer();
    const id = r.headers.get('x-voz-teste')!;
    assert.equal((await put(`/api/vozes/testes/${id}`, { ouvidoMs: 420, notas: { naturalidade: nota, pronuncia: nota, expressividade: nota, qualidade: nota } })).status, 200);
    assert.equal((await put(`/api/vozes/testes/${id}`, { notas: { naturalidade: 9 } })).status, 400);
  }
  assert.equal((await ver()).recomendado.fornecedor, 'elevenlabs');
  const falhou = await post('/api/vozes/testes', { fornecedor: 'cartesia', voz: 'x', frase: 'Oi' });
  assert.equal(falhou.status, 400);
  assert.equal((await ver()).testes.length, 6);
});

test('empate na nota fica com o mais barato', () => {
  const r = (fornecedor: 'cartesia' | 'elevenlabs', pontos: number, custoMinuto: number, comNota = 3): Resumo => ({ fornecedor, testes: 3, comNota, notas: {}, ouvidoMs: 400, servidorMs: 200, vezesTempoReal: 5, custoMinuto, pontos });
  assert.equal(recomendar([r('cartesia', 4.4, 0.03), r('elevenlabs', 4.5, 0.06)]).fornecedor, 'cartesia');
  assert.equal(recomendar([r('cartesia', 3.6, 0.03), r('elevenlabs', 4.5, 0.06)]).fornecedor, 'elevenlabs');
  assert.equal(recomendar([r('cartesia', 4.4, 0.03), r('elevenlabs', 4.5, 0.06, 2)]).fornecedor, null);
});

test('clonar exige autorização; a gravação fica cifrada, e retirar a autorização cala a voz e apaga tudo', async () => {
  const audio = Buffer.alloc(30_000, 7).toString('base64'), d = { nome: 'Minha voz', pessoa: 'Fulana de Teste', fornecedor: 'cartesia', propria: true, tipo: 'audio/wav', audio };
  assert.equal((await post('/api/vozes/clones', d)).status, 403);
  assert.equal((await post('/api/vozes/clones', { ...d, autorizo: true, audio: 'AAAA' })).status, 400);
  const r = await (await post('/api/vozes/clones', { ...d, autorizo: true })).json() as { clones: { id: string; voz: string }[] };
  assert.equal(r.clones[0].voz, 'clonada-na-cartesia');
  const enviado = JSON.parse(s.calls.find((c) => c.url.endsWith('/voices/clone'))!.body) as Record<string, string>;
  assert.deepEqual([enviado.access, enviado.language], ['private', 'pt']);
  const guardado = s.db.prepare('SELECT audio, autorizacao FROM voz_clones').get() as { audio: string; autorizacao: string };
  assert.ok(!guardado.audio.includes(audio.slice(0, 200)) && guardado.autorizacao.includes('Autorizo'));
  await put('/api/vozes/agentes/harvey', { fornecedor: 'cartesia', vozes: { cartesia: { id: 'clonada-na-cartesia', nome: 'Minha voz' } } });
  const depois = await (await s.api(`/api/vozes/clones/${r.clones[0].id}`, { method: 'DELETE' })).json() as { agentes: { harvey: { fornecedor: string } }; aviso: string | null };
  assert.equal(depois.agentes.harvey.fornecedor, '');
  assert.equal(depois.aviso, null);
  assert.ok(s.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/voices/clonada-na-cartesia')));
  assert.equal((s.db.prepare('SELECT audio FROM voz_clones').get() as { audio: string | null }).audio, null);
  assert.equal((await post('/api/vozes/testes', { fornecedor: 'cartesia', voz: 'clonada-na-cartesia', frase: 'Oi, tudo bem?' })).status, 403);
});

test('o motor só fala com o passe assinado e continua o tom da conversa', async () => {
  assert.equal((await fetch(`${s.url}/api/vozes/motor`, { method: 'POST', body: '{}' })).status, 401);
  const p = registerVozes(new Router(), { config: s.config, db: s.db, fetch, log: () => undefined }).paraMotor(s.url, Date.now() + 60_000)!, falar = (text: string) => fetch(p.url, { method: 'POST', headers: { Authorization: `Bearer ${p.chave}` }, body: JSON.stringify({ text, sessao: 'conversa-1', voz: { agente: 'joe' }, emocao: 'acolhedora' }) });
  s.calls.length = 0;
  assert.equal((await falar('Entendo.')).status, 200);
  assert.equal((await falar('Vamos resolver.')).status, 200);
  const [a, b] = s.calls.map((c) => JSON.parse(c.body) as { history?: string; generation_config: { emotion: string } });
  assert.deepEqual([a.history, b.history, b.generation_config.emotion], [undefined, 'fio-de-Entend', 'sympathetic']);
});
