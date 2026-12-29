// Prospecção no app: conversa com o servidor. Sem servidor (demonstração), mostra tudo com empresas de exemplo e não envia nada.
import { alvoDe, lerLista, mensagemPadrao, type Busca, type Contato, type QuemEscreve, type TipoEmail } from '../lib/prospeccao';
import { getApp } from '../store/store';
import { uid } from '../lib/util';
import { cApi, connectorConf } from './connector';

export interface Situacao { gmail: { email: string } | null; hoje: number; porDia: number; quem: QuemEscreve; ia: boolean; buscas: Busca[]; exemplo?: boolean }
export interface Pedido { tipo: TipoEmail; alvo: string; cidade: string; quantos: number; oferta: string; lista?: string }
const env = (method: string, corpo: unknown = {}): RequestInit => ({ method, body: JSON.stringify(corpo) });

// ---- exemplo, só neste aparelho ----
const NOMES = ['Aurora', 'Porto Belo', 'Horizonte', 'Ipê', 'Maré Alta', 'Monte Azul', 'Girassol', 'Atlântica', 'São Bento', 'Primavera', 'Vila Nova', 'Estrela', 'Serra Verde', 'Bela Vista', 'Novo Tempo', 'Alvorada', 'Cedro', 'Imperial', 'Tropical', 'Central'];
let ex: Busca[] = [];
const quemEx = (): QuemEscreve => { const c = getApp().company; return { empresa: c.tradeName || c.name || 'Sua empresa', dono: c.owner, cidade: c.city, telefone: c.phone, faz: c.segment ? `Trabalhamos com ${c.segment.toLowerCase()}` : '' }; };
const passos = (b: Busca, l: [number, Partial<Busca>][]) => l.forEach(([t, p]) => setTimeout(() => { if (ex.includes(b) && b.etapa !== 'erro') Object.assign(b, p); }, t));
function contatosEx(p: Pedido): Contato[] {
  const base = p.tipo === 'lista' ? lerLista(p.lista ?? '').map((x) => ({ ...x, site: '' })) : Array.from({ length: p.quantos + 4 }, (_, i) => {
    const nome = `${(alvoDe(p.alvo)?.nome ?? p.alvo).split(' ')[0].replace(/ões$/, 'ão').replace(/s$/, '')} ${NOMES[i % NOMES.length]}${i >= NOMES.length ? ' 2' : ''}`, k = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return { nome, email: p.tipo === 'gmail' ? `${k}@gmail.com` : `contato@${k}.com.br`, site: '' };
  });
  return base.map((x, i) => { const chance = p.tipo === 'lista' ? 'boa' as const : i >= p.quantos ? 'fora' as const : i % 4 === 3 ? 'media' as const : 'boa' as const; return { id: uid(), ...x, ramo: p.alvo, sobre: '', chance, motivo: chance === 'boa' ? 'está no site da empresa e recebe e-mail' : chance === 'media' ? 'está no mapa público e recebe e-mail' : 'este endereço não recebe e-mail', marcado: chance !== 'fora', assunto: '', texto: '', estado: 'novo' as const }; });
}
const achar = (id: string) => ex.find((b) => b.id === id)!;
const copia = (b: Busca) => structuredClone(b);

const local = {
  async ver(): Promise<Situacao> { return { gmail: null, hoje: 0, porDia: 40, quem: quemEx(), ia: false, buscas: ex.map(copia), exemplo: true }; },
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
  async escrever(id: string, ids: string[]) {
    const b = achar(id);
    for (const c of b.contatos) c.marcado = ids.includes(c.id);
    Object.assign(b, { etapa: 'escrevendo', progresso: 10, restaS: 5 });
    setTimeout(() => { for (const c of b.contatos) if (c.marcado) Object.assign(c, mensagemPadrao(c, quemEx(), b.oferta, b.tipo), { estado: 'escrito' }); }, 3500);
    passos(b, [[2000, { progresso: 60 }], [4000, { etapa: 'escritos', progresso: 100, restaS: 0 }]]);
    return copia(b);
  },
  async contato(id: string, cid: string, p: Record<string, unknown>) {
    const b = achar(id), c = b.contatos.find((x) => x.id === cid)!;
    const { enviado, sair, ...resto } = p; Object.assign(c, resto);
    if (enviado) c.estado = 'enviado';
    if (sair) Object.assign(c, { marcado: false, chance: 'fora', motivo: 'pediu para não receber' });
    return copia(b);
  },
  async parar(id: string) { const b = achar(id); Object.assign(b, { etapa: 'erro', recado: 'Busca cancelada.' }); return copia(b); },
  async apagar(id: string) { ex = ex.filter((b) => b.id !== id); },
};
/** o endereço .invalid é o da demonstração: lá a busca é um exemplo, feito dentro da página */
const temServidor = () => { const c = connectorConf(); return !!c && !/\.invalid$/.test(c.url); };
export const verProspeccao = () => (temServidor() ? cApi<Situacao>('/api/prospeccao') : local.ver());
export const verBusca = (id: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}`) : local.uma(id));
export const procurarClientes = (p: Pedido) => (temServidor() ? cApi<Busca>('/api/prospeccao', env('POST', p)) : local.procurar(p));
export const escreverMensagens = (id: string, ids: string[]) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/escrever`, env('POST', { ids })) : local.escrever(id, ids));
export const mudarContato = (id: string, cid: string, p: { assunto?: string; texto?: string; enviado?: boolean; sair?: boolean }) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/contato/${cid}`, env('PUT', p)) : local.contato(id, cid, p));
export const enviarTodas = (id: string) => cApi<Busca>(`/api/prospeccao/${id}/enviar`, env('POST'));
export const pararBusca = (id: string) => (temServidor() ? cApi<Busca>(`/api/prospeccao/${id}/parar`, env('POST')) : local.parar(id));
export const apagarBusca = async (id: string) => { if (temServidor()) await cApi(`/api/prospeccao/${id}`, { method: 'DELETE' }); else await local.apagar(id); };
export const conectarGmail = (email: string, senha: string) => cApi<Situacao>('/api/prospeccao/gmail', env('PUT', { email, senha }));
export const desligarGmail = () => cApi<Situacao>('/api/prospeccao/gmail', { method: 'DELETE' });
