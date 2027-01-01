import { sitesProvaveis } from '../../src/lib/prospeccao.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { json, start, until } from './helpers.ts';
import { ipInterno, rede } from '../../server/prospeccao.ts';
import { putState } from '../../server/state.ts';
import type { Busca } from '../../src/lib/prospeccao.ts';

process.env.NODE_ENV = 'test';
rede.esperaMs = 0; rede.folgaMs = 0; rede.portaAberta = async () => false;
rede.enderecos = async (h) => (h.includes('interno') ? ['10.0.0.5'] : ['203.0.113.9']);
rede.temCorreio = async (d) => (d === 'morto.com.br' ? false : d === 'duvida.com.br' ? null : true);

const html = (b: string) => new Response(`<html><meta name="description" content="Escritório de projetos em Santos">${b}</html>`, { headers: { 'content-type': 'text/html' } });
const el = (name: string, website = '', email = '') => ({ tags: { name, ...(website ? { website } : {}), ...(email ? { email } : {}) } });
function mundo(visitados: string[]) {
  return (c: { url: string; body: string }) => {
    visitados.push(c.url);
    if (c.url.includes('nominatim')) return new Promise<Response>((r) => setTimeout(r, 80)).then(() => json(c.url.includes('Nada') ? [] : [{ boundingbox: ['-24', '-23.9', '-46.4', '-46.3'] }])) as never;
    if (c.url.includes('overpass-api.de')) return new Response('cheio', { status: 429 }); // o primeiro está lotado: usa o próximo
    if (c.url.includes('overpass')) return json({ elements: [el('Um', 'https://um.com.br'), el('Dois', 'dois.com.br'), el('Mapa', '', 'contato@mapa.com.br'), el('Morto', '', 'contato@morto.com.br'), el('Dúvida', '', 'contato@duvida.com.br'), el('Interno', 'http://interno.com.br'), el('Fechado', 'https://fechado.com.br'), el('Só Gmail', '', 'so@gmail.com'), el('Rede', 'https://instagram.com/x')] });
    if (c.url === 'https://fechado.com.br/robots.txt') return new Response('User-agent: *\nDisallow: /', { headers: { 'content-type': 'text/plain' } });
    if (c.url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    if (c.url === 'https://um.com.br/') return html('<a href="mailto:contato@um.com.br">fale</a> agencia@outra.com');
    if (c.url === 'http://dois.com.br/') return new Response('', { status: 301, headers: { location: 'https://dois.com.br/' } });
    if (c.url === 'https://dois.com.br/') return html('<a href="/contato">Contato</a><a href="http://interno.com.br/contato">x</a>');
    if (c.url === 'https://dois.com.br/contato') return html('vendas@dois.com.br');
    return undefined as never;
  };
}
/** servidor de e-mail de mentira */
async function correio() {
  const cartas: string[] = [];
  let recusarSenha = false;
  const srv = createServer((s: Socket) => {
    let dados = false, corpo = '';
    s.write('220 teste\r\n');
    s.on('error', () => undefined);
    s.on('data', (b) => { for (const l of b.toString().split('\r\n')) {
      if (dados) { if (l === '.') { dados = false; cartas.push(corpo); corpo = ''; s.write('250 ok\r\n'); } else corpo += `${l}\n`; continue; }
      if (/^EHLO/i.test(l)) s.write('250-teste\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/i.test(l)) s.write(recusarSenha ? '535 5.7.8 senha\r\n' : '235 ok\r\n');
      else if (/^RCPT TO:<contato@um/i.test(l)) s.write('250 ok\r\n');
      else if (/^RCPT TO:<vendas@dois/i.test(l)) s.write('550 5.1.1 nao existe\r\n');
      else if (/^DATA/i.test(l)) { dados = true; s.write('354 ok\r\n'); }
      else if (/^QUIT/i.test(l)) s.end('221 tchau\r\n');
      else if (l) s.write('250 ok\r\n');
    } });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  rede.correio = { host: '127.0.0.1', port: (srv.address() as AddressInfo).port, secure: false };
  return { cartas, recusar: (v: boolean) => { recusarSenha = v; }, fechar: () => srv.close() };
}

test('rede interna nunca é visitada', () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '192.168.0.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', 'lixo']) assert.equal(ipInterno(ip), true, ip);
  for (const ip of ['8.8.8.8', '203.0.113.9', '2606:4700::1']) assert.equal(ipInterno(ip), false, ip);
});

test('prospecção completa: procura, peneira, escreve sem IA, envia pelo Gmail e respeita quem pediu para sair', async () => {
  const visitados: string[] = [], smtp = await correio();
  const s = await start({ anthropic: { key: '', base: '' } }, mundo(visitados) as never);
  const post = (p: string, b: unknown = {}, method = 'POST') => s.api(p, { method, body: JSON.stringify(b) });
  const ver = async (id: string) => (await (await s.api(`/api/prospeccao/${id}`)).json()) as Busca;
  try {
    assert.equal((await post('/api/prospeccao', { tipo: 'x' })).status, 400);
    assert.equal((await post('/api/prospeccao', { tipo: 'empresa', alvo: 'Escritórios e empresas' })).status, 400, 'precisa da cidade');
    const { id } = await (await post('/api/prospeccao', { tipo: 'empresa', alvo: 'Escritórios e empresas', cidade: 'Santos, SP', quantos: 10, oferta: 'fazemos sites' })).json() as Busca;
    assert.equal((await post('/api/prospeccao', { tipo: 'empresa', alvo: 'a', cidade: 'b' })).status, 409, 'uma busca por vez');
    await until(async () => (await ver(id)).etapa === 'prontos');
    let b = await ver(id);
    const por = Object.fromEntries(b.contatos.map((c) => [c.email, c.chance]));
    assert.deepEqual(por, { 'contato@um.com.br': 'boa', 'vendas@dois.com.br': 'boa', 'contato@mapa.com.br': 'media', 'so@gmail.com': 'media', 'contato@duvida.com.br': 'media', 'contato@morto.com.br': 'fora' });
    assert.ok(!visitados.some((u) => u.includes('interno')), 'não entra em endereço interno');
    assert.ok(!visitados.includes('https://fechado.com.br/'), 'respeita o site que não quer robô');
    assert.ok(!visitados.some((u) => u.includes('instagram')));

    const ids = b.contatos.filter((c) => c.chance === 'boa').map((c) => c.id);
    assert.equal((await post(`/api/prospeccao/${id}/enviar`)).status, 409, 'sem mensagem não envia');
    await post(`/api/prospeccao/${id}/escrever`, { ids });
    await until(async () => (await ver(id)).etapa === 'escritos');
    b = await ver(id);
    const um = b.contatos.find((c) => c.email === 'contato@um.com.br')!;
    assert.match(um.texto, /equipe Um![\s\S]*Fazemos sites\./);
    // mudou o que oferece: escreve todas de novo; sem mudar nada, não mexe no que já está pronto
    await post(`/api/prospeccao/${id}/escrever`, { ids, oferta: 'uniformes bordados' });
    await until(async () => (await ver(id)).etapa === 'escritos');
    assert.match((await ver(id)).contatos.find((c) => c.id === um.id)!.texto, /Trabalhamos com uniformes bordados\./);
    await post(`/api/prospeccao/${id}/contato/${um.id}`, { texto: 'Meu texto ajustado' }, 'PUT');
    assert.equal((await (await post(`/api/prospeccao/${id}/escrever`, { ids })).json() as Busca).etapa, 'escritos', 'nada novo para escrever');
    // banner da empresa
    assert.equal((await post('/api/prospeccao/banner', { imagem: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'PUT')).status, 400);
    assert.equal((await post('/api/prospeccao/banner', { imagem: 'data:image/png;base64,iVBORw0KGgoAAAA=', onde: 'topo' }, 'PUT')).status, 200);
    assert.deepEqual((await (await post('/api/prospeccao/banner', { onde: 'fim' }, 'PUT')).json()).banner, { imagem: 'data:image/png;base64,iVBORw0KGgoAAAA=', onde: 'fim' });
    assert.equal((await post(`/api/prospeccao/${id}/enviar`)).status, 409, 'sem Gmail não envia');

    assert.equal((await post('/api/prospeccao/gmail', { email: 'eu@gmail.com', senha: 'minhasenha1' }, 'PUT')).status, 400, 'só senha de app');
    smtp.recusar(true);
    const ruim = await post('/api/prospeccao/gmail', { email: 'eu@gmail.com', senha: 'abcd efgh ijkl mnop' }, 'PUT');
    assert.equal(ruim.status, 422); assert.match(await ruim.text(), /senha de app/);
    smtp.recusar(false);
    const ok = await post('/api/prospeccao/gmail', { email: 'eu@gmail.com', senha: 'abcd efgh ijkl mnop' }, 'PUT');
    assert.equal(ok.status, 200); assert.ok(!(await ok.text()).includes('abcdefgh'), 'a senha nunca volta para o app');
    assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM kv').all()).includes('abcdefgh'), 'guardada cifrada');

    assert.equal((await post(`/api/prospeccao/${id}/enviar`)).status, 200);
    await until(() => smtp.cartas.length === 1);
    assert.match(smtp.cartas[0], /Meu texto ajustado/); assert.match(smtp.cartas[0], /List-Unsubscribe/); assert.match(smtp.cartas[0], /sair/);
    assert.match(smtp.cartas[0], /text\/html/); assert.match(smtp.cartas[0], /Content-ID: <banner>/i); assert.match(smtp.cartas[0], /iVBORw0KGgoAAAA=/);
    await until(async () => (await ver(id)).contatos.some((c) => c.estado === 'enviado'));
    s.app.tarefas(); await new Promise((r) => setTimeout(r, 60));
    assert.equal((await ver(id)).contatos.filter((c) => c.estado === 'fila').length, 1, 'espera antes do próximo');
    const x = s.app as unknown as { tiqueProspeccao: (t: number) => Promise<void> };
    await x.tiqueProspeccao(Date.now() + 200_000);
    b = await ver(id);
    assert.equal(b.etapa, 'feito');
    assert.equal(b.contatos.find((c) => c.email === 'vendas@dois.com.br')?.estado, 'falhou');
    await post(`/api/prospeccao/${id}/contato/${um.id}`, { sair: true }, 'PUT');

    // segunda busca: quem já recebeu fica de fora
    const b2 = await (await post('/api/prospeccao', { tipo: 'empresa', alvo: 'Escritórios e empresas', cidade: 'Santos, SP', quantos: 10 })).json() as Busca;
    await until(async () => (await ver(b2.id)).etapa === 'prontos');
    const de = (await ver(b2.id)).contatos.find((c) => c.email === 'contato@um.com.br')!;
    assert.deepEqual([de.chance, de.motivo], ['fora', 'pediu para não receber']);
  } finally { smtp.fechar(); await s.close(); }
});

test('ideia pronta: sai do que a empresa contou, com e sem a IA, e só pergunta de novo se a empresa mudar', async () => {
  const estado = (sobre: string) => ({ company: { tradeName: 'Marmitas da Lu', name: '', owner: 'Lu', city: 'Santos', uf: 'SP', segment: 'Marmitaria', phone: '', address: '', instagram: '', openHour: '08:00', closeHour: '18:00', workDays: [1], regime: 'MEI', sobre } });
  let vezes = 0;
  const s = await start({ anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' } }, ((c: { url: string; body: string }) => {
    if (!c.url.startsWith('https://api.anthropic.test')) return undefined;
    vezes++; assert.match(c.body, /marmitas caseiras/);
    return json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ oferta: 'Entregamos marmitas para equipes', alvos: [{ nome: 'Indústrias e fábricas', porque: 'Muita gente come no mesmo horário' }, { nome: 'Inventado', porque: 'x' }] }) }], usage: { input_tokens: 900, output_tokens: 100 } });
  }) as never);
  const ideia = async () => (await (await s.api('/api/prospeccao/ideia')).json()) as { oferta: string; alvos: { nome: string; porque: string }[] };
  const por = (sobre: string) => { s.db.prepare('DELETE FROM state').run(); putState(s.db, 0, estado(sobre)); };
  try {
    por('Fazemos marmitas caseiras para empresas em Santos, com entrega todo dia.');
    assert.deepEqual(await ideia(), { oferta: 'Entregamos marmitas para equipes', alvos: [{ nome: 'Indústrias e fábricas', porque: 'Muita gente come no mesmo horário' }] });
    await ideia(); assert.equal(vezes, 1, 'guardada');
    por('Fazemos marmitas caseiras e também bolos para festa de empresas em Santos.'); await ideia(); assert.equal(vezes, 2);
  } finally { await s.close(); }
});

test('Gmail de negócios, lista colada e cidade que não existe', async () => {
  const s = await start({ anthropic: { key: '', base: '' } }, mundo([]) as never);
  const nova = async (b: unknown) => (await (await s.api('/api/prospeccao', { method: 'POST', body: JSON.stringify(b) })).json()) as Busca;
  const fim = async (id: string) => { let b!: Busca; await until(async () => { b = await (await s.api(`/api/prospeccao/${id}`)).json() as Busca; return ['prontos', 'erro'].includes(b.etapa); }); return b; };
  try {
    const g = await fim((await nova({ tipo: 'gmail', alvo: 'Escritórios e empresas', cidade: 'Santos', quantos: 5 })).id);
    assert.deepEqual(g.contatos.map((c) => c.email), ['so@gmail.com']);
    const l = await fim((await nova({ tipo: 'lista', lista: 'Ana, ana@gmail.com\nBeto, beto@morto.com.br' })).id);
    assert.deepEqual(l.contatos.map((c) => [c.nome, c.chance]), [['Ana', 'boa'], ['Beto', 'fora']]);
    const n = await nova({ tipo: 'empresa', alvo: 'Hotéis e pousadas', cidade: 'Nada xqzwk', quantos: 5 }) as unknown as { mensagem: string };
    assert.match(n.mensagem, /Não achei a cidade/);
    assert.deepEqual(await (await s.api('/api/prospeccao/cidades?q=s%C3%A3o%20jose%20dos%20canpos')).json(), { certeza: 'certa', lista: ['São José dos Campos, SP'] });
  } finally { await s.close(); }
});

test('com a IA: acha sites na internet, lê o e-mail no próprio site e escreve uma mensagem para cada um, contando os créditos', async () => {
  rede.lidos.clear();
  const base = mundo([]), pedidos: string[] = [];
  const s = await start({ anthropic: { key: 'sk-ant-x', base: 'https://api.anthropic.test' } }, ((c: { url: string; body: string }) => {
    if (!c.url.startsWith('https://api.anthropic.test')) return c.url.includes('overpass') ? json({ elements: [] }) : base(c);
    pedidos.push(c.body);
    if (c.body.includes('web_search_20250305')) return json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Achei:\n1. **Um** | https://um.com.br\nInventada | https://naoexiste.com.br' }], usage: { input_tokens: 9000, output_tokens: 200, server_tool_use: { web_search_requests: 3 } } });
    const id = /"id\\?": \\?"([0-9a-f]{10})/.exec(c.body.replace(/\\"/g, '"'))![1];
    return json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ emails: [{ id, assunto: 'Projetos da Um', texto: 'Olá, Um!' }] }) }], usage: { input_tokens: 900, output_tokens: 100 } });
  }) as never);
  const ver = async (id: string) => (await (await s.api(`/api/prospeccao/${id}`)).json()) as Busca;
  try {
    const { id } = await (await s.api('/api/prospeccao', { method: 'POST', body: JSON.stringify({ tipo: 'empresa', alvo: 'Escritórios e empresas', cidade: 'Santos', quantos: 10 }) })).json() as Busca;
    await until(async () => (await ver(id)).etapa === 'prontos');
    assert.deepEqual((await ver(id)).contatos.map((c) => c.email), ['contato@um.com.br'], 'a empresa sem site de verdade não entra');
    await s.api(`/api/prospeccao/${id}/escrever`, { method: 'POST', body: '{}' });
    await until(async () => (await ver(id)).etapa === 'escritos');
    const c = (await ver(id)).contatos[0];
    assert.deepEqual([c.assunto, c.texto], ['Projetos da Um', 'Olá, Um!']);
    const g = await (await s.api('/api/creditos')).json() as { gastos: { nome: string; creditos: number }[] };
    assert.equal(g.gastos[0].nome, 'Prospecção');
    assert.ok(g.gastos[0].creditos >= 30, '3 buscas = US$ 0,03');
  } finally { await s.close(); }
});

test('fica na cidade pedida, mesmo escrita errado; as vizinhas só entram quando a pessoa pede', async () => {
  const visitados: string[] = [], base = mundo(visitados);
  const de = (nome: string, lat: number) => ({ ...el(nome, '', `contato@${nome.toLowerCase()}.com.br`), lat, lon: -46.35 });
  const s = await start({}, (c) => (c.url.includes('overpass') ? json({ elements: [de('Longe', -23.55), de('Vizinha', -23.75), de('Daqui', -23.95)] }) : c.url.includes('nominatim') ? json([{ boundingbox: ['-24', '-23.9', '-46.4', '-46.3'], geojson: { type: 'Polygon', coordinates: [[[-46.4, -24], [-46.3, -24], [-46.3, -23.9], [-46.4, -23.9], [-46.4, -24]]] } }]) : base(c)));
  try {
    rede.lidos.clear();
    const buscar = async (x: Record<string, unknown>) => {
      let b = await (await s.api('/api/prospeccao', { method: 'POST', body: JSON.stringify({ tipo: 'empresa', alvo: 'Escolas e cursos', cidade: 'samtos', quantos: 10, ...x }) })).json();
      for (let i = 0; i < 60 && !['prontos', 'erro'].includes(b.etapa); i++) { await new Promise((r) => setTimeout(r, 50)); b = await (await s.api(`/api/prospeccao/${b.id}`)).json(); }
      return b;
    };
    const so = await buscar({});
    assert.equal(so.cidade, 'Santos, SP'); assert.equal(so.poucos, true, 'achou pouco: oferece as vizinhas');
    assert.deepEqual(so.contatos.map((c: { nome: string }) => c.nome), ['Daqui']);
    const todas = await buscar({ vizinhas: true });
    assert.deepEqual(todas.contatos.map((c: { nome: string }) => c.nome), ['Daqui', 'Vizinha', 'Longe']); assert.ok(todas.contatos[2].km > todas.contatos[1].km);
  } finally { rede.lidos.clear(); await s.close(); }
});

test('empresa sem site no mapa: descobre pelo nome e só aceita se a página falar da cidade', async () => {
  assert.deepEqual(sitesProvaveis('Silva & Souza Advocacia Ltda', 'advogados').slice(0, 2), ['silvasouzaadvocacia.adv.br', 'silvasouzaadvocacia.com.br']);
  assert.deepEqual(sitesProvaveis('Bar', 'restaurantes'), []);
  const s = await start({}, (c) => {
    if (c.url.includes('overpass')) return json({ elements: [el('Contábil Aurora'), el('Contábil Boreal')] });
    if (c.url.startsWith('https://minhareceita.org/')) { assert.match(c.url, /municipio=3548500&cnae_fiscal=6920601/); const f = (razao_social: string, x = {}) => ({ cnpj: '11222333000144', razao_social, nome_fantasia: '', descricao_situacao_cadastral: 'ATIVA', opcao_pelo_mei: false, ...x }); return json({ data: [f('CONTAS DO PORTO LTDA'), f('PARADA CONTABIL LTDA', { descricao_situacao_cadastral: 'BAIXADA' }), f('MARIA CONTABIL 123', { opcao_pelo_mei: true })] }); }
    if (c.url === 'https://contasdoporto.com.br/') return html('CNPJ 11.222.333/0001-44 <a href="mailto:oi@contasdoporto.com.br">x</a>');
    assert.ok(!/parada|maria/.test(c.url), 'empresa fechada e MEI ficam fora');
    if (c.url.includes('nominatim')) return json([]);
    if (c.url === 'https://contabilaurora.com.br/') return html('Rua X, Santos/SP <a href="mailto:contato@contabilaurora.com.br">x</a>');
    if (c.url === 'https://contabilboreal.com.br/') return html('Rua Y, Curitiba <a href="mailto:contato@contabilboreal.com.br">x</a>');
    return new Response('', { status: 404 });
  });
  try {
    rede.lidos.clear();
    let b = await (await s.api('/api/prospeccao', { method: 'POST', body: JSON.stringify({ tipo: 'empresa', alvo: 'Contadores', cidade: 'Santos', quantos: 5 }) })).json();
    for (let i = 0; i < 60 && !['prontos', 'erro'].includes(b.etapa); i++) { await new Promise((r) => setTimeout(r, 50)); b = await (await s.api(`/api/prospeccao/${b.id}`)).json(); }
    assert.deepEqual(b.contatos.map((c: { email: string; chance: string }) => [c.email, c.chance]).sort().reverse(), [['oi@contasdoporto.com.br', 'boa'], ['contato@contabilaurora.com.br', 'boa']]); assert.ok(b.contatos.some((c: { nome: string }) => c.nome === 'Contas do Porto'));
  } finally { rede.lidos.clear(); await s.close(); }
});

test('Entrar com o Google: aprova todas, liga a conta e as mensagens saem sozinhas', async () => {
  const visitados: string[] = [], base = mundo(visitados), cartas: string[] = [];
  let recusa: { s: number; j: unknown } | null = null, escopo = 'openid email https://www.googleapis.com/auth/gmail.send', renovou = 0, recusaChave = false;
  const jwt = `x.${Buffer.from(JSON.stringify({ email: 'Loja@Gmail.com' })).toString('base64url')}.x`;
  const G = { id: 'abc123456789.apps.googleusercontent.com', secret: 'GOCSPX-segredo-de-teste-1', volta: 'https://cvs.example.com/api/google/volta' };
  const s = await start({ anthropic: { key: '', base: '' }, google: G }, ((c: { url: string; body: string }) => {
    if (c.url === 'https://oauth2.googleapis.com/token') { const q = new URLSearchParams(c.body); if (q.get('code') === '4/teste') return json({ error: recusaChave ? 'invalid_client' : 'invalid_grant' }, 400); if (q.get('grant_type') === 'refresh_token') renovou++; return json(q.get('code') ? { access_token: 'a', refresh_token: 'segredo-refresh', scope: escopo, id_token: jwt } : { access_token: `passe${renovou}`, expires_in: 3600 }); }
    if (c.url.endsWith('/revoke')) return json({});
    if (c.url.includes('gmail.googleapis.com')) { if (recusa) { const x = recusa; recusa = null; return json(x.j, x.s); } cartas.push(Buffer.from(JSON.parse(c.body).raw, 'base64url').toString('utf8')); return json({ id: '1' }); }
    return base(c);
  }) as never);
  const post = (p: string, b: unknown = {}, method = 'POST') => s.api(p, { method, body: JSON.stringify(b) });
  const ver = async (id: string) => (await (await s.api(`/api/prospeccao/${id}`)).json()) as Busca;
  const tique = (t: number) => (s.app as unknown as { tiqueProspeccao: (t: number) => Promise<void> }).tiqueProspeccao(t);
  const entrar = async (enviar?: string) => { const r = await post('/api/prospeccao/google', { enviar }); const { url } = await r.json(); return { u: new URL(url), cookie: r.headers.get('set-cookie')!.split(';')[0] }; };
  try {
    rede.lidos.clear();
    assert.deepEqual(await (await s.api('/api/prospeccao/envio')).json(), { google: true, senha: false });
    recusaChave = true; assert.equal((await post('/api/google/testar')).status, 400, 'chave errada'); recusaChave = false;
    assert.equal((await post('/api/google/testar')).status, 200);
    const { id } = await (await post('/api/prospeccao', { tipo: 'empresa', alvo: 'Escritórios e empresas', cidade: 'Santos, SP', quantos: 10, oferta: 'fazemos sites' })).json() as Busca;
    await until(async () => (await ver(id)).etapa === 'prontos');
    await post(`/api/prospeccao/${id}/escrever`, {});
    await until(async () => (await ver(id)).etapa === 'escritos');
    // tirar uma da lista não encerra a busca
    const fora = (await ver(id)).contatos.find((c) => c.email === 'contato@duvida.com.br')!;
    assert.equal((await (await post(`/api/prospeccao/${id}/contato/${fora.id}`, { marcado: false }, 'PUT')).json() as Busca).etapa, 'escritos');

    const doGmail = (await ver(id)).contatos.find((c) => c.email === 'so@gmail.com')!; assert.equal(doGmail.motivo, 'usa Gmail ou parecido', 'faltou gente: completa com quem usa Gmail');
    await post(`/api/prospeccao/${id}/contato/${doGmail.id}`, { marcado: false }, 'PUT');
    const e1 = await entrar(id);
    assert.equal(e1.u.origin, 'https://accounts.google.com'); assert.equal(e1.u.searchParams.get('redirect_uri'), G.volta); assert.equal(e1.u.searchParams.get('access_type'), 'offline'); assert.ok(!e1.u.href.includes(G.secret));
    const st = e1.u.searchParams.get('state')!;
    // voltou por outro navegador: pede para confirmar e ainda não liga nada
    const conf = await (await fetch(`${s.url}/api/google/volta?state=${st}&code=c1`)).text();
    assert.match(conf, /Confirmar/); assert.equal((await (await s.api('/api/prospeccao')).json()).gmail, null);
    // sem a caixinha de enviar marcada
    escopo = 'openid email';
    assert.match(await (await fetch(`${s.url}/api/google/volta`, { method: 'POST', body: `state=${st}` })).text(), /caixinha/);
    assert.equal((await (await s.api('/api/prospeccao')).json()).gmail, null);
    escopo += ' https://www.googleapis.com/auth/gmail.send';
    assert.equal((await fetch(`${s.url}/api/google/volta?state=${st}&code=c1`)).status, 410, 'o pedido só vale uma vez');

    const e2 = await entrar(id);
    const ok = await fetch(`${s.url}/api/google/volta?state=${e2.u.searchParams.get('state')}&code=c2`, { headers: { cookie: e2.cookie } });
    assert.match(await ok.text(), /Gmail ligado/);
    const sit = await (await s.api('/api/prospeccao')).json();
    assert.deepEqual(sit.gmail, { email: 'loja@gmail.com' }); assert.ok(!JSON.stringify(sit).includes('refresh'));
    assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM kv').all()).includes('segredo-refresh'), 'guardada cifrada');
    // já tinha aprovado: a primeira sai sem nenhum outro toque
    await until(() => cartas.length === 1);
    assert.match(cartas[0], /From: .*<loja@gmail.com>/); assert.match(cartas[0], /List-Unsubscribe/);
    let agora = Date.now() + 200_000;
    recusa = { s: 503, j: {} }; await tique(agora);
    assert.equal((await ver(id)).etapa, 'enviando', 'Google fora do ar: espera e tenta de novo'); assert.equal(cartas.length, 1);
    recusa = { s: 401, j: {} }; await tique(agora += 200_000); assert.equal(cartas.length, 2, 'passe vencido: renova e envia');
    await tique(agora += 200_000);
    const b = await ver(id);
    assert.equal(cartas.length, 3); assert.equal(b.etapa, 'feito'); assert.equal(b.contatos.find((c) => c.id === fora.id)!.estado, 'escrito', 'a desmarcada não saiu');
    // depois de terminar, ainda dá para aprovar a que sobrou
    await post(`/api/prospeccao/${id}/contato/${fora.id}`, { marcado: true }, 'PUT');
    assert.equal((await post(`/api/prospeccao/${id}/enviar`)).status, 200); await until(() => cartas.length === 4);
    // o servidor caiu bem na hora de mandar: pode ter saído, então não manda de novo
    await until(async () => (await ver(id)).etapa === 'feito');
    const caiu = { ...(await ver(id)), etapa: 'enviando', proximoEm: 0 } as Busca & { contatos: { id: string; estado: string; saindo?: boolean }[] };
    caiu.contatos = caiu.contatos.map((c) => (c.id === fora.id ? { ...c, estado: 'fila', saindo: true } : c)) as typeof caiu.contatos;
    s.db.prepare('UPDATE prospeccao SET dados = ? WHERE id = ?').run(JSON.stringify(caiu), id);
    await tique(agora += 200_000); await tique(agora += 200_000);
    assert.equal(cartas.length, 4, 'a mesma pessoa não recebe duas vezes'); assert.equal((await ver(id)).etapa, 'feito');
    await post('/api/prospeccao/gmail', {}, 'DELETE');
    assert.equal((await (await s.api('/api/prospeccao')).json()).gmail, null);
  } finally { rede.lidos.clear(); await s.close(); }
});

test('sem a chave do Google no servidor, o app avisa em vez de abrir uma página com erro', async () => {
  const s = await start({}, () => undefined);
  try { assert.equal((await s.api('/api/prospeccao/google', { method: 'POST', body: '{}' })).status, 503); assert.equal((await (await s.api('/api/google')).json()).pronto, false); } finally { await s.close(); }
});
