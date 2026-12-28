// Vozes na nuvem: o que a tela do laboratório pergunta ao servidor.
import type { AgentId } from '../agents/registry';
import { cApi } from './connector';

export type IdFornecedor = 'cartesia' | 'elevenlabs';
export const EMOCOES = { neutra: 'Neutra', calma: 'Calma', gentil: 'Gentil', confiante: 'Confiante', animada: 'Animada', curiosa: 'Curiosa', firme: 'Firme', acolhedora: 'Acolhedora' } as const;
export type Emocao = keyof typeof EMOCOES;
export const NOTAS = { naturalidade: 'Parece uma pessoa conversando?', pronuncia: 'O português é daqui?', expressividade: 'Tem emoção na medida?', qualidade: 'O som é limpo?' } as const;
export type Nota = keyof typeof NOTAS;
export interface Perfil { fornecedor: IdFornecedor | ''; vozes: Partial<Record<IdFornecedor, { id: string; nome: string }>>; genero: 'feminina' | 'masculina'; ritmo: number; emocao: Emocao; expressao: number; estilo: string; demo: string }
export interface FornecedorInfo { id: IdFornecedor; nome: string; modelo: string; chave: string; site: string; pronto: boolean; preco: number; precoDe: string }
export interface Resumo { fornecedor: IdFornecedor; testes: number; comNota: number; notas: Record<Nota, number | null>; ouvidoMs: number | null; servidorMs: number | null; vezesTempoReal: number | null; custoMinuto: number | null; pontos: number | null }
export interface Teste { id: string; em: number; quem: string; frase: string; fornecedor: IdFornecedor; voz: string; modelo: string; servidorMs: number | null; ouvidoMs: number | null; audioMs: number | null; notas: Partial<Record<Nota, number>>; custo: number }
export interface Laboratorio { resumos: Resumo[]; recomendado: { fornecedor: IdFornecedor | null; porque: string }; testes: Teste[] }
export interface Clone { id: string; nome: string; pessoa: string; fornecedor: IdFornecedor; voz: string; criado_em: number; revogado_em: number | null }
export interface Vozes { fornecedores: FornecedorInfo[]; agentes: Record<AgentId, Perfil>; laboratorio: Laboratorio; uso: { fornecedor: IdFornecedor; letras: number; audio: number; falas: number; custo: number }[]; autorizacao: string; cuido: boolean; clones: Clone[]; aviso?: string | null }
export interface VozDoCatalogo { id: string; nome: string; genero: string; brasileira: boolean; minha: boolean; descricao?: string }

const corpo = (method: string, d?: unknown): RequestInit => ({ method, ...(d === undefined ? {} : { body: JSON.stringify(d) }) });
export const vozes = {
  ver: () => cApi<Vozes>('/api/vozes'),
  catalogo: (f: IdFornecedor, genero = '', busca = '') => cApi<VozDoCatalogo[]>(`/api/vozes/catalogo/${f}?genero=${genero}&busca=${encodeURIComponent(busca)}`),
  agente: (a: AgentId, d: Partial<Omit<Perfil, 'vozes'>> & { vozes?: Partial<Record<IdFornecedor, { id: string; nome: string } | null>> }) => cApi<Vozes>(`/api/vozes/agentes/${a}`, corpo('PUT', d)),
  anotar: (id: string, d: { ouvidoMs?: number; notas?: Partial<Record<Nota, number>> }) => cApi<Laboratorio>(`/api/vozes/testes/${id}`, corpo('PUT', d)),
  limpar: () => cApi<Laboratorio>('/api/vozes/testes', corpo('DELETE')),
  preco: (f: IdFornecedor, porMil: number) => cApi<Vozes>(`/api/vozes/precos/${f}`, corpo('PUT', { porMil })),
  clonar: (d: { nome: string; pessoa: string; fornecedor: IdFornecedor; propria: boolean; autorizo: boolean; audio: string; tipo: string }) => cApi<Vozes>('/api/vozes/clones', corpo('POST', d)),
  revogar: (id: string) => cApi<Vozes>(`/api/vozes/clones/${id}`, corpo('DELETE')),
};
