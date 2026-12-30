// Quanto o app já rendeu: dinheiro que a pessoa CONFIRMOU que economizou, e o tempo que os agentes pouparam (estimativa aberta).
import type { Activity, Conversation, Economia, Invoice, Post } from '../store/types';
import { round2 } from './util.ts';

/** Economia mensal conta uma vez por mês desde o dia em que foi confirmada; a avulsa conta uma vez só. */
export function economizado(l: Economia[], agora = new Date()): { porMes: number; total: number } {
  let total = 0, porMes = 0;
  for (const e of l) {
    if (!(e.valor > 0)) continue;
    if (!e.mensal) { total += e.valor; continue; }
    const d = new Date(e.at);
    const meses = Math.max(1, (agora.getFullYear() - d.getFullYear()) * 12 + agora.getMonth() - d.getMonth() + 1);
    porMes += e.valor; total += e.valor * meses;
  }
  return { porMes: round2(porMes), total: round2(total) };
}

/** minutos que uma pessoa levaria em cada tarefa (de propósito, por baixo) */
export const MINUTOS = { resposta: 2, arte: 30, nota: 8, email: 10 } as const;
export interface TempoPoupado { minutos: number; itens: { emoji: string; nome: string; quantos: number; minutos: number }[] }
export function tempoPoupado(e: { conversations: Conversation[]; posts: Post[]; invoices: Invoice[]; emails?: number; activity?: Activity[] }, mes: string): TempoPoupado {
  const no = (d?: string) => !!d && d.startsWith(mes);
  const q = {
    resposta: e.conversations.filter((c) => c.channel !== 'simulacao').reduce((n, c) => n + c.messages.filter((m) => m.from === 'agente' && no(m.at)).length, 0),
    arte: e.posts.filter((p) => no(p.createdAt)).length,
    nota: e.invoices.filter((i) => i.status === 'autorizada' && no(i.createdAt)).length,
    email: e.emails ?? 0,
  };
  const nomes: Record<keyof typeof q, [string, string]> = { resposta: ['💬', 'respostas a clientes'], arte: ['🎨', 'artes prontas'], nota: ['🧾', 'notas emitidas'], email: ['✉️', 'e-mails escritos'] };
  const itens = (Object.keys(q) as (keyof typeof q)[]).filter((k) => q[k] > 0).map((k) => ({ emoji: nomes[k][0], nome: nomes[k][1], quantos: q[k], minutos: q[k] * MINUTOS[k] }));
  return { minutos: itens.reduce((a, i) => a + i.minutos, 0), itens };
}
export const falaTempo = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 && min < 600 ? ` ${min % 60}` : ''}`);

/** o que aconteceu no mês, contado do que está guardado (nada estimado) */
export function doMes(e: { conversations: Conversation[] }, mes: string): { pessoas: number; fechados: number; respostas: number } {
  const c = e.conversations.filter((x) => x.channel !== 'simulacao'), no = (d?: string) => !!d && d.startsWith(mes), ult = (x: Conversation) => x.messages[x.messages.length - 1]?.at ?? x.updatedAt;
  return { pessoas: c.filter((x) => x.messages.some((m) => m.from === 'cliente' && no(m.at))).length, fechados: c.filter((x) => x.stage === 'fechado' && no(ult(x))).length, respostas: c.reduce((n, x) => n + x.messages.filter((m) => m.from === 'agente' && no(m.at)).length, 0) };
}
export const mesAnterior = (mes: string) => { const [a, m] = mes.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };
/** "5 a mais que em novembro"; vazio quando não há com o que comparar */
export const comparar = (agora: number, antes: number, nome: string) => (!antes ? '' : agora === antes ? `igual a ${nome}` : `${Math.abs(agora - antes)} a ${agora > antes ? 'mais' : 'menos'} que em ${nome}`);
