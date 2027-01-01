// Prospecção no app: conversa com o servidor. Sem servidor (demonstração), mostra tudo com empresas de exemplo e não envia nada.
import { SKILL_EMAIL } from '../lib/skills';
import { alvoDe, ideiaPadrao, lerLista, mensagemPadrao, quemDe, regrasDaMensagem, type Banner, type Busca, type Contato, type Ideia, type QuemEscreve, type TipoEmail } from '../lib/prospeccao';
import { aiReady, structured } from '../lib/ai';
import { getApp } from '../store/store';
import { uid } from '../lib/util';
import { cApi, connectorConf } from './connector';

export interface Situacao { gmail: { email: string } | null; hoje: number; porDia: number; quem: QuemEscreve; banner?: Banner | null; ia: boolean; buscas: Busca[]; exemplo?: boolean }
export interface Pedido { tipo: TipoEmail; alvo: string; cidade: string; quantos: number; oferta: string; lista?: string; vizinhas?: boolean }
const env = (method: string, corpo: unknown = {}): RequestInit => ({ method, body: JSON.stringify(corpo) });

// ---- exemplo, só neste aparelho ----
const NOMES = ['Aurora', 'Porto Belo', 'Horizonte', 'Ipê', 'Maré Alta', 'Monte Azul', 'Girassol', 'Atlântica', 'São Bento', 'Primavera', 'Vila Nova', 'Estrela', 'Serra Verde', 'Bela Vista', 'Novo Tempo', 'Alvorada', 'Cedro', 'Imperial', 'Tropical', 'Central'];
let ex: Busca[] = [];
const quemEx = (): QuemEscreve => { const a = getApp(); return quemDe(a.company, a.atendimento?.ficha, 'Sua empresa'); };
const BANNER = 'cvs-exemplo-banner';
const bannerEx = (): Banner | null => { try { return JSON.parse(localStorage.getItem(BANNER) ?? 'null') as Banner | null; } catch { return null; } };
const passos = (b: Busca, l: [number, Partial<Busca>][]) => l.forEach(([t, p]) => setTimeout(() => { if (ex.includes(b) && b.etapa !== 'erro') Object.assign(b, p); }, t));
function contatosEx(p: Pedido): Contato[] {
  const base = p.tipo === 'lista' ? lerLista(p.lista ?? '').map((x) => ({ ...x, site: '' })) : Array.from({ length: p.quantos + 4 }, (_, i) => {
    const nome = `${(alvoDe(p.alvo)?.nome ?? p.alvo).split(' ')[0].replace(/ões$/, 'ão').replace(/s$/, '')} ${NOMES[i % NOMES.length]}${i >= NOMES.length ? ' 2' : ''}`, k = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return { nome, email: p.tipo === 'gmail' ? `${k}@gmail.com` : `contato@${k}.com.br`, site: '' };
  });
  return base.map((x, i) => { const chance = p.tipo === 'lista' ? 'boa' as const : i >= p.quantos ? 'fora' as const : i % 4 === 3 ? 'media' as const : 'boa' as const; return { id: uid(), ...x, ramo: p.alvo, sobre: '', chance, motivo: p.tipo === 'lista' ? 'recebe e-mail e já te conhece' : chance === 'boa' ? 'está no site da empresa e recebe e-mail' : chance === 'media' ? 'está no mapa público e recebe e-mail' : 'este endereço não recebe e-mail', marcado: chance !== 'fora', assunto: '', texto: '', estado: 'novo' as const }; });
}
const achar = (id: string) => ex.find((b) => b.id === id)!;
const copia = (b: Busca) => structuredClone(b);

const local = {
  async ver(): Promise<Situacao> { return { gmail: null, hoje: 0, porDia: 40, quem: quemEx(), banner: bannerEx(), ia: false, buscas: ex.map(copia), exemplo: true }; },
  async uma(id: string) { return copia(achar(id)); },
  async procurar(p: Pedido) {
    const contatos = contatosEx(p);
    if (!contatos.length) throw new Error('Não achei nenhum e-mail na sua lista. Cole um por linha.');
    const b: Busca = { ...p, id: uid(), criadaEm: new Date().toISOString(), quantos: p.tipo === 'lista' ? contatos.length : p.quantos, etapa: 'procurando', progresso: 8, restaS: 12, vistos: 0, achados: 0, recado: '', contatos: [] };
    ex = [b, ...ex].slice(0, 5);
    const n = contatos.filter((c) => c.chance !== 'fora').length;
    passos(b, [[2500, { etapa: 'lendo', progresso: 34, vistos: 6, achados: Math.round(n * 0.2), restaS: 9 }], [5000, { progresso: 58, vistos: 19, achados: Math.round(n * 0.5), restaS: 6 }], [7500, { progresso: 80, vistos: 34, achados: n, restaS: 4 }], [9500, { etapa: 'peneirando', progresso: 94, restaS: 2 }], [12000, { etapa: 'prontos', progresso: 100, restaS: 0, contatos }]]);
    return copia(b);
  },
  async escrever(id: string, ids: string[], oferta?: string) {
    const b = achar(id), q = quemEx();
    for (const c of b.contatos) c.marcado = ids.includes(c.id);
    if (oferta !== undefined) { b.oferta = oferta; for (const c of b.contatos) if (c.estado === 'escrito') c.estado = 'novo'; }
    const alvo = b.contatos.filter((c) => c.marcado && c.estado === 'novo');
    if (!alvo.length) { Object.assign(b, { etapa: 'escritos' }); return copia(b); }
    const padrao = (l: Contato[]) => { for (const c of l) Object.assign(c, mensagemPadrao(c, q, b.oferta, b.tipo), { estado: 'escrito' }); };
    Object.assign(b, { etapa: 'escrevendo', progresso: 8, restaS: 6 });
    if (!aiReady()) { setTimeout(() => padrao(alvo), 4500); passos(b, [[2000, { progresso: 45, restaS: 4 }], [5500, { etapa: 'escritos', progresso: 100, restaS: 0 }]]); return copia(b); }
    // dentro do Claude as mensagens de exemplo são escritas de verdade, de quatro em quatro
    const lotes = Array.from({ length: Math.ceil(alvo.length / 4) }, (_, i) => alvo.slice(i * 4, i * 4 + 4)), total = lotes.length;
    b.restaS = Math.ceil(total / 3) * 20;
    void (async () => {
      let feitos = 0;
      const um = async (l: Contato[]) => {
        try {
          const r = await structured<{ emails: { id: string; assunto: string; texto: string }[] }>({ agent: 'sherlock', effort: 'low', master: 'Você escreve o primeiro e-mail comercial da empresa para possíveis clientes.', extra: `${regrasDaMensagem(b.oferta || q.oferta, b.tipo)}\n\n${SKILL_EMAIL}`, content: `Contatos:\n${JSON.stringify(l.map((c) => ({ id: c.id, nome: c.nome, ramo: c.ramo })))}`,
            schema: { type: 'object', properties: { emails: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, assunto: { type: 'string' }, texto: { type: 'string' } }, required: ['id', 'assunto', 'texto'], additionalProperties: false } } }, required: ['emails'], additionalProperties: false } });
          for (const c of l) { const m = r.emails.find((x) => x.id === c.id); if (m?.texto?.trim()) Object.assign(c, { assunto: m.assunto.trim().slice(0, 90), texto: m.texto.trim(), estado: 'escrito' }); }
        } catch { /* sem resposta: usa a mensagem pronta */ }
        padrao(l.filter((c) => c.estado === 'novo'));
        feitos++; Object.assign(b, { progresso: Math.round((feitos / total) * 100), restaS: Math.ceil((total - feitos) / 3) * 20 });
      };
      const fila = [...lotes];
      await Promise.all([0, 1, 2].map(async () => { for (let l = fila.shift(); l; l = fila.shift()) await um(l); }));
      Object.assign(b, { etapa: 'escritos', progresso: 100, restaS: 0 });
    })();
    return copia(b);
  },
  async banner(p: Partial<Banner> | null) {
    if (!p) { localStorage.removeItem(BANNER); return { banner: null }; }
    const b = { onde: 'topo', ...bannerEx(), ...p } as Banner;
    try { localStorage.setItem(BANNER, JSON.stringify(b)); } catch { throw new Error('A imagem não coube neste aparelho. Use uma menor.'); }
    return { banner: b };
  },
  async contato(id: string, cid: string, p: Record<string, unknown>) {
    const b = achar(id), c = b.contatos.find((x) => x.id === cid)!;
    const { enviado, sair, ...resto } = p; Object.assign(c, resto);
    if (enviado) c.estado = 'enviado';
    if (sair) Object.assign(c, { marcado: false, chance: 'fora', motivo: 'pediu para não receber' });
    return copia(b);
  },
  /** demonstração: mostra o envio acontecendo, sem mandar nada para ninguém */
  async enviar(id: string) {
    const b = achar(id), v = b.contatos.filter((c) => c.marcado && c.estado === 'escrito');
    Object.assign(b, { etapa: 'enviando', progresso: 3, restaS: v.length * 2, recado: '' });
    v.forEach((c, i) => setTimeout(() => { if (b.etapa !== 'enviando') return; c.estado = 'enviado'; Object.assign(b, { progresso: Math.round(((i + 1) / v.length) * 100), restaS: (v.length - i - 1) * 2 }); if (i === v.length - 1) b.etapa = 'feito'; }, (i + 1) * 2000));
    return copia(b);
  },
  async parar(id: string) { const b = achar(id); Object.assign(b, b.etapa === 'enviando' ? { etapa: 'escritos', recado: 'Envio pausado.' } : { etapa: 'erro', recado: 'Busca cancelada.' }); return copia(b); },
  async apagar(id: string) { ex = ex.filter((b) => b.id !== id); },
};
/** o endereço .invalid é o da demonstração: lá a busca é um exemplo, feito dentro da página */
const temServidor = () => { const c = connectorConf(); return !!c && !/\.invalid$/.test(c.url); };
export const verProspeccao = () => (temServidor() ? cApi<Situacao>('/api/prospeccao') : local.ver());
/** as cidades que a pessoa pode estar querendo dizer, mesmo escrevendo errado */
export const cidadesParecidas = async (q: string): Promise<{ certeza: 'certa' | 'duvida' | 'nenhuma'; lista: string[] }> => (temServidor() ? cApi(`/api/prospeccao/cidades?q=${encodeURIComponent(q)}`) : { certeza: 'certa', lista: [q.trim()] });
export const verBusca = (id: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}`) : local.uma(id));
export const procurarClientes = (p: Pedido) => (temServidor() ? cApi<Busca>('/api/prospeccao', env('POST', p)) : local.procurar(p));
export const escreverMensagens = (id: string, ids: string[], oferta?: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/escrever`, env('POST', { ids, oferta })) : local.escrever(id, ids, oferta));
/** o que oferecer e para quem, a partir do áudio do começo; a versão pronta aparece na hora e o servidor pode melhorar */
export const ideiaPronta = (): Ideia => { const a = getApp(); return ideiaPadrao(quemDe(a.company, a.atendimento?.ficha), a.company.sobre ?? ''); };
export const ideiaDaEmpresa = async (): Promise<Ideia> => { if (!temServidor()) return ideiaPronta(); const i = await cApi<Ideia>('/api/prospeccao/ideia'); return { oferta: i.oferta || ideiaPronta().oferta, alvos: i.alvos?.length ? i.alvos : ideiaPronta().alvos }; };
export const salvarBanner = (p: Partial<Banner>) => (temServidor() ? cApi<{ banner: Banner | null }>('/api/prospeccao/banner', env('PUT', p)) : local.banner(p));
export const tirarBanner = () => (temServidor() ? cApi<{ banner: null }>('/api/prospeccao/banner', { method: 'DELETE' }) : local.banner(null));
export const mudarContato = (id: string, cid: string, p: { assunto?: string; texto?: string; enviado?: boolean; sair?: boolean; marcado?: boolean }) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/contato/${cid}`, env('PUT', p)) : local.contato(id, cid, p));
export const enviarTodas = (id: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/enviar`, env('POST')) : local.enviar(id));
/** por onde este servidor consegue enviar: botão do Google e/ou senha de app */
export const caminhosDeEnvio = () => cApi<{ google: boolean; senha: boolean }>('/api/prospeccao/envio');
/** endereço do Google para a pessoa entrar; com `enviar`, as mensagens aprovadas saem assim que ela voltar */
export const entrarComGoogle = (enviar?: string) => cApi<{ url: string }>('/api/prospeccao/google', env('POST', { enviar }));
export const pararBusca = (id: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/parar`, env('POST')) : local.parar(id));
export const apagarBusca = async (id: string) => { if (temServidor()) await cApi(`/api/prospeccao/${id}`, { method: 'DELETE' }); else await local.apagar(id); };
export const conectarGmail = (email: string, senha: string) => cApi<Situacao>('/api/prospeccao/gmail', env('PUT', { email, senha }));
export const desligarGmail = () => cApi<Situacao>('/api/prospeccao/gmail', { method: 'DELETE' });
