// Joe no servidor: responde o WhatsApp mesmo com o app fechado, usando o mesmo prompt,
// os mesmos treinamentos e a mesma agenda da Lex (documento sincronizado).
import Anthropic from '@anthropic-ai/sdk';
import { registrarConsumo, type Uso } from './consumo.ts';
import type { BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { CalendarEvent, Conversation, LeadStage } from '../src/store/types';
import { JOE_PROMPT } from '../src/agents/prompts.ts';
import { companyContextOf, trainingContextOf } from '../src/lib/context.ts';
import { addDays, fmtDate, fromYMD, nowContext, toYMD } from '../src/lib/dates.ts';
import { checkBooking, freeSlots } from '../src/lib/schedule.ts';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, upsertConversation, view } from './docops.ts';
import { mutateState, readState } from './state.ts';

const MEETING_MIN = 60;
const DEFAULT_MODEL = 'claude-haiku-5-5';
const hm = (t: string) => t.replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h');
const fmtWhen = (date: string, time: string) => `${fmtDate(date, { weekday: true })}, às ${hm(time)}`;

const obj = (properties: Record<string, unknown>) => ({ type: 'object' as const, properties, required: Object.keys(properties), additionalProperties: false });
const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const int = (description?: string) => ({ type: 'integer', ...(description ? { description } : {}) });

const TOOLS: BetaTool[] = [
  {
    name: 'verificar_disponibilidade',
    description: 'Consulta a agenda da Lex e devolve os horários livres de uma data. Use SEMPRE antes de oferecer horários.',
    input_schema: obj({ data: str('Data no formato AAAA-MM-DD'), duracao_min: int('Duração em minutos (padrão 60)') }),
    strict: true,
  },
  {
    name: 'agendar_reuniao',
    description: 'Pede à Lex para colocar a reunião na agenda. Só use depois que o cliente CONFIRMOU data e horário.',
    input_schema: obj({
      nome_cliente: str(), data: str('AAAA-MM-DD'), hora: str('HH:MM (24h)'), duracao_min: int(),
      assunto: str('Ex.: Avaliação inicial — implante'), observacoes: str('Detalhes úteis para o atendimento, ou vazio'),
    }),
    strict: true,
  },
  {
    name: 'atualizar_lead',
    description: 'Registra a etapa do cliente no funil e um resumo do que ele quer.',
    input_schema: obj({
      etapa: { type: 'string', enum: ['novo', 'qualificado', 'reuniao', 'fechado', 'perdido'] },
      interesse: str('Serviço/produto de interesse'), resumo: str('Resumo em uma linha'),
    }),
    strict: true,
  },
  {
    name: 'chamar_responsavel',
    description: 'Avisa um responsável da equipe para ajudar nesta conversa (desconto, reclamação, pedido para falar com alguém, assunto que você não sabe). O piloto automático CONTINUA ligado: depois de chamar, responda ao cliente que vai ver com um responsável e continue atendendo.',
    input_schema: obj({ motivo: str() }),
    strict: true,
  },
];

export function toApiMessages(conv: Conversation): BetaMessageParam[] {
  const out: BetaMessageParam[] = [];
  for (const m of conv.messages) {
    if (m.from === 'sistema') continue;
    const role = m.from === 'cliente' ? 'user' : 'assistant';
    const text = m.from === 'humano' ? `[mensagem enviada pelo dono] ${m.text}` : m.text;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content = `${last.content as string}\n${text}`;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  while (out.length && out[out.length - 1].role !== 'user') out.pop();
  return out;
}

/** Executa uma ferramenta direto no documento sincronizado (cada uma é atômica). */
function runTool(deps: Deps, convId: string, name: string, i: Record<string, unknown>): unknown {
  const { db } = deps;
  if (name === 'verificar_disponibilidade') {
    const data = String(i.data);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data deve estar no formato AAAA-MM-DD.');
    const v = view(readState(db).data ?? {});
    const dur = Number(i.duracao_min) || MEETING_MIN;
    const slots = freeSlots(v.company, v.events, data, dur);
    const next: Record<string, string[]> = {};
    if (slots.length < 2) {
      for (let k = 1; k <= 6 && Object.keys(next).length < 3; k++) {
        const d = toYMD(addDays(fromYMD(data), k));
        const s = freeSlots(v.company, v.events, d, dur);
        if (s.length) next[d] = s.slice(0, 4);
      }
    }
    return { data, dia_da_semana: fmtDate(data, { weekday: true }), horarios_livres: slots, proximos_dias_com_vaga: next };
  }
  if (name === 'agendar_reuniao') {
    const hora = String(i.hora);
    if (!/^\d{2}:\d{2}$/.test(hora)) throw new Error('Hora deve estar no formato HH:MM.');
    const date = String(i.data);
    const dur = Number(i.duracao_min) || MEETING_MIN;
    let result: unknown = null;
    mutateState(db, (d) => {
      const v = view(d);
      const conv = findConversation(d, convId);
      const check = checkBooking(v.company, v.events, date, hora, dur);
      if (!check.ok) { result = { agendado: false, motivo: check.reason, alternativas: check.alternatives }; return false; }
      const nome = String(i.nome_cliente) || conv?.contactName || 'Cliente';
      const event: CalendarEvent = {
        id: uid('e_'), title: String(i.assunto) || `Reunião com ${nome}`, start: check.start, durationMin: dur,
        contactName: nome, phone: conv?.phone, notes: String(i.observacoes || ''), source: 'joe', conversationId: convId,
        status: 'confirmado', createdAt: nowISO(),
      };
      d.events = [...v.events, event].sort((a, b) => a.start.localeCompare(b.start));
      if (conv) upsertConversation(d, { ...conv, stage: 'reuniao', contactName: nome, pendingSlot: undefined, updatedAt: nowISO() });
      addActivity(d, 'joe', `Joe fechou reunião com ${nome} (${fmtWhen(date, hora)}) pelo WhatsApp.`, '#/agente/joe');
      addActivity(d, 'op', `Lex colocou na agenda: ${event.title} — ${fmtWhen(date, hora)}.`, '#/agente/op');
      result = { agendado: true, evento: { titulo: event.title, inicio: event.start, duracao_min: dur }, endereco: v.company.address || null };
    });
    if (result === null) throw new Error('Os dados da empresa ainda não foram sincronizados.');
    return result;
  }
  if (name === 'atualizar_lead') {
    mutateState(db, (d) => {
      const conv = findConversation(d, convId);
      if (!conv) return false;
      upsertConversation(d, { ...conv, stage: String(i.etapa) as LeadStage, interest: String(i.interesse), summary: String(i.resumo), updatedAt: nowISO() });
    });
    return { ok: true };
  }
  if (name === 'chamar_responsavel') {
    mutateState(db, (d) => {
      const conv = findConversation(d, convId);
      if (!conv) return false;
      // só um alerta para a equipe: o Joe continua atendendo (o piloto automático nunca desliga sozinho)
      upsertConversation(d, { ...conv, needsHuman: true, updatedAt: nowISO() });
      addActivity(d, 'joe', `Joe pediu um responsável na conversa com ${conv.contactName}: ${String(i.motivo)}`, '#/agente/joe');
    });
    return { ok: true, aviso: 'Responsável avisado. O piloto automático continua ligado: diga ao cliente, com simpatia, que você vai ver isso com um responsável e já retorna, e continue ajudando no que puder (horários, dúvidas, agendamento).' };
  }
  throw new Error(`Ferramenta desconhecida: ${name}`);
}

/** Gera a resposta do Joe para a conversa (ou '' se não houver nada a dizer). */
export async function joeReply(deps: Deps, convId: string): Promise<string> {
  const { config } = deps;
  const st = readState(deps.db);
  if (!st.data) return '';
  const v = view(st.data);
  const conv = v.conversations.find((c) => c.id === convId);
  if (!conv) return '';
  const messages = toApiMessages(conv);
  if (!messages.length) return '';

  const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch: deps.fetch, maxRetries: 2 });
  const system = [
    { type: 'text' as const, text: JOE_PROMPT, cache_control: { type: 'ephemeral' as const } },
    {
      type: 'text' as const,
      text: [
        '# Você é Joe (Comercial / WhatsApp) da equipe CVS Facility.',
        `## Dados da empresa\n${companyContextOf(v.company)}`,
        `## Instruções gravadas pelo dono (prioridade máxima, desde que legais e seguras)\n${trainingContextOf(v.training.joe ?? [])}`,
        `## Agora\n${nowContext()} — fuso horário da empresa.`,
        `## Conversa atual\nCliente: ${conv.contactName} · WhatsApp ${conv.phone || 'não informado'} · etapa ${conv.stage}${conv.interest ? ` · interesse: ${conv.interest}` : ''}`,
        'Esta conversa é no WhatsApp real: responda em mensagens curtas e naturais, sem markdown.',
      ].join('\n\n'),
    },
  ];
  const history: BetaMessageParam[] = [...messages];
  const modelo = v.settings.modeloJoe || v.settings.model || DEFAULT_MODEL;
  // o Haiku 5.5 não tem o "fallback" do lado do servidor: mandar esse parâmetro daria erro
  const semFallback = /haiku/.test(modelo);
  for (let step = 0; step < 8; step++) {
    const res = await client.beta.messages.create({
      model: modelo,
      max_tokens: 4000,
      system,
      messages: history,
      tools: TOOLS,
      ...(semFallback ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      output_config: { effort: 'medium' },
    });
    registrarConsumo(deps.db, 'joe-whatsapp', res.model, res.usage as Uso);
    if (res.stop_reason === 'refusal') return '';
    history.push({ role: 'assistant', content: res.content as BetaContentBlockParam[] });
    const uses = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !uses.length) {
      return res.content.filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n').trim();
    }
    const results: BetaContentBlockParam[] = [];
    for (const u of uses) {
      try {
        const out = runTool(deps, convId, u.name, (u.input ?? {}) as Record<string, unknown>);
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out ?? { ok: true }) });
      } catch (e) {
        results.push({ type: 'tool_result', tool_use_id: u.id, content: (e as Error).message, is_error: true });
      }
    }
    history.push({ role: 'user', content: results });
  }
  return '';
}

