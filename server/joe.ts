// Joe no servidor: responde o WhatsApp mesmo com o app fechado, usando o mesmo prompt,
// os mesmos treinamentos e a mesma agenda da Lex (documento sincronizado).
import { relogioDaEmpresa } from '../src/lib/fuso.ts';
import Anthropic from '@anthropic-ai/sdk';
import { notificar } from './push.ts';
import { registrarConsumo, type Uso } from './consumo.ts';
import type { BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { CalendarEvent, Charge, Conversation, EsperaAgenda, LeadStage, Produto } from '../src/store/types';
import { JOE_PROMPT } from '../src/agents/prompts.ts';
import { avisoDeEscopo } from '../src/lib/escopo.ts';
import { companyContextOf, trainingContextOf } from '../src/lib/context.ts';
import { fmtDate, nowContext, proximosDias, toLocalISO } from '../src/lib/dates.ts';
import { instrucoesDoAtendimento, ordensDoDono } from '../src/lib/atendimento.ts';
import { avisoPromessa, nomeSeguro, promessaSemBase, SEM_PROMESSA, semDisfarce } from '../src/lib/promessas.ts';
import { respostaCurta } from '../src/lib/limites.ts';
import { trocarNomes } from '../src/lib/nomes.ts';
import { agendaDeDias, checkBooking } from '../src/lib/schedule.ts';
import { contextoRotina, ehDaRotina, FERRAMENTAS_ROTINA, lerRotina, rodarRotina, type Mundo } from '../src/lib/rotinaJoe.ts';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, samePhone, upsertConversation, view } from './docops.ts';
import { mutateState, readState, type Doc } from './state.ts';

const DEFAULT_MODEL = 'claude-haiku-5-5';
const hm = (t: string) => t.replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h');
const fmtWhen = (date: string, time: string) => `${fmtDate(date, { weekday: true })}, às ${hm(time)}`;

const obj = (properties: Record<string, unknown>) => ({ type: 'object' as const, properties, required: Object.keys(properties), additionalProperties: false });
const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const int = (description?: string) => ({ type: 'integer', ...(description ? { description } : {}) });

const TOOLS: BetaTool[] = [
  {
    name: 'verificar_disponibilidade',
    description: 'Consulta a agenda e devolve os horários livres, dia por dia. Use SEMPRE antes de falar de horário. Para "outro dia", "essa semana" ou "semana que vem", peça vários dias de uma vez.',
    input_schema: obj({ data: str('Primeiro dia, no formato AAAA-MM-DD'), dias: int('Quantos dias seguidos olhar, de 1 a 10 (1 = só esse dia)'), duracao_min: int('Duração em minutos (0 = a duração padrão da empresa)') }),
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
    name: 'enviar_foto_produto',
    description: 'Envia ao cliente, nesta conversa, a(s) foto(s) de um produto do CATÁLOGO. Use quando o cliente pedir para ver, pedir foto, perguntar como é, qual a cor/modelo, ou quando a foto ajudar a vender. Escolha a foto pelo que ela mostra (legenda). Só existe foto para os produtos do catálogo: nunca prometa foto que não está lá.',
    input_schema: obj({
      produto_id: str('O id do produto, exatamente como está no catálogo (ex.: pr_abc123)'),
      fotos: { type: 'array', items: { type: 'integer' }, description: 'Números das fotos a enviar (1 = primeira). Vazio = a primeira. No máximo 3.' },
      legenda: str('Texto curto que vai junto com a foto (pode ser vazio)'),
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

TOOLS.push(...FERRAMENTAS_ROTINA.map((f) => ({ name: f.name, description: f.description, input_schema: obj(f.campos), strict: true }) as BetaTool));
const mundoDe = (d: Doc, conv: Conversation): Mundo => { const v = view(d); return { company: v.company, events: v.events, charges: (d.charges ?? []) as Charge[], espera: (d.esperaAgenda ?? []) as EsperaAgenda[], conv, rotina: lerRotina(d.rotinaJoe), agora: relogioDaEmpresa(v.company) }; };

const MIMES_IA = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/**
 * Conversa no formato do Claude. As 3 últimas fotos que o cliente mandou vão como imagem de verdade
 * (o Joe olha e descobre qual produto a pessoa quer); as fotos que o Joe enviou viram uma anotação.
 */
export function toApiMessages(conv: Conversation, lerFoto?: (key: string) => { mime: string; data: string } | null): BetaMessageParam[] {
  const comFoto = new Set(conv.messages.filter((m) => m.from === 'cliente' && m.imagem).slice(-3).map((m) => m.id));
  const out: { role: 'user' | 'assistant'; content: BetaContentBlockParam[] }[] = [];
  for (const m of conv.messages) {
    if (m.from === 'sistema') continue;
    const role = m.from === 'cliente' ? 'user' : 'assistant';
    const blocks: BetaContentBlockParam[] = [];
    if (role === 'user' && m.imagem && comFoto.has(m.id) && lerFoto) {
      const f = lerFoto(m.imagem);
      if (f && MIMES_IA.has(f.mime)) blocks.push({ type: 'image', source: { type: 'base64', media_type: f.mime as 'image/jpeg', data: f.data } });
    }
    let text = m.from === 'humano' ? `[mensagem enviada pelo dono] ${m.text}` : m.from === 'cliente' ? semDisfarce(m.text) : m.text;
    if (role === 'assistant' && m.imagem) text = `[você enviou uma foto${m.produtoId ? ` do produto ${m.produtoId}` : ''}]${m.text ? ` ${m.text}` : ''}`;
    if (text) blocks.push({ type: 'text', text });
    if (!blocks.length) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) {
      const prev = last.content[last.content.length - 1];
      const b0 = blocks[0];
      if (prev?.type === 'text' && b0.type === 'text' && blocks.length === 1) prev.text = `${prev.text}\n${b0.text}`;
      else last.content.push(...blocks);
    } else out.push({ role, content: blocks });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  while (out.length && out[out.length - 1].role !== 'user') out.pop();
  // texto puro continua como string (mais simples e igual ao formato antigo)
  return out.map((m) => (m.content.length === 1 && m.content[0].type === 'text' ? { role: m.role, content: m.content[0].text } : m));
}

const CANAL: Record<string, string> = {
  whatsapp: 'Esta conversa é no WhatsApp real: no máximo 2 frases curtas e naturais, sem markdown.',
  instagram: 'Esta conversa é no Direct do Instagram real: no máximo 2 frases curtas e naturais, sem markdown. Se for marcar horário, faça por aqui mesmo.',
};

export interface FotoParaEnviar { key: string; legenda: string; produtoId: string; mime: string }

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Catálogo para o Joe: só o que o dono cadastrou (preço vazio = sob consulta). */
export function catalogoTexto(produtos: Produto[]): string {
  const ativos = produtos.filter((p) => p.ativo !== false && p.nome?.trim());
  if (!ativos.length) return 'Nenhum produto cadastrado no catálogo. Não existem fotos para enviar: se o cliente pedir foto, diga que vai pedir para a equipe enviar e chame chamar_responsavel.';
  return ativos.slice(0, 120).map((p) => {
    const fotos = (p.fotos ?? []).map((f, k) => `foto ${k + 1}: ${f.legenda?.trim() || 'sem descrição'}`).join('; ');
    return `- id ${p.id} · ${p.nome.trim()} · ${typeof p.preco === 'number' && p.preco > 0 ? brl(p.preco) : 'preço sob consulta (não informe valor)'}${p.apelidos?.trim() ? ` · também chamado de: ${p.apelidos.trim()}` : ''}${p.descricao?.trim() ? ` · ${p.descricao.trim().slice(0, 300)}` : ''} · ${fotos ? `fotos: ${fotos}` : 'SEM FOTO cadastrada'}`;
  }).join('\n');
}

/** Executa uma ferramenta direto no documento sincronizado (cada uma é atômica). */
function runTool(deps: Deps, convId: string, name: string, i: Record<string, unknown>, fila: FotoParaEnviar[] = []): unknown {
  const { db } = deps;
  if (name === 'enviar_foto_produto') {
    const produtos = ((readState(db).data ?? {}).produtos ?? []) as Produto[];
    const p = produtos.find((x) => x.id === String(i.produto_id) && x.ativo !== false);
    if (!p) throw new Error('Produto não encontrado no catálogo. Use exatamente o id do catálogo; se o produto não estiver lá, não prometa foto.');
    const fotos = p.fotos ?? [];
    if (!fotos.length) return { enviado: false, motivo: 'Este produto não tem foto cadastrada. Diga ao cliente que vai pedir para a equipe enviar e chame chamar_responsavel.' };
    const pedidos = (Array.isArray(i.fotos) ? i.fotos : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= fotos.length);
    const escolhidas = [...new Set(pedidos.length ? pedidos : [1])].slice(0, 3);
    const legenda = String(i.legenda ?? '').trim().slice(0, 900);
    const enviadas: string[] = [];
    for (const [k, n] of escolhidas.entries()) {
      const f = fotos[n - 1];
      const row = db.prepare('SELECT mime FROM blobs WHERE key = ?').get(f.key) as { mime: string } | undefined;
      if (!row) continue; // a foto ainda não subiu do aparelho para o servidor
      if (fila.some((x) => x.key === f.key)) continue;
      fila.push({ key: f.key, legenda: k === 0 ? legenda : '', produtoId: p.id, mime: row.mime });
      enviadas.push(`foto ${n} (${f.legenda || 'sem descrição'})`);
    }
    if (!enviadas.length) return { enviado: false, motivo: 'A foto ainda não chegou ao servidor (o aparelho do dono precisa abrir o app com internet). Diga que vai pedir para a equipe enviar e chame chamar_responsavel.' };
    return { enviado: true, produto: p.nome, fotos: enviadas, aviso: 'As fotos vão ANTES da sua mensagem. Não repita o link nem descreva a foto inteira: comente em uma frase e puxe o próximo passo.' };
  }
  if (name === 'verificar_disponibilidade') {
    const data = String(i.data);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data deve estar no formato AAAA-MM-DD.');
    const v = view(readState(db).data ?? {});
    return agendaDeDias(v.company, v.events, data, Number(i.dias) || 1, Number(i.duracao_min) || v.atendimento.duracaoMin, relogioDaEmpresa(v.company));
  }
  if (name === 'agendar_reuniao') {
    const hora = String(i.hora);
    if (!/^\d{2}:\d{2}$/.test(hora)) throw new Error('Hora deve estar no formato HH:MM.');
    const date = String(i.data);
    const dur = Number(i.duracao_min) >= 5 ? Math.min(720, Number(i.duracao_min)) : view(readState(db).data ?? {}).atendimento.duracaoMin;
    let result: unknown = null;
    mutateState(db, (d) => {
      const v = view(d);
      const conv = findConversation(d, convId);
      const check = checkBooking(v.company, v.events, date, hora, dur, relogioDaEmpresa(v.company));
      if (!check.ok) { result = { agendado: false, motivo: check.reason, alternativas: check.alternatives }; return false; }
      // uma pessoa não enche a agenda sozinha: acima de 3 horários futuros, quem decide é o dono
      const dela = v.events.filter((e) => e.status === 'confirmado' && e.start > toLocalISO(relogioDaEmpresa(v.company)) && (e.conversationId === convId || (!!conv?.phone && !!e.phone && samePhone(e.phone, conv.phone))));
      if (dela.length >= 3) { result = { agendado: false, motivo: 'Este cliente já tem 3 horários marcados. Para marcar mais, chame o responsável.', marcados: dela.slice(0, 5).map((e) => e.start) }; return false; }
      const nome = nomeSeguro(i.nome_cliente, 80) || conv?.contactName || 'Cliente';
      const event: CalendarEvent = {
        id: uid('e_'), title: String(i.assunto ?? '').trim().slice(0, 120) || `Reunião com ${nome}`, start: check.start, durationMin: dur,
        contactName: nome, phone: conv?.phone, notes: String(i.observacoes || ''), source: 'joe', conversationId: convId,
        status: 'confirmado', createdAt: nowISO(),
      };
      d.events = [...v.events, event].sort((a, b) => a.start.localeCompare(b.start));
      if (conv) upsertConversation(d, { ...conv, stage: 'reuniao', contactName: nome, pendingSlot: undefined, pergunta: undefined, updatedAt: nowISO() });
      if (d.esperaAgenda) d.esperaAgenda = (d.esperaAgenda as EsperaAgenda[]).filter((x) => x.convId !== convId);
      addActivity(d, 'joe', `Fechei com ${nome}: ${event.title} — ${fmtWhen(date, hora)}.`, '#/agente/joe', { tipo: 'fechamento', nome });
      if (!deps.config.agentes?.length || deps.config.agentes.includes('op')) addActivity(d, 'op', `Lex colocou na agenda: ${event.title} — ${fmtWhen(date, hora)}.`, '#/agente/op');
      result = { agendado: true, evento: { titulo: event.title, inicio: event.start, duracao_min: dur }, endereco: v.company.address || null };
      void notificar(deps, `🎉 O Joe fechou com ${nome}`, `${event.title} — ${fmtWhen(date, hora)}`);
    });
    if (result === null) throw new Error('Os dados da empresa ainda não foram sincronizados.');
    return result;
  }
  if (name === 'atualizar_lead') {
    mutateState(db, (d) => {
      const conv = findConversation(d, convId);
      if (!conv) return false;
      upsertConversation(d, { ...conv, stage: String(i.etapa) as LeadStage, interest: String(i.interesse), summary: String(i.resumo), updatedAt: nowISO() });
      // venda fechada (sem reunião): conta como fechamento, uma vez por cliente
      if (i.etapa === 'fechado' && conv.stage !== 'fechado') {
        addActivity(d, 'joe', `Fechei com ${conv.contactName}${i.interesse ? `: ${String(i.interesse).slice(0, 80)}` : ''}.`, '#/agente/joe', { tipo: 'fechamento', nome: conv.contactName });
        void notificar(deps, `🎉 O Joe fechou com ${conv.contactName}`, String(i.resumo || i.interesse || 'Venda fechada pelo WhatsApp.').slice(0, 140));
      }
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
      void notificar(deps, '🙋 O Joe precisa de você', `${conv.contactName}: ${String(i.motivo).slice(0, 140)}`);
    });
    return { ok: true, aviso: 'Responsável avisado. O piloto automático continua ligado: diga ao cliente, com simpatia, que você vai ver isso com um responsável e já retorna, e continue ajudando no que puder.' };
  }
  if (ehDaRotina(name)) {
    let out: Record<string, unknown> | null = null;
    mutateState(db, (d) => {
      const conv = findConversation(d, convId); if (!conv) return false;
      const f = rodarRotina(name, i, mundoDe(d, conv), () => uid('es_'));
      out = f.resultado;
      if (f.events) d.events = f.events;
      if (f.charges) d.charges = f.charges;
      if (f.espera) d.esperaAgenda = f.espera;
      if (f.conv) upsertConversation(d, { ...conv, ...f.conv, updatedAt: nowISO() });
      if (f.recado) addActivity(d, 'joe', f.recado, '#/agente/joe');
      if (f.recado && f.titulo) void notificar(deps, f.titulo, f.recado, '#/agente/joe');
      if (!f.recado) return false;
    });
    if (!out) throw new Error('Os dados da empresa ainda não foram sincronizados.');
    return out;
  }
  throw new Error(`Ferramenta desconhecida: ${name}`);
}

export interface RespostaJoe { text: string; imagens: FotoParaEnviar[] }

/** Lê uma foto guardada no servidor em base64 (para o Joe olhar). */
export function lerFotoDb(deps: Deps) {
  return (key: string) => {
    const row = deps.db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(key) as { mime: string; bytes: Uint8Array } | undefined;
    if (!row || row.bytes.length > 5 * 1024 * 1024) return null;
    return { mime: row.mime, data: Buffer.from(row.bytes).toString('base64') };
  };
}

/** Gera a resposta do Joe para a conversa (texto vazio = nada a dizer) e as fotos a enviar antes dela. */
export async function joeReply(deps: Deps, convId: string, opts: { retomar?: boolean | string } = {}): Promise<RespostaJoe> {
  const { config } = deps;
  const vazio: RespostaJoe = { text: '', imagens: [] };
  const st = readState(deps.db);
  if (!st.data) return vazio;
  const v = view(st.data);
  const conv = v.conversations.find((c) => c.id === convId);
  if (!conv) return vazio;
  // retomada: o cliente parou de responder; o Joe manda UMA mensagem curta (ou nada, se não fizer sentido)
  const nota = opts.retomar ? [{ id: 'retomada', from: 'cliente' as const, at: nowISO(), text: `[aviso do sistema, não é o cliente: ${typeof opts.retomar === 'string' ? opts.retomar : 'ele não respondeu à sua última mensagem há algumas horas. Escreva UMA mensagem curta e gentil retomando a conversa, sem repetir a anterior e sem pressionar'}. Se não fizer sentido retomar (ele já se despediu, recusou ou o assunto acabou), responda exatamente SEM_RETOMADA]` }] : [];
  const messages = toApiMessages({ ...conv, messages: [...conv.messages, ...nota] }, lerFotoDb(deps));
  if (!messages.length) return vazio;
  const imagens: FotoParaEnviar[] = [];
  const contato = conv.channel === 'instagram' ? `Instagram ${conv.igUser ? `@${conv.igUser}` : '(sem @)'}` : `WhatsApp ${conv.phone || 'não informado'}`;

  const client = new Anthropic({ apiKey: config.anthropic.key, baseURL: config.anthropic.base, fetch: deps.fetch, maxRetries: 2, timeout: 25_000 });
  const system = [
    { type: 'text' as const, text: trocarNomes(JOE_PROMPT, v.nomes), cache_control: { type: 'ephemeral' as const } },
    {
      type: 'text' as const,
      text: [
        trocarNomes('# Você é o Joe, quem atende os clientes desta empresa. Este é o seu nome: apresente-se sempre assim, em nome da empresa. Nunca cite "CVS Facility" para o cliente: é só o sistema que a empresa usa.', v.nomes),
        `## Dados da empresa\n${companyContextOf(v.company)}`,
        instrucoesDoAtendimento(v.atendimento),
        `## Instruções gravadas pelo dono (prioridade máxima, desde que legais e seguras)\n${trainingContextOf(v.training.joe ?? [])}`,
        `## Agora\n${nowContext(relogioDaEmpresa(v.company))} — fuso horário da empresa.`,
        `## Calendário (use estas datas, não calcule de cabeça)\n${proximosDias(relogioDaEmpresa(v.company))}`,
        `## Catálogo de produtos (fotos que você pode enviar com enviar_foto_produto)\n${catalogoTexto(((st.data.produtos ?? []) as Produto[]))}`,
        '## Fotos\n- Se o cliente pedir para ver um produto, envie a foto certa com enviar_foto_produto (escolha pela descrição da foto).\n- Se o cliente mandar uma foto/print, olhe a imagem e descubra qual produto do catálogo é; se não tiver certeza, pergunte com gentileza. Nunca afirme que tem um produto que não está no catálogo.\n- Preço: só o que está no catálogo ou nas instruções do dono.',
        `## Conversa atual\nCliente: ${nomeSeguro(conv.contactName)} · ${contato} · etapa ${conv.stage}${conv.interest ? ` · interesse: ${nomeSeguro(conv.interest, 120)}` : ''}`,
        contextoRotina(mundoDe(st.data, conv)),
        CANAL[conv.channel] ?? CANAL.whatsapp,
        avisoDeEscopo(conv.messages, ((st.data.produtos ?? []) as Produto[]).map((p) => p.nome)),
      ].filter(Boolean).join('\n\n'),
    },
  ];
  // o que o dono mandou dizer sempre não conta no limite de 2 frases
  const ordens = ordensDoDono((v.training.joe ?? []).filter((t) => t.active).map((t) => t.transcript)), fixas = [...ordens.inicio, ...ordens.fim, ordens.saudacao].filter(Boolean);
  const history: BetaMessageParam[] = [...messages];
  // só o que o dono escreveu (nunca a conversa): é daqui que um preço, desconto ou brinde pode sair
  const ensinado = [companyContextOf(v.company), instrucoesDoAtendimento(v.atendimento), trainingContextOf(v.training.joe ?? []), catalogoTexto((st.data.produtos ?? []) as Produto[]), contextoRotina(mundoDe(st.data, conv)), ...conv.messages.filter((m) => m.from === 'humano').map((m) => m.text)].filter(Boolean).join('\n'); // e o que o próprio dono combinou nesta conversa
  let refeita = false;
  // cliente da revenda: sempre o Haiku (custo previsível na conta da revenda), não importa o que vier do app
  const modelo = deps.config.cliente ? DEFAULT_MODEL : v.settings.modeloJoe || v.settings.model || DEFAULT_MODEL;
  // o Haiku 5.5 não tem o "fallback" do lado do servidor: mandar esse parâmetro daria erro
  const semFallback = /haiku/.test(modelo);
  for (let step = 0; step < 8; step++) {
    const res = await client.beta.messages.create({
      model: modelo,
      max_tokens: 4000, // o pensamento do modelo conta aqui: curto demais cortaria a resposta
      system,
      messages: history,
      tools: TOOLS,
      ...(semFallback ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      output_config: { effort: 'low' }, // conversa de WhatsApp: resposta curta e rápida
    });
    registrarConsumo(deps.db, conv.channel === 'instagram' ? 'joe-instagram' : 'joe-whatsapp', res.model, res.usage as Uso);
    if (res.stop_reason === 'refusal') {
      // a IA não quis tratar do assunto: o cliente não fica no vácuo, e uma pessoa da equipe assume
      if (opts.retomar) return vazio;
      runTool(deps, convId, 'chamar_responsavel', { motivo: 'assunto que o Joe não pode responder' });
      return { text: 'Esse assunto eu prefiro passar para uma pessoa da nossa equipe, tá? Já avisei e logo te respondem por aqui.', imagens };
    }
    history.push({ role: 'assistant', content: res.content as BetaContentBlockParam[] });
    const uses = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !uses.length) {
      const texto = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (opts.retomar && /SEM_RETOMADA/.test(texto)) return vazio;
      const curta = respostaCurta(texto, fixas), solta = promessaSemBase(curta, ensinado);
      for (const f of imagens) if (f.legenda && promessaSemBase(f.legenda, ensinado)) f.legenda = '';
      if (solta && !refeita) { refeita = true; history.push({ role: 'user', content: avisoPromessa(solta) }); continue; }
      if (solta) {
        deps.log('joe', `Segurei uma resposta que prometia ${solta} sem base.`);
        if (opts.retomar) return vazio;
        runTool(deps, convId, 'chamar_responsavel', { motivo: `o cliente quer ${solta}, que não está no que você ensinou` });
        return { text: SEM_PROMESSA, imagens };
      }
      return { text: curta, imagens };
    }
    const results: BetaContentBlockParam[] = [];
    for (const u of uses) {
      try {
        const out = runTool(deps, convId, u.name, (u.input ?? {}) as Record<string, unknown>, imagens);
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out ?? { ok: true }) });
      } catch (e) {
        results.push({ type: 'tool_result', tool_use_id: u.id, content: (e as Error).message, is_error: true });
      }
    }
    history.push({ role: 'user', content: results });
  }
  if (imagens.length) return { text: '', imagens };
  throw new Error('a resposta não terminou depois de 8 passos');
}


// ---------------- comentários do Instagram ----------------
export interface DecisaoComentario { acao: 'responder' | 'ignorar'; resposta_publica: string; mensagem_privada: string; precisa_responsavel: boolean; motivo: string }

const SCHEMA_COMENTARIO = {
  type: 'object',
  properties: {
    acao: { type: 'string', enum: ['responder', 'ignorar'] },
    resposta_publica: { type: 'string' },
    mensagem_privada: { type: 'string' },
    precisa_responsavel: { type: 'boolean' },
    motivo: { type: 'string' },
  },
  required: ['acao', 'resposta_publica', 'mensagem_privada', 'precisa_responsavel', 'motivo'],
  additionalProperties: false,
};

/** O Joe lê um comentário público e decide a resposta (pública e, se fizer sentido, uma mensagem no Direct). */
export async function joeComentario(deps: Deps, c: { username: string; texto: string; legendaPost: string; privadaPermitida: boolean }): Promise<DecisaoComentario | null> {
  const st = readState(deps.db);
  if (!st.data) return null;
  const v = view(st.data);
  const client = new Anthropic({ apiKey: deps.config.anthropic.key, baseURL: deps.config.anthropic.base, fetch: deps.fetch, maxRetries: 2 });
  // cliente da revenda: sempre o Haiku (custo previsível na conta da revenda), não importa o que vier do app
  const modelo = deps.config.cliente ? DEFAULT_MODEL : v.settings.modeloJoe || v.settings.model || DEFAULT_MODEL;
  const res = await client.beta.messages.create({
    model: modelo,
    max_tokens: 3000,
    system: [
      { type: 'text', text: trocarNomes(JOE_PROMPT, v.nomes), cache_control: { type: 'ephemeral' } },
      {
        type: 'text',
        text: [
          trocarNomes('# Você é o Joe e agora responde COMENTÁRIOS PÚBLICOS no Instagram da empresa.', v.nomes),
          `## Dados da empresa\n${companyContextOf(v.company)}`,
          instrucoesDoAtendimento(v.atendimento),
          `## Instruções gravadas pelo dono (prioridade máxima, desde que legais e seguras)\n${trainingContextOf(v.training.joe ?? [])}`,
          `## Catálogo\n${catalogoTexto((st.data.produtos ?? []) as Produto[])}`,
          '## Regras dos comentários',
          '- Resposta pública curta (até 2 frases, no máximo 300 caracteres), simpática, sem markdown, com o @ da pessoa no começo.',
          '- Elogio: agradeça com carinho. Pergunta simples: responda. Preço, compra, horário, dados pessoais ou reclamação: responda de forma breve em público e convide para o Direct; nunca exponha dados pessoais em público.',
          '- Nunca invente preço, prazo ou promessa: só o que está no catálogo e nas instruções.',
          '- Reclamação séria, assunto delicado, ofensa ou ameaça: precisa_responsavel = true; em ofensa/spam, acao = ignorar.',
          '- Pedido que não é do serviço da empresa (conta, piada, texto, opinião): não faça; acao = ignorar, ou uma frase dizendo que ali você cuida só do atendimento.',
          '- Spam, propaganda de terceiros, só marcação de amigos sem pergunta, ou comentário sem sentido: acao = ignorar.',
          c.privadaPermitida
            ? '- mensagem_privada: se a pessoa perguntou preço, quer comprar, agendar ou tirar dúvida, escreva a primeira mensagem do Direct (curta, se apresentando pelo seu nome e pela empresa, e respondendo a pergunta). Senão, deixe vazio.'
            : '- mensagem_privada: deixe sempre vazio.',
        ].join('\n'),
      },
    ],
    messages: [{ role: 'user', content: `Comentário de @${c.username || 'cliente'}: "${c.texto}"\nLegenda do post comentado: ${c.legendaPost || '(não disponível)'}` }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA_COMENTARIO } },
  } as never) as unknown as { model: string; usage: Uso; stop_reason: string; content: { type: string; text?: string }[] };
  registrarConsumo(deps.db, 'joe-comentarios', res.model, res.usage);
  if (res.stop_reason === 'refusal') return null;
  const txt = res.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
  try {
    const d = JSON.parse(txt) as DecisaoComentario;
    if (d.acao !== 'responder' && d.acao !== 'ignorar') return null;
    // comentário é público: promessa sem base não sai de jeito nenhum, quem responde é uma pessoa
    const ensinado = [companyContextOf(v.company), instrucoesDoAtendimento(v.atendimento), trainingContextOf(v.training.joe ?? []), catalogoTexto((st.data.produtos ?? []) as Produto[])].join('\n');
    const solta = promessaSemBase(`${d.resposta_publica ?? ''}\n${d.mensagem_privada ?? ''}`, ensinado);
    if (solta) return { acao: 'ignorar', precisa_responsavel: true, motivo: `O Joe ia falar em ${solta}, que não está no que você ensinou. Responda você.`, resposta_publica: '', mensagem_privada: '' };
    return {
      acao: d.acao, precisa_responsavel: !!d.precisa_responsavel, motivo: String(d.motivo ?? '').slice(0, 300),
      resposta_publica: String(d.resposta_publica ?? '').trim().slice(0, 300),
      mensagem_privada: c.privadaPermitida ? String(d.mensagem_privada ?? '').trim().slice(0, 900) : '',
    };
  } catch {
    return null;
  }
}
