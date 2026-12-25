// Pequenas operações no documento sincronizado (mesmo formato que o app usa).
import type { Activity, CalendarEvent, Company, Conversation, Post, Settings, TrainingItem } from '../src/store/types';
import { lerAtendimento, type ConfigAtendimento } from '../src/lib/atendimento.ts';
import { trocarNomes, type Nomes } from '../src/lib/nomes.ts';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Doc } from './state.ts';

export interface View {
  company: Company;
  settings: Settings;
  events: CalendarEvent[];
  conversations: Conversation[];
  activity: Activity[];
  posts: Post[];
  training: Record<string, TrainingItem[]>;
  nomes: Nomes;
  atendimento: ConfigAtendimento;
}

/** Lê o documento com valores padrão seguros (o app pode ser de uma versão anterior). */
export function view(d: Doc): View {
  const company = (d.company ?? {}) as Partial<Company>;
  return {
    company: { ...company, openHour: company.openHour || '08:00', closeHour: company.closeHour || '18:00', workDays: company.workDays ?? [1, 2, 3, 4, 5] } as Company,
    settings: (d.settings ?? {}) as Settings,
    events: (d.events ?? []) as CalendarEvent[],
    conversations: (d.conversations ?? []) as Conversation[],
    activity: (d.activity ?? []) as Activity[],
    posts: (d.posts ?? []) as Post[],
    training: (d.training ?? {}) as Record<string, TrainingItem[]>,
    nomes: (d.nomes ?? {}) as Nomes,
    atendimento: lerAtendimento(d.atendimento),
  };
}

export function addActivity(d: Doc, agent: Activity['agent'], text: string, link?: string, extra: Partial<Pick<Activity, 'tipo' | 'nome'>> = {}) {
  const list = (d.activity ?? []) as Activity[];
  d.activity = [{ id: uid('a_'), agent, text: trocarNomes(text, d.nomes as Nomes), link, at: nowISO(), ...extra }, ...list].slice(0, 300);
}

export function upsertConversation(d: Doc, c: Conversation) {
  const list = (d.conversations ?? []) as Conversation[];
  const next = list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [c, ...list];
  d.conversations = next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function findConversation(d: Doc, id: string): Conversation | undefined {
  return ((d.conversations ?? []) as Conversation[]).find((c) => c.id === id);
}

/** Só dígitos; números do Brasil sem o 55 ganham o 55. */
export function normPhone(p: string): string {
  const d = p.replace(/\D/g, '');
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

/**
 * Mesmo número? O WhatsApp às vezes entrega celulares do Brasil sem o 9 extra
 * (55 11 8765-4321 × 55 11 98765-4321): comparamos país + DDD + 8 últimos dígitos.
 */
export function samePhone(a: string, b: string): boolean {
  const x = normPhone(a);
  const y = normPhone(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.startsWith('55') && y.startsWith('55')) return x.slice(0, 4) === y.slice(0, 4) && x.slice(-8) === y.slice(-8);
  return false;
}
