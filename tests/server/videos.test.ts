import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, json, type Call } from './helpers.ts';
process.env.NODE_ENV = 'test';
type S = Awaited<ReturnType<typeof start>>;
const mp4 = (n = 5000) => { const b = Buffer.alloc(n, 7); b.writeUInt32BE(24, 0); b.write('ftypisom', 4, 'latin1'); return b; };
async function empresa(s: S, nome: string, custo = 5) {
  const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome, agentes: ['joe', 'mac'], ferramentas: ['videos'], custoUS: custo }) })).json() as { id: string; link: string };
  const token = c.link.split('#/entrar/')[1], base = `${s.url}/c/${c.id}`;
  return { id: c.id, base, token, api: (p: string, i: RequestInit = {}) => fetch(base + p, { ...i, headers: { Authorization: `Bearer ${token}`, ...(i.headers ?? {}) } }) };
}
const mandar = async (c: Awaited<ReturnType<typeof empresa>>, corpo: Buffer = mp4(), tema = 'Clareamento dental') => { const v = await (await c.api('/api/videos', { method: 'POST', body: JSON.stringify({ tema, querTrafego: true, seg: 20 }) })).json() as { id: string }; return { id: v.id, r: await c.api(`/api/videos/${v.id}/arquivo`, { method: 'PUT', body: new Uint8Array(corpo) }) }; };

test('vídeo: o cliente manda, a revenda vê com o trabalho dele, aprova e o crédito entra uma vez só', async () => {
  const s = await start({});
  try {
    const a = await empresa(s, 'Clínica A'), b = await empresa(s, 'Loja B');
    const v = await mandar(a); assert.equal(v.r.status, 200); assert.equal((await v.r.json() as { estado: string }).estado, 'enviado');
    const p = await (await s.api('/api/clientes/solicitacoes')).json() as { lista: { id: string; cliente: string; tema: string; premio: number; trabalho: object }[]; premio: number };
    assert.equal(p.lista.length, 1); assert.equal(p.lista[0].cliente, a.id); assert.equal(p.lista[0].premio, 300); assert.ok(p.lista[0].trabalho);
    const saldo = async () => (await (await s.api('/api/clientes')).json() as { clientes: { id: string; saldo: { total: number; restam: number } }[] }).clientes.find((c) => c.id === a.id)!.saldo;
    const antes = await saldo(), acao = (x: object) => s.api(`/api/clientes/${a.id}/videos/${v.id}`, { method: 'POST', body: JSON.stringify(x) });
    assert.equal((await acao({ acao: 'mudar' })).status, 400, 'precisa dizer o que mudar');
    assert.equal((await acao({ acao: 'apagar-tudo' })).status, 400);
    const ok = await (await acao({ acao: 'aprovar' })).json() as { ganhou: number }; assert.equal(ok.ganhou, 300);
    const meio = await saldo(); assert.ok(meio.restam - antes.restam >= 300, `o cliente recebe o prometido: ${JSON.stringify([antes, meio])}`);
    assert.equal((await (await acao({ acao: 'trafego' })).json() as { ganhou: number }).ganhou, 0, 'não paga duas vezes'); assert.deepEqual(await saldo(), meio);
    assert.equal((await a.api(`/api/videos/${v.id}`, { method: 'DELETE' })).status, 409, 'em anúncio não some');
    // a outra empresa não enxerga nada
    assert.deepEqual((await (await b.api('/api/videos')).json() as { videos: unknown[] }).videos, []);
    assert.equal((await b.api(`/api/videos/${v.id}/ver`)).status, 404);
    assert.equal((await b.api('/api/clientes/solicitacoes')).status >= 400, true);
    assert.equal((await fetch(`${s.url}/api/clientes/solicitacoes`, { headers: { Authorization: `Bearer ${a.token}` } })).status, 401, 'o cliente não entra no painel da revenda');
  } finally { await s.close(); }
});
test('vídeo: o endereço é assinado, aceita partes e não serve para outro arquivo', async () => {
  const s = await start({});
  try {
    const a = await empresa(s, 'A'), b = await empresa(s, 'B'), corpo = mp4(9000), v = await mandar(a, corpo), w = await mandar(b, corpo);
    const { video } = await (await a.api(`/api/videos/${v.id}/ver`)).json() as { video: string }, u = `${a.base}/${video}`;
    const r = await fetch(u); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.deepEqual(Buffer.from(await r.arrayBuffer()), corpo);
    const parte = await fetch(u, { headers: { Range: 'bytes=0-99' } }); assert.equal(parte.status, 206); assert.equal(parte.headers.get('content-range'), 'bytes 0-99/9000'); assert.equal((await parte.arrayBuffer()).byteLength, 100);
    assert.equal((await fetch(u, { headers: { Range: 'bytes=99999-' } })).status, 416);
    for (const ruim of [u.replace(/a=\w/, 'a=x'), u.replace(/ate=\d+/, `ate=${Date.now() + 9e9}`), u.replace('f=0', 'f=1'), u.replace(v.id, w.id), u.replace(a.base, b.base), u.split('?')[0]]) assert.equal((await fetch(ruim)).status, 403, ruim.slice(-60));
    const daRevenda = (await (await s.api(`/api/clientes/${a.id}/videos/${v.id}/ver`)).json() as { video: string }).video; assert.equal((await fetch(`${s.url}/${daRevenda}`)).status, 200);
  } finally { await s.close(); }
});
test('vídeo: recusa o que não é vídeo, tamanho falso, fila cheia e quem não comprou a ferramenta', async () => {
  const s = await start({});
  try {
    const a = await empresa(s, 'A');
    for (const ruim of [Buffer.from('<html><script>alert(1)</script>'.repeat(100)), Buffer.alloc(5000), mp4(100)]) assert.equal((await mandar(a, ruim)).r.status, 400);
    assert.equal((await a.api('/api/videos/..%2f..%2fx/arquivo', { method: 'PUT', body: new Uint8Array(mp4()) })).status, 404);
    for (let i = 0; i < 12; i++) await a.api('/api/videos', { method: 'POST', body: JSON.stringify({ tema: 'desisti no meio' }) }); // envio que não chegou não ocupa lugar na fila
    for (let i = 0; i < 10; i++) assert.equal((await mandar(a)).r.status, 200);
    assert.equal((await a.api('/api/videos', { method: 'POST', body: JSON.stringify({ tema: 'mais um' }) })).status, 429);
    const c = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Sem vídeo', agentes: ['joe'], ferramentas: ['avaliacoes'] }) })).json() as { id: string; link: string };
    assert.equal((await fetch(`${s.url}/c/${c.id}/api/videos`, { headers: { Authorization: `Bearer ${c.link.split('#/entrar/')[1]}` } })).status, 403);
  } finally { await s.close(); }
});
test('vídeo aprovado vira anúncio: sobe o arquivo certo, espera a Meta e nasce pausado até o fim', async () => {
  let olhou = 0;
  const meta = ({ url, method: m }: Call) => {
    if (/adaccounts/.test(url)) return json({ data: [{ id: 'act_1', name: 'Conta', account_status: 1, currency: 'BRL' }] });
    if (/me\/accounts/.test(url)) return json({ data: [{ id: '5555555555', name: 'Clínica A' }] });
    if (/adgeolocation/.test(url)) return json({ data: [{ key: '9', name: 'Santos', region: 'São Paulo (state)', country_code: 'BR', type: 'city' }] });
    if (/advideos/.test(url)) return json({ id: '777' }); if (/\/777\?/.test(url)) return json({ status: { video_status: ++olhou < 3 ? 'processing' : 'ready' } });
    if (/adimages/.test(url)) return json({ images: { x: { hash: 'h1' } } }); if (/campaigns/.test(url)) return json(m === 'POST' ? { id: '100' } : { data: [] });
    return json({ id: '200', success: true });
  };
  const s = await start({ graphBase: 'https://graph.facebook.com/v23.0' }, meta);
  try {
    const a = await empresa(s, 'Clínica A'), v = await mandar(a, mp4(6000));
    { const q = await s.api('/api/anuncios/ligar', { method: 'POST', body: JSON.stringify({ token: 'EAA'.padEnd(60, 'x') }) }); assert.equal(q.status, 200, await q.text()); }
    await s.api(`/api/clientes/${a.id}`, { method: 'PUT', body: JSON.stringify({ perfil: { cidade: 'Santos', uf: 'SP', pagina: '5555555555' } }) });
    const jpg = Buffer.alloc(3000, 1); jpg[0] = 0xff; jpg[1] = 0xd8;
    const corpo = { cliente: a.id, video: v.id, cidade: 'Santos', uf: 'SP', porDia: 10, dias: 7, confirmo: 7000, titulo: 'Clareamento', texto: 'Chame no WhatsApp', imagens: [jpg.toString('base64')], ligar: true };
    { const q = await s.api('/api/anuncios', { method: 'POST', body: JSON.stringify({ ...corpo, video: 'vd_000000000000' }) }); assert.equal(q.status, 404, await q.text()); }
    assert.ok(!s.calls.some((c) => /campaigns/.test(c.url) && c.method === 'POST'), 'nada foi criado');
    const r = await s.api('/api/anuncios', { method: 'POST', body: JSON.stringify(corpo) }); assert.equal(r.status, 200, await r.clone().text());
    const up = s.calls.find((c) => /advideos/.test(c.url))!; assert.match(up.url, /^https:\/\/graph-video\.facebook\.com\/v[\d.]+\/act_1\/advideos/); assert.match(up.body, /arquivo video\/mp4 6000 bytes/);
    const peca = JSON.parse(s.calls.find((c) => /adcreatives/.test(c.url))!.body) as { object_story_spec: { page_id: string; video_data: { video_id: string; image_hash: string; call_to_action: { type: string; value: { link: string } } }; link_data?: unknown } };
    assert.equal(peca.object_story_spec.video_data.video_id, '777'); assert.equal(peca.object_story_spec.video_data.image_hash, 'h1'); assert.equal(peca.object_story_spec.video_data.call_to_action.type, 'WHATSAPP_MESSAGE'); assert.equal(peca.object_story_spec.link_data, undefined); assert.equal(peca.object_story_spec.page_id, '5555555555');
    assert.equal(JSON.parse(s.calls.find((c) => /campaigns/.test(c.url) && c.method === 'POST')!.body).status, 'PAUSED');
  } finally { await s.close(); }
});
