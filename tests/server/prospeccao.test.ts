import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { json, start, until } from './helpers.ts';
import { ipInterno, rede } from '../../server/prospeccao.ts';
import { putState } from '../../server/state.ts';
import type { Busca } from '../../src/lib/prospeccao.ts';

process.env.NODE_ENV = 'test';
rede.esperaMs = 0;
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
    assert.deepEqual(por, { 'contato@um.com.br': 'boa', 'vendas@dois.com.br': 'boa', 'contato@mapa.com.br': 'media', 'contato@duvida.com.br': 'media', 'contato@morto.com.br': 'fora' });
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
    const n = await fim((await nova({ tipo: 'empresa', alvo: 'Hotéis e pousadas', cidade: 'Nada', quantos: 5 })).id);
    assert.equal(n.etapa, 'erro'); assert.match(n.recado, /Não achei a cidade/);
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

test('cidade pequena: primeiro as empresas da cidade pedida, depois as vizinhas com a distância', async () => {
  const visitados: string[] = [], base = mundo(visitados);
  const de = (nome: string, lat: number) => ({ ...el(nome, '', `contato@${nome.toLowerCase()}.com.br`), lat, lon: -46.35 });
  const s = await start({}, (c) => (c.url.includes('overpass') ? json({ elements: [de('Longe', -23.55), de('Vizinha', -23.75), de('Daqui', -23.95)] }) : base(c)));
  try {
    rede.lidos.clear();
    let b = await (await s.api('/api/prospeccao', { method: 'POST', body: JSON.stringify({ tipo: 'empresa', alvo: 'Escolas e cursos', cidade: 'Santos, SP', quantos: 10 }) })).json();
    for (let i = 0; i < 60 && !['prontos', 'erro'].includes(b.etapa); i++) { await new Promise((r) => setTimeout(r, 50)); b = await (await s.api(`/api/prospeccao/${b.id}`)).json(); }
    assert.deepEqual(b.contatos.map((c: { nome: string; km?: number }) => [c.nome, c.km]), [['Daqui', undefined], ['Vizinha', 22], ['Longe', 44]]);
  } finally { rede.lidos.clear(); await s.close(); }
});
