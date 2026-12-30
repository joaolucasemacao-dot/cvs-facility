// Quanto o app já rendeu: dinheiro que a pessoa CONFIRMOU que economizou, e o tempo que os agentes pouparam (estimativa aberta).
import type { Activity, Charge, Conversation, Economia, Invoice, Post } from '../store/types';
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
export const MINUTOS = { resposta: 2, arte: 30, nota: 8, cobranca: 4, email: 10 } as const;
export interface TempoPoupado { minutos: number; itens: { emoji: string; nome: string; quantos: number; minutos: number }[] }
export function tempoPoupado(e: { conversations: Conversation[]; posts: Post[]; invoices: Invoice[]; charges: Charge[]; emails?: number; activity?: Activity[] }, mes: string): TempoPoupado {
  const no = (d?: string) => !!d && d.startsWith(mes);
  const q = {
    resposta: e.conversations.filter((c) => c.channel !== 'simulacao').reduce((n, c) => n + c.messages.filter((m) => m.from === 'agente' && no(m.at)).length, 0),
    arte: e.posts.filter((p) => no(p.createdAt)).length,
    nota: e.invoices.filter((i) => i.status === 'autorizada' && no(i.createdAt)).length,
    cobranca: e.charges.reduce((n, c) => n + (c.lembretes ?? []).filter(no).length, 0),
    email: e.emails ?? 0,
  };
  const nomes: Record<keyof typeof q, [string, string]> = { resposta: ['💬', 'respostas a clientes'], arte: ['🎨', 'artes prontas'], nota: ['🧾', 'notas emitidas'], cobranca: ['💸', 'cobranças enviadas'], email: ['✉️', 'e-mails escritos'] };
  const itens = (Object.keys(q) as (keyof typeof q)[]).filter((k) => q[k] > 0).map((k) => ({ emoji: nomes[k][0], nome: nomes[k][1], quantos: q[k], minutos: q[k] * MINUTOS[k] }));
  return { minutos: itens.reduce((a, i) => a + i.minutos, 0), itens };
}
export const falaTempo = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 && min < 600 ? ` ${min % 60}` : ''}`);
