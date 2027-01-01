// Joe (WhatsApp) → Lex (agenda). Toda reunião fechada pelo Joe passa pela Lex, que confere
// disponibilidade e conflitos antes de gravar na agenda.
import { erroClaro } from '../lib/erroClaro.ts';
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp, useApp } from '../store/store';
import type { ChatMessage, Conversation, LeadStage } from '../store/types';
import { JOE_PROMPT } from '../agents/prompts';
import { avisoDeEscopo } from '../lib/escopo';
import { aiReady, enm, int, obj, runAgent, str, type ToolHandler } from '../lib/ai';
import { fmtDate, proximosDias } from '../lib/dates';
import { contextoRotina, FERRAMENTAS_ROTINA, rodarRotina, type Mundo } from '../lib/rotinaJoe';
import { agendaDeDias } from '../lib/schedule';
import { instrucoesDoAtendimento, lerAtendimento, ordensDoDono } from '../lib/atendimento';
import { companyContextOf } from '../lib/context';
import { respostaCurta } from '../lib/limites';
import { avisoPromessa, nomeSeguro, promessaSemBase, SEM_PROMESSA, semDisfarce } from '../lib/promessas';
import { n, nomeDe } from '../lib/nomes';
import { respostaBasica } from '../lib/respostaBasica';
import { nowISO, uid } from '../lib/util';
import { sendWhatsApp } from './whatsapp';
import { cApi } from './connector';

export const msg = (from: ChatMessage['from'], text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: uid('m_'), from, text, at: nowISO(), ...extra });

const duracaoPadrao = () => lerAtendimento(getApp().atendimento).duracaoMin;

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
    durationMin: input.duracao || duracaoPadrao(),
    contactName: input.nome || conv.contactName,
    phone: conv.phone,
    notes: input.obs,
    source: 'joe',
    conversationId: conv.id,
  });
  if (r.ok) {
    log('joe', n(`Joe fechou reunião com ${input.nome || conv.contactName} (${fmtWhen(input.data, input.hora)}).`), '#/agente/joe');
    log('op', n(`Lex colocou na agenda: ${r.event.title} — ${fmtWhen(input.data, input.hora)}.`), '#/agente/op');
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
    let text = m.from === 'humano' ? `[mensagem enviada pelo dono] ${m.text}` : m.from === 'cliente' ? semDisfarce(m.text) : m.text;
    if (m.imagem) text = m.from === 'cliente' ? `${text || ''} [o cliente mandou uma foto]`.trim() : `[você enviou uma foto${m.produtoId ? ` do produto ${m.produtoId}` : ''}]${m.text ? ` ${m.text}` : ''}`;
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content = `${last.content as string}\n${text}`;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

export interface FotoJoe { key: string; legenda: string; produtoId: string }

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** O mesmo catálogo que o Joe do servidor recebe. */
export function catalogoParaJoe(): string {
  const ativos = getApp().produtos.filter((p) => p.ativo !== false && p.nome.trim());
  if (!ativos.length) return 'Nenhum produto cadastrado no catálogo. Não existem fotos para enviar: se o cliente pedir foto, diga que vai pedir para a equipe enviar e chame chamar_responsavel.';
  return ativos.slice(0, 120).map((p) => {
    const fotos = p.fotos.map((f, k) => `foto ${k + 1}: ${f.legenda.trim() || 'sem descrição'}`).join('; ');
    return `- id ${p.id} · ${p.nome.trim()} · ${typeof p.preco === 'number' && p.preco > 0 ? brl(p.preco) : 'preço sob consulta (não informe valor)'}${p.apelidos.trim() ? ` · também chamado de: ${p.apelidos.trim()}` : ''}${p.descricao.trim() ? ` · ${p.descricao.trim().slice(0, 300)}` : ''} · ${fotos ? `fotos: ${fotos}` : 'SEM FOTO cadastrada'}`;
  }).join('\n');
}

const mundoDe = (convId: string): Mundo => { const a = getApp(); return { company: a.company, events: a.events, charges: a.charges, espera: a.esperaAgenda, conv: a.conversations.find((c) => c.id === convId)!, rotina: a.rotinaJoe, agora: new Date() }; };

function joeTools(convId: string, fila: FotoJoe[]): ToolHandler[] {
  const conv = () => getApp().conversations.find((c) => c.id === convId)!;
  return [
    ...FERRAMENTAS_ROTINA.map((f): ToolHandler => ({ def: { name: f.name, description: f.description, input_schema: obj(f.campos as never) as never }, run: (i) => {
      const r = rodarRotina(f.name, i, mundoDe(convId), () => uid('es_'));
      useApp.setState((x) => ({ ...(r.events ? { events: r.events } : {}), ...(r.charges ? { charges: r.charges } : {}), ...(r.espera ? { esperaAgenda: r.espera } : {}), conversations: r.conv ? x.conversations.map((c) => (c.id === convId ? { ...c, ...r.conv } : c)) : x.conversations }));
      if (r.recado) getApp().log('joe', r.recado, '#/agente/joe');
      return r.resultado;
    } })),
    {
      def: {
        name: 'enviar_foto_produto',
        description: 'Envia ao cliente, nesta conversa, a(s) foto(s) de um produto do CATÁLOGO. Use quando o cliente pedir para ver, pedir foto, perguntar como é, qual a cor/modelo, ou quando a foto ajudar a vender. Escolha a foto pelo que ela mostra (legenda). Só existe foto para os produtos do catálogo: nunca prometa foto que não está lá.',
        input_schema: obj({ produto_id: str('O id do produto, exatamente como está no catálogo'), fotos: { type: 'array', items: { type: 'integer' }, description: 'Números das fotos (1 = primeira). Vazio = a primeira. No máximo 3.' }, legenda: str('Texto curto que vai junto com a foto (pode ser vazio)') }) as never,
      },
      run: (i) => {
        const p = getApp().produtos.find((x) => x.id === String(i.produto_id) && x.ativo !== false);
        if (!p) throw new Error('Produto não encontrado no catálogo. Use exatamente o id do catálogo; se o produto não estiver lá, não prometa foto.');
        if (!p.fotos.length) return { enviado: false, motivo: 'Este produto não tem foto cadastrada. Diga ao cliente que vai pedir para a equipe enviar e chame chamar_responsavel.' };
        const pedidos = (Array.isArray(i.fotos) ? i.fotos : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= p.fotos.length);
        const escolhidas = [...new Set(pedidos.length ? pedidos : [1])].slice(0, 3);
        const legenda = String(i.legenda ?? '').trim().slice(0, 900);
        escolhidas.forEach((n, k) => { if (!fila.some((f) => f.key === p.fotos[n - 1].key)) fila.push({ key: p.fotos[n - 1].key, legenda: k === 0 ? legenda : '', produtoId: p.id }); });
        return { enviado: true, produto: p.nome, fotos: escolhidas.map((n) => `foto ${n} (${p.fotos[n - 1].legenda || 'sem descrição'})`), aviso: 'As fotos vão ANTES da sua mensagem. Comente em uma frase e puxe o próximo passo.' };
      },
    },
    {
      def: {
        name: 'verificar_disponibilidade',
        description: 'Consulta a agenda e devolve os horários livres, dia por dia. Use SEMPRE antes de falar de horário. Para "outro dia", "essa semana" ou "semana que vem", peça vários dias de uma vez.',
        input_schema: obj({ data: str('Primeiro dia, no formato AAAA-MM-DD'), dias: int('Quantos dias seguidos olhar, de 1 a 10 (1 = só esse dia)'), duracao_min: int('Duração em minutos (0 = a duração padrão da empresa)') }) as never,
      },
      run: (i) => {
        const data = String(i.data);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data deve estar no formato AAAA-MM-DD.');
        return agendaDeDias(getApp().company, getApp().events, data, Number(i.dias) || 1, Number(i.duracao_min) || duracaoPadrao());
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
          nome: String(i.nome_cliente), data: String(i.data), hora, duracao: Number(i.duracao_min) || duracaoPadrao(),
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
        getApp().log('joe', n(`Joe pediu um responsável na conversa com ${conv().contactName}: ${String(i.motivo)}`), '#/agente/joe');
        return { ok: true, aviso: 'Responsável avisado. O piloto automático continua ligado: diga ao cliente, com simpatia, que você vai ver isso com um responsável e já retorna, e continue ajudando no que puder.' };
      },
    },
  ];
}

/** Sem a inteligência ligada: leitura por regras (src/lib/respostaBasica.ts), sem inventar e sem repetir. */
function responderSemIA(conv: Conversation, fila: FotoJoe[]): string {
  const st = getApp();
  const r = respostaBasica({
    conv, company: st.company, events: st.events, cfg: lerAtendimento(st.atendimento), produtos: st.produtos, nome: nomeDe(st.nomes, 'joe'),
    treinos: st.training.joe.filter((t) => t.active).map((t) => t.transcript),
    marcar: (data, hora) => { const x = bookViaOP(conv, { nome: conv.contactName, data, hora, duracao: duracaoPadrao(), assunto: conv.interest || `Reunião com ${conv.contactName}`, obs: conv.interest }); return x.ok ? { ok: true } : { ok: false, reason: x.reason, alternatives: x.alternatives }; },
  });
  if (r.foto) fila.push({ key: r.foto.fotos[0].key, legenda: '', produtoId: r.foto.id });
  if (r.chamar) st.log('joe', n(`Joe pediu um responsável na conversa com ${conv.contactName}: ${r.chamar}`), '#/agente/joe');
  if (Object.keys(r.patch).length) updateConv(conv.id, r.patch);
  return r.text;
}

// ---------------------------------------------------------------------------

/** Gera a próxima resposta do Joe. Se o piloto automático estiver ligado (simulação), já envia. */
export async function joeRespond(convId: string): Promise<{ text: string; sent: boolean; fotos: FotoJoe[] }> {
  const conv = getApp().conversations.find((c) => c.id === convId);
  if (!conv) return { text: '', sent: false, fotos: [] };
  const fotos: FotoJoe[] = [];
  let text: string;
  if (aiReady()) {
    const contato = conv.channel === 'instagram' ? `Instagram ${conv.igUser ? `@${conv.igUser}` : ''}` : `WhatsApp ${conv.phone || 'não informado'}`;
    const extra = [
      `## Catálogo de produtos (fotos que você pode enviar com enviar_foto_produto)\n${catalogoParaJoe()}`,
      '## Fotos\n- Se o cliente pedir para ver um produto, envie a foto certa com enviar_foto_produto (escolha pela descrição da foto).\n- Nunca afirme que tem um produto que não está no catálogo. Preço: só o do catálogo ou das instruções do dono.',
      `## Calendário (use estas datas, não calcule de cabeça)\n${proximosDias()}`,
      `## Conversa atual\nCliente: ${nomeSeguro(conv.contactName)} · ${contato} · etapa ${conv.stage}${conv.interest ? ` · interesse: ${nomeSeguro(conv.interest, 120)}` : ''}`,
      contextoRotina(mundoDe(convId)),
      avisoDeEscopo(conv.messages, getApp().produtos.map((p) => p.nome)),
    ].filter(Boolean).join('\n\n');
    const pedir = (mais: ReturnType<typeof toApiMessages> = []) => runAgent({ agent: 'joe', master: JOE_PROMPT, extra, messages: [...toApiMessages(conv), ...mais], tools: joeTools(convId, fotos), effort: 'low' });
    const r = await pedir();
    const o = ordensDoDono(getApp().training.joe.filter((t) => t.active).map((t) => t.transcript));
    const fixas = [...o.inicio, ...o.fim, o.saudacao].filter(Boolean);
    text = respostaCurta(r.text, fixas);
    // mesmo cuidado do atendimento real: preço, desconto ou brinde que o dono não ensinou não sai
    const s = getApp(), ensinado = [companyContextOf(s.company), instrucoesDoAtendimento(lerAtendimento(s.atendimento)), s.training.joe.filter((t) => t.active).map((t) => t.transcript).join('\n'), catalogoParaJoe(), contextoRotina(mundoDe(convId)), ...conv.messages.filter((m) => m.from === 'humano').map((m) => m.text)].filter(Boolean).join('\n');
    const solta = promessaSemBase(text, ensinado);
    if (solta) {
      const r2 = await pedir([{ role: 'assistant', content: r.text }, { role: 'user', content: avisoPromessa(solta) }]).catch(() => null);
      const t2 = r2 ? respostaCurta(r2.text, fixas) : '';
      text = t2 && !promessaSemBase(t2, ensinado) ? t2 : SEM_PROMESSA;
    }
  } else {
    text = responderSemIA(conv, fotos);
  }
  if (!text && !fotos.length) return { text: '', sent: false, fotos };
  const fresh = getApp().conversations.find((c) => c.id === convId)!;
  // conversa real: quem responde sozinho é o servidor; aqui o Joe só sugere e você envia
  if (fresh.autopilot && fresh.channel === 'simulacao') {
    for (const f of fotos) await deliver(fresh, msg('agente', f.legenda, { imagem: f.key, produtoId: f.produtoId }));
    if (text) await deliver(fresh, msg('agente', text));
    return { text, sent: true, fotos };
  }
  return { text, sent: false, fotos };
}

/** Grava a mensagem na conversa e, se for conversa real, envia pelo WhatsApp ou pelo Direct. */
export async function deliver(conv: Conversation, m: ChatMessage) {
  const fresh = getApp().conversations.find((c) => c.id === conv.id) ?? conv;
  getApp().upsertConversation({ ...fresh, messages: [...fresh.messages, m], updatedAt: nowISO() });
  const falha = (texto: string) => {
    const after = getApp().conversations.find((c) => c.id === conv.id)!;
    getApp().upsertConversation({ ...after, messages: [...after.messages, msg('sistema', texto)] });
  };
  if (m.imagem && fresh.channel !== 'simulacao') {
    // foto em conversa real: o servidor sobe e envia (WhatsApp por upload; Direct por link)
    try { await cApi('/api/joe/enviar-foto', { method: 'POST', body: JSON.stringify({ convId: fresh.id, key: m.imagem, legenda: m.text, produtoId: m.produtoId ?? '' }) }); }
    catch (e) { falha(`Foto não enviada: ${erroClaro(e)}`); }
    return;
  }
  if (fresh.channel === 'whatsapp' && (fresh.phone || fresh.waUser)) {
    const r = await sendWhatsApp(fresh.phone, m.text, fresh.id);
    if (!r.ok) falha(`Não enviado pelo WhatsApp: ${r.message}`);
  } else if (fresh.channel === 'instagram' && fresh.igsid) {
    try { await cApi('/api/instagram/dm/send', { method: 'POST', body: JSON.stringify({ igsid: fresh.igsid, text: m.text }) }); }
    catch (e) { falha(`Não enviado pelo Instagram: ${erroClaro(e)}`); }
  }
}

export function newConversation(contactName: string, phone: string, channel: Conversation['channel'] = 'simulacao'): Conversation {
  return {
    id: uid('cv_'), contactName: contactName.trim() || 'Cliente', phone, messages: [], stage: 'novo', summary: '', interest: '',
    autopilot: true, unread: 0, updatedAt: nowISO(), needsHuman: false, channel,
  };
}
