// Cérebro dos agentes — Claude (Anthropic API).
// O app roda no aparelho do dono da empresa, então a chave fica guardada só no aparelho.
// Cada agente tem um prompt mestre + contexto da empresa + os treinamentos gravados em áudio.
import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaTextBlockParam, BetaTool,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { AGENTS, type AgentId } from '../agents/registry';
import { getApp, useApp, DEFAULT_MODEL } from '../store/store';
import { nowContext } from './dates';
import { companyContextOf, trainingContextOf } from './context';
import { connectorConf } from '../services/connector';

export class AIUnavailableError extends Error {
  constructor() {
    super('Conecte o cérebro dos agentes (chave da Anthropic) em Integrações para usar a inteligência completa.');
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

export function getClient(): Anthropic {
  const src = brainSource();
  if (!src) throw new AIUnavailableError();
  const id = `${src.baseURL ?? ''}|${src.apiKey}`;
  if (cached?.key === id) return cached.client;
  const client = new Anthropic({ apiKey: src.apiKey, baseURL: src.baseURL, dangerouslyAllowBrowser: true, maxRetries: 3 });
  cached = { key: id, client };
  return client;
}

export const aiReady = () => brainSource() !== null;

/** Hook: a inteligência está ligada (chave aqui ou no servidor)? */
export const useAiOn = () => useApp((s) => !!s.settings.anthropicKey.trim() || (s.integrations.connector.status === 'conectado' && !!s.integrations.connector.info?.features.ia));

/** Onde está a chave: 'aparelho' | 'servidor' | null */
export const brainWhere = () => { const s = brainSource(); return s ? (s.baseURL ? 'servidor' : 'aparelho') : null; };

/** Contexto da empresa compartilhado com todos os agentes. */
export function companyContext(): string {
  return companyContextOf(getApp().company);
}

/** Instruções gravadas pelo dono (áudios transcritos) — têm prioridade sobre o comportamento padrão. */
export function trainingContext(agent: AgentId): string {
  return trainingContextOf(getApp().training[agent]);
}

export function buildSystem(agent: AgentId, master: string, extra = ''): BetaTextBlockParam[] {
  const a = AGENTS[agent];
  return [
    { type: 'text', text: master, cache_control: { type: 'ephemeral' } },
    {
      type: 'text',
      text: [
        `# Você é ${a.name} (${a.role}) da equipe CVS Facility.`,
        `## Dados da empresa\n${companyContext()}`,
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
  system: BetaTextBlockParam[];
  messages: BetaMessageParam[];
  tools?: BetaTool[];
  effort?: Effort;
  maxTokens?: number;
  format?: Record<string, unknown>;
}) {
  const client = getClient();
  const res = await client.beta.messages.create({
    model: model(),
    max_tokens: params.maxTokens ?? 16000,
    system: params.system,
    messages: params.messages,
    tools: params.tools,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: {
      effort: params.effort ?? 'medium',
      ...(params.format ? { format: { type: 'json_schema' as const, schema: params.format } } : {}),
    },
  });
  if (res.stop_reason === 'refusal') {
    throw new AIRefusalError('O agente não pode ajudar com esse pedido. Reformule ou fale com um profissional.');
  }
  return res;
}

const textOf = (blocks: BetaContentBlock[]) =>
  blocks.filter((b): b is Extract<BetaContentBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n').trim();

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
  const messages: BetaMessageParam[] = [...opts.messages];
  const calls: AgentRunResult['calls'] = [];
  const tools = opts.tools.map((t) => ({ ...t.def, strict: true }));
  for (let step = 0; step < (opts.maxSteps ?? 8); step++) {
    const res = await create({ system, messages, tools, effort: opts.effort });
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
  const res = await create({ system: buildSystem(opts.agent, opts.master, opts.extra), messages: opts.messages, effort: opts.effort });
  return textOf(res.content);
}

/**
 * Resposta estruturada (JSON validado pelo schema). Usado para extrair despesas, interpretar comandos fiscais,
 * gerar conteúdo da Mac etc. O código do app sempre revalida antes de agir.
 */
export async function structured<T>(opts: {
  agent: AgentId;
  master: string;
  extra?: string;
  content: BetaContentBlockParam[] | string;
  schema: Record<string, unknown>;
  effort?: Effort;
}): Promise<T> {
  const res = await create({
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
    const client = new Anthropic({ apiKey: key.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
    const res = await client.messages.create({
      model: model(),
      max_tokens: 64,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'Responda apenas: ok' }],
    });
    return { ok: true, message: `Conectado ao modelo ${res.model}.` };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, message: 'Chave inválida. Confira se copiou a chave inteira (começa com sk-ant-).' };
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, message: 'Essa chave não tem permissão para esse modelo.' };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, message: 'Limite de uso atingido. Verifique os créditos da sua conta Anthropic.' };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, message: 'Sem conexão com a internet ou bloqueio de rede.' };
    if (e instanceof Anthropic.APIError) return { ok: false, message: `Erro da API (${e.status}): ${e.message}` };
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export function friendlyError(e: unknown): string {
  if (e instanceof AIUnavailableError || e instanceof AIRefusalError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return 'A chave da Anthropic é inválida. Atualize em Integrações.';
  if (e instanceof Anthropic.RateLimitError) return 'Muitos pedidos ao mesmo tempo ou créditos esgotados. Aguarde um pouco.';
  if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a internet. Tente de novo.';
  if (e instanceof Anthropic.APIError) return `Erro ao falar com o cérebro dos agentes (${e.status}).`;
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
