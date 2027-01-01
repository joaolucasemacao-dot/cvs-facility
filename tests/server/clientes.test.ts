import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digitando, json, start, until, TOKEN } from './helpers.ts';

process.env.TZ = 'America/Sao_Paulo';
process.env.NODE_ENV = 'test';
process.env.JOE_DEBOUNCE_MS = '0';
process.env.JOE_RETRY_MS = '5';

const GRAPH = 'https://graph.test/v23.0';
const message = (content: unknown[], stop: string) => json({
  id: 'msg_x', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 120, output_tokens: 30 },
});

// pasta do app (index.html) para conferir que o cliente abre o app pelo próprio endereço
const dist = mkdtempSync(join(tmpdir(), 'cvs-dist-'));
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>CVS Facility</title>');
writeFileSync(join(dist, 'manifest.webmanifest'), '{"start_url":"./","scope":"./"}');
mkdirSync(join(dist, 'assets'));

const cfgBase = () => ({ anthropic: { key: 'sk-ant-da-revenda', base: 'https://api.anthropic.test' }, graphBase: GRAPH, staticDir: dist });

async function novoCliente(s: Awaited<ReturnType<typeof start>>, agentes = ['joe']) {
  const r = await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Pizzaria do Zé', agentes }) });
  assert.equal(r.status, 200);
  const c = await r.json() as { id: string; link: string; agentes: string[] };
  const token = c.link.split('#/entrar/')[1];
  const base = `${s.url}/c/${c.id}`;
  const api = (path: string, init: RequestInit = {}) => fetch(base + path, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  return { ...c, token, base, api };
}

test('revenda cria cliente só com o Joe: link de instalação, plano e chave do Claude da revenda', async () => {
  const s = await start(cfgBase());
  try {
    assert.equal((await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'X', agentes: [] }) })).status, 400, 'precisa de um agente');
    const c = await novoCliente(s);
    assert.match(c.link, new RegExp(`^https://cvs\\.example\\.com/c/${c.id}/#/entrar/cvsc_[0-9a-f]{48}$`));
    assert.deepEqual(c.agentes, ['joe']);
    const st = await (await c.api('/api/status')).json() as { plano: { agentes: string[]; cliente: string }; features: { ia: boolean; whatsapp: boolean }; eu: { papel: string } };
    assert.deepEqual(st.plano, { agentes: ['joe'], ferramentas: ['prospeccao'], cliente: 'Pizzaria do Zé' });
    assert.equal(st.features.ia, true, 'usa a chave do Claude da revenda');
    assert.equal(st.features.whatsapp, false, 'canais do cliente começam vazios (nada da revenda vaza)');
    assert.equal(st.eu.papel, 'dono', 'o cliente é dono do espaço dele');
    // o app abre pelo endereço do cliente (instalável: manifesto relativo)
    const red = await fetch(`${s.url}/c/${c.id}`, { redirect: 'manual' });
    assert.equal(red.status, 301);
    assert.equal(red.headers.get('location'), `/c/${c.id}/`);
    assert.match(await (await fetch(`${c.base}/`)).text(), /CVS Facility/);
    assert.match(await (await fetch(`${c.base}/manifest.webmanifest`)).text(), /"start_url":"\.\/"/);
    // a lista da revenda mostra o cliente
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { id: string; link: string }[]; ia: boolean };
    assert.equal(lista.clientes[0].id, c.id);
    assert.equal(lista.ia, true);
  } finally { await s.close(); }
});

test('isolamento: dados, senhas e chaves de um não valem no outro', async () => {
  const s = await start(cfgBase());
  try {
    const a = await novoCliente(s);
    const b = await novoCliente(s);
    assert.equal((await fetch(`${a.base}/api/status`, { headers: { Authorization: `Bearer ${TOKEN}` } })).status, 401, 'senha da revenda não abre o cliente');
    assert.equal((await fetch(`${s.url}/api/status`, { headers: { Authorization: `Bearer ${a.token}` } })).status, 401, 'senha do cliente não abre a revenda');
    assert.equal((await fetch(`${b.base}/api/status`, { headers: { Authorization: `Bearer ${a.token}` } })).status, 401, 'cliente A não abre o B');
    await a.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Pizzaria do Zé' } } }) });
    const doB = await (await b.api('/api/sync')).json() as { data: unknown };
    assert.equal(doB.data, null, 'o B não vê os dados do A');
    const daRevenda = await (await s.api('/api/sync')).json() as { data: unknown };
    assert.equal(daRevenda.data, null, 'a revenda não recebe os dados do cliente no próprio app');
    // cliente não acessa o painel de clientes
    assert.equal((await a.api('/api/clientes')).status, 404);
  } finally { await s.close(); }
});

test('plano: agente não contratado não funciona; a chave do Claude é da revenda e o cliente não troca', async () => {
  const anth: { key: string; agente: string }[] = [];
  const s = await start(cfgBase(), (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') { anth.push({ key: c.headers['x-api-key'], agente: c.headers['x-cvs-agente'] ?? '' }); return message([{ type: 'text', text: 'ok' }], 'end_turn'); }
  });
  try {
    const c = await novoCliente(s);
    assert.equal((await c.api('/api/nfse/emitir', { method: 'POST', body: '{}' })).status, 403, 'Hamilton fora do plano');
    assert.equal((await c.api('/api/instagram/agendar', { method: 'POST', body: '{}' })).status, 403, 'Jesse fora do plano');
    const fora = await c.api('/api/ai/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 10, messages: [] }), headers: { 'x-cvs-agente': 'finn' } });
    assert.equal(fora.status, 403);
    assert.match(((await fora.json()) as { mensagem: string }).mensagem, /não faz parte do seu plano/);
    const ok = await c.api('/api/ai/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 10, messages: [] }), headers: { 'x-cvs-agente': 'joe' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(anth, [{ key: 'sk-ant-da-revenda', agente: '' }], 'foi com a chave da revenda (e o x-cvs-agente não vai para a Anthropic)');
    // o cliente cola as chaves dos canais dele, mas não a do Claude
    const r = await c.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { ANTHROPIC_API_KEY: 'sk-ant-do-cliente' } }) });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { mensagem: string }).mensagem, /cuidada pela sua revenda/);
    assert.equal((await c.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { FOCUS_TOKEN: 'x' } }) })).status, 400, 'emissor de notas só com o Hamilton');
    const cred = await (await c.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { WHATSAPP_TOKEN: 'EAAcliente', WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_APP_SECRET: 'segredo-cliente' } }) })).json() as { chaves: Record<string, { definida: boolean; origem: string | null; fim?: string }>; webhookWhatsapp: string; features: { whatsapp: boolean } };
    assert.equal(cred.features.whatsapp, true);
    assert.equal(cred.webhookWhatsapp, `https://cvs.example.com/c/${c.id}/webhooks/whatsapp`);
    assert.equal(cred.chaves.ANTHROPIC_API_KEY.definida, true);
    assert.equal(cred.chaves.ANTHROPIC_API_KEY.origem, 'servidor');
    assert.equal(JSON.stringify(cred).includes('sk-ant-da-revenda'), false, 'a chave da revenda nunca aparece para o cliente');
    // a revenda troca a própria chave: o cliente passa a usar a nova na hora
    await s.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { ANTHROPIC_API_KEY: 'sk-ant-nova-da-revenda' } }) });
    await c.api('/api/ai/v1/messages', { method: 'POST', body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 10, messages: [] }), headers: { 'x-cvs-agente': 'joe' } });
    assert.equal(anth.at(-1)!.key, 'sk-ant-nova-da-revenda');
    // o consumo do cliente aparece no painel da revenda
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { consumo: { chamadas: number; entrada: number; saida: number } }[] };
    assert.deepEqual([lista.clientes[0].consumo.chamadas, lista.clientes[0].consumo.entrada, lista.clientes[0].consumo.saida], [2, 240, 60]);
  } finally { await s.close(); }
});

test('Joe do cliente atende o WhatsApp DELE, com a chave do Claude da revenda', async () => {
  const enviados: { url: string; auth: string; body: { to: string; text: { body: string } } }[] = [];
  let chaveUsada = '';
  const s = await start(cfgBase(), (c) => {
    if (c.url === 'https://api.anthropic.test/v1/messages') { chaveUsada = c.headers['x-api-key'] ?? (c.headers.authorization ?? '').replace('Bearer ', ''); return message([{ type: 'text', text: 'Oi! Aqui é o Joe da Pizzaria do Zé. Como posso ajudar?' }], 'end_turn'); }
    if (digitando(c)) return json({ success: true });
    if (c.url === `${GRAPH}/555/messages`) { enviados.push({ url: c.url, auth: c.headers.authorization, body: JSON.parse(c.body) }); return json({ messages: [{ id: 'w' }] }); }
  });
  try {
    const c = await novoCliente(s);
    await c.api('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { WHATSAPP_TOKEN: 'EAAcliente', WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_APP_SECRET: 'segredo-cliente' } }) });
    await c.api('/api/sync', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: { company: { tradeName: 'Pizzaria do Zé' }, settings: {}, training: {}, conversations: [], events: [], activity: [] } }) });
    // a palavra-senha do webhook do cliente é própria
    const cred = await (await c.api('/api/credenciais')).json() as { chaves: { WHATSAPP_VERIFY_TOKEN: { valor: string } } };
    const vt = cred.chaves.WHATSAPP_VERIFY_TOKEN.valor;
    assert.equal(await (await fetch(`${c.base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${vt}&hub.challenge=77`)).text(), '77');
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field: 'messages', value: { contacts: [{ wa_id: '5511999990000', profile: { name: 'Carlos' } }], messages: [{ from: '5511999990000', id: 'wamid.C1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Oi, vocês entregam?' } }] } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'segredo-cliente').update(body).digest('hex');
    assert.equal((await fetch(`${c.base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'outro').update(body).digest('hex') } })).status, 401, 'assinatura com o segredo errado é recusada');
    assert.equal((await fetch(`${c.base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': sig } })).status, 200);
    await until(() => enviados.length === 1);
    assert.equal(enviados[0].auth, 'Bearer EAAcliente', 'enviou com o token do WhatsApp do cliente');
    assert.equal(enviados[0].body.to, '5511999990000');
    assert.equal(chaveUsada, 'sk-ant-da-revenda');
    const lista = await (await s.api('/api/clientes')).json() as { clientes: { canais: { whatsapp: boolean }; empresa: string; conversas: number; consumo: { chamadas: number } }[] };
    // desativar para o Joe na hora, até no meio de uma resposta; a Meta continua recebendo 200 e o painel ainda vê o histórico
    const manda = (id: string) => { const b = body.replace('wamid.C1', id); return fetch(`${c.base}/webhooks/whatsapp`, { method: 'POST', body: b, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'segredo-cliente').update(b).digest('hex') } }); };
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: false }) });
    assert.equal((await manda('wamid.C2')).status, 200); await new Promise((ok) => setTimeout(ok, 120));
    assert.equal(enviados.length, 1, 'desativada: o Joe não responde'); assert.equal((await c.api('/api/status')).status, 403);
    const fora = (await (await s.api('/api/clientes')).json() as { clientes: { ativo: boolean; conversas: number; saude: { joeSeg: number | null } }[]; servidor: { ms: number; falhas: number } });
    assert.deepEqual([fora.clientes[0].ativo, fora.clientes[0].conversas, typeof fora.servidor.ms, fora.servidor.falhas], [false, 1, 'number', 0]); assert.ok(fora.clientes[0].saude.joeSeg !== null);
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: true }) });
    assert.equal((await manda('wamid.C3')).status, 200); await until(() => enviados.length === 2);
    assert.deepEqual([lista.clientes[0].canais.whatsapp, lista.clientes[0].empresa, lista.clientes[0].conversas, lista.clientes[0].consumo.chamadas], [true, 'Pizzaria do Zé', 1, 1]);
  } finally { await s.close(); }
});

test('link novo desliga o antigo; desativar suspende o acesso; mudar o plano vale na hora', async () => {
  const s = await start(cfgBase());
  try {
    const c = await novoCliente(s);
    const n = await (await s.api(`/api/clientes/${c.id}/novo-link`, { method: 'POST' })).json() as { link: string };
    const novoToken = n.link.split('#/entrar/')[1];
    assert.notEqual(novoToken, c.token);
    assert.equal((await c.api('/api/status')).status, 401, 'link antigo parou');
    const st = () => fetch(`${c.base}/api/status`, { headers: { Authorization: `Bearer ${novoToken}` } });
    assert.equal((await st()).status, 200);
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ agentes: ['joe', 'op'] }) });
    assert.deepEqual(((await (await st()).json()) as { plano: { agentes: string[] } }).plano.agentes, ['joe', 'op']);
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: false }) });
    assert.equal((await st()).status, 403);
    const pag = await fetch(`${c.base}/`);
    assert.equal(pag.status, 403);
    assert.match(await pag.text(), /Acesso pausado/);
    await s.api(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify({ ativo: true }) });
    assert.equal((await st()).status, 200, 'reativado, com os dados de antes');
    assert.equal((await fetch(`${s.url}/c/naoexiste123/api/status`)).status, 404);
  } finally { await s.close(); }
});

test('só o dono da revenda gerencia clientes (equipe não)', async () => {
  const s = await start(cfgBase());
  try {
    const u = await (await s.api('/api/usuarios', { method: 'POST', body: JSON.stringify({ nome: 'Vendedor', papel: 'equipe' }) })).json() as { token: string };
    const r = await fetch(`${s.url}/api/clientes`, { headers: { Authorization: `Bearer ${u.token}` } });
    assert.equal(r.status, 403);
  } finally { await s.close(); }
});

test('painel: usuário escolhido pela revenda, sem repetir nem aceitar nome inválido, e convite público só com os agentes', async () => {
  const s = await start(cfgBase());
  try {
    const criar = (usuario: string) => s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Loja da Ana', agentes: ['joe', 'mac'], usuario }) });
    const c = await (await criar('Ana.Loja')).json() as { id: string; usuario: string; senha: string };
    assert.equal(c.usuario, 'ana.loja');
    assert.equal((await criar('ana.loja')).status, 409, 'usuário repetido');
    assert.equal((await criar('a b')).status, 400, 'com espaço');
    assert.equal((await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: c.usuario, senha: c.senha }) })).status, 200);
    assert.deepEqual(await (await fetch(`${s.url}/c/${c.id}/api/convite`)).json(), { agentes: ['joe', 'mac'], nome: 'Loja da Ana' });
    assert.equal((await s.api('/api/clientes/restaurar', { method: 'POST', body: '{}' })).status, 405, 'restaurar só existe na demonstração');
  } finally { await s.close(); }
});

test('demonstração: exemplos com link e senha que não mudam, e o painel recria os clientes que o servidor grátis esqueceu', async () => {
  type L = { clientes: { id: string; nome: string; agentes: string[]; usuario: string; senha: string }[]; demo: boolean };
  const abrir = () => start({ ...cfgBase(), demo: true });
  const a = await abrir();
  let criado: L['clientes'][0]; let antes: L;
  try {
    criado = await (await a.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Pet Feliz', agentes: ['joe', 'mac'] }) })).json() as L['clientes'][0];
    antes = await (await a.api('/api/clientes')).json() as L;
    assert.equal(antes.demo, true);
  } finally { await a.close(); }
  const b = await abrir(); // disco novo, como no plano grátis depois de dormir
  try {
    const zerado = await (await b.api('/api/clientes')).json() as L;
    assert.equal(zerado.clientes.length, 3);
    for (const c of zerado.clientes) { const x = antes.clientes.find((y) => y.id === c.id)!; assert.deepEqual([c.usuario, c.senha], [x.usuario, x.senha]); assert.match(c.senha, /^[a-z2-9]{4}-[a-z2-9]{4}$/); }
    const r = await (await b.api('/api/clientes/restaurar', { method: 'POST', body: JSON.stringify({ clientes: [...antes.clientes, { id: '../x', usuario: 'x', senha: '12345678' }] }) })).json() as { restaurados: number };
    assert.equal(r.restaurados, 1);
    assert.equal((await fetch(`${b.url}/c/${criado.id}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: criado.usuario, senha: criado.senha }) })).status, 200, 'mesmo link, usuário e senha');
    assert.equal((await fetch(`${b.url}/api/clientes/restaurar`, { method: 'POST', body: '{}' })).status, 401, 'sem a senha do painel não restaura');
  } finally { await b.close(); }
});

test('demonstração: o link do cliente recria o acesso sozinho, sem o painel; o painel continua mandando', async () => {
  type C = { id: string; nome: string; agentes: string[]; usuario: string; senha: string; instalar: string; telefone: string; versao: number; ativo: boolean; revivido: boolean };
  const abrir = () => start({ ...cfgBase(), demo: true });
  const caminho = (u: string) => u.replace(/^https?:\/\/[^/]+/, '');
  const entrar = (url: string, c: C, senha = c.senha) => fetch(`${url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: c.usuario, senha }) });
  const a = await abrir();
  let c: C; let token = '';
  try {
    const x = await (await a.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Salão da Bia | Ção', agentes: ['joe', 'mac'], telefone: '(13) 99999-0000' }) })).json() as C;
    assert.equal(x.telefone, '5513999990000');
    c = await (await a.api(`/api/clientes/${x.id}/nova-senha`, { method: 'POST' })).json() as C;
    assert.equal(c.versao, 2);
    token = (await (await entrar(a.url, c)).json() as { token: string }).token;
    assert.equal((await a.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'X', agentes: ['joe'], telefone: '123' }) })).status, 400, 'celular incompleto');
  } finally { await a.close(); }
  const b = await abrir(); // o servidor dormiu e esqueceu tudo
  try {
    assert.equal((await fetch(`${b.url}/c/${c.id}/api/convite`)).status, 404, 'sem o link certo, nada volta');
    assert.equal((await fetch(`${b.url}/c/${c.id}/api/convite?a=${'A'.repeat(90)}`)).status, 404, 'selo inventado não vale');
    const selo = new URL(c.instalar).searchParams.get('a')!;
    assert.equal((await fetch(`${b.url}/c/abcdef123456/api/convite?a=${selo}`)).status, 404, 'selo de um cliente não serve para outro');
    const r = await fetch(`${b.url}${caminho(c.instalar).replace('?', 'api/convite?')}`);
    assert.deepEqual(await r.json(), { agentes: ['joe', 'mac'], nome: 'Salão da Bia | Ção' });
    assert.match(r.headers.get('set-cookie') ?? '', new RegExp(`cvs_a=.*Path=/c/${c.id}/`));
    assert.equal((await entrar(b.url, c)).status, 200, 'mesma senha');
    assert.equal((await fetch(`${b.url}/c/${c.id}/api/status`, { headers: { Authorization: `Bearer ${token}` } })).status, 200, 'o aparelho que já estava dentro continua dentro');
    // no painel ele estava suspenso e só com o Joe: vale o painel
    await b.api('/api/clientes/restaurar', { method: 'POST', body: JSON.stringify({ clientes: [{ ...c, agentes: ['joe'], ativo: false }] }) });
    const d = (await (await b.api('/api/clientes')).json() as { clientes: C[] }).clientes.find((x) => x.id === c.id)!;
    assert.deepEqual([d.ativo, d.agentes, d.telefone, d.senha, d.versao, d.revivido], [false, ['joe'], '5513999990000', c.senha, 2, false]);
    assert.equal((await fetch(`${b.url}${caminho(c.instalar)}`)).status, 403, 'suspenso continua suspenso');
  } finally { await b.close(); }
  const p = await start(cfgBase()); // servidor pago: link limpo, sem selo
  try { assert.match((await (await p.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Y', agentes: ['joe'] }) })).json() as C).instalar, /\/c\/[0-9a-f]{12}\/$/); } finally { await p.close(); }
});

test('entrar aceita o que o teclado do celular faz com a senha, e só isso', async () => {
  const s = await start({}, () => undefined);
  try {
    const r = await (await s.api('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: 'Padaria São João', agentes: ['joe'] }) })).json();
    const c = (r.cliente ?? r) as { id: string; usuario: string; senha: string };
    let n = 0;
    const entra = async (usuario: unknown, senha: unknown) => (await fetch(`${s.url}/c/${c.id}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `9.9.8.${++n}` }, body: JSON.stringify({ usuario, senha }) })).status;
    for (const [u, k] of [[c.usuario, c.senha], ['Padaria São João ', c.senha.replace('-', '–')], [c.usuario.toUpperCase(), c.senha.replace('-', ' ').toUpperCase()], [`@${c.usuario}`, c.senha.replace('-', '')]]) assert.equal(await entra(u, k), 200, `${u}`);
    for (const [u, k] of [['', c.senha], ['!!!', c.senha], [c.usuario, ''], [c.usuario, c.senha.slice(0, -1)], [c.usuario, `${c.senha}a`], ['cliente', c.senha], [{ a: 1 }, c.senha], [c.usuario, [c.senha]]]) assert.ok([401, 200].includes(await entra(u, k)));
    assert.equal(await entra(c.usuario, c.senha.slice(0, -1)), 401); assert.equal(await entra('outra', c.senha), 401); assert.equal(await entra('', c.senha), 401);
  } finally { await s.close(); }
});
