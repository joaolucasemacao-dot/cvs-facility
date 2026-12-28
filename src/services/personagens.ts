// Personagens: o que o app pede ao servidor. Quem são, o que lembram, com quem conversaram e os testes.
import { cApi, connectorConf } from './connector';
import type { Entrada } from '../sala/sala';
import type { Relatorio } from '../sala/relatorio';
import type { Evento, Fala, Persona, Reuniao } from './clone';

export interface Personagem {
  id: string; dono: string; posso: boolean; nome: string; objetivo: string; contexto: string; persona: Persona; fala: Fala; rosto: string; voz: string; motor: 'cvs' | 'nuance';
  nuance: { persona_id?: string; expressiveness?: number }; liberado: boolean; convidar: string | null; minutos: number; juntos: number;
  avaliacao: { naturalidade: number; voz: number; respostas: number; rapidez: number; em: number; por: string } | null; conversas: number; ultima: number | null; impedimento: string;
}
export interface Corpos {
  corpos: { id: string; nome: string; sintetico: boolean }[]; faltam: { arquivo: string; nome: string; descricao: string; origem: string }[]; vozes: { id: string; nome: string }[];
}
export interface Lista extends Corpos { personagens: Personagem[]; nuance: { ligada: boolean; idiomas: string[]; dolaresPorMinuto: number; personas: { id: string; nome: string }[] } }
export interface Memorias { ligada: boolean; itens: { id: string; tipo: string; texto: string; em: number }[] }
export interface Conversa { id: string; com: string; pessoa: string | null; em: number; minutos: number; linhas: number; estado: string; motivo: string | null }
export interface Avaliacao { id: string; com: string; em: number; medido: Partial<Relatorio>; notas: Record<string, number>; observacao: string }

const p = (c: string) => `/api/gemeo${c}`;
const manda = <T>(metodo: string, c: string, b: unknown = {}) => cApi<T>(p(c), { method: metodo, body: JSON.stringify(b) });
export const elenco = {
  lista: () => cApi<Lista>(p('/personagens')),
  uma: (id: string) => cApi<Personagem>(p(`/personagens/${id}`)),
  salvar: (id: string | null, d: Partial<Personagem>) => manda<Personagem>(id ? 'PUT' : 'POST', `/personagens${id ? `/${id}` : ''}`, d),
  apagar: (id: string) => cApi(p(`/personagens/${id}`), { method: 'DELETE' }),
  liberar: (id: string, ligado: boolean, notas?: Record<string, number>) => manda<Personagem>('POST', `/personagens/${id}/liberar`, { ligado, notas }),
  conversar: (id: string) => manda<{ reuniao: Reuniao; entrada: Entrada }>('POST', `/personagens/${id}/conversar`),
  passeDaNuance: (id: string, camera: boolean) => manda<{ token: string; avisos: string[] }>('POST', `/personagens/${id}/nuance`, { camera }),
  registrar: (id: string, d: { comecou: number; linhas: { de: 'pessoa' | 'ela'; texto: string; em: number }[]; medidas: unknown }) => manda<{ id: string }>('POST', `/personagens/${id}/registrar`, d),
  conversas: (id: string) => cApi<Conversa[]>(p(`/personagens/${id}/conversas`)),
  /** tudo o que foi dito numa conversa que já acabou */
  falas: (reuniao: string) => cApi<{ reuniao: Reuniao; eventos: Evento[] }>(p(`/reunioes/${reuniao}?depois=0&espera=0`)),
  apagarConversas: (id: string, qual?: string) => cApi(p(`/personagens/${id}/conversas${qual ? `?qual=${qual}` : ''}`), { method: 'DELETE' }),
  memorias: (id: string) => cApi<Memorias>(p(`/personagens/${id}/memorias`)),
  lembrar: (id: string, ligada: boolean) => manda<Memorias>('POST', `/personagens/${id}/memorias`, { ligada }),
  esquecer: (id: string, memoria: string) => cApi<Memorias>(p(`/personagens/${id}/memorias/${memoria}`), { method: 'DELETE' }),
  instalar: (f: File) => cApi<Corpos>(p('/corpos'), { method: 'POST', body: f, headers: { 'Content-Type': 'application/octet-stream' } }),
  avaliar: (reuniao: string, d: { medido: unknown; notas: Record<string, number>; observacao: string }) => manda<Avaliacao[]>('POST', `/reunioes/${reuniao}/avaliar`, d),
  avaliacoes: () => cApi<Avaliacao[]>(p('/avaliacoes')),
};

/** a foto é particular: vem com o crachá e vira um endereço só desta tela */
export async function retrato(de: 'personagens' | 'corpos', id: string): Promise<string | null> {
  const c = connectorConf();
  if (!c) return null;
  const r = await fetch(`${c.url}/api/gemeo/${de}/${id}/retrato`, { headers: { Authorization: `Bearer ${c.token}` } }).catch(() => null);
  return r?.ok ? URL.createObjectURL(await r.blob()) : null;
}
