// Endereço próprio do site do cliente (exemplo.com.br). O cliente escolhe o nome e paga por Pix; o pedido chega no painel da revenda,
// que compra e liga; o servidor confere sozinho se o endereço já abre o site certo. Fica no banco da revenda.
import type { DB } from './db.ts';
import type { Fetch } from './app.ts';
import { HttpError } from './http.ts';
import { lerChavePix, pixCopiaECola } from '../src/lib/pix.ts';
import { slugDe } from '../src/lib/site.ts';

/** pedido: falta pagar · avisou: a pessoa disse que pagou (ou não há Pix) · pago: a revenda recebeu e está ligando · noar: funcionando */
export type EstadoDominio = 'pedido' | 'avisou' | 'pago' | 'noar';
export interface Dominio { nome: string; estado: EstadoDominio; preco: number; em: string; noArEm?: string; semPix?: boolean }
export interface VendaDominio { preco: number; pix: string; nome: string; cidade: string }
export const PRECO_PADRAO = 40;
const NOME = /^[a-z0-9](?:[a-z0-9-]{0,24}[a-z0-9])\.com\.br$/;
const ESTADOS: EstadoDominio[] = ['pedido', 'avisou', 'pago', 'noar'];

/** "Pizzaria do Zé" ou "www.pizzariadoze.com.br/" viram pizzariadoze.com.br; null se não der */
export function lerDominio(cru: string): string | null {
  const t = cru.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '').replace(/\.com(\.br)?$|\.br$/, '');
  const n = slugDe(t).replace(/-/g, t.includes('-') ? '-' : '');
  const d = `${n.slice(0, 26).replace(/-+$/, '')}.com.br`;
  return NOME.test(d) && !/^\d+\.com/.test(d) ? d : null;
}

export function criarDominios(db: DB, fetch: Fetch, avisar: (t: string, c: string) => void, log: (k: string, t: string) => void) {
  db.exec(`CREATE TABLE IF NOT EXISTS sites (cliente TEXT PRIMARY KEY, slug TEXT UNIQUE, dominio TEXT UNIQUE, dados TEXT);
    CREATE TABLE IF NOT EXISTS kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
  const linha = (id: string) => db.prepare('SELECT * FROM sites WHERE cliente = ?').get(id) as { cliente: string; slug: string | null; dominio: string | null; dados: string | null } | undefined;
  const dominioDe = (id: string): Dominio | null => { try { return JSON.parse(linha(id)?.dados ?? 'null') as Dominio | null; } catch { return null; } };
  const venda = (): VendaDominio => { const p = { preco: PRECO_PADRAO, pix: '', nome: '', cidade: '' }; try { return { ...p, ...JSON.parse((db.prepare("SELECT valor FROM kv WHERE chave = 'venda-dominio'").get() as { valor: string } | undefined)?.valor ?? '{}') as object }; } catch { return p; } };
  const gravar = (id: string, d: Dominio | null) => {
    db.prepare('INSERT INTO sites (cliente) VALUES (?) ON CONFLICT(cliente) DO NOTHING').run(id);
    try { db.prepare('UPDATE sites SET dominio = ?, dados = ? WHERE cliente = ?').run(d?.nome ?? null, d ? JSON.stringify(d) : null, id); } catch { throw new HttpError(409, 'Esse endereço já foi pedido por outra empresa. Escolha outro.'); }
  };
  const vistos = new Map<string, { livre: boolean; em: number }>();
  /** consulta pública do Registro.br: 404 = ninguém tem; 200 = tem dono; sem resposta = não sei */
  async function livre(nome: string): Promise<boolean | null> {
    const v = vistos.get(nome); if (v && Date.now() - v.em < 10 * 60_000) return v.livre;
    try {
      const r = await fetch(`https://rdap.registro.br/domain/${nome}`, { headers: { Accept: 'application/rdap+json' }, signal: AbortSignal.timeout(7000) });
      if (r.status !== 404 && r.status !== 200) return null;
      vistos.set(nome, { livre: r.status === 404, em: Date.now() });
      return r.status === 404;
    } catch { return null; }
  }
  const pixDe = (d: Dominio) => { const v = venda(); return v.pix ? pixCopiaECola({ chave: v.pix, nome: v.nome || 'CVS Facility', cidade: v.cidade || 'BRASIL', valor: d.preco, id: d.nome.split('.')[0].replace(/-/g, '') }) : ''; };
  const slugLivre = (s: string, id: string) => { const x = db.prepare('SELECT cliente FROM sites WHERE slug = ?').get(s) as { cliente: string } | undefined; return !x || x.cliente === id; };

  return {
    venda,
    salvarVenda(b: Partial<VendaDominio>): VendaDominio {
      const preco = Number(b.preco), k = String(b.pix ?? '').trim(), chave = k ? lerChavePix(k) : null;
      if (!Number.isFinite(preco) || preco < 1 || preco > 2000) throw new HttpError(400, 'Coloque o preço do endereço, em reais.');
      if (k && !chave) throw new HttpError(400, 'Confira a chave Pix: CPF, CNPJ, celular, e-mail ou chave aleatória.');
      const v = { preco: Math.round(preco * 100) / 100, pix: chave?.chave ?? '', nome: String(b.nome ?? '').trim().slice(0, 40), cidade: String(b.cidade ?? '').trim().slice(0, 30) };
      if (v.pix && !v.nome) throw new HttpError(400, 'Diga o nome que aparece no seu Pix.');
      db.prepare("INSERT INTO kv (chave, valor) VALUES ('venda-dominio', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(JSON.stringify(v));
      return v;
    },
    slugDe: (id: string) => linha(id)?.slug ?? null, dominioDe,
    porSlug: (s: string) => (db.prepare('SELECT cliente FROM sites WHERE slug = ?').get(s) as { cliente: string } | undefined)?.cliente ?? null,
    /** de quem é o site que abre neste endereço (só depois de pago) */
    porHost: (h: string) => { const nome = h.toLowerCase().replace(/:\d+$/, '').replace(/^www\./, ''); if (!nome.endsWith('.br')) return null; const x = db.prepare('SELECT cliente, dados FROM sites WHERE dominio = ?').get(nome) as { cliente: string; dados: string } | undefined; return x && ['pago', 'noar'].includes((JSON.parse(x.dados) as Dominio).estado) ? x.cliente : null; },
    /** o que o espaço do cliente pode fazer */
    para: (id: string, empresa: () => string) => ({
      situacao: () => { const d = dominioDe(id), v = venda(); return { slug: linha(id)?.slug ?? null, dominio: d && { ...d, pix: d.estado === 'pedido' ? pixDe(d) : '' }, preco: v.preco }; },
      /** endereço curto: pega o nome da empresa e, se já existe, põe um número */
      garantirSlug: (nome: string) => {
        const ja = linha(id)?.slug; if (ja) return ja;
        const b = slugDe(nome) || 'site'; let s = b;
        for (let i = 2; !slugLivre(s, id) || s.length < 3; i++) s = `${b}-${i}`;
        db.prepare('INSERT INTO sites (cliente, slug) VALUES (?, ?) ON CONFLICT(cliente) DO UPDATE SET slug = excluded.slug').run(id, s);
        return s;
      },
      async procurar(cru: string, cidade: string) {
        const nome = lerDominio(cru);
        if (!nome) throw new HttpError(400, 'Use de 2 a 26 letras ou números, sem espaço.');
        const b = nome.replace('.com.br', ''), c = slugDe(cidade).replace(/-/g, ''), l = await livre(nome);
        const ideias = l === false ? [...new Set([c && `${b}${c}`, `loja${b}`, `${b}oficial`, `${b}online`].filter((x): x is string => !!x).map((x) => lerDominio(x)).filter((x): x is string => !!x && x !== nome))].slice(0, 4) : [];
        const sug = (await Promise.all(ideias.map(async (x) => [x, await livre(x)] as const))).filter(([, v]) => v !== false).map(([x]) => x).slice(0, 3);
        return { nome, livre: l, sugestoes: sug, preco: venda().preco };
      },
      async pedir(cru: string) {
        const nome = lerDominio(cru), antes = dominioDe(id);
        if (!nome) throw new HttpError(400, 'Use de 2 a 26 letras ou números, sem espaço.');
        if (antes && antes.estado !== 'pedido') throw new HttpError(409, `O endereço ${antes.nome} já está em andamento.`);
        if (await livre(nome) === false) throw new HttpError(409, 'Esse endereço já tem dono. Escolha outro.');
        const v = venda(), d: Dominio = { nome, estado: v.pix ? 'pedido' : 'avisou', preco: v.preco, em: new Date().toISOString(), ...(v.pix ? {} : { semPix: true }) };
        gravar(id, d);
        if (!v.pix) avisar(`🌐 ${empresa()} pediu um endereço de site`, `${nome}. Combine o pagamento e ligue pelo painel.`);
        log('site', `${empresa()}: pediu ${nome}.`);
      },
      avisei() {
        const d = dominioDe(id); if (!d) throw new HttpError(404, 'Escolha o endereço primeiro.');
        if (d.estado !== 'pedido') return;
        gravar(id, { ...d, estado: 'avisou' });
        avisar(`🌐 ${empresa()} pagou um endereço de site`, `${d.nome}, R$ ${d.preco.toFixed(2).replace('.', ',')}. Confira o Pix e ligue pelo painel.`);
        log('site', `${empresa()}: avisou que pagou ${d.nome}.`);
      },
      desistir() { const d = dominioDe(id); if (d && d.estado !== 'pedido') throw new HttpError(409, 'Esse pedido já foi pago. Fale com quem te atende para mudar.'); gravar(id, null); },
    }),
    /** a revenda anda com o pedido */
    async andar(id: string, acao: string): Promise<{ dominio: Dominio | null; recado?: string }> {
      const d = dominioDe(id); if (!d) throw new HttpError(404, 'Este cliente não tem pedido de endereço.');
      if (acao === 'recusar') { gravar(id, null); return { dominio: null }; }
      if (acao === 'recebi') { const n: Dominio = { ...d, estado: d.estado === 'noar' ? 'noar' : 'pago' }; gravar(id, n); return { dominio: n }; }
      if (acao !== 'conferir') throw new HttpError(400, 'Ação desconhecida.');
      if (d.estado === 'pedido' || d.estado === 'avisou') throw new HttpError(409, 'Primeiro confirme que o dinheiro chegou.');
      for (const h of [d.nome, `www.${d.nome}`]) try {
        const r = await fetch(`https://${h}/cvs-site`, { signal: AbortSignal.timeout(9000) });
        if (r.ok && (await r.text()).trim() === id) { const n: Dominio = { ...d, estado: 'noar', noArEm: d.noArEm ?? new Date().toISOString() }; gravar(id, n); return { dominio: n }; }
      } catch { /* ainda não abre */ }
      return { dominio: d, recado: 'Ainda não abriu. Depois de salvar os dois dados, pode levar de alguns minutos até 24 horas.' };
    },
    /** volta o que o painel guardou no aparelho (servidor de demonstração) */
    restaurar(id: string, slug: unknown, dom: unknown) {
      const s = String(slug ?? ''), d = dom as Dominio | null;
      if (/^[a-z0-9-]{3,46}$/.test(s) && !linha(id)?.slug && slugLivre(s, id)) db.prepare('INSERT INTO sites (cliente, slug) VALUES (?, ?) ON CONFLICT(cliente) DO UPDATE SET slug = excluded.slug').run(id, s);
      if (d && typeof d === 'object' && NOME.test(String(d.nome)) && ESTADOS.includes(d.estado) && !dominioDe(id)) try { gravar(id, { nome: d.nome, estado: d.estado, preco: Number(d.preco) || PRECO_PADRAO, em: String(d.em ?? '').slice(0, 30) || new Date().toISOString(), ...(d.noArEm ? { noArEm: String(d.noArEm).slice(0, 30) } : {}) }); } catch { /* repetido */ }
    },
  };
}
export type Dominios = ReturnType<typeof criarDominios>;
