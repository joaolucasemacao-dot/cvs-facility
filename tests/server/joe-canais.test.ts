import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { digitando, json, start, until } from './helpers.ts';
import { parseWebhook } from '../../server/whatsapp.ts';
import { parseInstagram, partesDm } from '../../server/igdm.ts';
import { catalogoTexto } from '../../server/joe.ts';
import { readState } from '../../server/state.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.JOE_DEBOUNCE_MS = '0';
process.env.JOE_RETRY_MS = '5';

const SECRET = 'app-secret-meta';
const GRAPH = 'https://graph.test/v23.0';
const IG = 'https://graph.instagram.com/v23.0';
const cfg = {
  whatsapp: { token: 'wa-token', phoneId: '1111', verifyToken: 'verifica-123', appSecret: SECRET },
  instagram: { token: 'IGAAtoken', userId: '1789', appSecret: '', verifyToken: '' },
  graphBase: GRAPH,
  anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' },
};
const sign = (body: string) => 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');
const message = (content: unknown[], stop: string) => json({
  id: 'msg_' + Math.random().toString(36).slice(2), type: 'message', role: 'assistant', model: 'claude-haiku-5-5',
  content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
});
// JPEG mínimo de verdade (o servidor confere o tipo pelo cadastro)
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7), Buffer.from([0xff, 0xd9])]);

const produtos = [
  { id: 'pr_kit', nome: 'Kit Clareamento Caseiro', preco: 389.9, descricao: 'Moldeiras sob medida + gel', apelidos: 'clareamento em casa', ativo: true, createdAt: '',
    fotos: [{ key: 'foto_kit_1', legenda: 'caixa do kit, vista de frente' }, { key: 'foto_kit_2', legenda: 'moldeiras em uso' }] },
  { id: 'pr_escova', nome: 'Escova Elétrica', descricao: '', apelidos: '', ativo: true, createdAt: '', fotos: [] },
  { id: 'pr_velho', nome: 'Produto antigo', descricao: '', apelidos: '', ativo: false, createdAt: '', fotos: [] },
];
const baseDoc = {
  company: { tradeName: 'Clínica Vitta', openHour: '08:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5] },
  settings: { model: 'claude-haiku-5-5' }, training: { joe: [] }, events: [], conversations: [], activity: [], produtos,
};

async function subir(s: Awaited<ReturnType<typeof start>>) {
  await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: baseDoc }) });
  for (const k of ['foto_kit_1', 'foto_kit_2']) {
    const r = await fetch(`${s.url}/api/blobs/${k}`, { method: 'PUT', body: JPEG, headers: { Authorization: `Bearer ${s.config.token}`, 'Content-Type': 'image/jpeg' } });
    assert.equal(r.status, 200);
  }
}

const waHook = (id: string, msg: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', contacts: [{ wa_id: '5511987654321', profile: { name: 'Ana Souza' } }],
    messages: [{ from: '5511987654321', id, timestamp: String(Math.floor(Date.now() / 1000)), ...msg }],
  } }] }],
});

test('catálogo para o Joe: só ativos, preço só o cadastrado, avisa quando não há foto', () => {
  const t = catalogoTexto(produtos as never);
  assert.match(t, /id pr_kit · Kit Clareamento Caseiro · R\$\s?389,90/);
  assert.match(t, /foto 1: caixa do kit, vista de frente; foto 2: moldeiras em uso/);
  assert.match(t, /Escova Elétrica · preço sob consulta \(não informe valor\).*SEM FOTO/);
  assert.doesNotMatch(t, /Produto antigo/);
  assert.match(catalogoTexto([]), /Nenhum produto cadastrado/);
});

test('WhatsApp: cliente pede foto → Joe escolhe a foto certa, sobe para a Meta, envia a imagem e depois o texto', async () => {
  let step = 0;
  const enviados: Record<string, unknown>[] = [];
  let uploads = 0;
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      step++;
      if (step === 1) {
        assert.match(body.system[1].text, /foto 2: moldeiras em uso/);
        assert.ok(body.tools.some((t: { name: string }) => t.name === 'enviar_foto_produto'));
        return message([{ type: 'tool_use', id: 'tu1', name: 'enviar_foto_produto', input: { produto_id: 'pr_kit', fotos: [2], legenda: 'Kit Clareamento Caseiro' } }], 'tool_use');
      }
      if (step === 2) {
        const res = JSON.parse(body.messages.at(-1).content[0].content);
        assert.equal(res.enviado, true);
        assert.deepEqual(res.fotos, ['foto 2 (moldeiras em uso)']);
        return message([{ type: 'text', text: 'Esse é o nosso kit! Quer que eu veja um horário para a moldagem?' }], 'end_turn');
      }
      if (step === 3) {
        // a foto enviada aparece no histórico como anotação (o Joe sabe o que já mandou)
        assert.ok(JSON.stringify(body.messages).includes('[você enviou uma foto do produto pr_kit]'));
        return message([{ type: 'tool_use', id: 'tu2', name: 'enviar_foto_produto', input: { produto_id: 'pr_kit', fotos: [2, 9], legenda: '' } }], 'tool_use');
      }
      return message([{ type: 'text', text: 'Aqui de novo 😊' }], 'end_turn');
    }
    if (c.url === `${GRAPH}/1111/media`) {
      uploads++;
      const f = JSON.parse(c.body);
      assert.equal(f.messaging_product, 'whatsapp');
      assert.equal(f.type, 'image/jpeg');
      assert.match(f.file, /^\[arquivo image\/jpeg \d+ bytes\]$/);
      assert.equal(c.headers.authorization, 'Bearer wa-token');
      return json({ id: 'MEDIA-77' });
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) {
      enviados.push(JSON.parse(c.body));
      return json({ messages: [{ id: 'wamid.OUT' + enviados.length }] });
    }
  });
  try {
    await subir(s);
    const raw = JSON.stringify(waHook('wamid.F1', { type: 'text', text: { body: 'Tem foto do kit de clareamento usando?' } }));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });
    await until(() => enviados.length === 2);
    assert.deepEqual(enviados[0], { messaging_product: 'whatsapp', recipient_type: 'individual', to: '5511987654321', type: 'image', image: { id: 'MEDIA-77', caption: 'Kit Clareamento Caseiro' } });
    assert.equal((enviados[1] as { text: { body: string } }).text.body, 'Esse é o nosso kit! Quer que eu veja um horário para a moldagem?');
    const conv = (readState(s.db).data as { conversations: { messages: { from: string; imagem?: string; produtoId?: string }[] }[] }).conversations[0];
    assert.deepEqual(conv.messages.map((m) => [m.from, m.imagem ?? '', m.produtoId ?? '']), [['cliente', '', ''], ['agente', 'foto_kit_2', 'pr_kit'], ['agente', '', '']]);

    // segunda vez: a mesma foto não sobe de novo (o id da Meta vale 30 dias); número de foto inexistente é ignorado
    const raw2 = JSON.stringify(waHook('wamid.F2', { type: 'text', text: { body: 'Manda de novo?' } }));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw2, headers: { 'x-hub-signature-256': sign(raw2) } });
    await until(() => enviados.length === 4);
    assert.equal(uploads, 1);
    assert.deepEqual((enviados[2] as { image: unknown }).image, { id: 'MEDIA-77' });
  } finally { await s.close(); }
});

test('WhatsApp: produto sem foto ou inexistente → Joe não promete foto (nada é enviado sem existir)', async () => {
  let step = 0;
  const enviados: Record<string, unknown>[] = [];
  const s = await start(cfg, (c) => {
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      step++;
      if (step === 1) return message([{ type: 'tool_use', id: 'a', name: 'enviar_foto_produto', input: { produto_id: 'pr_escova', fotos: [], legenda: '' } }, { type: 'tool_use', id: 'b', name: 'enviar_foto_produto', input: { produto_id: 'pr_inventado', fotos: [], legenda: '' } }], 'tool_use');
      const [r1, r2] = body.messages.at(-1).content;
      assert.equal(JSON.parse(r1.content).enviado, false);
      assert.match(JSON.parse(r1.content).motivo, /não tem foto cadastrada/);
      assert.equal(r2.is_error, true);
      assert.match(r2.content, /não encontrado no catálogo/);
      return message([{ type: 'text', text: 'Vou pedir para a equipe te mandar a foto!' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { enviados.push(JSON.parse(c.body)); return json({ messages: [{ id: 'x' }] }); }
  });
  try {
    await subir(s);
    const raw = JSON.stringify(waHook('wamid.N1', { type: 'text', text: { body: 'foto da escova?' } }));
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });
    await until(() => enviados.length === 1);
    assert.equal(enviados[0].type, 'text');
  } finally { await s.close(); }
});

test('WhatsApp: cliente manda uma foto → servidor baixa pela API de mídia e o Joe OLHA a imagem', async () => {
  const sent: string[] = [];
  let viu = false;
  const s = await start(cfg, (c) => {
    if (c.url === `${GRAPH}/MID-9`) { assert.equal(c.headers.authorization, 'Bearer wa-token'); return json({ url: 'https://lookaside.test/abc', mime_type: 'image/jpeg' }); }
    if (c.url === 'https://lookaside.test/abc') { assert.equal(c.headers.authorization, 'Bearer wa-token'); return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }); }
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      const last = body.messages.at(-1);
      assert.equal(last.content[0].type, 'image');
      assert.equal(last.content[0].source.media_type, 'image/jpeg');
      assert.equal(Buffer.from(last.content[0].source.data, 'base64').length, JPEG.length);
      assert.equal(last.content[1].text, 'tem esse?');
      viu = true;
      return message([{ type: 'text', text: 'Tenho sim! É o Kit Clareamento Caseiro.' }], 'end_turn');
    }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/1111/messages`) { sent.push(JSON.parse(c.body).text.body); return json({ messages: [{ id: 'x' }] }); }
  });
  try {
    await subir(s);
    const hook = waHook('wamid.IMG', { type: 'image', image: { id: 'MID-9', mime_type: 'image/jpeg', caption: 'tem esse?' } });
    const [m] = parseWebhook(hook);
    assert.equal(m.midia, 'MID-9');
    const raw = JSON.stringify(hook);
    await fetch(`${s.url}/webhooks/whatsapp`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });
    await until(() => sent.length === 1);
    assert.ok(viu);
    const conv = (readState(s.db).data as { conversations: { messages: { imagem?: string }[] }[] }).conversations[0];
    assert.equal(conv.messages[0].imagem, 'wa_in_MID-9');
  } finally { await s.close(); }
});

// ------------------------------- Instagram -------------------------------
const igHookDm = (mid: string, msg: Record<string, unknown>, sender = 'IGSID-1') => ({
  object: 'instagram',
  entry: [{ id: '1789', time: Date.now(), messaging: [{ sender: { id: sender }, recipient: { id: '1789' }, timestamp: Date.now(), message: { mid, ...msg } }] }],
});

test('lê o webhook do Instagram: Direct, eco ignorado, comentários nos dois formatos de login', () => {
  const a = parseInstagram(igHookDm('m1', { text: 'Oi' }));
  assert.deepEqual(a.dms.map((d) => [d.mid, d.igsid, d.text]), [['m1', 'IGSID-1', 'Oi']]);
  assert.equal(parseInstagram(igHookDm('m2', { text: 'eco', is_echo: true })).dms.length, 0);
  assert.equal(parseInstagram(igHookDm('m3', { text: 'minha', }, '1789')).dms.length, 0, 'mensagem da própria conta');
  const foto = parseInstagram(igHookDm('m4', { attachments: [{ type: 'image', payload: { url: 'https://cdn.test/x.jpg' } }] }));
  assert.deepEqual([foto.dms[0].text, foto.dms[0].fotos], ['(o cliente mandou uma foto)', ['https://cdn.test/x.jpg']]);
  // login do Instagram: field/value direto na entrada
  const c1 = parseInstagram({ object: 'instagram', entry: [{ id: '1789', time: 1, field: 'comments', value: { id: 'C1', from: { id: 'U1', username: 'ana' }, text: 'Quanto custa?', media: { id: 'MED1' } } }] });
  assert.deepEqual(c1.comentarios[0], { commentId: 'C1', fromId: 'U1', username: 'ana', text: 'Quanto custa?', mediaId: 'MED1', parentId: '', contaId: '1789' });
  // login do Facebook: changes[] com comment_id
  const c2 = parseInstagram({ object: 'instagram', entry: [{ id: '1789', time: 1, changes: [{ field: 'comments', value: { comment_id: 'C2', from: { id: 'U2', username: 'bia' }, text: 'Lindo!', media: { id: 'MED1' } } }, { field: 'live_comments', value: { comment_id: 'L1', text: 'live' } }] }] });
  assert.deepEqual(c2.comentarios.map((c) => c.commentId), ['C2']);
  assert.equal(parseInstagram({ object: 'page', entry: [] }).dms.length, 0);
});

test('Direct: partes de até 1000 bytes sem cortar palavras', () => {
  const longo = ('ação '.repeat(400)).trim();
  const p = partesDm(longo);
  assert.ok(p.length >= 2);
  assert.ok(p.every((x) => Buffer.byteLength(x) <= 1000));
  assert.equal(p.join(' '), longo);
  assert.deepEqual(partesDm('Oi!'), ['Oi!']);
});

test('Instagram: verificação do webhook e assinatura (usa o segredo do app da Meta)', async () => {
  const s = await start(cfg);
  try {
    assert.equal(await (await fetch(`${s.url}/webhooks/instagram?hub.mode=subscribe&hub.verify_token=verifica-123&hub.challenge=55`)).text(), '55');
    assert.equal((await fetch(`${s.url}/webhooks/instagram?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`)).status, 403);
    assert.equal((await fetch(`${s.url}/webhooks/instagram`, { method: 'POST', body: '{}', headers: { 'x-hub-signature-256': 'sha256=00' } })).status, 401);
    const st = await (await s.api('/api/status')).json() as { features: { instagramDm: boolean } };
    assert.equal(st.features.instagramDm, true);
  } finally { await s.close(); }
});

test('Instagram Direct: Joe responde pelo graph.instagram.com, manda a foto por link público e a Meta consegue baixar', async () => {
  let step = 0;
  const enviados: Record<string, unknown>[] = [];
  const s = await start(cfg, (c) => {
    if (c.url === `${IG}/IGSID-1?fields=name,username`) return json({ name: 'Carla Dias', username: 'carladias' });
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      step++;
      if (step === 1) {
        assert.match(body.system[1].text, /Direct do Instagram real/);
        assert.match(body.system[1].text, /Instagram @carladias/);
        return message([{ type: 'tool_use', id: 't', name: 'enviar_foto_produto', input: { produto_id: 'pr_kit', fotos: [1], legenda: '' } }], 'tool_use');
      }
      return message([{ type: 'text', text: 'Olha o kit, Carla! Quer agendar a moldagem?' }], 'end_turn');
    }
    if (c.url === `${IG}/me/messages`) {
      assert.equal(c.headers.authorization, 'Bearer IGAAtoken');
      enviados.push(JSON.parse(c.body));
      return json({ recipient_id: 'IGSID-1', message_id: 'mid.' + enviados.length });
    }
  });
  try {
    await subir(s);
    const raw = JSON.stringify(igHookDm('mid.A', { text: 'Oi, tem foto do kit?' }));
    assert.equal((await fetch(`${s.url}/webhooks/instagram`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } })).status, 200);
    // a Meta reenviou: não duplica
    await fetch(`${s.url}/webhooks/instagram`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });
    await until(() => enviados.length === 2);
    const foto = enviados[0] as { recipient: { id: string }; message: { attachments: { type: string; payload: { url: string } }[] } };
    assert.equal(foto.recipient.id, 'IGSID-1');
    assert.equal(foto.message.attachments[0].type, 'image');
    const url = foto.message.attachments[0].payload.url;
    assert.match(url, /^https:\/\/cvs\.example\.com\/media\/dm[0-9a-f]{36}\.jpg$/);
    // o link público funciona sem senha (é assim que a Meta baixa)
    const pub = await fetch(`${s.url}${new URL(url).pathname}`);
    assert.equal(pub.status, 200);
    assert.equal(Buffer.from(await pub.arrayBuffer()).length, JPEG.length);
    assert.deepEqual(enviados[1], { recipient: { id: 'IGSID-1' }, message: { text: 'Olha o kit, Carla! Quer agendar a moldagem?' } });
    const d = readState(s.db).data as { conversations: { channel: string; contactName: string; igUser: string; messages: unknown[] }[]; activity: { text: string }[] };
    assert.equal(d.conversations.length, 1);
    assert.deepEqual([d.conversations[0].channel, d.conversations[0].contactName, d.conversations[0].igUser, d.conversations[0].messages.length], ['instagram', 'Carla Dias', 'carladias', 3]);
    assert.ok(d.activity.some((a) => a.text === 'Novo contato no Direct do Instagram: Carla Dias.'));
  } finally { await s.close(); }
});

test('Comentários: Joe responde em público, chama no Direct (resposta privada) e nunca responde a si mesmo', async () => {
  const replies: { url: string; body: Record<string, unknown> }[] = [];
  const dms: Record<string, unknown>[] = [];
  const s = await start(cfg, (c) => {
    if (c.url === `${IG}/MED1?fields=caption`) return json({ caption: 'Kit de clareamento chegou!' });
    if (c.url.startsWith('https://api.anthropic.test/v1/messages')) {
      const body = JSON.parse(c.body);
      assert.equal(body.output_config.format.type, 'json_schema');
      const u = body.messages[0].content as string;
      if (u.includes('Quanto custa')) {
        assert.match(u, /Legenda do post comentado: Kit de clareamento chegou!/);
        assert.match(body.system[1].text, /mensagem_privada: se a pessoa perguntou preço/);
        return message([{ type: 'text', text: JSON.stringify({ acao: 'responder', resposta_publica: '@ana te chamei no Direct! 😊', mensagem_privada: 'Oi, Ana! Aqui é o Joe, da Clínica Vitta. O kit sai por R$ 389,90.', precisa_responsavel: false, motivo: '' }) }], 'end_turn');
      }
      return message([{ type: 'text', text: JSON.stringify({ acao: 'ignorar', resposta_publica: '', mensagem_privada: '', precisa_responsavel: false, motivo: 'spam' }) }], 'end_turn');
    }
    if (c.url.startsWith(`${IG}/`) && c.url.endsWith('/replies')) { replies.push({ url: c.url, body: JSON.parse(c.body) }); return json({ id: 'R' + replies.length }); }
    if (c.url === `${IG}/me/messages`) { dms.push(JSON.parse(c.body)); return json({ recipient_id: 'U1', message_id: 'mid.p' }); }
  });
  try {
    await subir(s);
    const enviar = async (entry: unknown) => {
      const raw = JSON.stringify({ object: 'instagram', entry: [entry] });
      await fetch(`${s.url}/webhooks/instagram`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sign(raw) } });
      await s.app.instagramDm.pendentes();
    };
    await enviar({ id: '1789', time: 1, field: 'comments', value: { id: 'C1', from: { id: 'U1', username: 'ana' }, text: 'Quanto custa?', media: { id: 'MED1' } } });
    await enviar({ id: '1789', time: 1, field: 'comments', value: { id: 'C1', from: { id: 'U1', username: 'ana' }, text: 'Quanto custa?', media: { id: 'MED1' } } }); // reenvio
    await enviar({ id: '1789', time: 1, field: 'comments', value: { id: 'C2', from: { id: '1789', username: 'clinicavitta' }, text: '@ana te chamei no Direct!', media: { id: 'MED1' } } }); // a própria resposta
    await enviar({ id: '1789', time: 1, field: 'comments', value: { id: 'C3', from: { id: 'U9', username: 'promo' }, text: 'Ganhe seguidores grátis', media: { id: 'MED1' } } });
    assert.deepEqual(replies, [{ url: `${IG}/C1/replies`, body: { message: '@ana te chamei no Direct! 😊' } }]);
    assert.deepEqual(dms, [{ recipient: { comment_id: 'C1' }, message: { text: 'Oi, Ana! Aqui é o Joe, da Clínica Vitta. O kit sai por R$ 389,90.' } }]);
    const d = readState(s.db).data as { comentarios: { commentId: string; status: string; privada?: string }[]; conversations: { channel: string; igsid: string; messages: { from: string }[] }[] };
    assert.deepEqual(d.comentarios.map((c) => [c.commentId, c.status]).sort(), [['C1', 'respondido'], ['C3', 'ignorado']]);
    // a conversa do Direct já existe com a mensagem do Joe: quando a Ana responder, ele continua dali
    assert.equal(d.conversations[0].channel, 'instagram');
    assert.equal(d.conversations[0].igsid, 'U1');
    assert.deepEqual(d.conversations[0].messages.map((m) => m.from), ['cliente', 'agente']);

    // dono desliga os comentários: o Joe só registra, não responde
    const st = readState(s.db);
    await s.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: st.version, data: { ...st.data, canaisJoe: { whatsapp: true, instagramDm: true, comentarios: false, respostaPrivada: true } } }) });
    await enviar({ id: '1789', time: 1, field: 'comments', value: { id: 'C4', from: { id: 'U4', username: 'caio' }, text: 'Atende sábado?', media: { id: 'MED1' } } });
    assert.equal(replies.length, 1);
    const d2 = readState(s.db).data as { comentarios: { commentId: string; status: string }[] };
    assert.equal(d2.comentarios.find((c) => c.commentId === 'C4')?.status, 'pendente');

    // o dono responde à mão pelo app
    const r = await s.api('/api/instagram/comentarios/C4/responder', { method: 'POST', body: JSON.stringify({ texto: '@caio atende sim, das 8h às 12h!' }) });
    assert.equal(r.status, 200);
    assert.deepEqual(replies[1], { url: `${IG}/C4/replies`, body: { message: '@caio atende sim, das 8h às 12h!' } });
    assert.equal((readState(s.db).data as { comentarios: { commentId: string; status: string }[] }).comentarios.find((c) => c.commentId === 'C4')?.status, 'respondido');
  } finally { await s.close(); }
});

test('Instagram: liga as notificações de Direct e comentários (subscribed_apps) e explica erros', async () => {
  let ok = true;
  const s = await start(cfg, (c) => {
    if (c.url === `${IG}/1789/subscribed_apps?subscribed_fields=comments,messages`) {
      assert.equal(c.method, 'POST');
      return ok ? json({ success: true }) : json({ error: { code: 190, message: 'expired' } }, 400);
    }
  });
  try {
    assert.equal((await s.api('/api/instagram/notificacoes', { method: 'POST' })).status, 200);
    ok = false;
    const r = await s.api('/api/instagram/notificacoes', { method: 'POST' });
    assert.equal(r.status, 502);
    assert.match(((await r.json()) as { mensagem: string }).mensagem, /token do Instagram expirou/);
  } finally { await s.close(); }
});
