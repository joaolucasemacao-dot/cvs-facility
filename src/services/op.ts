// Lex: tarefas a partir da fala do dono, plano do dia e exportação para a agenda do celular (.ics).
import { getApp } from '../store/store';
import type { CalendarEvent, Task } from '../store/types';
import { OP_PROMPT } from '../agents/prompts';
import { aiReady, arr, ask, enm, nullable, obj, str, structured } from '../lib/ai';
import { addDays, fromLocalISO, parseDatePt, toYMD } from '../lib/dates';
import { downloadBlob } from '../lib/util';

export interface ExtractedTask { titulo: string; prazo: string | null; prioridade: Task['priority']; responsavel: string }

export async function tasksFromSpeech(text: string): Promise<ExtractedTask[]> {
  if (!aiReady()) {
    return text
      .split(/[.;\n]|\be depois\b|\be também\b|\btambém\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 4)
      .map((s) => {
        const prazo = parseDatePt(s);
        const urgent = /urgente|hoje|amanh/i.test(s);
        // tira o nome, as palavras de data (viram o prazo) e o "preciso/tenho que" do começo
        let titulo = s.trim();
        for (let k = 0; k < 4; k++) {
          titulo = titulo
            .replace(/^(ei,?\s*)?(op|lex)[,:]?\s+/i, '')
            .replace(/^(hoje|amanhã|amanha|depois de amanhã|(na |nesta |essa |esta |próxima |proxima )?(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(-feira)?|(no )?dia \d{1,2}(\/\d{1,2})?|semana que vem|mês que vem)[,]?\s+/i, '')
            .replace(/^(anota( que| aí que| aí)?|(me )?lembr(a|e|ar) (de |que )?|não esquecer de|nao esquecer de)\s*/i, '')
            .replace(/^(eu\s+)?(preciso|tenho que|temos que|devo|vou)\s+/i, '')
            .trim();
        }
        titulo = titulo.replace(/\s+(hoje|amanhã|amanha|(na )?(segunda|terça|quarta|quinta|sexta)(-feira)?|dia \d{1,2})$/i, '').trim() || s.trim();
        return { titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), prazo, prioridade: urgent ? 'alta' : 'media', responsavel: '' } as ExtractedTask;
      });
  }
  const schema = obj({ tarefas: arr(obj({ titulo: str(), prazo: nullable(str('AAAA-MM-DD') as Record<string, unknown>), prioridade: enm(['baixa', 'media', 'alta']), responsavel: str('nome ou vazio') })) });
  const r = await structured<{ tarefas: ExtractedTask[] }>({ agent: 'op', master: OP_PROMPT, content: `Pedido do dono (transcrição de áudio):\n"""${text}"""`, schema, effort: 'low' });
  const prios = ['alta', 'media', 'baixa'];
  return (Array.isArray(r?.tarefas) ? r.tarefas : [])
    .filter((t) => t && typeof t.titulo === 'string' && t.titulo.trim())
    .map((t) => ({
      titulo: t.titulo.trim().slice(0, 200),
      prazo: typeof t.prazo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.prazo) ? t.prazo : null,
      prioridade: (prios.includes(t.prioridade) ? t.prioridade : 'media') as ExtractedTask['prioridade'],
      responsavel: typeof t.responsavel === 'string' ? t.responsavel : '',
    }));
}

export async function planMyDay(): Promise<string> {
  const { events, tasks } = getApp();
  const today = toYMD(new Date());
  const ev = events.filter((e) => e.status === 'confirmado' && e.start.startsWith(today));
  const open = tasks.filter((t) => t.status !== 'done');
  const overdue = open.filter((t) => t.due && t.due < today);
  if (!aiReady()) {
    const lines: string[] = [];
    lines.push(ev.length ? `Agenda de hoje: ${ev.map((e) => `${e.start.slice(11, 16)} ${e.title}`).join(' · ')}.` : 'Nenhum compromisso na agenda hoje.');
    const prio = open.filter((t) => t.priority === 'alta' || (t.due && t.due <= today));
    if (prio.length) lines.push(`Prioridades: ${prio.slice(0, 5).map((t) => t.title).join('; ')}.`);
    if (overdue.length) lines.push(`⚠️ ${overdue.length} tarefa(s) atrasada(s). Resolva ou reprograme ainda hoje.`);
    lines.push(`Total de tarefas abertas: ${open.length}.`);
    return lines.join('\n\n');
  }
  const facts = `Agenda de hoje: ${ev.map((e) => `${e.start.slice(11, 16)} (${e.durationMin} min) ${e.title}`).join('; ') || 'vazia'}\nTarefas abertas: ${open.map((t) => `${t.title} [${t.priority}${t.due ? `, prazo ${t.due}` : ''}]`).join('; ') || 'nenhuma'}`;
  return ask({ agent: 'op', master: OP_PROMPT, messages: [{ role: 'user', content: `Monte meu plano do dia em até 5 linhas curtas, sem introdução.\n${facts}` }], effort: 'low' });
}

const icsDate = (d: Date) =>
  `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}00Z`;
const esc = (s = '') => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;');

export function exportICS(events: CalendarEvent[]) {
  const { company } = getApp();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CVS Facility//Lex//PT-BR', 'CALSCALE:GREGORIAN'];
  for (const e of events.filter((x) => x.status !== 'cancelado')) {
    const s = fromLocalISO(e.start);
    const end = new Date(s.getTime() + e.durationMin * 60000);
    lines.push(
      'BEGIN:VEVENT', `UID:${e.id}@cvsfacility`, `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(s)}`, `DTEND:${icsDate(end)}`,
      `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc([e.contactName && `Cliente: ${e.contactName}`, e.phone && `WhatsApp: ${e.phone}`, e.notes].filter(Boolean).join('\n'))}`,
      company.address ? `LOCATION:${esc(company.address)}` : '', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete', 'END:VALARM', 'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  downloadBlob(new Blob([lines.filter(Boolean).join('\r\n')], { type: 'text/calendar' }), 'agenda-cvs-facility.ics');
}

export function weekDays(anchor = new Date()) {
  return Array.from({ length: 7 }, (_, i) => toYMD(addDays(anchor, i)));
}
