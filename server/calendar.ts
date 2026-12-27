// Link de assinatura da agenda da Lex (.ics). O Google Agenda e o iPhone assinam e atualizam sozinhos.
import type { CalendarEvent, Task } from '../src/store/types';
import { toLocalISO } from '../src/lib/dates.ts';
import type { Deps } from './app.ts';
import { calendarSecret } from './config.ts';
import { HttpError, safeEqual, type Router } from './http.ts';
import { readState } from './state.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Dobra linhas em 75 bytes, como manda o padrão iCalendar (RFC 5545). */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 75) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** "2026-12-10T10:00" no fuso do servidor (TZ) → Date */
function localToDate(s: string): Date {
  const [date, time = '00:00'] = s.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function buildIcs(events: CalendarEvent[], tasks: Task[], calName: string, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CVS Facility//Lex//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(calName)}`, 'X-PUBLISHED-TTL:PT15M', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
  ];
  for (const e of events) {
    if (e.status === 'cancelado') continue;
    const start = localToDate(e.start);
    if (Number.isNaN(start.getTime())) continue;
    const end = new Date(start.getTime() + e.durationMin * 60_000);
    const desc = [e.contactName && `Contato: ${e.contactName}`, e.phone && `Telefone: ${e.phone}`, e.notes, e.source === 'joe' ? 'Marcado pelo Joe (WhatsApp)' : '']
      .filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT', `UID:${e.id}@cvs-facility`, `DTSTAMP:${utc(now)}`, `DTSTART:${utc(start)}`, `DTEND:${utc(end)}`,
      `SUMMARY:${esc(e.title)}`, ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
      'STATUS:CONFIRMED',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, 'TRIGGER:-PT30M', 'END:VALARM',
      'END:VEVENT',
    );
  }
  for (const t of tasks) {
    if (!t.due || t.status === 'done') continue;
    const d = t.due.replace(/-/g, '');
    const next = localToDate(`${t.due}T00:00`);
    next.setDate(next.getDate() + 1);
    const nd = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
    lines.push(
      'BEGIN:VEVENT', `UID:${t.id}@cvs-facility-tarefa`, `DTSTAMP:${utc(now)}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${nd}`,
      `SUMMARY:${esc(`Prazo: ${t.title}`)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function registerCalendar(router: Router, { config, db }: Deps) {
  router.add('GET', '/cal/:file', ({ res, params }) => {
    const secret = params.file.replace(/\.ics$/, '');
    if (!safeEqual(secret, calendarSecret(config))) throw new HttpError(404, 'Não encontrado.');
    const st = readState(db);
    const data = (st.data ?? {}) as { events?: CalendarEvent[]; tasks?: Task[]; company?: { tradeName?: string; name?: string } };
    const name = `Lex · ${data.company?.tradeName || data.company?.name || 'CVS Facility'}`;
    // reuniões do clone digital entram no mesmo link de agenda (a Lex não as conta como horário ocupado do dono)
    const clone = (db.prepare('SELECT id, titulo, clone, inicio, fim, link FROM gemeo_agenda WHERE fim > ?').all(Date.now() - 30 * 86400_000) as { id: string; titulo: string; clone: string; inicio: number; fim: number; link: string }[])
      .map((r): CalendarEvent => ({ id: `gm_${r.id}`, title: `${r.titulo} (clone de ${r.clone})`, start: toLocalISO(new Date(r.inicio)), durationMin: Math.round((r.fim - r.inicio) / 60_000), notes: r.link, source: 'manual', status: 'confirmado', createdAt: '' }));
    const body = buildIcs([...(data.events ?? []), ...clone], data.tasks ?? [], name);
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(body);
  }, { auth: false });
}
