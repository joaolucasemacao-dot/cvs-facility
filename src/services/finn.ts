// Milton: entende despesas faladas, calcula fluxo de caixa, lucro e projeções.
import { getApp } from '../store/store';
import type { Transaction, TxCategory } from '../store/types';
import { FINN_PROMPT } from '../agents/prompts';
import { aiReady, arr, ask, bool, enm, int, num, nullable, obj, str, structured } from '../lib/ai';
import { fromYMD, toYMD, MONTHS_SHORT } from '../lib/dates';
import { money, round2 } from '../lib/util';

export { EXPENSE_CATEGORIES, INCOME_CATEGORIES, demoExtract } from '../lib/extract';
export type { ExtractedTx } from '../lib/extract';
import { demoExtract, EXPENSE_CATEGORIES, INCOME_CATEGORIES, type ExtractedTx } from '../lib/extract';

export async function extractTransactions(text: string): Promise<ExtractedTx[]> {
  if (!aiReady()) return demoExtract(text);
  const schema = obj({
    itens: arr(obj({
      tipo: enm(['receita', 'despesa']),
      descricao: str(),
      categoria: enm([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]),
      valor: num('Valor em reais, ex.: 3500.00 ; 0 se não foi dito'),
      recorrencia: enm(['unica', 'mensal', 'semanal', 'anual']),
      dia_vencimento: nullable(int() as Record<string, unknown>),
      precisa_confirmar: bool('true se algum dado ficou ambíguo'),
    })),
  });
  const r = await structured<{ itens: ExtractedTx[] }>({
    agent: 'finn', master: FINN_PROMPT, content: `Transcrição do áudio do dono:\n"""${text}"""\nExtraia todos os lançamentos.`, schema, effort: 'medium',
  });
  return (Array.isArray(r?.itens) ? r.itens : []).filter((i) => i && typeof i.valor === 'number' && i.valor > 0).map((i) => ({ ...i, valor: round2(i.valor) }));
}

export function toTransaction(x: ExtractedTx): Omit<Transaction, 'id' | 'createdAt'> {
  const now = new Date();
  let date = toYMD(now);
  if (x.dia_vencimento) {
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    date = toYMD(new Date(now.getFullYear(), now.getMonth(), Math.min(x.dia_vencimento, last)));
  }
  return {
    type: x.tipo, description: x.descricao, category: x.categoria, amount: x.valor, date,
    recurrence: x.recorrencia, status: x.recorrencia === 'unica' ? 'pendente' : 'pago', source: 'audio',
  };
}

// ----------------------------- métricas -----------------------------
export const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Valor de um lançamento dentro de um mês (expande recorrências). */
export function amountInMonth(t: Transaction, month: string): number {
  const start = t.date.slice(0, 7);
  if (month < start) return 0;
  switch (t.recurrence) {
    case 'unica': return start === month ? t.amount : 0;
    case 'mensal': return t.amount;
    case 'anual': return t.date.slice(5, 7) === month.slice(5, 7) ? t.amount : 0;
    case 'semanal': {
      const [y, m] = month.split('-').map(Number);
      const days = new Date(y, m, 0).getDate();
      const wd = fromYMD(t.date).getDay();
      let count = 0;
      for (let d = 1; d <= days; d++) {
        const dt = new Date(y, m - 1, d);
        if (dt.getDay() === wd && toYMD(dt) >= t.date) count++;
      }
      return t.amount * count;
    }
  }
}

export function monthTotals(month: string, txs = getApp().transactions) {
  let income = 0, expense = 0;
  const byCat = new Map<TxCategory, number>();
  for (const t of txs) {
    const v = amountInMonth(t, month);
    if (!v) continue;
    if (t.type === 'receita') income += v;
    else {
      expense += v;
      byCat.set(t.category, (byCat.get(t.category) ?? 0) + v);
    }
  }
  return { income: round2(income), expense: round2(expense), profit: round2(income - expense), byCat };
}

export interface SeriesPoint { month: string; label: string; income: number; expense: number; profit: number; projected: boolean }

export function cashSeries(past = 6, future = 3): SeriesPoint[] {
  const txs = getApp().transactions;
  const now = new Date();
  const out: SeriesPoint[] = [];
  for (let i = past - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const t = monthTotals(ym(d), txs);
    out.push({ month: ym(d), label: MONTHS_SHORT[d.getMonth()], income: t.income, expense: t.expense, profit: t.profit, projected: false });
  }
  // projeção: recorrentes + média dos lançamentos únicos dos últimos 3 meses
  const last3 = [1, 2, 3].map((k) => ym(new Date(now.getFullYear(), now.getMonth() - k, 1)));
  const avgUnique = (type: 'receita' | 'despesa') =>
    last3.reduce((a, m) => a + txs.filter((t) => t.type === type && t.recurrence === 'unica' && t.date.startsWith(m)).reduce((s, t) => s + t.amount, 0), 0) / 3;
  const ai = avgUnique('receita');
  const ae = avgUnique('despesa');
  for (let i = 1; i <= future; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const recurringOnly = txs.filter((t) => t.recurrence !== 'unica');
    const t = monthTotals(ym(d), recurringOnly);
    const income = round2(t.income + ai);
    const expense = round2(t.expense + ae);
    out.push({ month: ym(d), label: MONTHS_SHORT[d.getMonth()], income, expense, profit: round2(income - expense), projected: true });
  }
  return out;
}

/** Saldo de caixa: saldo inicial + tudo que já aconteceu até hoje. */
export function cashBalance() {
  const { transactions, openingBalance } = getApp();
  const today = toYMD(new Date());
  let bal = openingBalance;
  for (const t of transactions) {
    if (t.recurrence === 'unica') {
      if (t.status === 'pago' && t.date <= today) bal += t.type === 'receita' ? t.amount : -t.amount;
      continue;
    }
    // recorrentes: soma cada ocorrência desde o início até o mês atual (considera o mês atual só se o dia já passou)
    const start = fromYMD(t.date);
    const cur = new Date();
    for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d <= cur; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const m = ym(d);
      let v = amountInMonth(t, m);
      if (m === ym(cur) && t.recurrence === 'mensal' && Number(t.date.slice(8, 10)) > cur.getDate()) v = 0;
      bal += t.type === 'receita' ? v : -v;
    }
  }
  return round2(bal);
}

export function chargesSummary() {
  const { charges } = getApp();
  const today = toYMD(new Date());
  const open = charges.filter((c) => c.status !== 'paga');
  const overdue = open.filter((c) => c.due < today);
  return {
    openCount: open.length, openValue: round2(open.reduce((a, c) => a + c.amount, 0)),
    overdueCount: overdue.length, overdueValue: round2(overdue.reduce((a, c) => a + c.amount, 0)),
  };
}

export async function financialAdvice(): Promise<string> {
  const now = new Date();
  const cur = monthTotals(ym(now));
  const series = cashSeries();
  const ch = chargesSummary();
  const top = [...cur.byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const facts = [
    `Mês atual: receitas ${money(cur.income)}, despesas ${money(cur.expense)}, lucro ${money(cur.profit)}.`,
    `Saldo de caixa estimado: ${money(cashBalance())}.`,
    `Maiores despesas: ${top.map(([c, v]) => `${c} ${money(v)}`).join('; ') || 'nenhuma'}.`,
    `Cobranças em aberto: ${ch.openCount} (${money(ch.openValue)}), atrasadas: ${ch.overdueCount} (${money(ch.overdueValue)}).`,
    `Série (mês: receita/despesa): ${series.map((s) => `${s.label}${s.projected ? '*' : ''}: ${Math.round(s.income)}/${Math.round(s.expense)}`).join(', ')} (* = projeção).`,
  ].join('\n');
  if (!aiReady()) {
    const margin = cur.income ? Math.round((cur.profit / cur.income) * 100) : 0;
    const tips: string[] = [];
    tips.push(cur.profit >= 0 ? `Você está no azul este mês: lucro de ${money(cur.profit)} (margem de ${margin}%).` : `Atenção: este mês as despesas superam as receitas em ${money(-cur.profit)}.`);
    if (top[0]) tips.push(`Sua maior despesa é ${top[0][0]} (${money(top[0][1])}). Vale revisar contrato e preço.`);
    if (ch.overdueCount) tips.push(`Há ${ch.overdueCount} cobrança(s) atrasada(s) somando ${money(ch.overdueValue)}. Cobre hoje — use o botão de WhatsApp.`);
    const neg = series.filter((s) => s.projected && s.profit < 0);
    if (neg.length) tips.push(`A projeção indica prejuízo em ${neg.map((s) => s.label).join(', ')}. Planeje reserva ou corte agora.`);
    else tips.push('A projeção dos próximos 3 meses está positiva. Considere guardar parte do lucro como reserva.');
    return tips.join('\n\n');
  }
  return ask({ agent: 'finn', master: FINN_PROMPT, messages: [{ role: 'user', content: `Analise a saúde financeira com estes números e me diga o que fazer esta semana. Seja breve (até 6 frases).\n${facts}` }], effort: 'medium' });
}
