// Prospecção: acha empresas em fontes públicas, confere os e-mails, escreve uma mensagem para cada uma e envia pelo Gmail do cliente.
// Fontes: mapa aberto (OpenStreetMap) + busca na internet do Claude (com créditos). O e-mail só entra se estiver publicado pela própria empresa.
import { createHash, randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { connect, isIP } from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import nodemailer from 'nodemailer';
import { alvoDe, ALVOS, bannerValido, dominio, emailHtml, emailsDoTexto, emailValido, escolherEmail, CNAES, NOME_DIZ, sitesProvaveis, GRATIS, ideiaPadrao, lerLista, mensagemPadrao, POR_DIA, quemDe, raizDominio, regrasDaMensagem, rodape, TRABALHANDO, type Banner, type Busca, type Contato, type Ideia, type QuemEscreve, type TipoEmail } from '../src/lib/prospeccao.ts';
import { alternar, contador } from '../src/lib/umaPorEmpresa.ts';
import { dentroDe, entenderCidade, kmEntre, limpar, nomeCidade, vizinhas, type Cidade } from './cidades.ts';
import { companyContextOf } from '../src/lib/context.ts';
import { fichaTexto } from '../src/lib/atendimento.ts';
import type { Deps } from './app.ts';
import { registrarConsumo, type Uso } from './consumo.ts';
import { cifrar, decifrar } from './credenciais.ts';
import { desligarDoGoogle, enviarPeloGoogle, ErroGoogle, googlePronto, pedirConta } from './google.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { notificar } from './push.ts';
import { readState } from './state.ts';
import { view } from './docops.ts';

/** rede trocável nos testes */
export const rede = {
  enderecos: async (h: string) => (await dns.lookup(h, { all: true })).map((x) => x.address),
  temCorreio: async (d: string) => { try { return (await dns.resolveMx(d)).some((m) => m.exchange); } catch (e) { return ['ENOTFOUND', 'ENODATA', 'ESERVFAIL'].includes((e as { code?: string }).code ?? '') ? false : null; } },
  correio: { host: 'smtp.gmail.com', port: 465, secure: true },
  esperaMs: 2500,
  /** tempo para a pessoa se arrepender antes de sair o primeiro e-mail */
  folgaMs: 8000,
  /** o servidor consegue falar com o Gmail pela porta de e-mail? (servidor grátis costuma bloquear) */
  portaAberta: () => new Promise<boolean>((ok) => { const s = connect({ host: 'smtp.gmail.com', port: 465, timeout: 5000 }); const fim = (v: boolean) => { s.destroy(); ok(v); }; s.once('connect', () => fim(true)); s.once('timeout', () => fim(false)); s.once('error', () => fim(false)); }),
  mapas: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'],
  cadastro: new Map<string, { nome: string; razao: string; porte: string; sinais: string[] }[]>(),
  lidos: new Map<string, { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } }[]>(),
};
const DEFAULT_MODEL = 'claude-haiku-5-5';
const AGENTE = 'Mozilla/5.0 (compatible; BuscaDeContatos/1.0)';
const LIVRES = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com.br'];

class MapaFora extends Error {}
/** o último mapa que respondeu é o primeiro da próxima vez; a mesma busca não pergunta de novo */
let mapaBom = 0, buscasLendo = 0;
export const ipInterno = (ip: string): boolean => {
  if (isIP(ip) === 6) { const x = ip.toLowerCase(); const m = x.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? ipInterno(m[1]) : x === '::1' || x === '::' || /^(f[cd]|fe[89ab]|ff|64:ff9b|2001:db8)/.test(x); }
  const [a, b] = ip.split('.').map(Number);
  return !isIP(ip) || a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
};

/** o cadastro vem todo em maiúsculas: "CLINICA SAO JOSE LTDA" vira "Clinica Sao Jose" */
const arrumarNome = (n: string) => { const x = n.replace(/\s+(ltda|me|epp|eireli|s\/?s|s\/?a)\.?(?=\s|$)/gi, '').replace(/\s*[-–]\s*$/, '').trim(); return x === x.toUpperCase() ? x.toLowerCase().replace(/(^|[\s.&/-])(\p{L})/gu, (_, a: string, l: string) => a + l.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E) /g, (m) => m.toLowerCase()) : x; };

export function registerProspeccao(router: Router, deps: Deps) {
  const { db, config, fetch, log } = deps;
  db.exec(`CREATE TABLE IF NOT EXISTS prospeccao (id TEXT PRIMARY KEY, criada_em TEXT NOT NULL, dados TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS prospec_email (email TEXT PRIMARY KEY, dia TEXT, sair INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
  const cofre = () => config.cofre ?? config.token;
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const vivas = new Map<string, Busca>();
  const salvar = (b: Busca) => { db.prepare('INSERT INTO prospeccao (id, criada_em, dados) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados').run(b.id, b.criadaEm, JSON.stringify(b)); };
  const ler = (id: string): Busca => {
    const v = vivas.get(id);
    if (v) return v;
    const r = db.prepare('SELECT dados FROM prospeccao WHERE id = ?').get(id) as { dados: string } | undefined;
    if (!r) throw new HttpError(404, 'Esta busca não existe mais.');
    const b = JSON.parse(r.dados) as Busca;
    // o servidor reiniciou no meio: volta para um ponto seguro, sem perder o que já achou
    if (TRABALHANDO.includes(b.etapa)) {
      if (b.etapa === 'escrevendo') b.etapa = 'prontos';
      else { b.etapa = 'erro'; b.recado = 'A busca foi interrompida. Toque em Procurar de novo.'; }
    }
    vivas.set(id, b);
    return b;
  };
  const quem = (): QuemEscreve => { const v = view(readState(db).data ?? {}); return quemDe(v.company, v.atendimento?.ficha, config.cliente?.nome); };
  const kv = (k: string) => (db.prepare('SELECT valor FROM kv WHERE chave = ?').get(k) as { valor: string } | undefined)?.valor;
  const guardar = (k: string, v: string) => { db.prepare('INSERT INTO kv (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor').run(k, v); };
  const banner = (): Banner | null => { try { return JSON.parse(kv('prospec-banner') ?? 'null') as Banner | null; } catch { return null; } };
  type Conta = { email: string; senha?: string; refresh?: string };
  const gmail = (): Conta | null => {
    const r = db.prepare("SELECT valor FROM kv WHERE chave = 'gmail'").get() as { valor: string } | undefined;
    try { return r ? JSON.parse(decifrar(cofre(), r.valor) ?? 'null') : null; } catch { return null; }
  };
  const enviadosHoje = () => (db.prepare('SELECT COUNT(*) n FROM prospec_email WHERE dia = ?').get(hoje()) as { n: number }).n;
  const jaConhece = (e: string) => !!db.prepare('SELECT 1 FROM prospec_email WHERE email = ?').get(e);
  const pediuSair = (e: string) => !!db.prepare('SELECT 1 FROM prospec_email WHERE email = ? AND sair = 1').get(e);
  const passo = (b: Busca, p: Partial<Busca>) => { Object.assign(b, p); salvar(b); };

  // ---------------- leitura segura de páginas públicas ----------------
  async function pagina(endereco: string, max = 400_000): Promise<{ url: string; html: string } | null> {
    let url: URL;
    try { url = new URL(endereco); } catch { return null; }
    for (let salto = 0; salto < 4; salto++) {
      if (!/^https?:$/.test(url.protocol) || (url.port && !['80', '443'].includes(url.port)) || url.username) return null;
      const h = url.hostname.replace(/^\[|\]$/g, '');
      const ips = isIP(h) ? [h] : await rede.enderecos(h).catch(() => []);
      if (!ips.length || ips.some(ipInterno)) return null; // nunca entra na rede interna do servidor
      let r: Response;
      try { r = await fetch(url.toString(), { redirect: 'manual', headers: { 'User-Agent': AGENTE, Accept: 'text/html,text/plain', 'Accept-Language': 'pt-BR' }, signal: AbortSignal.timeout(8000) }); } catch { return null; }
      if (r.status >= 300 && r.status < 400) { const l = r.headers.get('location'); if (!l) return null; try { url = new URL(l, url); } catch { return null; } continue; }
      if (!r.ok || !/text\/|xhtml/.test(r.headers.get('content-type') ?? 'text/html') || !r.body) return null;
      const leitor = r.body.getReader(), partes: Uint8Array[] = [];
      let n = 0;
      try { while (n < max) { const { done, value } = await leitor.read(); if (done) break; partes.push(value); n += value.length; } } catch { /* fica com o que veio */ }
      void leitor.cancel().catch(() => undefined);
      return { url: url.toString(), html: Buffer.concat(partes).toString('utf8').replace(/data:[a-z/+-]{3,40};base64,[a-z0-9+/=]+/gi, '') };
    }
    return null;
  }
  /** o site pede para robôs não entrarem? então não entra */
  async function podeLer(site: string): Promise<boolean> {
    const r = await pagina(new URL('/robots.txt', site).toString(), 40_000);
    if (!r || /<html/i.test(r.html)) return true;
    let vale = false;
    for (const l of r.html.split(/\r?\n/)) { const [k, ...v] = l.split('#')[0].split(':'); const x = v.join(':').trim(); if (/^user-agent$/i.test(k.trim())) vale = x === '*'; else if (vale && /^disallow$/i.test(k.trim()) && x === '/') return false; }
    return true;
  }
  const limpo = (t: string) => t.replace(/<[^<>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&[a-z]+;|&#\d+;/gi, ' ').replace(/\s+/g, ' ').trim();
  async function lerSite(site: string): Promise<{ emails: string[]; sobre: string; texto: string } | null> {
    if (!(await podeLer(site))) return null;
    const p = await pagina(site);
    if (!p) return null;
    let emails = emailsDoTexto(p.html), texto = p.html;
    const topo = p.html.slice(0, 60_000);
    const sobre = limpo((topo.match(/<meta[^<>]{1,300}name=["']description["'][^<>]{0,300}content=["']([^"']{10,400})/i) ?? topo.match(/<title[^<>]{0,200}>([^<]{4,200})/i))?.[1] ?? '').slice(0, 220);
    if (!emails.length) {
      const links = [...p.html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => m[1]).filter((h) => /contat|contact|fale|atendimento|sobre/i.test(h) && !/^(mailto|tel|whatsapp|javascript)/i.test(h));
      for (const l of [...new Set(links)].slice(0, 2)) {
        let u = ''; try { const x = new URL(l, p.url); if (raizDominio(x.hostname) === raizDominio(new URL(p.url).hostname)) u = x.toString(); } catch { /* link quebrado */ }
        const c = u ? await pagina(u) : null;
        if (c) { emails = emailsDoTexto(c.html); texto += c.html; }
        if (emails.length) break;
      }
    }
    return { emails, sobre, texto };
  }

  // ---------------- onde procurar ----------------
  const PERTO_KM = 15;
  interface Achado { nome: string; site: string; emails: string[]; ramo: string; km?: number; marca?: string; /** veio da internet: falta confirmar a cidade */ conferir?: boolean; /** sem site no mapa: endereços prováveis pelo nome */ provaveis?: string[]; /** CNPJ e telefone do cadastro: se aparecem na página, o site é mesmo dela */ sinais?: string[] }
  type Lugar = { boundingbox?: string[]; geojson?: { type?: string; coordinates?: unknown }; address?: Record<string, string> };
  const nominatim = async (caminho: string, p: Record<string, string>): Promise<Lugar[]> => { const r = await fetch(`https://nominatim.openstreetmap.org/${caminho}?${new URLSearchParams({ ...p, format: 'json' })}`, { headers: { 'User-Agent': AGENTE, 'Accept-Language': 'pt-BR' }, signal: AbortSignal.timeout(12_000) }); return r.ok ? ((await r.json()) as Lugar[]) : []; };
  const contornos = new Map<string, Lugar>();
  /** a cidade de verdade: nossa lista entende erro de escrita; bairro ou lugar que não está nela, o mapa responde */
  async function acharCidade(texto: string): Promise<Cidade | null> {
    const uf = view(readState(db).data ?? {}).company?.uf ?? '', e = entenderCidade(texto, uf);
    if (e.certeza === 'certa') return e.lista[0];
    if (!e.lista.length) try {
      const a = (await nominatim('search', { q: `${texto}, Brasil`, limit: '1', countrycodes: 'br', addressdetails: '1' }))[0]?.address;
      const c = a && entenderCidade(`${a.city ?? a.town ?? a.municipality ?? a.village ?? ''}, ${(a['ISO3166-2-lvl4'] ?? '').slice(3)}`, uf);
      if (c && c.certeza !== 'nenhuma') return c.lista[0];
    } catch (x) { log('prospeccao', `Cidade: ${(x as Error).message}`); }
    return e.lista[0] ?? null;
  }
  async function noMapa(b: Busca, cid: Cidade): Promise<Achado[]> {
    let lugar = contornos.get(cid.osm);
    if (!lugar) {
      lugar = (await nominatim('lookup', { osm_ids: `R${cid.osm}`, polygon_geojson: '1', polygon_threshold: '0.001' }).catch(() => []))[0];
      if (lugar?.boundingbox) { if (contornos.size > 40) contornos.clear(); contornos.set(cid.osm, lugar); }
    }
    // sem o contorno (mapa ocupado): uma caixa em volta do centro da cidade
    const meia = cid.pop > 1_000_000 ? 0.2 : cid.pop > 200_000 ? 0.12 : 0.08;
    let [s, n, o, l] = lugar?.boundingbox?.map(Number) ?? [cid.lat - meia, cid.lat + meia, cid.lon - meia, cid.lon + meia];
    const longe = b.vizinhas ? 0.22 : 0; s -= longe; n += longe; o -= longe; l += longe;
    const alvo = alvoDe(b.alvo);
    const termo = b.alvo.replace(/[^\p{L}\d ]/gu, '').trim().split(/\s+/).filter((x) => x.length > 3).slice(0, 3).join('|');
    const filtros = alvo ? alvo.osm : termo ? [`["name"~"${termo}",i]`] : ALVOS[0].osm;
    type Ponto = { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } };
    const km = (p: Ponto) => { const a = p.lat ?? p.center?.lat, c = p.lon ?? p.center?.lon; return a === undefined || c === undefined ? 0 : Math.round(kmEntre(cid, { lat: a, lon: c })); };
    const aqui = (p: Ponto) => { const a = p.lat ?? p.center?.lat, c = p.lon ?? p.center?.lon; return a === undefined || c === undefined || dentroDe(lugar?.geojson, a, c); };
    const consultar = async (voltas: number): Promise<Ponto[] | null> => {
      const caixa = `(${[s, o, n, l].map((x) => x.toFixed(4)).join(',')})`;
      const nomeDiz = alvo && NOME_DIZ[alvo.id], todos = nomeDiz ? [...filtros, `["name"~"${nomeDiz}",i]`] : filtros;
      // primeiro quem já tem contato no mapa; depois quem só tem o nome (o site é descoberto e conferido na hora de ler)
      const q = `[out:json][timeout:25];(${todos.map((f) => `nwr${f}[~"^(contact:)?(email|website)$"~"."]${caixa};`).join('')});out tags center 400;(${todos.map((f) => `nwr${f}["name"][!"website"][!"contact:website"][!"email"][!"contact:email"]${caixa};`).join('')});out tags center 300;`;
      // três endereços públicos do mesmo mapa; cheio ou fora do ar, tenta o próximo (até duas voltas)
      const guardado = rede.lidos.get(q);
      if (guardado) return guardado;
      for (let v = 0; v < rede.mapas.length * voltas; v++) {
        if (b.etapa !== 'procurando') return null; // a pessoa cancelou
        if (v && v % rede.mapas.length === 0) await new Promise((r) => setTimeout(r, rede.esperaMs * 6)); // todos cheios: respira e tenta de novo sozinho
        const base = rede.mapas[(mapaBom + v) % rede.mapas.length];
        try {
          const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': AGENTE }, body: new URLSearchParams({ data: q }).toString(), signal: AbortSignal.timeout(28_000) });
          const j = r.ok ? ((await r.json()) as { elements?: Ponto[]; remark?: string }) : null;
          if (j?.elements && !(j.remark && !j.elements.length)) {
            mapaBom = (mapaBom + v) % rede.mapas.length;
            if (rede.lidos.size > 100) rede.lidos.clear();
            if (j.elements.length) rede.lidos.set(q, j.elements);
            return j.elements;
          }
          log('prospeccao', `Mapa ${new URL(base).hostname}: ${r.status} ${j?.remark ?? ''}`.slice(0, 200));
        } catch (e) { log('prospeccao', `Mapa ${new URL(base).hostname}: ${(e as Error).message}`); }
        await new Promise((r) => setTimeout(r, rede.esperaMs));
      }
      return null;
    };
    const tudo = await consultar(4);
    if (!tudo) throw new MapaFora('fora do ar');
    const el = b.vizinhas ? tudo : tudo.filter(aqui); // sem pedir as vizinhas, só entra quem fica dentro da cidade
    return el.map((p) => {
      const t = p.tags ?? {};
      const site = (t.website || t['contact:website'] || '').split(';')[0].trim();
      return { nome: (t.name || t.brand || '').slice(0, 80), site: site && !/(facebook|instagram|wa\.me|whatsapp|linktr)/i.test(site) ? (/^https?:/i.test(site) ? site : `http://${site}`) : '', emails: emailsDoTexto(`${t.email ?? ''} ${t['contact:email'] ?? ''}`), ramo: alvo?.nome ?? b.alvo, km: aqui(p) ? 0 : Math.max(1, km(p)), marca: (t.brand ?? '').slice(0, 60) };
    }).map((x): Achado => (x.site || x.emails.length ? x : { ...x, provaveis: sitesProvaveis(x.nome, alvo?.id ?? '') })).filter((x) => x.nome && (x.site || x.emails.length || x.provaveis?.length));
  }
  /** cadastro aberto do CNPJ (Receita Federal, pelo projeto Minha Receita): só empresas ativas, sem MEI. Ele não traz e-mail; o e-mail é lido no site da própria empresa. */
  async function noCadastro(b: Busca, cid: Cidade): Promise<Achado[]> {
    const alvo = alvoDe(b.alvo), cnae = alvo && CNAES[alvo.id];
    if (!cnae || !cid.ibge) return [];
    const lugares = [cid, ...(b.vizinhas ? vizinhas(cid).slice(0, 4) : [])], saida: Achado[] = [];
    for (const c of lugares) {
      const q = new URLSearchParams({ municipio: c.ibge, cnae_fiscal: cnae, limit: '500' }).toString();
      let lista = rede.cadastro.get(q);
      if (!lista) {
        const r = await fetch(`https://minhareceita.org/?${q}`, { headers: { 'User-Agent': AGENTE, Accept: 'application/json' }, signal: AbortSignal.timeout(40_000) });
        if (!r.ok) throw new Error(`cadastro respondeu ${r.status}`);
        type Ficha = { cnpj?: string; razao_social?: string; nome_fantasia?: string; descricao_situacao_cadastral?: string; opcao_pelo_mei?: boolean | null; ddd_telefone_1?: string; porte?: string };
        lista = ((await r.json()) as { data?: Ficha[] }).data?.filter((x) => x.descricao_situacao_cadastral === 'ATIVA' && !x.opcao_pelo_mei).map((x) => ({
          nome: (x.nome_fantasia || x.razao_social || '').slice(0, 80), razao: (x.razao_social ?? '').slice(0, 120), porte: x.porte ?? '', sinais: [String(x.cnpj ?? ''), String(x.ddd_telefone_1 ?? '').replace(/\D/g, '').slice(-8)].filter((s) => s.length >= 8),
        })) ?? [];
        if (rede.cadastro.size > 30) rede.cadastro.clear();
        rede.cadastro.set(q, lista);
      }
      // quem tem nome de fantasia e não é das menores costuma ter site: vai na frente
      const peso = (x: { nome: string; razao: string; porte: string }) => (x.nome !== x.razao ? 2 : 0) + (/DEMAIS|PEQUENO/.test(x.porte) ? 1 : 0);
      for (const x of [...lista].sort((a, z) => peso(z) - peso(a))) {
        const provaveis = [...new Set([...sitesProvaveis(x.nome, alvo.id).slice(0, 3), ...sitesProvaveis(x.razao, alvo.id).slice(0, 2)])];
        if (provaveis.length) saida.push({ nome: arrumarNome(x.nome), site: '', emails: [], ramo: alvo.nome, provaveis, sinais: x.sinais, km: c === cid ? 0 : Math.max(1, Math.round(kmEntre(cid, c))) });
      }
    }
    return saida;
  }
  /** a busca na internet do Claude só traz nomes e sites; o e-mail é lido no site da própria empresa */
  async function naInternet(b: Busca, cid: Cidade): Promise<Achado[]> {
    if (!config.anthropic.key) return [];
    const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch, maxRetries: 1, timeout: 90_000 });
    const r = await client.messages.create({
      model: DEFAULT_MODEL, max_tokens: 6000,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5, user_location: { type: 'approximate', country: 'BR' } }] as never,
      messages: [{ role: 'user', content: `Procure na internet empresas reais do tipo "${b.alvo}" que ficam em ${nomeCidade(cid)}${b.vizinhas ? ` ou nas cidades vizinhas (${vizinhas(cid).slice(0, 6).map((x) => x.nome).join(', ')})` : `, dentro desta cidade e não em outra`}${b.tipo === 'gmail' ? ', de preferência pequenas, que divulgam um e-mail do Gmail' : ', com site próprio'}. Quero empresas DIFERENTES: no máximo 2 unidades da mesma empresa, rede ou franquia, e só depois de listar todas as outras. Faça buscas diferentes (centro, bairros, tipos de serviço) para achar o máximo que puder, até ${b.quantos * 2}.\nResponda SÓ com uma lista, uma empresa por linha, no formato: nome | endereço do site da própria empresa. Não use portais, guias, redes sociais nem empresas que você não viu nos resultados.` }],
    });
    registrarConsumo(db, 'prospec-busca', r.model, r.usage as Uso);
    const buscas = (r.usage as { server_tool_use?: { web_search_requests?: number } | null }).server_tool_use?.web_search_requests ?? 0;
    if (buscas) registrarConsumo(db, 'prospec-busca', 'busca-web', { output_tokens: buscas });
    const texto = r.content.map((x) => (x.type === 'text' ? x.text : '')).join('\n');
    return texto.split('\n').map((l) => l.match(/^[\s\d.*-]*(.{2,80}?)\s*\|\s*<?((?:https?:\/\/)?[a-z0-9][^\s|>]+\.[^\s|>]+)/i)).filter((m): m is RegExpMatchArray => !!m).map((m) => ({ nome: m[1].replace(/\*+/g, '').trim(), site: /^https?:/i.test(m[2]) ? m[2] : `https://${m[2]}`, emails: [], ramo: alvoDe(b.alvo)?.nome ?? b.alvo, conferir: true }));
  }

  /** abre os endereços prováveis e só aceita o que fala da cidade pedida */
  async function descobrirSite(x: Achado, cidades: string[]): Promise<{ site: string; lido: NonNullable<Awaited<ReturnType<typeof lerSite>>> } | null> {
    const vivos = await Promise.all((x.provaveis ?? []).map(async (d) => ((await rede.enderecos(d).catch(() => [])).length ? d : '')));
    for (const d of vivos.filter(Boolean).slice(0, 3)) {
      const lido = await lerSite(`https://${d}`).catch(() => null) ?? await lerSite(`http://${d}`).catch(() => null);
      if (!lido) continue;
      const dito = ` ${limpar(lido.texto.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^<>]+>/g, ' '))} `;
      const numeros = lido.texto.replace(/[\s().\/-]/g, '');
      if (cidades.some((c) => dito.includes(c)) || x.sinais?.some((n) => numeros.includes(n))) return { site: `https://${d}`, lido };
    }
    return null;
  }

  /** confere se dá para confiar no e-mail, sem prometer entrega */
  const correio = new Map<string, Promise<boolean | null>>();
  async function peneirar(email: string, noSite: boolean, site: string, daLista: boolean): Promise<{ chance: Contato['chance']; motivo: string }> {
    if (!emailValido(email)) return { chance: 'fora', motivo: 'endereço escrito errado' };
    if (pediuSair(email)) return { chance: 'fora', motivo: 'pediu para não receber' };
    if (jaConhece(email)) return { chance: 'fora', motivo: 'você já escreveu para este' };
    const d = dominio(email);
    if (!correio.has(d)) correio.set(d, LIVRES.includes(d) ? Promise.resolve(true) : rede.temCorreio(d));
    const mx = await correio.get(d);
    if (mx === false) return { chance: 'fora', motivo: 'este endereço não recebe e-mail' };
    if (mx === null) { correio.delete(d); return { chance: 'media', motivo: 'não deu para confirmar agora' }; }
    let host = ''; try { host = raizDominio(new URL(site).hostname); } catch { /* sem site */ }
    if (daLista) return { chance: 'boa', motivo: 'recebe e-mail e já te conhece' };
    if (noSite && (raizDominio(d) === host || GRATIS.test(d))) return { chance: 'boa', motivo: 'está no site da empresa e recebe e-mail' };
    return { chance: 'media', motivo: noSite ? 'está no site, mas é de outro endereço' : 'está no mapa público e recebe e-mail' };
  }

  async function procurar(b: Busca, lista: { nome: string; email: string }[]) {
    try {
      const contatos: Contato[] = [], usados = new Set<string>();
      const cid = b.tipo === 'lista' ? null : await acharCidade(b.cidade), nomes = cid ? [cid.nome, ...vizinhas(cid).map((x) => x.nome)] : [], porEmpresa = contador(nomes);
      const por = async (nome: string, email: string, site: string, ramo: string, sobre: string, noSite: boolean, daLista = false, km = 0, semCerteza = false, marca = '', outro = '') => {
        if (usados.has(email)) return; usados.add(email);
        const p = await peneirar(email, noSite, site, daLista), dela = { nome, site, emails: [email], marca };
        if (!daLista && p.chance !== 'fora') { if (!porEmpresa.cabe(dela)) return; porEmpresa.mais(dela); } // no máximo 2 da mesma empresa
        if (semCerteza && p.chance === 'boa') { p.chance = 'media'; p.motivo = `não confirmei se fica em ${cid?.nome ?? b.cidade}`; }
        if (outro && p.chance !== 'fora') { p.chance = 'media'; p.motivo = outro; }
        contatos.push({ id: randomBytes(5).toString('hex'), nome, email, site, ramo, sobre, ...p, marcado: p.chance !== 'fora', assunto: '', texto: '', estado: 'novo', ...(km >= PERTO_KM ? { km } : {}) });
        b.achados = contatos.filter((c) => c.chance !== 'fora').length;
      };
      if (b.tipo === 'lista') {
        passo(b, { etapa: 'peneirando', progresso: 40, vistos: lista.length, restaS: 5 });
        for (const x of lista) await por(x.nome, x.email, '', '', '', false, true);
      } else {
        if (!cid) throw new HttpError(422, `Não achei a cidade "${b.cidade}". Confira o nome, ex.: Santos, SP.`);
        b.cidade = nomeCidade(cid);
        const inicio = Date.now(), noNome = nomes.map((x) => ` ${limpar(x)} `);
        let mapaFora = false;
        const partes = await Promise.all([
          noMapa(b, cid).catch((e) => { if (e instanceof HttpError) throw e; mapaFora = true; log('prospeccao', `Mapa: ${(e as Error).message}`); return [] as Achado[]; }),
          noCadastro(b, cid).catch((e) => { log('prospeccao', `Cadastro: ${(e as Error).message}`); return [] as Achado[]; }),
          naInternet(b, cid).catch((e) => { log('prospeccao', `Busca na internet: ${(e as Error).message}`); return [] as Achado[]; }),
        ]);
        const faixa = (x: Achado) => Math.floor((x.km ?? 0) / PERTO_KM); // primeiro a cidade pedida, depois as vizinhas, da mais perto para a mais longe
        const unicos = new Set<string>(), juntos: Achado[] = [];
        for (const x of [...partes[2], ...[...partes[0], ...partes[1]].sort((a, c) => faixa(a) - faixa(c) || Number(!!a.provaveis) - Number(!!c.provaveis) || c.emails.length - a.emails.length)]) {
          let k = ''; try { if (x.site) k = new URL(x.site).hostname.replace(/^www\./, ''); } catch { x.site = ''; }
          k = `${k}|${limpar(x.nome)}`; if (unicos.has(k)) continue; unicos.add(k); juntos.push(x);
        }
        const achados = alternar(juntos, nomes); // uma de cada empresa primeiro; a segunda unidade só depois de todas
        if (!achados.length) return passo(b, { etapa: 'erro', recado: mapaFora ? 'O mapa de empresas está cheio agora. Espere um minuto e toque em Procurar de novo.' : `Não achei ${b.alvo.toLowerCase()} com e-mail público em ${b.cidade}. ${b.vizinhas ? 'Tente outro público ou uma cidade maior por perto.' : 'Quer que eu olhe também as cidades vizinhas?'}`, poucos: !mapaFora && !b.vizinhas, restaS: 0 });
        passo(b, { etapa: 'lendo', progresso: 30, vistos: 0 });
        const fila = achados.slice(0, 500), outroTipo: { x: Achado; email: string; sobre: string; noSite: boolean }[] = [];
        const bons = () => contatos.filter((c) => c.chance !== 'fora').length;
        let feitos = 0;
        const ler1 = async () => {
          for (;;) {
            const x = fila.shift();
            await new Promise((r) => setImmediate(r)); // deixa o Joe responder entre um site e outro
            if (!x || bons() >= b.quantos || Date.now() - inicio > 200_000 || b.etapa !== 'lendo') return;
            const achou = x.provaveis ? await descobrirSite(x, b.vizinhas ? noNome : noNome.slice(0, 1)) : null;
            if (achou) x.site = achou.site;
            const s = achou ? achou.lido : x.site ? await lerSite(x.site).catch(() => null) : null;
            const livres = (l: string[]) => l.filter((e) => !usados.has(e)); // a segunda unidade usa outro e-mail do mesmo site
            const doSite = s ? escolherEmail(livres(s.emails), x.site, b.tipo) : '', doMapa = escolherEmail(livres(x.emails), x.site, b.tipo);
            const dito = s && x.conferir ? ` ${limpar(s.texto.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^<>]+>/g, ' '))} ` : '';
            if (doSite || doMapa) await por(x.nome, doSite || doMapa, x.site, x.ramo, s?.sobre ?? '', !!doSite, false, x.km, !!x.conferir && !(b.vizinhas ? noNome : noNome.slice(0, 1)).some((c) => dito.includes(c)), x.marca);
            else if (!x.conferir && b.tipo === 'empresa') { const outro: TipoEmail = 'gmail', a = s ? escolherEmail(s.emails, x.site, outro) : '', e = a || escolherEmail(x.emails, x.site, outro); if (e) outroTipo.push({ x, email: e, sobre: s?.sobre ?? '', noSite: !!a }); }
            feitos++;
            const parte = Math.max(feitos / (feitos + fila.length), bons() / b.quantos), ritmo = (Date.now() - inicio) / 1000 / Math.max(1, feitos);
            Object.assign(b, { vistos: feitos, progresso: Math.round(30 + 60 * Math.min(1, parte)), restaS: Math.max(5, Math.round(Math.min(fila.length, ((b.quantos - bons()) * feitos) / Math.max(1, bons())) * ritmo)) });
            if (feitos % 5 === 0) salvar(b);
          }
        };
        buscasLendo++;
        try { await Promise.all(Array.from({ length: buscasLendo > 1 ? 4 : 10 }, ler1)); } finally { buscasLendo--; } // várias buscas juntas: cada uma vai mais devagar
        // faltou gente? completa com quem usa o outro tipo de e-mail, em vez de devolver a lista vazia
        for (const o of outroTipo) { if (bons() >= b.quantos || (b.etapa as string) === 'erro') break; await por(o.x.nome, o.email, o.x.site, o.x.ramo, o.sobre, o.noSite, false, o.x.km, false, o.x.marca, 'usa Gmail ou parecido'); }
      }
      if ((b.etapa as string) === 'erro') return;
      passo(b, { etapa: 'peneirando', progresso: 94, restaS: 3 });
      await new Promise((r) => setTimeout(r, rede.esperaMs)); // tempo de a pessoa ver o que está acontecendo
      const ordem = { boa: 0, media: 1, fora: 2 };
      contatos.sort((a, c) => ordem[a.chance] - ordem[c.chance] || (a.km ?? 0) - (c.km ?? 0));
      const bonsTodos = contatos.filter((c) => c.chance !== 'fora');
      const servem = (b.tipo === 'lista' ? bonsTodos : alternar(bonsTodos.map((c) => ({ ...c, emails: [c.email] })), nomes).map(({ emails: _e, ...c }) => c as Contato)).slice(0, b.quantos), fora = contatos.filter((c) => c.chance === 'fora');
      if (!servem.length) return passo(b, { etapa: 'erro', contatos: fora, recado: b.tipo === 'lista' ? 'Nenhum e-mail da lista pode receber agora. Confira se estão escritos certos.' : `Achei empresas, mas nenhuma divulga e-mail no site. Tente outro público.`, poucos: b.tipo !== 'lista' && !b.vizinhas, restaS: 0 });
      passo(b, { etapa: 'prontos', progresso: 100, restaS: 0, contatos: [...servem, ...fora], achados: servem.length, recado: '', poucos: b.tipo !== 'lista' && !b.vizinhas && servem.length < b.quantos * 0.6 });
      log('prospeccao', `${servem.length} contatos encontrados (${b.alvo || 'lista'}), ${b.vistos ?? 0} empresas olhadas.`);
      void notificar(deps, `🔎 ${servem.length} contatos encontrados`, 'Toque para escolher e escrever as mensagens.', '#/prospeccao');
    } catch (e) {
      if (!(e instanceof HttpError)) log('prospeccao', `Falha: ${(e as Error).message}`);
      passo(b, { etapa: 'erro', restaS: 0, recado: e instanceof HttpError ? e.message : 'A busca falhou no meio. Tente de novo em instantes.' });
    }
  }

  /** o que oferecer e para quem, tirado do que a empresa contou no começo (áudio). Só pergunta de novo à IA se a empresa mudou. */
  async function ideia(): Promise<Ideia> {
    const v = view(readState(db).data ?? {}), q = quem(), padrao = ideiaPadrao(q, v.company?.sobre ?? '');
    const conta = companyContextOf(v.company, fichaTexto(v.atendimento));
    if (!config.anthropic.key || !q.oferta || conta.length < 120) return padrao;
    const marca = createHash('sha256').update(conta).digest('hex').slice(0, 24);
    try { const g = JSON.parse(kv('prospec-ideia') ?? 'null') as { marca: string; ideia: Ideia } | null; if (g?.marca === marca) return g.ideia; } catch { /* pergunta de novo */ }
    try {
      const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch, maxRetries: 0, timeout: 20_000 });
      const r = await client.beta.messages.create({
        model: DEFAULT_MODEL, max_tokens: 1200,
        system: [{ type: 'text', text: `Você ajuda o dono de uma empresa brasileira a achar clientes que são outras empresas. Leia o que o dono contou e responda:\n- oferta: o que a empresa oferece para outros negócios, em uma frase de até 25 palavras, na primeira pessoa do plural ("Entregamos…"). Só o que o dono contou, sem preço e sem elogio.\n- alvos: os 4 públicos da lista que mais têm motivo para contratar isso, do melhor para o pior. Não escolha concorrentes diretos. Em cada um, porque: até 14 palavras, simples, dizendo por que esse público precisa disso.` }],
        messages: [{ role: 'user', content: `O que o dono contou:\n${conta}\n\nPúblicos possíveis: ${ALVOS.map((a) => a.nome).join('; ')}` }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { oferta: { type: 'string' }, alvos: { type: 'array', items: { type: 'object', properties: { nome: { type: 'string', enum: ALVOS.map((a) => a.nome) }, porque: { type: 'string' } }, required: ['nome', 'porque'], additionalProperties: false } } }, required: ['oferta', 'alvos'], additionalProperties: false } } },
      } as never) as unknown as { model: string; usage: Uso; content: { type: string; text?: string }[] };
      registrarConsumo(db, 'prospec-ideia', r.model, r.usage);
      const x = JSON.parse(r.content.map((y) => y.text ?? '').join('')) as Ideia;
      const alvos = x.alvos.filter((a, i, l) => alvoDe(a.nome)?.nome === a.nome && l.findIndex((y) => y.nome === a.nome) === i).slice(0, 4).map((a) => ({ nome: a.nome, porque: a.porque.trim().slice(0, 140) }));
      if (!x.oferta?.trim() || !alvos.length) return padrao;
      const pronta = { oferta: x.oferta.trim().slice(0, 300), alvos };
      guardar('prospec-ideia', JSON.stringify({ marca, ideia: pronta }));
      return pronta;
    } catch (e) { log('prospeccao', `Ideia: ${(e as Error).message}`); return padrao; }
  }

  const LOTE = 4, JUNTOS = 3;
  /** quanto demora para escrever n mensagens, em segundos */
  const tempoEscrever = (n: number) => (config.anthropic.key ? Math.ceil(n / LOTE / JUNTOS) * 14 : 4 + Math.ceil(n / LOTE / JUNTOS));
  async function escrever(b: Busca) {
    const q = quem(), alvo = b.contatos.filter((c) => c.marcado && c.estado === 'novo');
    const v = view(readState(db).data ?? {});
    const lotes = Array.from({ length: Math.ceil(alvo.length / LOTE) }, (_, i) => alvo.slice(i * LOTE, i * LOTE + LOTE));
    let feitos = 0;
    const um = async (lote: Contato[]) => {
      let prontos: { id: string; assunto: string; texto: string }[] = [];
      if (config.anthropic.key) {
        try {
          const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch, maxRetries: 1, timeout: 90_000 });
          const r = await client.beta.messages.create({
            model: DEFAULT_MODEL, max_tokens: 6000,
            system: [{ type: 'text', text: `Você escreve o primeiro e-mail comercial de uma empresa brasileira para possíveis clientes.\n\n## Quem escreve\n${companyContextOf(v.company, fichaTexto(v.atendimento))}\n\n${regrasDaMensagem(b.oferta, b.tipo)}` }],
            messages: [{ role: 'user', content: `Contatos${b.tipo === 'lista' ? ' (pessoas que já conhecem a empresa)' : ''}:\n${JSON.stringify(lote.map((c) => ({ id: c.id, nome: c.nome, ramo: c.ramo, site_diz: c.sobre })), null, 1)}` }],
            output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { emails: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, assunto: { type: 'string' }, texto: { type: 'string' } }, required: ['id', 'assunto', 'texto'], additionalProperties: false } } }, required: ['emails'], additionalProperties: false } } },
          } as never) as unknown as { model: string; usage: Uso; content: { type: string; text?: string }[] };
          registrarConsumo(db, 'prospec-mensagem', r.model, r.usage);
          prontos = (JSON.parse(r.content.map((x) => x.text ?? '').join('')) as { emails: typeof prontos }).emails ?? [];
        } catch (e) { log('prospeccao', `Mensagens: ${(e as Error).message}`); }
      } else await new Promise((r) => setTimeout(r, rede.esperaMs / 2));
      for (const c of lote) {
        const p = prontos.find((x) => x.id === c.id), padrao = mensagemPadrao(c, q, b.oferta, b.tipo);
        c.assunto = (p?.assunto ?? '').replace(/\s+/g, ' ').trim().slice(0, 90) || padrao.assunto;
        c.texto = (p?.texto ?? '').trim().slice(0, 2500) || padrao.texto;
        c.estado = 'escrito';
      }
      feitos += lote.length;
      passo(b, { progresso: Math.round((feitos / alvo.length) * 100), restaS: tempoEscrever(alvo.length - feitos) });
    };
    const fila = [...lotes];
    await Promise.all(Array.from({ length: JUNTOS }, async () => { for (let l = fila.shift(); l; l = fila.shift()) await um(l); }));
    passo(b, { etapa: 'escritos', progresso: 100, restaS: 0 });
  }

  // ---------------- envio pelo Gmail ----------------
  const transporte = (g: { email: string; senha: string }) => nodemailer.createTransport({ ...rede.correio, auth: { user: g.email, pass: g.senha }, connectionTimeout: 12_000, greetingTimeout: 12_000, socketTimeout: 20_000, tls: rede.correio.host === 'smtp.gmail.com' ? undefined : { rejectUnauthorized: false } });
  const problema = (e: unknown): { texto: string; parar: boolean } => {
    const x = e as { code?: string; responseCode?: number };
    if (x.code === 'EAUTH' || x.responseCode === 535 || x.responseCode === 534) return { texto: 'O Gmail não aceitou a senha de app. Confira as 16 letras ou crie outra.', parar: true };
    if (['ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ECONNECTION', 'EDNS', 'ENETUNREACH'].includes(x.code ?? '')) return { texto: 'O servidor não conseguiu falar com o Gmail. No servidor grátis esse envio é bloqueado; use o botão Entrar com o Google.', parar: true };
    if (x.responseCode === 550 && /limit|quota/i.test(String((e as Error).message))) return { texto: 'O Gmail avisou que o limite de envios do dia acabou. Continua amanhã.', parar: true };
    return { texto: 'O Gmail recusou este endereço.', parar: false };
  };
  let enviando = false;
  /** a cada volta manda no máximo um e-mail por busca, com intervalo: rápido demais o Gmail trata como spam */
  async function tique(agora = Date.now()) {
    if (enviando) return;
    enviando = true;
    try {
      const linhas = db.prepare("SELECT id FROM prospeccao WHERE dados LIKE '%\"etapa\":\"enviando\"%'").all() as { id: string }[];
      for (const { id } of linhas) {
        const b = ler(id);
        if (b.etapa !== 'enviando' || (b.proximoEm ?? 0) > agora) continue;
        const c = b.contatos.find((x) => x.estado === 'fila'), g = gmail();
        if (!c) { terminar(b); continue; }
        if (!g) { passo(b, { etapa: 'escritos', recado: 'Conecte o Gmail para continuar.' }); continue; }
        if (enviadosHoje() >= POR_DIA) { const d = new Date(agora); d.setHours(24, 5 + 60 * 8, 0, 0); passo(b, { proximoEm: d.getTime(), recado: `Já foram ${POR_DIA} hoje. Continuo amanhã de manhã, para o Gmail não bloquear você.` }); continue; }
        // o servidor caiu bem na hora deste: pode ter saído. Melhor não mandar duas vezes para a mesma pessoa
        if (c.saindo) { delete c.saindo; c.estado = 'enviado'; c.enviadoEm = new Date().toISOString(); salvar(b); continue; }
        if (pediuSair(c.email)) { c.estado = 'falhou'; c.marcado = false; c.erro = 'pediu para não receber'; salvar(b); continue; }
        const q = quem(), bn = banner();
        try {
          const carta = { from: { name: q.empresa, address: g.email }, to: c.email, subject: c.assunto, text: c.texto + rodape(q), html: emailHtml(c.texto, q, bn ? { img: 'cid:banner', onde: bn.onde } : undefined), attachments: bn ? [{ filename: `banner.${bn.imagem.startsWith('data:image/png') ? 'png' : 'jpg'}`, path: bn.imagem, cid: 'banner', contentDisposition: 'inline' as const }] : [], headers: { 'List-Unsubscribe': `<mailto:${g.email}?subject=sair>` } };
          c.saindo = true; salvar(b);
          if (g.refresh) {
            const pronta = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(carta);
            await enviarPeloGoogle(config, { email: g.email, refresh: g.refresh }, pronta.message as Buffer, fetch);
          } else { const t = transporte({ email: g.email, senha: g.senha ?? '' }); try { await t.sendMail(carta); } finally { t.close(); } }
          delete c.saindo; c.estado = 'enviado'; c.enviadoEm = new Date().toISOString();
          db.prepare('INSERT INTO prospec_email (email, dia) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET dia = excluded.dia').run(c.email, hoje());
          b.recado = '';
        } catch (e) {
          delete c.saindo;
          if (e instanceof ErroGoogle && e.tentarDepois) { passo(b, { proximoEm: agora + 90_000, recado: `${e.message} Já tento de novo.` }); continue; }
          if (e instanceof ErroGoogle && e.desligar) db.prepare("DELETE FROM kv WHERE chave = 'gmail'").run();
          const p = e instanceof ErroGoogle ? { texto: e.message, parar: e.parar } : problema(e);
          if (p.parar) { for (const x of b.contatos) if (x.estado === 'fila') x.estado = 'escrito'; passo(b, { etapa: 'escritos', recado: p.texto }); log('prospeccao', `Envio parou: ${(e as Error).message}`); continue; }
          c.estado = 'falhou'; c.marcado = false; c.erro = p.texto;
        }
        if (b.etapa !== 'enviando') { salvar(b); continue; } // pausou enquanto este saía
        const resta = b.contatos.filter((x) => x.estado === 'fila').length;
        b.proximoEm = agora + 45_000 + Math.random() * 40_000; b.restaS = resta * 75;
        const ida = b.contatos.filter((x) => x.estado === 'enviado' || x.estado === 'falhou').length;
        b.progresso = Math.round((ida / Math.max(1, ida + resta)) * 100);
        if (resta) salvar(b); else terminar(b);
      }
    } finally { enviando = false; }
  }
  function terminar(b: Busca) {
    const n = b.contatos.filter((x) => x.estado === 'enviado').length;
    passo(b, { etapa: 'feito', progresso: 100, restaS: 0, recado: '' });
    void notificar(deps, `✉️ ${n} ${n === 1 ? 'mensagem enviada' : 'mensagens enviadas'}`, 'As respostas chegam no seu Gmail.', '#/prospeccao');
  }

  // ---------------- rotas ----------------
  const situacao = () => { const g = gmail(); return { gmail: g ? { email: g.email } : null, hoje: enviadosHoje(), porDia: POR_DIA, quem: quem(), banner: banner(), ia: !!config.anthropic.key }; };
  router.add('GET', '/api/prospeccao', ({ res }) => {
    const ids = db.prepare('SELECT id FROM prospeccao ORDER BY criada_em DESC, rowid DESC LIMIT 10').all() as { id: string }[];
    send(res, 200, { ...situacao(), buscas: ids.map((x) => ler(x.id)) });
  });
  router.add('POST', '/api/prospeccao', async ({ req, res }) => {
    const p = await readJson<{ tipo?: string; alvo?: string; cidade?: string; quantos?: number; oferta?: string; lista?: string; vizinhas?: boolean }>(req, 300_000);
    const tipo = (['empresa', 'gmail', 'lista'] as const).find((x) => x === p.tipo) as TipoEmail | undefined;
    if (!tipo) throw new HttpError(400, 'Escolha o tipo de e-mail.');
    const t = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const alvo = t(p.alvo, 60), cidade = t(p.cidade, 60), quantos = Math.min(40, Math.max(5, Math.round(Number(p.quantos) || 20)));
    const lista = tipo === 'lista' ? lerLista(String(p.lista ?? '')).slice(0, 200) : [];
    if (tipo === 'lista' ? !lista.length : !alvo || !cidade) throw new HttpError(400, tipo === 'lista' ? 'Não achei nenhum e-mail na sua lista. Cole um por linha.' : 'Diga quem você quer achar e em qual cidade.');
    if ([...vivas.values()].some((x) => TRABALHANDO.includes(x.etapa))) throw new HttpError(409, 'Já tem uma busca em andamento. Espere ela terminar.');
    // a cidade é entendida antes de começar: escreveu errado, o app já mostra o nome certo
    const cid = tipo === 'lista' ? null : await acharCidade(cidade);
    if (tipo !== 'lista' && !cid) throw new HttpError(422, `Não achei a cidade "${cidade}". Confira o nome, ex.: Santos, SP.`);
    const b: Busca = { id: randomBytes(8).toString('hex'), criadaEm: new Date().toISOString(), tipo, alvo, cidade: cid ? nomeCidade(cid) : '', ...(p.vizinhas ? { vizinhas: true } : {}), quantos: tipo === 'lista' ? lista.length : quantos, oferta: t(p.oferta, 600), etapa: 'procurando', progresso: 8, restaS: tipo === 'lista' ? 6 : 60 + quantos * 3, vistos: 0, achados: 0, recado: '', contatos: [] };
    vivas.set(b.id, b); salvar(b);
    void procurar(b, lista);
    send(res, 200, b);
  });
  // enquanto a pessoa digita: as cidades que podem ser
  router.add('GET', '/api/prospeccao/cidades', ({ req, res }) => {
    const e = entenderCidade(new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '', view(readState(db).data ?? {}).company?.uf ?? '');
    send(res, 200, { certeza: e.certeza, lista: e.lista.map(nomeCidade) });
  });
  router.add('PUT', '/api/prospeccao/gmail', async ({ req, res }) => {
    const p = await readJson<{ email?: string; senha?: string }>(req);
    const email = String(p.email ?? '').trim().toLowerCase(), senha = String(p.senha ?? '').replace(/\s+/g, '').toLowerCase();
    if (!emailValido(email)) throw new HttpError(400, 'Confira o seu e-mail do Gmail.');
    if (!/^[a-z]{16}$/.test(senha)) throw new HttpError(400, 'A senha de app tem 16 letras. Não é a sua senha normal do Gmail.');
    const t = transporte({ email, senha });
    try { await t.verify(); } catch (e) { log('prospeccao', `Gmail: ${(e as Error).message}`); throw new HttpError(422, problema(e).texto); } finally { t.close(); }
    guardar('gmail', cifrar(cofre(), JSON.stringify({ email, senha })));
    log('prospeccao', 'Gmail conectado.');
    send(res, 200, situacao());
  });
  // por onde dá para enviar: o botão do Google e/ou a senha de app
  let porta: { ok: boolean; ate: number } | null = null;
  router.add('GET', '/api/prospeccao/envio', async ({ res }) => {
    if (!porta || porta.ate < Date.now()) porta = { ok: await rede.portaAberta(), ate: Date.now() + 30 * 60_000 };
    send(res, 200, { google: googlePronto(config), senha: porta.ok });
  });
  // "Entrar com o Google": se a pessoa já aprovou as mensagens, elas começam a sair assim que a conta é ligada
  router.add('POST', '/api/prospeccao/google', async ({ req, res }) => {
    const { enviar } = await readJson<{ enviar?: string }>(req);
    if (enviar) ler(enviar);
    const { url, cookie } = pedirConta(config, quem().empresa, (c) => {
      guardar('gmail', cifrar(cofre(), JSON.stringify(c)));
      if (enviar) { try { comecarEnvio(ler(enviar)); } catch (e) { log('prospeccao', `Depois de ligar o Google: ${(e as Error).message}`); } }
    });
    res.setHeader('Set-Cookie', cookie); send(res, 200, { url });
  });
  router.add('DELETE', '/api/prospeccao/gmail', async ({ res }) => { const g = gmail(); if (g?.refresh) void desligarDoGoogle({ email: g.email, refresh: g.refresh }, fetch); db.prepare("DELETE FROM kv WHERE chave = 'gmail'").run(); send(res, 200, situacao()); });
  router.add('GET', '/api/prospeccao/ideia', async ({ res }) => send(res, 200, await ideia()));
  router.add('PUT', '/api/prospeccao/banner', async ({ req, res }) => {
    const p = await readJson<{ imagem?: unknown; onde?: unknown }>(req, 1_400_000), atual = banner();
    const imagem = p.imagem ?? atual?.imagem;
    if (!bannerValido(imagem)) throw new HttpError(400, 'Use uma imagem JPG ou PNG de até 900 KB para o banner.');
    guardar('prospec-banner', JSON.stringify({ imagem, onde: p.onde === 'fim' ? 'fim' : p.onde === 'topo' ? 'topo' : atual?.onde ?? 'topo' } satisfies Banner));
    send(res, 200, { banner: banner() });
  });
  router.add('DELETE', '/api/prospeccao/banner', ({ res }) => { db.prepare("DELETE FROM kv WHERE chave = 'prospec-banner'").run(); send(res, 200, { banner: null }); });
  router.add('GET', '/api/prospeccao/:id', ({ res, params }) => send(res, 200, ler(params.id)));
  router.add('DELETE', '/api/prospeccao/:id', ({ res, params }) => { const b = ler(params.id); b.etapa = 'erro'; vivas.delete(b.id); db.prepare('DELETE FROM prospeccao WHERE id = ?').run(b.id); send(res, 200, { ok: true }); });
  router.add('POST', '/api/prospeccao/:id/escrever', async ({ req, res, params }) => {
    const b = ler(params.id), p = await readJson<{ ids?: string[]; oferta?: string }>(req);
    if (b.etapa !== 'prontos' && b.etapa !== 'escritos') throw new HttpError(409, 'Espere a etapa atual terminar.');
    const ids = new Set(Array.isArray(p.ids) ? p.ids : b.contatos.filter((c) => c.marcado).map((c) => c.id));
    for (const c of b.contatos) c.marcado = ids.has(c.id) && c.chance !== 'fora';
    if (!b.contatos.some((c) => c.marcado)) throw new HttpError(400, 'Escolha pelo menos um contato.');
    if (p.oferta !== undefined) {
      b.oferta = String(p.oferta).replace(/\s+/g, ' ').trim().slice(0, 600);
      for (const c of b.contatos) if (c.marcado && c.estado === 'escrito') c.estado = 'novo'; // mudou o que oferece: escreve de novo
    }
    const n = b.contatos.filter((c) => c.marcado && c.estado === 'novo').length;
    if (!n) { passo(b, { etapa: 'escritos', recado: '' }); send(res, 200, b); return; }
    passo(b, { etapa: 'escrevendo', progresso: 3, restaS: tempoEscrever(n), recado: '' });
    void escrever(b).catch((e) => { log('prospeccao', `Escrever: ${(e as Error).message}`); passo(b, { etapa: 'prontos', recado: 'Não consegui escrever agora. Tente de novo.' }); });
    send(res, 200, b);
  });
  router.add('PUT', '/api/prospeccao/:id/contato/:cid', async ({ req, res, params }) => {
    const b = ler(params.id), c = b.contatos.find((x) => x.id === params.cid);
    if (!c) throw new HttpError(404, 'Contato não encontrado.');
    const p = await readJson<{ assunto?: string; texto?: string; marcado?: boolean; enviado?: boolean; sair?: boolean }>(req);
    if (p.assunto !== undefined) c.assunto = String(p.assunto).replace(/\s+/g, ' ').trim().slice(0, 120) || c.assunto;
    if (p.texto !== undefined) c.texto = String(p.texto).trim().slice(0, 3000) || c.texto;
    if (p.marcado !== undefined && c.chance !== 'fora') c.marcado = !!p.marcado;
    // mandou pelo próprio Gmail, com um toque
    if (p.enviado && c.estado !== 'enviado') { c.estado = 'enviado'; c.enviadoEm = new Date().toISOString(); db.prepare('INSERT INTO prospec_email (email, dia) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET dia = excluded.dia').run(c.email, hoje()); }
    if (p.sair) { c.marcado = false; c.chance = 'fora'; c.motivo = 'pediu para não receber'; if (c.estado === 'fila') c.estado = 'escrito'; db.prepare('INSERT INTO prospec_email (email, sair) VALUES (?, 1) ON CONFLICT(email) DO UPDATE SET sair = 1').run(c.email); }
    if (b.etapa === 'escritos' && b.contatos.some((x) => x.estado === 'enviado') && b.contatos.every((x) => !x.marcado || x.estado === 'enviado')) b.etapa = 'feito';
    salvar(b); send(res, 200, b);
  });
  function comecarEnvio(b: Busca) {
    if (b.etapa !== 'escritos' && b.etapa !== 'feito') throw new HttpError(409, 'Escreva as mensagens primeiro.'); // depois de enviar umas, dá para aprovar as que sobraram
    if (!gmail()) throw new HttpError(409, 'Conecte o seu Gmail primeiro.');
    const v = b.contatos.filter((c) => c.marcado && (c.estado === 'escrito' || c.estado === 'falhou') && c.chance !== 'fora');
    if (!v.length) throw new HttpError(400, 'Escolha pelo menos uma mensagem para enviar.');
    for (const c of v) { c.estado = 'fila'; delete c.erro; }
    passo(b, { etapa: 'enviando', progresso: 2, restaS: v.length * 75, recado: '', proximoEm: Date.now() + rede.folgaMs });
    if (rede.folgaMs) setTimeout(() => void tique(), rede.folgaMs + 200).unref(); else void tique();
  }
  router.add('POST', '/api/prospeccao/:id/enviar', ({ res, params }) => { const b = ler(params.id); comecarEnvio(b); send(res, 200, b); });
  router.add('POST', '/api/prospeccao/:id/parar', ({ res, params }) => {
    const b = ler(params.id);
    if (b.etapa === 'enviando') { for (const c of b.contatos) if (c.estado === 'fila') c.estado = 'escrito'; passo(b, { etapa: 'escritos', recado: 'Envio pausado. Nada mais sai até você mandar.' }); }
    else if (TRABALHANDO.includes(b.etapa)) passo(b, { etapa: 'erro', recado: 'Busca cancelada.', restaS: 0 });
    send(res, 200, b);
  });
  return { tique };
}
