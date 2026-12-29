// Clone digital: o que o app pede ao servidor. Todo o trabalho pesado acontece lá.
import { cApi, connectorConf, ConnectorError } from './connector';
import type { Entrada } from '../sala/sala';

export type Passo = 'frente' | 'esquerda' | 'direita' | 'cima' | 'baixo' | 'centro' | 'sorriso' | 'autorizacao' | 'natural' | 'explicacao' | 'entusiasmo';
export interface Analise { ok: boolean; nota?: number; dicas: string[]; medidas?: Record<string, number>; ouviu?: string }
export interface Persona {
  name?: string; personality?: string; speaking_style?: string; formality?: string; humor?: string; pace?: string; topics?: string; avoid?: string; professional?: string; vocabulary?: string;
  experience?: string; opinions?: string; limits?: string; approval?: string; learn?: string; knowledge?: { title: string; text: string }[];
  /** o que ela vende e até onde pode ceder; o mínimo fica entre o dono e o motor */
  deal?: { offer?: string; price?: number; floor?: number; trades?: string; close?: string };
}
export interface Fala { speed?: number; expressiveness?: number; intonation?: number; pause?: number; nuvem?: { agente: string } | null }
export type EstadoClone = 'rascunho' | 'criando' | 'falhou' | 'pronto' | 'aprovado';
export interface CloneResumo { id: string; nome: string; dono: string; estado: EstadoClone; ativo: boolean; revogadoEm: number | null; permissoes: { usar?: string[] }; posso: boolean }
export interface Clone extends CloneResumo {
  persona: Persona; fala: Fala; textos: Record<string, string>; versao: number; criadoEm: number; aprovadoEm: number | null; reunioes: number;
  consentimento: { em: number; por: string; vozConferida?: boolean } | null;
  passos: Record<string, { partes: number; pronto?: boolean; conferindo?: number; analise?: Analise }>;
  documentos: { id: string; nome: string; bytes: number; estado: 'lendo' | 'pronto' | 'falhou'; letras?: number; erro?: string }[];
  relatorio: { ok?: boolean; motivo?: string; semelhanca_voz?: number; clareza?: number; segundos?: number; melhorando?: boolean } | null;
  avaliacao: { semelhanca: number | null; voz: number | null; naturalidade: number | null } | null;
  criacao: { estado: string; motivo: string | null; progresso: Record<string, { valor: number; detalhe: string }> } | null;
}
export type EstadoReuniao = 'agendada' | 'fila' | 'preparando' | 'ao_vivo' | 'reconectando' | 'concluida' | 'cancelada' | 'falhou';
export interface Ata { resumo?: string; decisoes?: string[]; tarefas?: { o_que: string; quem?: string; prazo?: string }[]; pendencias?: string[] }
export interface Reuniao {
  id: string; clone: string; cloneNome: string; tipo: string; titulo: string; plataforma: string; link: string; entrada: 'sala' | 'ponte' | 'assistida'; inicio: number; fim: number; fuso: string; modo: string;
  estado: EstadoReuniao; motivo: string | null; tentativas: number; convidar: string; pessoas: { id: string; nome: string; papel: string }[]; medidas: { fps?: number; atrasados?: number; desenho_ms?: number; cpu?: number; mb?: number; conectado?: boolean; duracao?: number };
  ata: Ata | null; origem: string; comecouEm: number | null; terminouEm: number | null; pausada: boolean; assumida: boolean;
}
export interface Evento { n: number; em: number; tipo: string; [k: string]: unknown }
export interface Capacidade { vagas: number; ativas: number; livres: number; fila?: number; situacao: string; mensagem: string; rosto?: { tipo: 'gerado' | 'simples' | null; texto: string }; plataformas: { plataforma: string; nome: string; forma: string; limite: string | null }[] }
export interface Painel {
  eu: { id: string; papel: string }; fuso: string; ligado: boolean; mensagem?: string; inteligencia: boolean; whatsapp: { ligado: boolean; fone: string | null }; clones: CloneResumo[]; capacidade: Capacidade | null;
  pendentes: { id: string; titulo?: string; inicio?: number; clone: string }[]; agenda?: { id: string; titulo: string; clone: string; inicio: number; fim: number }[];
}
export type Resposta = { aceita: true; reuniao: Reuniao; aviso?: string } | { aceita: false; codigo: string; motivo: string; pendente?: string; livre?: number | null; com?: { titulo: string; inicio: number; fim: number }; outros?: { id: string; nome: string }[] };

const p = (c: string) => `/api/gemeo${c}`;
const post = <T>(c: string, b: unknown = {}) => cApi<T>(p(c), { method: 'POST', body: JSON.stringify(b) });
export const gemeo = {
  painel: () => cApi<Painel>(p('')),
  novo: (nome: string) => post<Clone>('/clones', { nome, proprio: true, ciente: true, responsavel: true }),
  clone: (id: string) => cApi<Clone>(p(`/clones/${id}`)),
  mudar: (id: string, d: { persona?: Persona; fala?: Fala; permissoes?: { usar: string[] } }) => cApi<Clone>(p(`/clones/${id}`), { method: 'PUT', body: JSON.stringify(d) }),
  apagar: (id: string, tudo: boolean) => cApi(p(`/clones/${id}${tudo ? '?tudo=1' : ''}`), { method: 'DELETE' }),
  apagarGravacoes: (id: string) => cApi(p(`/clones/${id}/gravacoes`), { method: 'DELETE' }),
  criar: (id: string) => post<{ criacao: string }>(`/clones/${id}/criar`),
  aprovar: (id: string, n: { semelhanca: number; voz: number; naturalidade: number }) => post<Clone>(`/clones/${id}/aprovar`, n),
  ativar: (id: string, ligado: boolean) => post<Clone>(`/clones/${id}/ativar`, { ligado }),
  testar: (id: string) => post<{ reuniao: Reuniao; entrada: Entrada }>(`/clones/${id}/teste`),
  documento: (id: string, f: File) => cApi<Clone>(p(`/clones/${id}/documentos?nome=${encodeURIComponent(f.name)}`), { method: 'POST', body: f, headers: { 'Content-Type': 'application/octet-stream' } }),
  apagarDocumento: (id: string, doc: string) => cApi<Clone>(p(`/clones/${id}/documentos/${doc}`), { method: 'DELETE' }),
  parte: (id: string, passo: Passo, n: number, b: Blob) => cApi(p(`/clones/${id}/capturas/${passo}/${n}`), { method: 'PUT', body: b, headers: { 'Content-Type': b.type || 'application/octet-stream' } }),
  concluir: (id: string, passo: Passo) => post<Clone>(`/clones/${id}/capturas/${passo}`),
  reunioes: (de: number, ate: number) => cApi<Reuniao[]>(p(`/reunioes?de=${de}&ate=${ate}`)),
  agendar: (d: { clone: string; titulo: string; quando?: string; minutos: number; link: string; modo: string; fuso: string; pedido: string }) => post<Resposta>('/reunioes', d),
  reagendar: (id: string, quando: string, fuso: string, minutos: number) => post<Resposta>(`/reunioes/${id}/reagendar`, { quando, fuso, minutos }),
  cancelar: (id: string) => post<Reuniao>(`/reunioes/${id}/cancelar`),
  encerrar: (id: string) => post(`/reunioes/${id}/encerrar`),
  acompanhar: (id: string, depois: number, espera: number, signal?: AbortSignal) => cApi<{ reuniao: Reuniao; eventos: Evento[] }>(p(`/reunioes/${id}?depois=${depois}&espera=${espera}`), { signal }),
  comando: (id: string, c: { type: string; [k: string]: unknown }) => post(`/reunioes/${id}/comando`, c),
  entrada: (id: string, papel: 'dono' | 'observador' | 'ponte') => post<Entrada>(`/reunioes/${id}/entrada`, { papel }),
  desistir: (pedido: string) => cApi(p(`/pedidos/${pedido}`), { method: 'DELETE' }),
  codigoWhats: () => post<{ codigo: string; mensagem: string; validade: number }>('/whatsapp'),
  soltarWhats: () => cApi(p('/whatsapp'), { method: 'DELETE' }),
  auditoria: () => cApi<{ em: number; quem: string; acao: string; alvo: string }[]>(p('/auditoria')),
};

/** retrato e demonstração são particulares: vêm com o crachá e viram um endereço só desta tela */
export async function arquivoDoClone(id: string, nome: 'retrato' | 'demonstracao'): Promise<string | null> {
  const c = connectorConf();
  if (!c) return null;
  const r = await fetch(`${c.url}/api/gemeo/clones/${id}/arquivo/${nome}`, { headers: { Authorization: `Bearer ${c.token}` } }).catch(() => null);
  return r?.ok ? URL.createObjectURL(await r.blob()) : null;
}

const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Manda a gravação aos pedaços, enquanto grava. Se a internet cair, espera e continua do pedaço que faltou. */
export class Envio {
  private fila: Blob[] = [];
  private n = 0;
  private fim = false;
  private acordar: (() => void) | null = null;
  parado = false;
  private id: string; private passo: Passo; private aoEsperar: (semRede: boolean) => void;
  readonly pronto: Promise<Clone>;
  constructor(id: string, passo: Passo, aoEsperar: (semRede: boolean) => void) { this.id = id; this.passo = passo; this.aoEsperar = aoEsperar; this.pronto = this.rodar(); this.pronto.catch(() => undefined); }
  por(b: Blob) { if (b.size) { this.fila.push(b); this.acordar?.(); } }
  terminar() { this.fim = true; this.acordar?.(); return this.pronto; }
  desistir() { this.parado = true; this.acordar?.(); }
  private async insistir<T>(f: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try { const r = await f(); this.aoEsperar(false); return r; } catch (e) {
        const s = (e as ConnectorError).status;
        if (this.parado || (s !== 0 && s < 500) || i > 40) throw e;
        this.aoEsperar(s === 0);
        await pausa(Math.min(8000, 600 * 2 ** Math.min(i, 4)));
      }
    }
  }
  private async rodar(): Promise<Clone> {
    while (!this.parado) {
      const b = this.fila.shift();
      if (b) { const n = this.n++; await this.insistir(() => gemeo.parte(this.id, this.passo, n, b)); continue; }
      if (this.fim) return this.insistir(() => gemeo.concluir(this.id, this.passo));
      await new Promise<void>((ok) => { this.acordar = ok; });
    }
    throw new Error('Gravação interrompida.');
  }
}

/** espera o servidor dizer se o passo serviu */
export async function conferir(id: string, passo: Passo, viu?: (c: Clone) => void): Promise<Clone> {
  const limite = Date.now() + 90_000;
  for (;;) {
    const c = await gemeo.clone(id).catch((e: ConnectorError) => { if (e.status && e.status < 500) throw e; return null; });
    if (c) { viu?.(c); if (!c.passos[passo]?.conferindo) return c; }
    if (Date.now() > limite) throw new Error('O servidor demorou para conferir a gravação. Tente este passo de novo.');
    await pausa(700);
  }
}

export const FORMATOS_VIDEO = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm', 'video/mp4'];
export const FORMATOS_SOM = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
export const formato = (l: string[]) => (typeof MediaRecorder === 'undefined' ? undefined : l.find((t) => MediaRecorder.isTypeSupported(t)));

export const erroDeCamera = (e: unknown): string => {
  const n = (e as Error)?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'O navegador não deixou usar a câmera ou o microfone. Toque em “Permitir” quando ele perguntar.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Não encontrei câmera ou microfone neste aparelho.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'A câmera está sendo usada por outro aplicativo. Feche-o e tente de novo.';
  return !navigator.mediaDevices ? 'Abra o app pelo endereço seguro (https://) para usar a câmera.' : 'Não consegui abrir a câmera. Tente de novo.';
};

export const ESTADOS: Record<EstadoReuniao, { nome: string; tom: 'good' | 'warn' | 'bad' | '' }> = {
  agendada: { nome: 'Agendada', tom: '' }, fila: { nome: 'Na fila', tom: 'warn' }, preparando: { nome: 'Preparando', tom: 'warn' }, ao_vivo: { nome: 'Ao vivo', tom: 'good' },
  reconectando: { nome: 'Reconectando', tom: 'warn' }, concluida: { nome: 'Encerrada', tom: '' }, cancelada: { nome: 'Cancelada', tom: '' }, falhou: { nome: 'Não aconteceu', tom: 'bad' },
};
export const viva = (r: { estado: string }) => ['fila', 'preparando', 'ao_vivo', 'reconectando'].includes(r.estado);
export const quando = (t: number, fuso?: string) => new Date(t).toLocaleString('pt-BR', { timeZone: fuso, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const PLATAFORMAS: Record<string, string> = { cvs: 'Sala CVS', meet: 'Google Meet', zoom: 'Zoom', teams: 'Microsoft Teams' };
/** instante → valor do campo de data e hora, no fuso escolhido */
export const paraCampo = (t: number, fuso: string) => new Date(t).toLocaleString('sv-SE', { timeZone: fuso }).replace(' ', 'T').slice(0, 16);
