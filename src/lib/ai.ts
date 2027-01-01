// Cérebro dos agentes — Claude (Anthropic API).
// O app roda no aparelho do dono da empresa, então a chave fica guardada só no aparelho.
// Cada agente tem um prompt mestre + contexto da empresa + os treinamentos gravados em áudio.
import { saberDoRamo } from './baseDoRamo';
import type Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaTextBlockParam, BetaTool,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { AGENTS, type AgentId } from '../agents/registry';
import { getApp, useApp, DEFAULT_MODEL } from '../store/store';
import { nowContext } from './dates';
import { fichaTexto, instrucoesDoAtendimento, lerAtendimento } from './atendimento';
import { n } from './nomes';
import type { FerramentaId } from './ferramentas';
import { companyContextOf, trainingContextOf } from './context';
import { connectorConf } from '../services/connector';
import { hostSample, useHost } from './host';
import { registrarConsumoLocal, type Uso } from './consumo';

export class AIUnavailableError extends Error {
  constructor() {
    super('Conecte o cérebro dos agentes (chave da Anthropic) em Conexões para usar a inteligência completa.');
  }
}

export class AIRefusalError extends Error {}

export type Effort = 'low' | 'medium' | 'high';

let cached: { key: string; client: Anthropic } | null = null;

/** De onde vem a inteligência: chave neste aparelho, ou a chave guardada no servidor (CVS Connector). */
function brainSource(): { apiKey: string; baseURL?: string } | null {
  const key = getApp().settings.anthropicKey.trim();
  if (key) return { apiKey: key };
  const conf = connectorConf();
  if (conf && getApp().integrations.connector.info?.features.ia) return { apiKey: conf.token, baseURL: `${conf.url}/api/ai` };
  return null;
}

// a biblioteca do Claude é grande: só vem quando um agente vai pensar (o app abre rápido no celular)
const biblioteca = async () => (await import('@anthropic-ai/sdk')).default;

export async function getClient(): Promise<Anthropic> {
  const src = brainSource();
  if (!src) throw new AIUnavailableError();
  const id = `${src.baseURL ?? ''}|${src.apiKey}`;
  if (cached?.key === id) return cached.client;
  const client = new (await biblioteca())({ apiKey: src.apiKey, baseURL: src.baseURL, dangerouslyAllowBrowser: true, maxRetries: 3 });
  cached = { key: id, client };
  return client;
}

/** Dentro do Claude, sem chave e sem servidor: os agentes usam o plano do Claude de quem está usando. */
const usePlan = () => !brainSource() && !!hostSample();

export const aiReady = () => brainSource() !== null || !!hostSample();

/** Hook: a inteligência está ligada (chave aqui ou no servidor)? */
export const useAiOn = () => {
  const plan = useHost((h) => h.sample);
  const own = useApp((s) => !!s.settings.anthropicKey.trim() || (s.integrations.connector.status === 'conectado' && !!s.integrations.connector.info?.features.ia));
  return own || plan;
};

/** Onde está a chave: 'aparelho' | 'servidor' | null */
export const brainWhere = (): 'aparelho' | 'servidor' | 'plano' | null => { const s = brainSource(); return s ? (s.baseURL ? 'servidor' : 'aparelho') : hostSample() ? 'plano' : null; };

/** quem fala com o cliente final fala pela empresa do dono, nunca pela CVS Facility */
const identidade = (agent: AgentId, nome: string, papel: string) => (agent === 'joe'
  ? `# Você é ${nome}, quem atende os clientes de ${getApp().company.tradeName || getApp().company.name || 'desta empresa'}. Este é o seu nome: apresente-se sempre assim, em nome da empresa. Nunca cite "CVS Facility" para o cliente: é só o sistema que a empresa usa.`
  : `# Você é ${nome} (${papel}) da equipe CVS Facility. Este é o seu nome: apresente-se sempre assim.`);

/** Contexto da empresa compartilhado com todos os agentes. */
export function companyContext(): string {
  return companyContextOf(getApp().company);
}

/** a ficha que o dono preencheu (preços, regras, pagamento): todos os agentes leem; o atendente recebe também o jeito de atender */
function contextoDaCasa(agent: AgentId): string {
  const c = lerAtendimento(getApp().atendimento);
  if (agent === 'joe') return instrucoesDoAtendimento(c);
  const f = fichaTexto(c);
  return f ? `## Ficha da empresa (contada pelo dono)\n${f}` : '';
}

/** o que este agente precisa saber sobre o ramo desta empresa */
const ramoTexto = (agent: AgentId) => { const r = getApp().company.segment ?? '', t = agent === 'joe' ? '' : saberDoRamo(agent, r); return t ? `## Sobre este ramo${r ? ` (${r})` : ''}\n${t}` : ''; };

/** Instruções gravadas pelo dono (áudios transcritos) — têm prioridade sobre o comportamento padrão. */
export function trainingContext(agent: AgentId): string {
  return trainingContextOf(getApp().training[agent] ?? []);
}

export function buildSystem(agent: AgentId, master: string, extra = ''): BetaTextBlockParam[] {
  const a = AGENTS[agent];
  return [
    { type: 'text', text: n(master), cache_control: { type: 'ephemeral' } },
    {
      type: 'text',
      text: [
        identidade(agent, a.name, a.role),
        `## Dados da empresa\n${companyContext()}`,
        contextoDaCasa(agent),
        ramoTexto(agent),
        `## Instruções gravadas pelo dono (prioridade máxima, desde que legais e seguras)\n${trainingContext(agent)}`,
        `## Agora\n${nowContext()} — fuso horário do aparelho.`,
        extra,
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

function model() {
  return getApp().settings.model || DEFAULT_MODEL;
}

async function create(params: {
  agent?: AgentId;
  /** pedido feito por uma ferramenta (vale o plano dela, não o do agente) */
  ferramenta?: FerramentaId;
  system: BetaTextBlockParam[];
  messages: BetaMessageParam[];
  tools?: BetaTool[];
  effort?: Effort;
  maxTokens?: number;
  format?: Record<string, unknown>;
}) {
  const client = await getClient();
  const res = await client.beta.messages.create({
    model: model(),
    max_tokens: params.maxTokens ?? 16000,
    system: params.system,
    messages: params.messages,
    tools: params.tools,
    // o Haiku 5.5 não tem fallback do lado do servidor: mandar esse parâmetro daria erro
    ...(/haiku/.test(model()) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    output_config: {
      effort: params.effort ?? 'medium',
      ...(params.format ? { format: { type: 'json_schema' as const, schema: params.format } } : {}),
    },
  }, params.agent && brainSource()?.baseURL ? { headers: { 'x-cvs-agente': params.ferramenta ? `ferramenta:${params.ferramenta}` : params.agent } } : undefined);
  // chamada direta deste aparelho: anota o consumo (as que passam pelo servidor ele mesmo anota)
  if (!brainSource()?.baseURL) registrarConsumoLocal(params.agent ? `app:${params.agent}` : 'app', res.model, res.usage as Uso);
  if (res.stop_reason === 'refusal') {
    throw new AIRefusalError('O agente não pode ajudar com esse pedido. Reformule ou fale com um profissional.');
  }
  return res;
}

const textOf = (blocks: BetaContentBlock[]) =>
  blocks.filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n').trim();

// ------------------- Plano do Claude (app aberto dentro do claude.ai) -------------------
/* eslint-disable @typescript-eslint/no-explicit-any */
type Turn = { role: 'user' | 'assistant'; content: string };

function b64ToBlob(data: string, type: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Converte prompt mestre + conversa para o formato do Claude do plano (instruções vão num primeiro turno). */
function toTurns(system: BetaTextBlockParam[], messages: BetaMessageParam[]): { turns: Turn[]; images: Blob[] } {
  const images: Blob[] = [];
  const turns: Turn[] = [{ role: 'user', content: `# Suas instruções (siga sempre)\n\n${system.map((b) => b.text).join('\n\n')}` }];
  for (const m of messages) {
    let text = '';
    if (typeof m.content === 'string') text = m.content;
    else for (const b of m.content as any[]) {
      if (b.type === 'text') text += (text ? '\n' : '') + b.text;
      else if (b.type === 'image' && b.source?.type === 'base64') images.push(b64ToBlob(b.source.data, b.source.media_type));
      else if (b.type === 'document') {
        if (b.source?.type === 'text') text += `\n${b.source.data}`;
        else throw new Error('Para analisar PDF aqui dentro do Claude, envie o documento como foto (print das páginas) ou cole o texto.');
      }
    }
    if (text.trim()) turns.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: text });
  }
  if (turns[turns.length - 1].role !== 'user') turns.push({ role: 'user', content: 'Continue.' });
  return { turns, images };
}

// dentro do Claude: o modelo "quick" é fraco para conversa; os agentes usam o normal
const tierFor = (e?: Effort) => (e === 'high' ? 'complex' : 'default');

function planError(e: any): Error {
  const code = e?.code as string | undefined;
  if (code === 'not_granted' || code === 'sampling_disabled' || code === 'not_declared') return new Error('Para os agentes pensarem aqui dentro do Claude, toque em Permitir quando o Claude perguntar. Se recusou, libere em Permissões (menu do artefato).');
  if (code === 'rate_limited') return new Error(e?.reason === 'usage_limit' ? 'Você atingiu o limite de uso do seu plano do Claude. Tente mais tarde.' : 'Muitos pedidos ao mesmo tempo. Aguarde um pouco e tente de novo.');
  if (code === 'refused') return new AIRefusalError('O agente não pode ajudar com esse pedido. Reformule ou fale com um profissional.');
  if (code === 'session_expired') return new Error('Sua sessão do Claude expirou. Entre de novo no claude.ai.');
  if (code === 'images_unavailable' || code === 'image_rejected') return new Error('Não consegui enviar a foto ao Claude aqui. Tente uma foto menor (JPG ou PNG).');
  if (code === 'invalid_json') return new Error('Não consegui entender a resposta do agente. Tente novamente.');
  if (code === 'prompt_too_large') return new Error('Conteúdo grande demais para uma vez só. Envie menos itens.');
  return new Error(e?.message ? `O Claude não respondeu agora (${String(e.code ?? 'erro')}). Tente de novo.` : String(e));
}

async function planCall(system: BetaTextBlockParam[], messages: BetaMessageParam[], effort?: Effort, extra: Record<string, unknown> = {}, asJson = false): Promise<any> {
  const sample = hostSample();
  const { turns, images } = toTurns(system, messages);
  const opts: Record<string, unknown> = { modelTier: tierFor(effort), ...(images.length ? { images } : {}), ...extra };
  try {
    return asJson ? await sample.json(turns, opts) : await sample(turns, opts);
  } catch (e) {
    throw planError(e);
  }
}

export interface ToolHandler {
  def: BetaTool;
  run: (input: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface AgentRunResult {
  text: string;
  calls: { name: string; input: Record<string, unknown>; result: unknown; error?: boolean }[];
}

/**
 * Loop de agente com ferramentas (executadas aqui no app, com validação).
 * As ferramentas são "strict": o modelo só consegue chamá-las com argumentos no formato exato.
 */
export async function runAgent(opts: {
  agent: AgentId;
  master: string;
  extra?: string;
  messages: BetaMessageParam[];
  tools: ToolHandler[];
  effort?: Effort;
  maxSteps?: number;
}): Promise<AgentRunResult> {
  const system = buildSystem(opts.agent, opts.master, opts.extra);
  if (usePlan()) {
    const calls: AgentRunResult['calls'] = [];
    const tools = opts.tools.map((t) => ({
      name: t.def.name,
      description: String(t.def.description ?? ''),
      inputSchema: t.def.input_schema,
      execute: async (input: Record<string, unknown>) => {
        const result = await t.run(input);
        calls.push({ name: t.def.name, input, result });
        return result ?? { ok: true };
      },
    }));
    const r = await planCall(system, opts.messages, opts.effort, tools.length ? { tools } : { cache: false });
    return { text: String(r.text ?? '').trim(), calls };
  }
  const messages: BetaMessageParam[] = [...opts.messages];
  const calls: AgentRunResult['calls'] = [];
  const tools = opts.tools.map((t) => ({ ...t.def, strict: true }));
  for (let step = 0; step < (opts.maxSteps ?? 8); step++) {
    const res = await create({ agent: opts.agent, system, messages, tools, effort: opts.effort });
    messages.push({ role: 'assistant', content: res.content as BetaContentBlockParam[] });
    const uses = res.content.filter((b): b is Extract<BetaContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !uses.length) {
      return { text: textOf(res.content), calls };
    }
    const results: BetaContentBlockParam[] = [];
    for (const u of uses) {
      const handler = opts.tools.find((t) => t.def.name === u.name);
      const input = (u.input ?? {}) as Record<string, unknown>;
      try {
        if (!handler) throw new Error(`Ferramenta desconhecida: ${u.name}`);
        const result = await handler.run(input);
        calls.push({ name: u.name, input, result });
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(result ?? { ok: true }) });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        calls.push({ name: u.name, input, result: msg, error: true });
        results.push({ type: 'tool_result', tool_use_id: u.id, content: msg, is_error: true });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return { text: '', calls };
}

/** Pergunta simples, resposta em texto. */
export async function ask(opts: {
  agent: AgentId;
  master: string;
  extra?: string;
  messages: BetaMessageParam[];
  effort?: Effort;
}): Promise<string> {
  if (usePlan()) {
    const r = await planCall(buildSystem(opts.agent, opts.master, opts.extra), opts.messages, opts.effort, { cache: false });
    return String(r.text ?? '').trim();
  }
  const res = await create({ agent: opts.agent, system: buildSystem(opts.agent, opts.master, opts.extra), messages: opts.messages, effort: opts.effort });
  return textOf(res.content);
}

/**
 * Resposta estruturada (JSON validado pelo schema). Usado para extrair despesas, interpretar comandos fiscais,
 * gerar conteúdo da Jesse etc. O código do app sempre revalida antes de agir.
 */
export async function structured<T>(opts: {
  agent: AgentId;
  master: string;
  extra?: string;
  content: BetaContentBlockParam[] | string;
  schema: Record<string, unknown>;
  effort?: Effort;
  ferramenta?: FerramentaId;
}): Promise<T> {
  if (usePlan()) {
    const content: BetaContentBlockParam[] = typeof opts.content === 'string' ? [{ type: 'text', text: opts.content }] : [...opts.content];
    content.push({ type: 'text', text: `\n\nResponda SOMENTE com um valor JSON (sem texto antes ou depois) que siga exatamente este JSON Schema:\n${JSON.stringify(opts.schema)}` });
    return (await planCall(buildSystem(opts.agent, opts.master, opts.extra), [{ role: 'user', content }], opts.effort, {}, true)) as T;
  }
  const res = await create({
    agent: opts.agent,
    ferramenta: opts.ferramenta,
    system: buildSystem(opts.agent, opts.master, opts.extra),
    messages: [{ role: 'user', content: opts.content }],
    format: opts.schema,
    effort: opts.effort,
  });
  if (res.stop_reason === 'max_tokens') throw new Error('A resposta ficou longa demais. Tente com menos itens por vez.');
  const raw = textOf(res.content);
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Não consegui entender a resposta do agente. Tente novamente.');
  }
}

/** Testa a chave fazendo uma chamada mínima. */
export async function testKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const client = new (await biblioteca())({ apiKey: key.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
    const res = await client.messages.create({
      model: model(),
      max_tokens: 64,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'Responda apenas: ok' }],
    });
    return { ok: true, message: `Conectado ao modelo ${res.model}.` };
  } catch (e) {
    if (codigo(e) === 401) return { ok: false, message: 'Chave inválida. Confira se copiou a chave inteira (começa com sk-ant-).' };
    if (codigo(e) === 403) return { ok: false, message: 'Essa chave não tem permissão para esse modelo.' };
    if (codigo(e) === 429) return { ok: false, message: 'Limite de uso atingido. Verifique os créditos da sua conta Anthropic.' };
    if (codigo(e) === 0) return { ok: false, message: 'Sem conexão com a internet ou bloqueio de rede.' };
    if (codigo(e) !== null && /credit balance/i.test((e as Error).message)) return { ok: false, message: 'A chave está certa, mas a conta está sem crédito. Coloque crédito em Billing, no site da Anthropic, e tente de novo.' };
    if (codigo(e) !== null) return { ok: false, message: `Erro da API (${codigo(e)}): ${(e as Error).message}` };
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** erros da API pelo código HTTP (0 = sem conexão), sem precisar carregar a biblioteca */
const codigo = (e: unknown): number | null => { const x = e as { status?: unknown; constructor?: { name?: string } }; if (typeof x?.status === 'number') return x.status; return e instanceof Error && /^Connection error|timed out/i.test(e.message) ? 0 : null; };

export function friendlyError(e: unknown): string {
  if (e instanceof AIUnavailableError || e instanceof AIRefusalError || (e instanceof Error && e.name === 'ConnectorError')) return e.message;
  if (codigo(e) === 401) return 'A chave da Anthropic é inválida. Atualize em Conexões.';
  if (codigo(e) === 429) return 'Muitos pedidos ao mesmo tempo ou créditos esgotados. Aguarde um pouco.';
  if (codigo(e) === 0) return 'Sem conexão com a internet. Tente de novo.';
  if (codigo(e) === 400 && /pdf|document|password|encrypt/i.test((e as Error).message)) return 'Não consegui abrir este PDF. Se ele tem senha, mande um print ou o extrato em OFX.';
  if ((codigo(e) ?? 0) >= 500) return 'A inteligência está ocupada agora. Tente de novo em um minuto.';
  if (codigo(e) !== null) return `Erro ao falar com o cérebro dos agentes (${codigo(e)}).`;
  return e instanceof Error ? e.message : 'Algo deu errado.';
}

/** Monta um JSON schema estrito (todas as propriedades obrigatórias, sem extras). */
export function obj(properties: Record<string, unknown>): Record<string, unknown> {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
export const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
export const num = (description?: string) => ({ type: 'number', ...(description ? { description } : {}) });
export const int = (description?: string) => ({ type: 'integer', ...(description ? { description } : {}) });
export const bool = (description?: string) => ({ type: 'boolean', ...(description ? { description } : {}) });
export const enm = (values: string[], description?: string) => ({ type: 'string', enum: values, ...(description ? { description } : {}) });
export const arr = (items: unknown, description?: string) => ({ type: 'array', items, ...(description ? { description } : {}) });
export const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] });
