// Agenda da Lex — regras puras (usadas pelo app e pelo servidor CVS Connector).
// Horários são locais ("YYYY-MM-DDTHH:mm"); no servidor, defina TZ=America/Sao_Paulo.
import type { CalendarEvent, Company } from '../store/types';
import { addDays, fmtDate, fromLocalISO, fromYMD, toLocalISO, toYMD } from './dates.ts';

type Hours = Pick<Company, 'openHour' | 'closeHour' | 'workDays' | 'intervaloMin' | 'pausaDe' | 'pausaAte'>;

export const toMinutes = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const fromMinutes = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** Horários livres (passos de 30 min) num dia, respeitando expediente, dias de atendimento, passado e conflitos. */
/** a data existe no calendário? (31/02 não vira 3 de março) */
const existe = (ymd: string) => /^\d{4}-\d{2}-\d{2}$/.test(ymd) && !Number.isNaN(fromYMD(ymd).getTime()) && toYMD(fromYMD(ymd)) === ymd;
/** "18:00 às 02:00": fecha no dia seguinte. Os horários oferecidos começam sempre antes da meia-noite */
const fechaEm = (c: Hours) => { const a = toMinutes(c.openHour || '08:00'), f = toMinutes(c.closeHour || '18:00'); return f <= a ? f + 1440 : f; };
const duracao = (n: number) => (Number.isFinite(n) && n >= 5 ? Math.min(720, Math.round(n)) : 60);

export function freeSlots(company: Hours, events: CalendarEvent[], ymd: string, durationMin = 60, now = new Date()): string[] {
  const day = fromYMD(ymd);
  durationMin = duracao(durationMin);
  if (!existe(ymd) || !company.workDays.includes(day.getDay())) return [];
  const open = toMinutes(company.openHour || '08:00');
  const close = fechaEm(company);
  const folga = Math.min(120, Math.max(0, company.intervaloMin || 0));
  const busy = events
    .filter((e) => e.status !== 'cancelado' && e.start.slice(0, 10) === ymd)
    .map((e) => [toMinutes(e.start.slice(11, 16)) - folga, toMinutes(e.start.slice(11, 16)) + e.durationMin + folga] as [number, number]);
  if (company.pausaDe && company.pausaAte && company.pausaAte > company.pausaDe) busy.push([toMinutes(company.pausaDe), toMinutes(company.pausaAte)]);
  const slots: string[] = [];
  for (let t = open; t + durationMin <= close && t < 1440; t += 30) {
    const startDate = fromLocalISO(`${ymd}T${fromMinutes(t)}`);
    if (startDate.getTime() < now.getTime() + 30 * 60000) continue; // nada no passado / em cima da hora
    if (!busy.some(([a, b]) => t < b && t + durationMin > a)) slots.push(fromMinutes(t));
  }
  return slots;
}

export type BookingCheck = { ok: true; start: string } | { ok: false; reason: string; alternatives: string[] };

/** Confere se dá para marcar; se não der, explica o motivo e sugere até 4 horários ("YYYY-MM-DD HH:MM"). */
export function checkBooking(company: Hours, events: CalendarEvent[], date: string, time: string, durationMin: number, now = new Date()): BookingCheck {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { ok: false, reason: 'Data ou horário inválido.', alternatives: [] };
  const start = fromLocalISO(`${date}T${time}`);
  if (Number.isNaN(start.getTime()) || !existe(date) || toMinutes(time) >= 1440 || Number(time.slice(3)) > 59) return { ok: false, reason: existe(date) ? 'Horário inválido.' : 'Esse dia não existe no calendário. Confirme a data com o cliente.', alternatives: [] };
  durationMin = duracao(durationMin);
  if (start.getTime() > now.getTime() + 366 * 864e5) return { ok: false, reason: 'Essa data é daqui a mais de um ano. Confirme o dia com o cliente.', alternatives: [] };
  if (freeSlots(company, events, date, durationMin, now).includes(time)) return { ok: true, start: toLocalISO(start) };

  const alternatives: string[] = [];
  for (let i = 0; i < 7 && alternatives.length < 4; i++) {
    const d = toYMD(addDays(fromYMD(date), i));
    for (const s of freeSlots(company, events, d, durationMin, now)) {
      alternatives.push(`${d} ${s}`);
      if (alternatives.length >= 4) break;
    }
  }
  const outOfHours = toMinutes(time) < toMinutes(company.openHour) || toMinutes(time) + durationMin > fechaEm(company);
  const closedDay = !company.workDays.includes(fromYMD(date).getDay());
  const naPausa = !!company.pausaDe && !!company.pausaAte && toMinutes(time) < toMinutes(company.pausaAte) && toMinutes(time) + durationMin > toMinutes(company.pausaDe);
  const reason = start < now
    ? 'Esse horário já passou.'
    : closedDay
      ? 'A empresa não atende nesse dia da semana.'
      : naPausa ? `É a pausa da empresa (${company.pausaDe}–${company.pausaAte}).`
      : outOfHours
        ? `Fora do horário de atendimento (${company.openHour}–${company.closeHour}).`
        : 'Já existe um compromisso nesse horário.';
  return { ok: false, reason, alternatives };
}

/** os horários que mais ajudam a empresa: colados aos que já existem, para não deixar buraco. Dia vazio: um de manhã e um à tarde. */
export function melhoresHorarios(company: Hours, events: CalendarEvent[], ymd: string, livres: string[], durationMin: number): string[] {
  if (livres.length < 3) return livres;
  const folga = Math.max(0, company.intervaloMin || 0), dia = events.filter((e) => e.status !== 'cancelado' && e.start.slice(0, 10) === ymd).map((e) => { const a = toMinutes(e.start.slice(11, 16)); return [a, a + e.durationMin] as const; });
  const buraco = (h: string) => { const t = toMinutes(h); return Math.min(...dia.map(([a, b]) => (t >= b ? t - b - folga : a - folga - t - durationMin))); };
  if (dia.length) return livres.map((h) => [h, buraco(h)] as const).filter(([, b]) => b < 60).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([h]) => h).sort();
  return [livres.find((h) => h >= '09:00' && h < '12:00'), livres.find((h) => h >= '14:00')].filter((h): h is string => !!h);
}

export interface DiaLivre { data: string; dia: string; aberto: boolean; horarios_livres: string[]; /** ofereça estes primeiro */ melhores?: string[] }
/** Agenda de vários dias seguidos: o atendente enxerga a semana inteira e consegue oferecer "outro dia" de verdade. */
export function agendaDeDias(company: Hours, events: CalendarEvent[], inicio: string, dias: number, durationMin = 60, now = new Date()): { dias: DiaLivre[]; proximos_com_vaga: DiaLivre[] } {
  const um = (d: string): DiaLivre => {
    const livres = freeSlots(company, events, d, durationMin, now), m = melhoresHorarios(company, events, d, livres, durationMin);
    return { data: d, dia: fmtDate(d, { weekday: true }), aberto: company.workDays.includes(fromYMD(d).getDay()), horarios_livres: livres, ...(m.length && m.length < livres.length ? { melhores: m } : {}) };
  };
  const total = Math.min(10, Math.max(1, Math.round(dias) || 1));
  const lista = Array.from({ length: total }, (_, k) => um(toYMD(addDays(fromYMD(inicio), k))));
  const prox: DiaLivre[] = [];
  if (lista.every((d) => !d.horarios_livres.length)) for (let k = total; k < total + 21 && prox.length < 3; k++) { const d = um(toYMD(addDays(fromYMD(inicio), k))); if (d.horarios_livres.length) prox.push(d); }
  return { dias: lista, proximos_com_vaga: prox };
}
