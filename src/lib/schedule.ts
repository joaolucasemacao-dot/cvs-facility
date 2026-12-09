// Agenda do Lex — regras puras (usadas pelo app e pelo servidor CVS Connector).
// Horários são locais ("YYYY-MM-DDTHH:mm"); no servidor, defina TZ=America/Sao_Paulo.
import type { CalendarEvent, Company } from '../store/types';
import { addDays, fromLocalISO, fromYMD, toLocalISO, toYMD } from './dates.ts';

type Hours = Pick<Company, 'openHour' | 'closeHour' | 'workDays'>;

export const toMinutes = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const fromMinutes = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** Horários livres (passos de 30 min) num dia, respeitando expediente, dias de atendimento, passado e conflitos. */
export function freeSlots(company: Hours, events: CalendarEvent[], ymd: string, durationMin = 60, now = new Date()): string[] {
  const day = fromYMD(ymd);
  if (Number.isNaN(day.getTime()) || !company.workDays.includes(day.getDay())) return [];
  const open = toMinutes(company.openHour || '08:00');
  const close = toMinutes(company.closeHour || '18:00');
  const busy = events
    .filter((e) => e.status !== 'cancelado' && e.start.slice(0, 10) === ymd)
    .map((e) => [toMinutes(e.start.slice(11, 16)), toMinutes(e.start.slice(11, 16)) + e.durationMin] as const);
  const slots: string[] = [];
  for (let t = open; t + durationMin <= close; t += 30) {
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
  if (Number.isNaN(start.getTime())) return { ok: false, reason: 'Data ou horário inválido.', alternatives: [] };
  if (freeSlots(company, events, date, durationMin, now).includes(time)) return { ok: true, start: toLocalISO(start) };

  const alternatives: string[] = [];
  for (let i = 0; i < 7 && alternatives.length < 4; i++) {
    const d = toYMD(addDays(fromYMD(date), i));
    for (const s of freeSlots(company, events, d, durationMin, now)) {
      alternatives.push(`${d} ${s}`);
      if (alternatives.length >= 4) break;
    }
  }
  const outOfHours = toMinutes(time) < toMinutes(company.openHour) || toMinutes(time) + durationMin > toMinutes(company.closeHour);
  const closedDay = !company.workDays.includes(fromYMD(date).getDay());
  const reason = start < now
    ? 'Esse horário já passou.'
    : closedDay
      ? 'A empresa não atende nesse dia da semana.'
      : outOfHours
        ? `Fora do horário de atendimento (${company.openHour}–${company.closeHour}).`
        : 'Já existe um compromisso nesse horário.';
  return { ok: false, reason, alternatives };
}
