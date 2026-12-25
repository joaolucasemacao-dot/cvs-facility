// Contexto que todos os agentes recebem (puro: usado pelo app e pelo servidor).
import type { CalendarEvent, Company, TrainingItem } from '../store/types';

const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function companyContextOf(company: Company, ficha = ''): string {
  return [
    `Empresa: ${company.tradeName || company.name || '(não informado)'}${company.name && company.tradeName ? ` — razão social ${company.name}` : ''}`,
    company.segment && `Segmento: ${company.segment}`,
    company.city && `Cidade: ${company.city}/${company.uf}`,
    company.owner && `Dono(a): ${company.owner}`,
    company.phone && `Telefone: ${company.phone}`,
    company.address && `Endereço: ${company.address}`,
    company.instagram && `Instagram: ${company.instagram}`,
    `Horário de atendimento: ${company.openHour}–${company.closeHour}, dias: ${company.workDays.map((d) => DAYS[d]).join(', ')}`,
    `Regime tributário: ${company.regime}`,
    company.sobre && `Como a empresa funciona (explicado pelo dono): ${company.sobre}`,
    ficha && `Ficha da empresa:\n${ficha}`,
  ].filter(Boolean).join('\n');
}

/** Instruções gravadas pelo dono (áudios transcritos) — têm prioridade sobre o comportamento padrão. */
export function trainingContextOf(items: TrainingItem[]): string {
  const active = items.filter((t) => t.active && t.transcript.trim());
  if (!active.length) return 'O dono ainda não gravou instruções específicas. Siga o seu padrão profissional e pergunte quando faltar informação.';
  return `${active.slice().reverse().map((t, i) => `${i + 1}. [${t.title}] ${t.transcript.trim()}`).join('\n')}\n(Se duas instruções se contradizem, vale a de número maior, que é a mais recente. Cumpra todas ao pé da letra, em toda resposta em que couberem.)`;
}

/** o que já está marcado com este cliente: sem isso o atendente ficava em dúvida sobre o que ele mesmo marcou */
export function marcadosDoCliente(events: CalendarEvent[], convId: string, hoje: string): string {
  const m = events.filter((e) => e.conversationId === convId && e.status === 'confirmado' && e.start.slice(0, 10) >= hoje);
  return m.length ? `\n(Informação de apoio, só fale disto se a última mensagem perguntar sobre o horário. Já está marcado na agenda com este cliente: ${m.map((e) => `${e.start.slice(0, 10)} às ${e.start.slice(11, 16)} — ${e.title}`).join('; ')}. Responda primeiro ao que a ÚLTIMA mensagem do cliente pede.)` : '';
}
