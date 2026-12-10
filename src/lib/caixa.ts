// Caixa: quanto de cada lançamento já aconteceu até hoje (módulo puro, testável).
import type { Transaction } from '../store/types';
import { fromYMD, toYMD } from './dates.ts';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Quanto de um lançamento recorrente já aconteceu até hoje (cada ocorrência com data ≤ hoje). */
export function ocorridoAteHoje(t: Transaction, hoje = toYMD(new Date())): number {
  if (t.recurrence === 'unica') return t.status === 'pago' && t.date <= hoje ? t.amount : 0;
  if (t.date > hoje) return 0;
  const ini = fromYMD(t.date);
  const fim = fromYMD(hoje);
  let n = 0;
  if (t.recurrence === 'semanal') {
    n = Math.floor((fim.getTime() - ini.getTime()) / (7 * 86400000)) + 1;
  } else if (t.recurrence === 'mensal') {
    const dia = ini.getDate();
    let y = ini.getFullYear(), m = ini.getMonth();
    while (y < fim.getFullYear() || (y === fim.getFullYear() && m <= fim.getMonth())) {
      const ultimo = new Date(y, m + 1, 0).getDate();
      if (toYMD(new Date(y, m, Math.min(dia, ultimo))) <= hoje) n++;
      m++;
      if (m > 11) { m = 0; y++; }
    }
  } else if (t.recurrence === 'anual') {
    for (let y = ini.getFullYear(); y <= fim.getFullYear(); y++) {
      const ultimo = new Date(y, ini.getMonth() + 1, 0).getDate();
      if (toYMD(new Date(y, ini.getMonth(), Math.min(ini.getDate(), ultimo))) <= hoje) n++;
    }
  }
  return round2(n * t.amount);
}

