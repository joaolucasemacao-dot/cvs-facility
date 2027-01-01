// Datas em português do Brasil — formatação e interpretação de linguagem natural
// ("amanhã às 15h", "sexta 10:30", "dia 20 às 3 da tarde"). Sem dependências.

export const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const pad = (n: number) => String(n).padStart(2, '0');

/** o dia (no horário daqui) de uma data gravada em horário universal: depois das 21h no Brasil, as duas não são iguais */
export const diaDe = (iso?: string | null): string => (!iso ? '' : iso.length <= 10 ? iso : toYMD(new Date(iso)));

export function toYMD(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromYMD(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toLocalISO(d: Date): string {
  return `${toYMD(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalISO(s: string): Date {
  const [date, time = '00:00'] = s.split('T');
  const d = fromYMD(date);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function fmtDate(ymdOrDate: string | Date, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const d = typeof ymdOrDate === 'string' ? (ymdOrDate.includes('T') ? fromLocalISO(ymdOrDate) : fromYMD(ymdOrDate)) : ymdOrDate;
  const base = `${d.getDate()} de ${MONTHS[d.getMonth()]}${opts.year ? ` de ${d.getFullYear()}` : ''}`;
  return opts.weekday ? `${WEEKDAYS[d.getDay()]}, ${base}` : base;
}

export function fmtShort(ymd: string): string {
  const d = fromYMD(ymd.slice(0, 10));
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

export function fmtTime(iso: string): string {
  return iso.slice(11, 16);
}

export function relativeDay(ymd: string, now = new Date()): string {
  const d = fromYMD(ymd.slice(0, 10));
  const diff = Math.round((d.getTime() - fromYMD(toYMD(now)).getTime()) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Ontem';
  if (diff > 1 && diff < 7) return WEEKDAYS[d.getDay()].replace('-feira', '').replace(/^./, (c) => c.toUpperCase());
  return fmtShort(ymd);
}

export function timeAgo(iso: string, now = new Date()): string {
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Texto para contexto dos agentes: "terça-feira, 9 de dezembro de 2026, 14:32" */
export function nowContext(now = new Date()) {
  return `${fmtDate(now, { weekday: true, year: true })}, ${pad(now.getHours())}:${pad(now.getMinutes())} (data ISO ${toYMD(now)})`;
}

/** Os próximos dias com a data certa: a IA consulta em vez de fazer conta de calendário. */
export function proximosDias(now = new Date(), total = 14): string {
  return Array.from({ length: total }, (_, k) => { const d = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), k); return `${k === 0 ? 'hoje' : k === 1 ? 'amanhã' : WEEKDAYS[d.getDay()]} = ${toYMD(d)}${k < 2 ? ` (${WEEKDAYS[d.getDay()]})` : ''}`; }).join('; ');
}

// ------------------------------------------------------------------
// Interpretação de data/hora em linguagem natural
// ------------------------------------------------------------------

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const WD_PATTERNS: [RegExp, number][] = [
  [/\bdomingo\b/, 0],
  [/\bsegunda\b/, 1],
  [/\bterca\b/, 2],
  [/\bquarta\b/, 3],
  [/\bquinta\b/, 4],
  [/\bsexta\b/, 5],
  [/\bsabado\b/, 6],
];

export interface ParsedWhen {
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:MM
}

export function parseTimePt(text: string): string | null {
  const t = strip(text);
  if (/\bmeio[- ]dia\b/.test(t)) return '12:00';
  let m = t.match(/\b(\d{1,2})\s*(?:h|:|hs|horas?)\s*(\d{2})?\b/);
  if (m) {
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    const tail = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 16);
    if (/da tarde|da noite/.test(tail) && h < 12) h += 12;
    if (h <= 23 && min <= 59) return `${pad(h)}:${pad(min)}`;
  }
  m = t.match(/\b(?:as|a)\s+(\d{1,2})(?:\s+(?:da|de)\s+(manha|tarde|noite))?\b/);
  if (m) {
    let h = Number(m[1]);
    if ((m[2] === 'tarde' || m[2] === 'noite') && h < 12) h += 12;
    if (!m[2] && h >= 1 && h <= 6) h += 12; // "às 3" em contexto comercial = 15h
    if (h <= 23) return `${pad(h)}:00`;
  }
  m = t.match(/\b(\d{1,2})\s+(?:da|de)\s+(manha|tarde|noite)\b/);
  if (m) {
    let h = Number(m[1]);
    if (m[2] !== 'manha' && h < 12) h += 12;
    if (h <= 23) return `${pad(h)}:00`;
  }
  return null;
}

export function parseDatePt(text: string, now = new Date()): string | null {
  const t = strip(text);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (/depois de amanha/.test(t)) return toYMD(addDays(today, 2));
  if (/\bamanha\b/.test(t)) return toYMD(addDays(today, 1));
  if (/\bhoje\b/.test(t)) return toYMD(today);

  // 15/12, 15/12/2026, 15-12
  let m = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]) - 1;
    let y = m[3] ? Number(m[3]) : today.getFullYear();
    if (y < 100) y += 2000;
    let dt = new Date(y, mo, d);
    if (!m[3] && dt < today) dt = new Date(y + 1, mo, d);
    if (dt.getMonth() === mo && dt.getDate() === d) return toYMD(dt);
  }

  // "dia 20 de janeiro" / "20 de janeiro"
  m = t.match(/\b(?:dia\s+)?(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/);
  if (m) {
    const months = MONTHS.map(strip);
    const mo = months.indexOf(m[2]);
    let dt = new Date(today.getFullYear(), mo, Number(m[1]));
    if (dt < today) dt = new Date(today.getFullYear() + 1, mo, Number(m[1]));
    return toYMD(dt);
  }

  // "dia 20"
  m = t.match(/\bdia\s+(\d{1,2})\b/);
  if (m) {
    const d = Number(m[1]);
    let dt = new Date(today.getFullYear(), today.getMonth(), d);
    if (dt < today) dt = new Date(today.getFullYear(), today.getMonth() + 1, d);
    if (dt.getDate() === d) return toYMD(dt);
  }

  for (const [re, wd] of WD_PATTERNS) {
    if (re.test(t)) {
      let diff = (wd - today.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      if (/(que vem|proxima|proximo)/.test(t) && diff < 7 && /semana que vem/.test(t)) diff += 7;
      return toYMD(addDays(today, diff));
    }
  }
  return null;
}

export function parseWhenPt(text: string, now = new Date()): ParsedWhen {
  return { date: parseDatePt(text, now), time: parseTimePt(text) };
}
