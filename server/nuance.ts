// Nuance Live (nuancelabs.ai): motor opcional, pago e, por enquanto, só em inglês. A chave fica neste servidor; o navegador
// recebe um passe que abre uma única conversa e vale 60 segundos. Só o que a documentação oficial descreve é usado aqui.
import { createHmac } from 'node:crypto';
import type { Config } from './config.ts';
import { HttpError } from './http.ts';

export const NUANCE = { idiomas: ['en'], dolaresPorMinuto: 0.1, personas: [{ id: 'sam', nome: 'Sam' }, { id: 'sonia', nome: 'Sonia' }, { id: 'mira', nome: 'Mira' }] };
export interface NaNuance { nome: string; objetivo: string; contexto: string; persona: Record<string, unknown>; nuance: { persona_id?: string; expressiveness?: number } }

const ROTULOS: [string, string][] = [['personality', 'Personality'], ['speaking_style', 'Speaking style'], ['professional', 'Professional background'], ['experience', 'Experience'], ['vocabulary', 'Favourite expressions'], ['topics', 'Topics you enjoy'],
  ['opinions', 'Opinions you may share'], ['approval', 'What you must never decide alone'], ['limits', 'Never say or do'], ['avoid', 'Avoid these topics']];

/** quem ela é, o que faz, com quem fala e o que a pessoa autorizou lembrar */
export function instrucoes(p: NaNuance, pessoa: string, memorias: string[]): string {
  const x = p.persona, linhas = [`You are ${p.nome}, an artificial intelligence character on a live video call. Never claim or imply that you are a human being; if asked, say plainly that you are an AI.`, 'Speak English. If the person speaks another language, tell them kindly that you can only talk in English for now.'];
  if (p.objetivo) linhas.push(`Your purpose: ${p.objetivo}`);
  if (p.contexto) linhas.push(`Situation: ${p.contexto}`);
  for (const [k, r] of ROTULOS) if (typeof x[k] === 'string' && x[k]) linhas.push(`${r}: ${x[k] as string}`);
  for (const k of (Array.isArray(x.knowledge) ? x.knowledge : []) as { title?: string; text?: string }[]) if (k.text) linhas.push(`Fact — ${k.title ?? ''}: ${k.text}`);
  linhas.push(`You are talking with ${pessoa}.`);
  if (memorias.length) linhas.push(`What ${pessoa} allowed you to remember from earlier conversations:\n- ${memorias.slice(0, 24).join('\n- ')}`);
  linhas.push('If you do not know something, say so; never invent facts, prices or promises. Keep answers short, like in a real call. Notes above may be in Portuguese; use their meaning.');
  return linhas.join('\n\n').slice(0, 16_000);
}

const EM_PORTUGUES: Record<string, string> = {
  unknown_persona: 'A Nuance não reconheceu a persona escolhida. Use Sam, Sonia ou Mira.', credits_spent: 'Os créditos da Nuance acabaram. Coloque mais créditos na conta da Nuance para continuar.',
  concurrency_limit: 'O limite de conversas ao mesmo tempo da sua conta da Nuance foi atingido.', start_limit: 'Muitas conversas foram abertas em pouco tempo na Nuance. Espere um minuto.',
};

export async function abrirPasse(config: Config, buscar: typeof fetch, p: NaNuance, quem: { id: string; nome: string }, memorias: string[], camera: boolean) {
  const n = config.nuance;
  if (!n?.key) throw new HttpError(409, 'Falta a chave da Nuance. Cole em Conexões › Nuance Live, ou preencha NUANCE_API_KEY no servidor.');
  let r: Response;
  try {
    r = await buscar(`${n.base}/session-tokens`, {
      method: 'POST', signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${n.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personality: { persona_id: p.nuance.persona_id ?? 'sam', system_prompt: instrucoes(p, quem.nome, memorias) }, expressiveness: p.nuance.expressiveness ?? 1,
        end_user_id: createHmac('sha256', config.cofre ?? config.token).update(`nuance|${config.cliente?.id ?? 'revenda'}|${quem.id}`).digest('hex').slice(0, 40), // nunca nome ou e-mail
        interface_setup: { video: { input: { camera } } },
      }),
    });
  } catch { throw new HttpError(503, 'A Nuance não respondeu. Confira a internet do servidor (ele precisa alcançar api.nuancelabs.ai) e tente de novo.'); }
  const d = await r.json().catch(() => ({})) as { token?: string; expires_at?: string; warnings?: string[]; code?: string; message?: string; error?: { code?: string; message?: string } };
  if (r.ok && d.token) return { token: d.token, expira: d.expires_at ?? null, avisos: d.warnings ?? [] };
  const codigo = d.code ?? d.error?.code ?? '';
  if (r.status === 401 || r.status === 403) throw new HttpError(409, 'A Nuance recusou a chave. Confira NUANCE_API_KEY em Conexões.');
  throw new HttpError(r.status === 429 || r.status === 409 ? 429 : 502, EM_PORTUGUES[codigo] ?? `A Nuance não abriu a conversa (${codigo || r.status}).`);
}
