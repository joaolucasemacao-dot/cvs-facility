// Cibersegurança: baixa o que um site mostra a qualquer visitante e devolve um relatório simples.
// Site dos outros: só o que é público (a página, os arquivos dela, robots.txt e o DNS). As portas dos fundos (/admin, /.env…)
// só são testadas depois que a pessoa prova ser dona do site, com um código nosso colocado nele. Só leitura: nunca envia senha nem altera nada.
import { createHmac, randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { raizDominio } from '../src/lib/prospeccao.ts';
import { abriu, analisar, lerEndereco, notaDe, PORTAS, type Baixado, type Coleta, type Relatorio } from '../src/lib/seguranca.ts';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { ipInterno, rede } from './prospeccao.ts';

const AGENTE = 'Mozilla/5.0 (compatible; VerificaSite/1.0)';
const txt = async (n: string): Promise<string[] | null> => { try { return (await dns.resolveTxt(n)).map((x) => x.join('')); } catch (e) { return ['ENOTFOUND', 'ENODATA'].includes((e as { code?: string }).code ?? '') ? [] : null; } };
/** trocável nos testes */
export const olhos = {
  txt,
  pausaMs: 200,
  cadeado: (host: string, ip: string) => new Promise<Coleta['cadeado']>((ok) => {
    const s = tlsConnect({ host: ip, port: 443, servername: host, rejectUnauthorized: false, timeout: 7000 });
    const fim = (v: Coleta['cadeado']) => { s.destroy(); ok(v); };
    s.once('secureConnect', () => {
      const c = s.getPeerCertificate(), dias = Math.floor((Date.parse(c?.valid_to ?? '') - Date.now()) / 86_400_000), e = String(s.authorizationError ?? '');
      const motivo = /EXPIRED/.test(e) || dias < 0 ? 'O certificado venceu' : /ALTNAME/.test(e) ? 'O certificado é de outro endereço' : /SELF_SIGNED/.test(e) ? 'O certificado não é de uma empresa reconhecida' : '';
      fim({ ok: !motivo, ...(motivo ? { motivo } : {}), ...(Number.isFinite(dias) ? { dias } : {}) });
    });
    s.once('timeout', () => fim(undefined)); s.once('error', () => fim(undefined));
  }),
};

export function registerSeguranca(router: Router, deps: Deps) {
  const { db, config, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS seguranca (id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, site TEXT NOT NULL, dados TEXT NOT NULL)');
  let rodando = false;

  async function pegar(endereco: string, max = 600_000, saltos = 5, ms = 12_000): Promise<(Baixado & { passou: string[] }) | { erro: string; url: string }> {
    let url = new URL(endereco); const passou: string[] = [];
    for (let i = 0; i <= saltos; i++) {
      if (!/^https?:$/.test(url.protocol) || (url.port && !['80', '443'].includes(url.port)) || url.username) return { erro: 'endereco', url: url.href };
      const h = url.hostname.replace(/^\[|\]$/g, ''), ips = isIP(h) ? [h] : await rede.enderecos(h).catch(() => []);
      if (!ips.length) return { erro: 'dns', url: url.href };
      if (ips.some(ipInterno)) return { erro: 'interno', url: url.href }; // nunca entra na rede do servidor
      let r: Response;
      try { r = await fetch(url.href, { redirect: 'manual', headers: { 'User-Agent': AGENTE, Accept: 'text/html,*/*;q=0.5', 'Accept-Language': 'pt-BR' }, signal: AbortSignal.timeout(ms) }); }
      catch (e) { const c = String((e as { cause?: { code?: string } }).cause?.code ?? (e as Error).name); return { erro: /CERT|ALTNAME|SELF_SIGNED|UNABLE_TO/.test(c) ? 'cadeado' : 'fora', url: url.href }; }
      passou.push(url.href);
      const l = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && l && i < saltos) { void r.body?.cancel().catch(() => undefined); try { url = new URL(l, url); } catch { return { erro: 'fora', url: url.href }; } continue; }
      const partes: Uint8Array[] = []; let n = 0;
      if (r.body) { const leitor = r.body.getReader(); try { while (n < max) { const { done, value } = await leitor.read(); if (done) break; partes.push(value); n += value.length; } } catch { /* fica com o que veio */ } void leitor.cancel().catch(() => undefined); }
      return { url: url.href, status: r.status, cabecalhos: Object.fromEntries([...r.headers].map(([k, v]) => [k.toLowerCase(), v])), cookies: r.headers.getSetCookie?.() ?? [], corpo: Buffer.concat(partes).toString('utf8').slice(0, max), passou };
    }
    return { erro: 'fora', url: url.href };
  }

  /** o código que prova que o site é da pessoa: um para cada endereço e cada conta */
  const codigoDe = (host: string) => `cvs-${createHmac('sha256', config.cofre ?? config.token).update(`site|${host.replace(/^www\./, '')}`).digest('hex').slice(0, 24)}`;
  const temCodigo = async (origem: string, home: string, codigo: string) => {
    if (new RegExp(`<meta[^<>]+cvs-verificacao[^<>]+${codigo}`, 'i').test(home)) return true;
    const a = await pegar(`${origem}/cvs-verificacao.txt`, 2000, 2);
    return 'corpo' in a && a.status === 200 && a.corpo.trim() === codigo;
  };

  async function verificar(endereco: string, provar: boolean): Promise<Relatorio> {
    const alvo = new URL(endereco), seguro = alvo.href.replace(/^http:/, 'https:');
    let https = true, p = await pegar(seguro), defeito: Coleta['cadeado'];
    if ('erro' in p) {
      if (p.erro === 'dns') throw new HttpError(422, `O endereço ${alvo.hostname} não existe. Confira se escreveu certo.`);
      if (p.erro === 'interno' || p.erro === 'endereco') throw new HttpError(422, 'Esse endereço não é de um site público.');
      if (p.erro === 'cadeado') defeito = { ok: false, motivo: 'O navegador não aceita o certificado' };
      const q = await pegar(seguro.replace(/^https:/, 'http:'));
      if ('erro' in q) { if (!defeito) throw new HttpError(422, 'O site não respondeu. Ele pode estar fora do ar agora.'); p = { url: seguro, status: 0, cabecalhos: {}, cookies: [], corpo: '', passou: [] }; }
      else { p = q; https = !!defeito || q.url.startsWith('https:'); }
    }
    const pg = p, final = new URL(pg.url), origem = final.origin, home = pg.corpo;
    const ligou = pg.status >= 200 && pg.status < 400, bloqueou = !defeito && [401, 403, 405, 406, 429, 503].includes(pg.status);
    if (!ligou && !defeito && !bloqueou) throw new HttpError(422, `O site respondeu com erro (${pg.status}). Confira o endereço.`);
    const proprios = [...new Set([...home.matchAll(/<script[^<>]+src=["']([^"']+)["']/gi)].map((m) => { try { return new URL(m[1], pg.url); } catch { return null; } }).filter((u): u is URL => !!u && raizDominio(u.hostname) === raizDominio(final.hostname)).map((u) => u.href))].slice(0, 5);
    const raiz = raizDominio(final.hostname), nuvem = /\.(wixsite|wordpress|blogspot|shopify|myshopify|onrender|vercel|netlify|github|web|pages|webnode|lojavirtualnuvem)\.|\.(onrender\.com|vercel\.app|netlify\.app|github\.io|web\.app|pages\.dev)$/.test(final.hostname);
    const ips = await rede.enderecos(final.hostname).catch(() => [] as string[]);
    const [simples, robots, spf, dmarc, cadeado, ...scripts] = await Promise.all([
      https && !defeito ? pegar(`http://${final.hostname}/`, 2000, 3, 5000) : null,
      pegar(`${origem}/robots.txt`, 30_000, 2, 5000), nuvem ? null : olhos.txt(raiz), nuvem ? null : olhos.txt(`_dmarc.${raiz}`),
      https && !defeito && ips[0] ? olhos.cadeado(final.hostname, ips[0]) : defeito,
      ...proprios.map((u) => pegar(u, 1_500_000, 2, 7000)),
    ]);
    const coleta: Coleta = {
      pagina: pg, https, cadeado, ...(bloqueou ? { bloqueou } : {}), httpVaiParaHttps: simples && 'url' in simples && !('erro' in simples) ? simples.url.startsWith('https:') || (simples.status < 400 ? false : null) : null, // porta fechada (403, 503) não prova que a página abre sem cadeado
      scripts: scripts.flatMap((s, i) => ('corpo' in s && s.status === 200 ? [{ url: proprios[i], corpo: s.corpo }] : [])),
      robots: 'corpo' in robots && robots.status === 200 && !/<html/i.test(robots.corpo) ? robots.corpo : '',
      spf: spf && spf.some((x) => /^v=spf1/i.test(x)) || (spf ? false : null), dmarc: dmarc && dmarc.some((x) => /^v=dmarc1/i.test(x)) || (dmarc ? false : null),
    };
    const dono = provar && ligou && await temCodigo(origem, home, codigoDe(final.hostname));
    if (provar && !dono) throw new HttpError(409, 'Ainda não achei o código no site. Confira se ele foi salvo e publicado, e tente de novo.');
    let olhadas = 2 + proprios.length;
    if (dono) {
      const isca = await pegar(`${origem}/${randomBytes(8).toString('hex')}`, 20_000, 2), iscas = [home.slice(0, 20_000), 'corpo' in isca ? isca.corpo : ''];
      coleta.portas = [];
      for (const x of PORTAS) { // uma de cada vez, devagar, só lendo o começo
        const r = await pegar(origem + x.caminho, 20_000, 1); olhadas++;
        coleta.portas.push({ caminho: x.caminho, achou: 'corpo' in r && new URL(r.url).pathname.replace(/\/$/, '') === x.caminho.replace(/\/$/, '') && abriu(x.tipo, r, iscas) ? x.tipo : null });
        await new Promise((ok) => setTimeout(ok, olhos.pausaMs));
      }
    }
    const { itens, plataforma, areas } = analisar(coleta);
    return { id: randomBytes(8).toString('hex'), site: final.hostname.replace(/^www\./, '') + (final.pathname.length > 1 ? final.pathname.replace(/\/$/, '') : ''), quando: new Date().toISOString(), nota: notaDe(itens), areas, ...(bloqueou ? { parcial: true } : {}), dono, plataforma, itens, olhadas };
  }

  const historico = () => (db.prepare('SELECT dados FROM seguranca ORDER BY criado_em DESC, rowid DESC LIMIT 8').all() as { dados: string }[]).map((x) => JSON.parse(x.dados) as Relatorio);
  router.add('GET', '/api/seguranca', ({ res }) => send(res, 200, { historico: historico() }));
  router.add('POST', '/api/seguranca', async ({ req, res }) => {
    const b = await readJson<{ endereco?: string; dono?: boolean }>(req), e = lerEndereco(String(b.endereco ?? ''));
    if (!e) throw new HttpError(400, 'Escreva o endereço do site, ex.: sualoja.com.br');
    if (rodando) throw new HttpError(409, 'Já estou verificando um site. Espere terminar.');
    const hoje = (db.prepare('SELECT COUNT(*) n FROM seguranca WHERE criado_em > ?').get(new Date(Date.now() - 86_400_000).toISOString()) as { n: number }).n;
    if (hoje >= 40) throw new HttpError(429, 'Você já fez 40 verificações hoje. Volte amanhã.');
    rodando = true;
    try {
      const r = await verificar(e, !!b.dono);
      db.prepare('INSERT INTO seguranca (id, criado_em, site, dados) VALUES (?, ?, ?, ?)').run(r.id, r.quando, r.site, JSON.stringify(r));
      db.prepare('DELETE FROM seguranca WHERE id NOT IN (SELECT id FROM seguranca ORDER BY criado_em DESC LIMIT 60)').run();
      log('seguranca', `Site verificado: nota ${r.nota}.`);
      send(res, 200, r);
    } finally { rodando = false; }
  });
  // o código para provar que o site é da pessoa
  router.add('POST', '/api/seguranca/codigo', async ({ req, res }) => {
    const e = lerEndereco(String((await readJson<{ endereco?: string }>(req)).endereco ?? ''));
    if (!e) throw new HttpError(400, 'Escreva o endereço do site.');
    const codigo = codigoDe(new URL(e).hostname);
    send(res, 200, { codigo, meta: `<meta name="cvs-verificacao" content="${codigo}">`, arquivo: 'cvs-verificacao.txt' });
  });
  router.add('DELETE', '/api/seguranca/:id', ({ res, params }) => { db.prepare('DELETE FROM seguranca WHERE id = ?').run(params.id); send(res, 200, { historico: historico() }); });
}
