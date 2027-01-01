// O que o Joe faz sozinho, visto pelo app: abrir a tela certa, receber um pagamento e mandar com um toque.
import type { AvisoJoe, Charge, RotinaJoe } from '../store/types';
import { useApp, getApp } from '../store/store';
import { toYMD } from '../lib/dates';
import { waLink } from '../lib/util';
import { cApi, connectorConf } from './connector';
import { toast } from '../components/ui';
import { money } from '../lib/util';

export type ParteDoJoe = 'followup' | 'agenda' | 'cobranca' | 'avisos';
const ABA = 'cvs-joe-parte';
export const abrirJoe = (p: ParteDoJoe) => { try { sessionStorage.setItem(ABA, p); } catch { /* sem espaço */ } location.hash = '#/agente/joe'; };
export const pegarParte = (): ParteDoJoe | null => { try { return sessionStorage.getItem(ABA) as ParteDoJoe | null; } catch { return null; } };
export const largarParte = () => { try { sessionStorage.removeItem(ABA); } catch { /* sem espaço */ } };

export const mudarRotina = (p: Partial<RotinaJoe>) => useApp.setState((s) => ({ rotinaJoe: { ...s.rotinaJoe, ...p } }));
export const marcarAviso = (id: string, estado: AvisoJoe['estado']) => useApp.setState((s) => ({ avisosJoe: s.avisosJoe.map((a) => (a.id === id ? { ...a, estado } : a)) }));
export const linkDoAviso = (a: AvisoJoe) => waLink(a.phone, a.texto);

/** o dono conferiu: a cobrança fecha e o dinheiro entra nas receitas */
export function receberCobranca(c: Charge) {
  getApp().updateCharge(c.id, { status: 'paga', pagaEm: toYMD(new Date()), dizPagou: undefined, prometeu: undefined, pausada: undefined });
  useApp.setState((s) => ({ avisosJoe: s.avisosJoe.map((a) => (a.ref === c.id && a.estado === 'toque' ? { ...a, estado: 'feito' as const } : a)) }));
  getApp().addTransactions([{ type: 'receita', description: `${c.customer}${c.description ? ` — ${c.description}` : ''}`, category: 'Vendas de serviços', amount: c.amount, date: toYMD(new Date()), recurrence: 'unica', status: 'pago', source: 'manual' }]);
  toast.ok(`Recebimento de ${money(c.amount)} lançado nas receitas.`);
}

export interface SituacaoModelos { conta: boolean; erro?: string; modelos: { id: string; nome: string; texto: string; estado: 'falta' | 'analise' | 'pronto' | 'recusado' }[] }
const real = () => { const c = connectorConf(); return !!c && !/\.invalid$/.test(c.url); };
export const verModelos = async (): Promise<SituacaoModelos | null> => (real() ? cApi<SituacaoModelos>('/api/whatsapp/modelos') : null);
export const pedirModelos = () => cApi<SituacaoModelos>('/api/whatsapp/modelos', { method: 'POST' });
