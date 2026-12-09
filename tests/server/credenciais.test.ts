import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, json, start } from './helpers.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';

const put = (s: Awaited<ReturnType<typeof start>>, valores: Record<string, unknown>) =>
  s.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores }) });

test('chaves enviadas pelo app ligam o serviço na hora, sem expor o segredo', async () => {
  const s = await start({}, (c) => {
    if (c.url.includes('/123456789?fields=')) return json({ display_phone_number: '+55 11 90000-0000', verified_name: 'Clínica' });
    return undefined;
  });
  try {
    assert.equal((await fetch(s.url + '/api/credenciais')).status, 401);
    const r0 = await (await s.api('/api/credenciais')).json();
    assert.equal(r0.features.whatsapp, false);
    // a palavra-senha do webhook é criada sozinha e mostrada para copiar
    assert.match(r0.chaves.WHATSAPP_VERIFY_TOKEN.valor, /^cvs-[0-9a-f]{24}$/);
    assert.equal(r0.webhookWhatsapp, 'https://cvs.example.com/webhooks/whatsapp');

    const r1 = await put(s, { WHATSAPP_TOKEN: '  EAAG-segredo-muito-longo-1234 ', WHATSAPP_PHONE_NUMBER_ID: '123456789' });
    assert.equal(r1.status, 200);
    const b1 = await r1.json();
    assert.equal(b1.features.whatsapp, true);
    assert.deepEqual(b1.chaves.WHATSAPP_TOKEN, { definida: true, origem: 'app', fim: '1234' });
    assert.ok(!JSON.stringify(b1).includes('segredo'), 'o segredo nunca volta para o app');
    // o teste do WhatsApp já usa o token novo
    const t = await (await s.api('/api/whatsapp/test')).json();
    assert.equal(t.numero, '+55 11 90000-0000');
    assert.equal(s.calls.at(-1)!.headers.authorization, 'Bearer EAAG-segredo-muito-longo-1234');
    // guardado criptografado no banco
    const row = s.db.prepare("SELECT valor FROM credenciais WHERE chave = 'WHATSAPP_TOKEN'").get() as { valor: string };
    assert.ok(!row.valor.includes('EAAG'));
    // apagar volta ao que o servidor tinha (nada)
    const b2 = await (await put(s, { WHATSAPP_TOKEN: '' })).json();
    assert.equal(b2.features.whatsapp, false);
    assert.equal(b2.chaves.WHATSAPP_TOKEN.definida, false);
  } finally { await s.close(); }
});

test('valida o que chega e recusa chaves desconhecidas', async () => {
  const s = await start();
  try {
    for (const valores of [{ PORT: '1' }, { CONNECTOR_TOKEN: 'x' }, { ANTHROPIC_API_KEY: 'abc' }, { WHATSAPP_PHONE_NUMBER_ID: 'abc' }, { VOZ_URL: 'localhost' }, { FOCUS_TOKEN: 'a\nb' }, { FOCUS_AMBIENTE: 'teste' }]) {
      const r = await put(s, valores);
      assert.equal(r.status, 400, JSON.stringify(valores));
      assert.match((await r.json()).mensagem, /Confira/);
    }
    assert.equal((await s.api('/api/credenciais', { method: 'PUT', body: '{}' })).status, 400);
  } finally { await s.close(); }
});

test('emissor: token e ambiente pelo app trocam também o endereço da Focus', async () => {
  const s = await start();
  try {
    const b = await (await put(s, { FOCUS_TOKEN: 'tok-focus-producao', FOCUS_AMBIENTE: 'producao' })).json();
    assert.equal(b.features.nfse, true);
    assert.equal(b.features.nfseAmbiente, 'producao');
    assert.equal(s.config.focus.base, 'https://api.focusnfe.com.br');
    await put(s, { FOCUS_AMBIENTE: '' });
    assert.equal(s.config.focus.base, 'https://homologacao.focusnfe.com.br');
  } finally { await s.close(); }
});

test('a chave do app tem prioridade sobre a variável do servidor e some se o token mudar', async () => {
  const s = await start({ anthropic: { key: 'sk-ant-do-render', base: 'https://api.anthropic.com' } });
  try {
    const r0 = await (await s.api('/api/credenciais')).json();
    assert.equal(r0.chaves.ANTHROPIC_API_KEY.origem, 'servidor');
    await put(s, { ANTHROPIC_API_KEY: 'sk-ant-do-app-0000' });
    assert.equal(s.config.anthropic.key, 'sk-ant-do-app-0000');
    await put(s, { ANTHROPIC_API_KEY: '' });
    assert.equal(s.config.anthropic.key, 'sk-ant-do-render');
    assert.ok(TOKEN.length > 24);
  } finally { await s.close(); }
});
