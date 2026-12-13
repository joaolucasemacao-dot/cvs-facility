import { chave } from './espaco';
// Consumo de IA: tokens por dia e custo estimado (preços oficiais por milhão de tokens).
// Chamadas feitas direto deste aparelho ficam aqui; as do servidor (Joe no WhatsApp e a ponte /api/ai) vêm de /api/consumo.
import { cApi, connectorConf } from '../services/connector';

/** US$ por milhão de tokens: entrada, saída, leitura de cache. Escrita de cache = 1,25 × entrada. */
export const PRECOS: Record<string, { nome: string; entrada: number; saida: number; cache: number }> = {
  'claude-opus-5-5': { nome: 'Claude Opus 5.5', entrada: 4, saida: 20, cache: 0.2 },
  'claude-sonnet-5-5': { nome: 'Claude Sonnet 5.5', entrada: 2, saida: 10, cache: 0.1 },
  'claude-haiku-5-5': { nome: 'Claude Haiku 5.5', entrada: 0.1, saida: 0.5, cache: 0.01 },
};
// imagens do Google: o preço por imagem é informado no painel do dono (não é cobrado por token aqui)
const SEM_PRECO = { nome: 'Google (imagens)', entrada: 0, saida: 0, cache: 0 };
const precoDe = (modelo: string) => (/gemini/.test(modelo) ? SEM_PRECO : PRECOS[Object.keys(PRECOS).find((k) => modelo.startsWith(k)) ?? (/haiku/.test(modelo) ? 'claude-haiku-5-5' : /sonnet/.test(modelo) ? 'claude-sonnet-5-5' : 'claude-opus-5-5')]);

export interface LinhaConsumo { dia: string; origem: string; modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number; chamadas: number }
export interface Uso { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }

const CHAVE = chave('cvs-consumo-ia');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function ler(): LinhaConsumo[] {
  try { return JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as LinhaConsumo[]; } catch { return []; }
}

/** Anota o consumo de uma chamada feita direto deste aparelho. */
export function registrarConsumoLocal(origem: string, modelo: string, u: Uso | null | undefined) {
  if (!u) return;
  try {
    const linhas = ler();
    const dia = hoje();
    let l = linhas.find((x) => x.dia === dia && x.origem === origem && x.modelo === modelo);
    if (!l) { l = { dia, origem, modelo, entrada: 0, saida: 0, cache_lido: 0, cache_criado: 0, chamadas: 0 }; linhas.push(l); }
    l.entrada += u.input_tokens ?? 0; l.saida += u.output_tokens ?? 0; l.cache_lido += u.cache_read_input_tokens ?? 0; l.cache_criado += u.cache_creation_input_tokens ?? 0; l.chamadas += 1;
    const limite = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    localStorage.setItem(CHAVE, JSON.stringify(linhas.filter((x) => x.dia >= limite)));
  } catch { /* sem armazenamento: segue sem anotar */ }
}

export function custoUS(l: Pick<LinhaConsumo, 'modelo' | 'entrada' | 'saida' | 'cache_lido' | 'cache_criado'>): number {
  const p = precoDe(l.modelo);
  return (l.entrada * p.entrada + l.saida * p.saida + l.cache_lido * p.cache + l.cache_criado * p.entrada * 1.25) / 1e6;
}

/** Tudo junto: este aparelho + servidor. */
export async function lerConsumo(): Promise<{ linhas: LinhaConsumo[]; servidor: boolean }> {
  return lerConsumoDe(connectorConf());
}

/** Consumo de uma empresa: este aparelho (se for a própria) + o servidor dela. */
export async function lerConsumoDe(conf: { url: string; token: string } | null, incluirAparelho = true): Promise<{ linhas: LinhaConsumo[]; servidor: boolean }> {
  const local = incluirAparelho ? ler().map((l) => ({ ...l, origem: `aparelho:${l.origem}` })) : [];
  if (!conf) return { linhas: local, servidor: false };
  try {
    const r = await cApi<{ linhas: LinhaConsumo[] }>('/api/consumo?dias=62', {}, conf);
    return { linhas: [...local, ...(r.linhas ?? [])], servidor: true };
  } catch (e) {
    if (!incluirAparelho) throw e;
    return { linhas: local, servidor: false };
  }
}

export function resumir(linhas: LinhaConsumo[], filtro: (dia: string) => boolean) {
  const sel = linhas.filter((l) => filtro(l.dia));
  return {
    chamadas: sel.reduce((a, l) => a + l.chamadas, 0),
    entrada: sel.reduce((a, l) => a + l.entrada + l.cache_lido + l.cache_criado, 0),
    saida: sel.reduce((a, l) => a + l.saida, 0),
    custo: sel.reduce((a, l) => a + custoUS(l), 0),
    joe: sel.filter((l) => l.origem === 'joe-whatsapp').reduce((a, l) => a + custoUS(l), 0),
  };
}
