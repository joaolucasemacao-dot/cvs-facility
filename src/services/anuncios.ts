// Fala com o servidor sobre os anúncios da Meta (a mesma peça serve para o cliente e para o painel da revenda).
import { useCallback, useEffect, useState } from 'react';
import { tetoCentavos, type Verba } from '../lib/anuncios';
import type { DadosCarrossel } from '../lib/carrossel';
import { getApp } from '../store/store';
import { cApi, connectorConf } from './connector';
import { emBase64, type Pronto } from './carrossel';
import { money } from '../lib/util';

export interface Anuncio { id: string; cliente: string; nome: string; total: number; dias: number; cidade: string; fim: string; estado: 'ativo' | 'pausado' | 'acabou'; gasto: number; conversas: number }
export interface SituacaoAnuncios { ligado: boolean; conta: string; pagina: string; lista: Anuncio[] }
export interface Escolha { id: string; nome: string }
const VAZIA: SituacaoAnuncios = { ligado: false, conta: '', pagina: '', lista: [] };

export function useAnuncios() {
  const [s, setS] = useState<SituacaoAnuncios>(VAZIA), [lido, setLido] = useState(false), servidor = !!connectorConf();
  const ver = useCallback(async () => { if (servidor) try { setS(await cApi<SituacaoAnuncios>('/api/anuncios')); setLido(true); } catch { /* sem internet ou versão antiga: segue o caminho pelo Instagram */ } }, [servidor]);
  useEffect(() => { void ver(); }, [ver]);
  return { ...s, servidor, lido, ver };
}
export const ligarConta = (b: { token?: string; conta?: string; pagina?: string }) => cApi<SituacaoAnuncios & { contas: Escolha[]; paginas: Escolha[] }>('/api/anuncios/ligar', { method: 'POST', body: JSON.stringify(b) });
export const paginasDaConta = async () => (await cApi<{ paginas: Escolha[] }>('/api/anuncios/paginas')).paginas;
export const mudarAnuncio = (id: string, o: 'ligar' | 'pausar') => cApi<Anuncio>(`/api/anuncios/${id}/${o}`, { method: 'POST', body: '{}' });
export const pausarTodos = () => cApi<SituacaoAnuncios & { falhou: string[] }>('/api/anuncios/pausar-todos', { method: 'POST', body: '{}' });

export async function anunciar(p: Pronto, v: Verba & { cidade: string; uf: string; nome: string; cliente?: string; texto?: string }): Promise<Anuncio> {
  return cApi<Anuncio>('/api/anuncios', { method: 'POST', body: JSON.stringify({ cliente: v.cliente, nome: v.nome, cidade: v.cidade, uf: v.uf, porDia: v.porDia, dias: v.dias, confirmo: tetoCentavos(v), titulo: p.titulo, texto: v.texto ?? p.legenda, imagens: await Promise.all(p.imagens.slice(0, 5).map(emBase64)), ligar: true }) });
}

/** o que o app já sabe da própria empresa, no formato do carrossel */
export function dadosDaEmpresa(so?: string): DadosCarrossel {
  const { company: c, produtos } = getApp();
  const l = produtos.filter((p) => p.ativo !== false && p.nome).sort((a, b) => Number(b.nome === so) - Number(a.nome === so));
  return { nome: c.tradeName || c.name || 'Minha empresa', faz: c.sobre?.split(/(?<=[.!?])\s/)[0]?.slice(0, 120), segmento: c.segment, cidade: c.city, vende: l.slice(0, 3).map((p) => `${p.nome}${p.preco ? ` · ${money(p.preco)}` : ''}`), ...(so && !l.some((p) => p.nome === so) ? { vende: [so, ...l.slice(0, 2).map((p) => p.nome)] } : {}) };
}
