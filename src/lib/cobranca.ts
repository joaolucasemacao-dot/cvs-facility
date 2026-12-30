// Cobrar: entende "cobrar 150 da Maria até sexta" e escreve a mensagem. Puro.
import { algarismos } from './entenderFala.ts';
import { addDays, fmtShort, parseDatePt, toYMD } from './dates.ts';

export interface CobrancaFalada { nome: string; valor: number; vence: string; de: string }
export function entenderCobranca(fala: string, agora = new Date()): CobrancaFalada {
  const t = algarismos(fala).replace(/\s+/g, ' ').trim();
  const v = t.match(/r\$\s*(\d[\d.]*(?:,\d{1,2})?)/i) ?? t.match(/(\d[\d.]*(?:,\d{1,2})?)\s*(?:reais|real|conto|pila)/i) ?? t.match(/\b(?:cobr\w*|deve|devendo|valor(?: de)?)\s+(\d[\d.]*(?:,\d{1,2})?)/i);
  const cent = t.match(/(?:reais|real)\s+e\s+(\d{1,2})\s+centavos/i);
  const valor = v ? Number(v[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) + (cent ? Number(cent[1]) / 100 : 0) : 0;
  const NOME = '((?:[A-ZÀ-Ý][\\wÀ-ÿ]+)(?:\\s+(?:d[aeo]s?\\s+)?[A-ZÀ-Ý][\\wÀ-ÿ]+){0,3})';
  const nome = (t.match(new RegExp(`(?:\\b[Dd][ao]|\\b[Aa]o?|\\b[Pp]ara|\\b[Pp]r[ao]|\\b[Dd]e)\\s+${NOME}`)) ?? t.match(new RegExp(`${NOME}\\s+(?:me\\s+)?(?:deve|está devendo|tá devendo|precisa pagar)`)))?.[1] ?? '';
  const quando = parseDatePt(t, agora);
  const de = (t.match(/\b(?:pel[ao]|referente (?:a|ao|à)|d[ao]s?|por causa d[ao])\s+((?!r\$)[a-zà-ÿ][^,.\d]*?)(?=\s+(?:até|para|vence|dia|amanhã|hoje|d[ao] [A-ZÀ-Ý])|[,.]|$)/)?.[1] ?? '').trim();
  return { nome: /^(Segunda|Terça|Quarta|Quinta|Sexta|Sábado|Domingo)$/.test(nome) ? '' : nome, valor: Math.round(valor * 100) / 100, vence: quando ?? toYMD(addDays(agora, 3)), de: de === nome ? '' : de.slice(0, 60) };
}

export type Situacao = 'paga' | 'atrasada' | 'hoje' | 'vai';
export const situacao = (c: { status: string; due: string }, hoje: string): Situacao => (c.status === 'paga' ? 'paga' : c.due < hoje ? 'atrasada' : c.due === hoje ? 'hoje' : 'vai');

export function mensagemCobranca(c: { customer: string; description: string; amount: number; due: string; status: string; lembretes?: string[] }, empresa: string, hoje: string, link = ''): string {
  const nome = c.customer.trim().split(' ')[0], valor = `R$ ${c.amount.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  const oque = c.description.trim() ? ` (${c.description.trim()})` : '', s = situacao(c, hoje);
  const aqui = empresa ? ` Aqui é da ${empresa}.` : '';
  const corpo = s === 'atrasada'
    ? `${c.lembretes?.length ? 'Passando de novo' : 'Passando'} para lembrar do pagamento de ${valor}${oque}, que venceu em ${fmtShort(c.due)}. Se já pagou, pode desconsiderar.`
    : s === 'hoje' ? `Lembrando que o pagamento de ${valor}${oque} vence hoje.` : `Segue o pagamento de ${valor}${oque}, com vencimento em ${fmtShort(c.due)}.`;
  return `Oi, ${nome}! Tudo bem?${aqui}\n${corpo}\n${link ? `Para pagar no Pix ou no cartão, toque aqui:\n${link}` : 'O código Pix está na próxima mensagem. É só copiar e colar no app do seu banco.'}`;
}
