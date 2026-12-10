// Joe (WhatsApp) → Lex (agenda). Toda reunião fechada pelo Joe passa pela Lex, que confere
// disponibilidade e conflitos antes de gravar na agenda.
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { ChatMessage, Conversation, LeadStage } from '../store/types';
import { JOE_PROMPT } from '../agents/prompts';
import { aiReady, enm, int, obj, runAgent, str, type ToolHandler } from '../lib/ai';
import { addDays, fmtDate, fromYMD, parseDatePt, parseTimePt, toYMD } from '../lib/dates';
import { nowISO, uid } from '../lib/util';
import { sendWhatsApp } from './whatsapp';

export const msg = (from: ChatMessage['from'], text: string): ChatMessage => ({ id: uid('m_'), from, text, at: nowISO() });

const MEETING_MIN = 60;

/** "09:00" → "9h", "14:30" → "14h30" */
const hm = (t: string) => t.replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h');

function fmtWhen(date: string, time: string) {
  return `${fmtDate(date, { weekday: true })}, às ${hm(time)}`;
}

/** Ação compartilhada (IA e modo demonstração): Joe pede à Lex para agendar. */
function bookViaOP(conv: Conversation, input: { nome: string; data: string; hora: string; duracao: number; assunto: string; obs: string }) {
  const { bookMeeting, log } = getApp();
  const r = bookMeeting({
    title: input.assunto || `Reunião com ${input.nome}`,
    date: input.data,
    time: input.hora,
    durationMin: input.duracao || MEETING_MIN,
    contactName: input.nome || conv.contactName,
    phone: conv.phone,
    notes: input.obs,
    source: 'joe',
    conversationId: conv.id,
  });
  if (r.ok) {
    log('joe', `Joe fechou reunião com ${input.nome || conv.contactName} (${fmtWhen(input.data, input.hora)}).`, '#/agente/joe');
    log('op', `Lex colocou na agenda: ${r.event.title} — ${fmtWhen(input.data, input.hora)}.`, '#/agente/op');
  }
  return r;
}

function updateConv(id: string, p: Partial<Conversation>) {
  const c = getApp().conversations.find((x) => x.id === id);
  if (c) getApp().upsertConversation({ ...c, ...p, updatedAt: nowISO() });
}

// ---------------------------------------------------------------------------
// IA (Claude) com ferramentas
// ---------------------------------------------------------------------------

function toApiMessages(conv: Conversation): BetaMessageParam[] {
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
  return out;
}

function joeTools(convId: string): ToolHandler[] {
  const conv = () => getApp().conversations.find((c) => c.id === convId)!;
  return [
    {
      def: {
        name: 'verificar_disponibilidade',
        description: 'Consulta a agenda da Lex e devolve os horários livres de uma data. Use SEMPRE antes de oferecer horários.',
        input_schema: obj({ data: str('Data no formato AAAA-MM-DD'), duracao_min: int('Duração em minutos (padrão 60)') }) as never,
      },
      run: (i) => {
        const data = String(i.data);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data deve estar no formato AAAA-MM-DD.');
        const slots = getApp().freeSlots(data, Number(i.duracao_min) || MEETING_MIN);
        const next: Record<string, string[]> = {};
        if (slots.length < 2) {
          for (let k = 1; k <= 6 && Object.keys(next).length < 3; k++) {
            const d = toYMD(addDays(fromYMD(data), k));
            const s = getApp().freeSlots(d, Number(i.duracao_min) || MEETING_MIN);
            if (s.length) next[d] = s.slice(0, 4);
          }
        }
        return { data, dia_da_semana: fmtDate(data, { weekday: true }), horarios_livres: slots, proximos_dias_com_vaga: next };
      },
    },
    {
      def: {
        name: 'agendar_reuniao',
        description: 'Pede à Lex para colocar a reunião na agenda. Só use depois que o cliente CONFIRMOU data e horário.',
        input_schema: obj({
          nome_cliente: str(),
          data: str('AAAA-MM-DD'),
          hora: str('HH:MM (24h)'),
          duracao_min: int(),
          assunto: str('Ex.: Avaliação inicial — implante'),
          observacoes: str('Detalhes úteis para o atendimento, ou vazio'),
        }) as never,
      },
      run: (i) => {
        const hora = String(i.hora);
        if (!/^\d{2}:\d{2}$/.test(hora)) throw new Error('Hora deve estar no formato HH:MM.');
        const r = bookViaOP(conv(), {
          nome: String(i.nome_cliente), data: String(i.data), hora, duracao: Number(i.duracao_min) || MEETING_MIN,
          assunto: String(i.assunto), obs: String(i.observacoes),
        });
        if (!r.ok) return { agendado: false, motivo: r.reason, alternativas: r.alternatives };
        updateConv(convId, { stage: 'reuniao', contactName: String(i.nome_cliente) || conv().contactName, pendingSlot: undefined });
        return { agendado: true, evento: { titulo: r.event.title, inicio: r.event.start, duracao_min: r.event.durationMin }, endereco: getApp().company.address || null };
      },
    },
    {
      def: {
        name: 'atualizar_lead',
        description: 'Registra a etapa do cliente no funil e um resumo do que ele quer.',
        input_schema: obj({
          etapa: enm(['novo', 'qualificado', 'reuniao', 'fechado', 'perdido']),
          interesse: str('Serviço/produto de interesse'),
          resumo: str('Resumo em uma linha'),
        }) as never,
      },
      run: (i) => {
        updateConv(convId, { stage: i.etapa as LeadStage, interest: String(i.interesse), summary: String(i.resumo) });
        return { ok: true };
      },
    },
    {
      def: {
        name: 'chamar_responsavel',
        description: 'Avisa um responsável da equipe para ajudar nesta conversa (desconto, reclamação, pedido para falar com alguém, assunto que você não sabe). O piloto automático CONTINUA ligado: depois de chamar, responda ao cliente que vai ver com um responsável e continue atendendo.',
        input_schema: obj({ motivo: str() }) as never,
      },
      run: (i) => {
        // só um alerta para a equipe: o piloto automático continua ligado
        updateConv(convId, { needsHuman: true });
        getApp().log('joe', `Joe pediu um responsável na conversa com ${conv().contactName}: ${String(i.motivo)}`, '#/agente/joe');
        return { ok: true, aviso: 'Responsável avisado. O piloto automático continua ligado: diga ao cliente, com simpatia, que você vai ver isso com um responsável e já retorna, e continue ajudando no que puder (horários, dúvidas, agendamento).' };
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Modo demonstração (sem chave): roteiro comercial determinístico
// ---------------------------------------------------------------------------

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Próximo dia (a partir de `from`, inclusive) com horário livre. */
function nextOpenDay(from?: string): string {
  const start = from ? fromYMD(from) : new Date();
  for (let k = 0; k < 21; k++) {
    const d = toYMD(addDays(start, k));
    if (getApp().freeSlots(d).length) return d;
  }
  return toYMD(addDays(start, 1));
}

/** Duas opções espaçadas no dia pedido — ou no próximo dia com agenda. */
function twoSlots(date?: string): { date: string; slots: string[] } {
  const d = nextOpenDay(date);
  const s = getApp().freeSlots(d);
  const slots = s.length >= 2 ? [s[0], s[Math.min(s.length - 1, Math.max(1, Math.floor(s.length / 2)))]] : s;
  return { date: d, slots };
}

/** "na quinta-feira, 10 de dezembro" / "no sábado, 12 de dezembro" */
function onDay(date: string) {
  const wd = fromYMD(date).getDay();
  return `${wd === 0 || wd === 6 ? 'no' : 'na'} ${fmtDate(date, { weekday: true })}`;
}

const YES = /\b(sim|pode|pode ser|confirm\w*|fechado|ok|isso|perfeito|combinado|beleza|bora|claro|quero)\b/;
const NO = /\b(nao|outro dia|outro horario|melhor nao|nenhum|desisto)\b/;
const SCHEDULE_INTENT = /\b(agend\w*|marc\w*|horario|consulta|avaliacao|reuniao|visita|atendimento)\b/;

function offer(conv: Conversation, date: string | undefined, lead: string): string {
  const o = twoSlots(date);
  if (!o.slots.length) {
    updateConv(conv.id, { offeredSlots: undefined, pendingSlot: undefined });
    return `${lead}Estou sem horários livres nos próximos dias. Vou pedir para alguém da equipe te chamar.`.trim();
  }
  updateConv(conv.id, { offeredSlots: o.slots.map((t) => `${o.date}T${t}`), pendingSlot: undefined });
  const when = o.slots.map(hm).join(' ou ');
  const moved = date && o.date !== date;
  return `${moved ? 'Nesse dia não tenho agenda. ' : lead}Tenho horário ${onDay(o.date)}, às ${when}. Qual fica melhor?`;
}

function askConfirm(conv: Conversation, date: string, time: string, stage?: LeadStage): string {
  updateConv(conv.id, { pendingSlot: { date, time }, offeredSlots: undefined, ...(stage ? { stage } : {}) });
  return `Perfeito! Posso confirmar ${fmtWhen(date, time)}?`;
}

function demoReply(conv: Conversation): string {
  const { company } = getApp();
  const name = company.tradeName || company.name || 'nossa empresa';
  const clientMsgs = conv.messages.filter((m) => m.from === 'cliente');
  const last = strip(clientMsgs[clientMsgs.length - 1]?.text ?? '');
  const first = conv.contactName.split(' ')[0];
  const offered = conv.offeredSlots ?? [];

  if (/desconto|desconto|abatimento|mais barato|faz por menos|negociar|humano|atendente|pessoa|gerente|reclama/.test(last)) {
    updateConv(conv.id, { needsHuman: true });
    getApp().log('joe', `Joe pediu um responsável na conversa com ${conv.contactName}.`, '#/agente/joe');
    return /desconto|abatimento|mais barato|por menos|negociar/.test(last)
      ? `Entendi, ${first}! Vou ver aqui com um responsável sobre o desconto e já te retorno. Enquanto isso, quer que eu já veja um horário para você?`
      : `Claro, ${first}! Já avisei um responsável da equipe, e enquanto isso sigo aqui com você. Em que mais posso ajudar?`;
  }

  // 1) cliente responde a uma pergunta de confirmação
  if (conv.pendingSlot && NO.test(last)) {
    updateConv(conv.id, { pendingSlot: undefined });
    return 'Sem problema! Qual dia e horário ficam melhores para você?';
  }
  if (conv.pendingSlot && YES.test(last)) {
    const { date, time } = conv.pendingSlot;
    const r = bookViaOP(conv, { nome: conv.contactName, data: date, hora: time, duracao: MEETING_MIN, assunto: `Reunião com ${conv.contactName}`, obs: conv.interest });
    if (r.ok) {
      updateConv(conv.id, { stage: 'reuniao', pendingSlot: undefined, offeredSlots: undefined });
      return `Agendado, ${first}! ✅ ${fmtWhen(date, time)}.${company.address ? ` Endereço: ${company.address}.` : ''} Qualquer coisa é só me chamar por aqui.`;
    }
    // alguém ocupou o horário nesse meio-tempo: oferece os próximos
    const alts = r.alternatives.slice(0, 2);
    updateConv(conv.id, { pendingSlot: undefined, offeredSlots: alts.length ? alts : undefined });
    return `Poxa, ${r.reason.toLowerCase()} ${alts.length ? `Tenho ${alts.map((a) => fmtWhen(a.slice(0, 10), a.slice(11))).join(' ou ')}. Qual prefere?` : 'Pode me dizer outro dia?'}`;
  }

  const date = parseDatePt(last);
  const time = parseTimePt(last);

  // 2) cliente escolhe entre as opções oferecidas
  if (offered.length && !date) {
    const byTime = time ? offered.find((o) => o.slice(11) === time) : undefined;
    const byOrder = /\b(primeir|1o\b|o 1\b)/.test(last) ? offered[0] : /\b(segund|2o\b|o 2\b|ultim)/.test(last) ? offered[offered.length - 1] : undefined;
    const pick = byTime ?? byOrder ?? (offered.length === 1 && YES.test(last) ? offered[0] : undefined);
    if (pick) return askConfirm(conv, pick.slice(0, 10), pick.slice(11), 'qualificado');
    if (YES.test(last) && offered.length > 1) return `Ótimo! Qual dos dois: ${offered.map((o) => hm(o.slice(11))).join(' ou ')}?`;
    if (NO.test(last)) { updateConv(conv.id, { offeredSlots: undefined }); return 'Tudo bem! Qual dia e horário ficam melhores para você?'; }
    if (time) {
      const d = offered[0].slice(0, 10);
      if (getApp().freeSlots(d).includes(time)) return askConfirm(conv, d, time, 'qualificado');
      return offer(conv, d, `Às ${hm(time)} não tenho. `);
    }
  }

  // 3) cliente propõe dia e/ou horário
  if (date && time) {
    if (getApp().freeSlots(date).includes(time)) return askConfirm(conv, date, time, 'qualificado');
    return offer(conv, date, 'Esse horário não está disponível. ');
  }
  if (date) return offer(conv, date, '');
  if (time) {
    const d = nextOpenDay();
    for (let k = 0; k < 14; k++) {
      const day = toYMD(addDays(fromYMD(d), k));
      if (getApp().freeSlots(day).includes(time)) return askConfirm(conv, day, time, 'qualificado');
    }
    return offer(conv, undefined, `Às ${hm(time)} não tenho vaga. `);
  }

  // 4) abertura, preço, intenção de agendar
  const greeting = /\b(oi|ola|bom dia|boa tarde|boa noite|eai|opa)\b/.test(last);
  if (SCHEDULE_INTENT.test(last)) {
    updateConv(conv.id, { stage: 'qualificado', interest: conv.interest || clientMsgs[clientMsgs.length - 1]?.text.slice(0, 80) || '' });
    return offer(conv, undefined, greeting && clientMsgs.length <= 1 ? `Olá, ${first}! Aqui é o Joe, da ${name}. ` : 'Vamos marcar! ');
  }
  if (/preco|valor|quanto|custa|orcamento/.test(last)) {
    updateConv(conv.id, { stage: 'qualificado' });
    return offer(conv, undefined, 'O valor depende de uma avaliação rápida para eu te passar certinho. ');
  }
  if (clientMsgs.length <= 1 && greeting && last.length < 40) {
    return `Olá, ${first}! Aqui é o Joe, da ${name}. Como posso te ajudar hoje?`;
  }
  updateConv(conv.id, { interest: conv.interest || clientMsgs[clientMsgs.length - 1]?.text.slice(0, 80) || '' });
  return offer(conv, undefined, `Entendi, ${first}! A melhor forma de te ajudar é uma conversa rápida com a nossa equipe. `);
}

// ---------------------------------------------------------------------------

/** Gera a próxima resposta do Joe. Se o piloto automático estiver ligado, já envia. */
export async function joeRespond(convId: string): Promise<{ text: string; sent: boolean }> {
  const conv = getApp().conversations.find((c) => c.id === convId);
  if (!conv) return { text: '', sent: false };
  let text: string;
  if (aiReady()) {
    const leadInfo = `## Conversa atual\nCliente: ${conv.contactName} · WhatsApp ${conv.phone || 'não informado'} · etapa ${conv.stage}${conv.interest ? ` · interesse: ${conv.interest}` : ''}`;
    const r = await runAgent({ agent: 'joe', master: JOE_PROMPT, extra: leadInfo, messages: toApiMessages(conv), tools: joeTools(convId), effort: 'medium' });
    text = r.text;
  } else {
    text = demoReply(conv);
  }
  if (!text) return { text: '', sent: false };
  const fresh = getApp().conversations.find((c) => c.id === convId)!;
  // WhatsApp real: quem responde sozinho é o servidor; aqui o Joe só sugere e você envia
  if (fresh.autopilot && fresh.channel !== 'whatsapp') {
    await deliver(fresh, msg('agente', text));
    return { text, sent: true };
  }
  return { text, sent: false };
}

/** Grava a mensagem na conversa e, se for conversa real, envia pelo WhatsApp. */
export async function deliver(conv: Conversation, m: ChatMessage) {
  const fresh = getApp().conversations.find((c) => c.id === conv.id) ?? conv;
  getApp().upsertConversation({ ...fresh, messages: [...fresh.messages, m], updatedAt: nowISO() });
  if (fresh.channel === 'whatsapp' && fresh.phone) {
    const r = await sendWhatsApp(fresh.phone, m.text);
    if (!r.ok) {
      const after = getApp().conversations.find((c) => c.id === conv.id)!;
      getApp().upsertConversation({ ...after, messages: [...after.messages, msg('sistema', `Não enviado pelo WhatsApp: ${r.message}`)] });
    }
  }
}

export function newConversation(contactName: string, phone: string, channel: Conversation['channel'] = 'simulacao'): Conversation {
  return {
    id: uid('cv_'), contactName: contactName.trim() || 'Cliente', phone, messages: [], stage: 'novo', summary: '', interest: '',
    autopilot: true, unread: 0, updatedAt: nowISO(), needsHuman: false, channel,
  };
}
