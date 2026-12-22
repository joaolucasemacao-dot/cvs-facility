// Conversa com a API oficial do WhatsApp (Graph API da Meta): chamada com tempo limite, novas tentativas
// só quando é seguro repetir, e os erros traduzidos para uma frase que qualquer pessoa entende.
import type { Fetch } from './app.ts';

export interface ErroMeta { code?: number; message?: string; error_subcode?: number; error_data?: { details?: string } }
export type Resposta<T> = { ok: true; data: T } | { ok: false; status: number; erro: ErroMeta; mensagem: string };

/** O que o dono precisa saber quando a conta dele tem um problema (não é falha de uma mensagem só). */
export const ERROS_DA_CONTA: Record<number, string> = {
  0: 'token', 190: 'token', 10: 'permissao', 200: 'permissao', 131005: 'permissao',
  131042: 'pagamento', 368: 'restricao', 131031: 'restricao', 130497: 'restricao', 131048: 'bloqueios', 131045: 'registro', 133010: 'registro',
};

const FRASES: Record<number, string> = {
  0: 'O token do WhatsApp venceu ou foi cancelado. Gere um novo na Meta e conecte de novo.',
  190: 'O token do WhatsApp expirou ou é inválido. Gere um token permanente no Business Manager.',
  10: 'O token não tem permissão para usar este número. Gere outro marcando as duas permissões do WhatsApp.',
  200: 'O token não tem permissão para usar esta conta. Na Meta, dê acesso total da conta do WhatsApp ao usuário do sistema.',
  131005: 'O token não tem permissão para usar este número. Gere outro marcando as duas permissões do WhatsApp.',
  4: 'A Meta pediu para ir mais devagar (muitos pedidos ao mesmo tempo). Tente de novo em alguns minutos.',
  80007: 'A Meta pediu para ir mais devagar (muitos pedidos ao mesmo tempo). Tente de novo em alguns minutos.',
  130429: 'Muitas mensagens ao mesmo tempo. Tente de novo em alguns segundos.',
  131056: 'Muitas mensagens seguidas para a mesma pessoa. Espere um pouco antes de mandar outra.',
  470: 'Passaram 24 horas desde a última mensagem do cliente: o WhatsApp só permite responder com um modelo aprovado (template).',
  131047: 'Passaram 24 horas desde a última mensagem do cliente: o WhatsApp só permite responder com um modelo aprovado (template).',
  131026: 'O WhatsApp não conseguiu entregar: o número pode não ter WhatsApp, estar com o app desatualizado ou ter bloqueado a empresa.',
  131030: 'Este número não está na lista de destinatários de teste do app da Meta.',
  131037: 'Este é o número de teste da Meta (555). Ele precisa de um nome aprovado; o melhor é adicionar o número de verdade da empresa.',
  131042: 'Falta uma forma de pagamento na conta da Meta. As primeiras 1.000 respostas do mês são grátis; depois disso a Meta só entrega com cartão cadastrado.',
  131045: 'O número ainda não foi ativado na API do WhatsApp. Toque em Conectar de novo que o app ativa.',
  133010: 'O número ainda não foi ativado na API do WhatsApp. Toque em Conectar de novo que o app ativa.',
  131048: 'A Meta limitou os envios deste número porque muitas pessoas bloquearam ou denunciaram. Só responda quem chamou e espere normalizar.',
  368: 'A Meta restringiu esta conta do WhatsApp por violar uma regra. Veja o motivo e peça revisão em business.facebook.com/business-support-home.',
  131031: 'A Meta bloqueou ou restringiu esta conta do WhatsApp. Veja o motivo e peça revisão em business.facebook.com/business-support-home.',
  130497: 'Este tipo de negócio não pode mandar mensagens para o país deste cliente (regra da Meta).',
  131050: 'Este cliente pediu para não receber mais mensagens da empresa.',
  130403: 'A empresa bloqueou este cliente no WhatsApp.',
  131021: 'O número de destino é o mesmo da empresa. Teste com outro celular.',
  131053: 'O WhatsApp não aceitou o arquivo. Envie a foto em JPG ou PNG, com até 5 MB.',
  131000: 'O WhatsApp teve uma falha passageira. Tente de novo.',
  131016: 'O WhatsApp está fora do ar no momento. Tente de novo em alguns minutos.',
  133005: 'O PIN de 6 números está errado.',
  133006: 'O número ainda não foi confirmado. Na Meta, toque em Verificar e digite o código que chega por SMS.',
  133008: 'O PIN foi errado vezes demais. A Meta pede para esperar um pouco antes de tentar de novo.',
  133009: 'O PIN foi digitado rápido demais. Espere um minuto e tente de novo.',
  133015: 'Este número acabou de ser apagado de outra conta. Espere 5 minutos e tente de novo.',
  133016: 'Foram tentativas demais de ativar este número. A Meta libera de novo em até 72 horas.',
};

export function friendlyWaError(data: { error?: ErroMeta }, status: number): string {
  const e = data.error;
  if (e?.code !== undefined && FRASES[e.code]) return FRASES[e.code];
  return e?.error_data?.details || e?.message || `Erro do WhatsApp (${status}).`;
}

/** Erros passageiros em que a Meta NÃO aceitou a mensagem: repetir não duplica nada. */
const PASSAGEIROS = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056]);
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Chama a Graph API. Repete sozinho só quando a Meta respondeu "não deu, tente de novo".
 * Se a conexão caiu no meio, não repete: a mensagem pode ter saído, e o cliente receberia duas vezes.
 */
export async function chamarMeta<T = Record<string, unknown>>(fetch: Fetch, url: string, token: string, init: RequestInit & { tentativas?: number; limiteMs?: number } = {}): Promise<Resposta<T>> {
  const { tentativas = 1, limiteMs = 20_000, ...req } = init;
  const pausa = Number(process.env.WA_RETRY_MS ?? 1500);
  for (let n = 1; ; n++) {
    let status = 0, data: { error?: ErroMeta } = {};
    try {
      const r = await fetch(url, { ...req, headers: { Authorization: `Bearer ${token}`, ...(req.headers ?? {}) }, signal: AbortSignal.timeout(limiteMs) });
      status = r.status;
      data = await r.json().catch(() => ({})) as typeof data;
      if (r.ok && !data.error) return { ok: true, data: data as T };
    } catch (e) {
      // nem chegou a conectar: a mensagem com certeza não saiu, então pode repetir
      const causa = (e as { cause?: { code?: string } }).cause?.code ?? '';
      if (n < tentativas && ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(causa)) { await espera(pausa * n * n); continue; }
      const demorou = (e as Error).name === 'TimeoutError';
      return { ok: false, status: 0, erro: {}, mensagem: demorou ? 'A Meta demorou demais para responder. Tente de novo.' : `Sem conexão com o WhatsApp (${(e as Error).message}).` };
    }
    const erro = data.error ?? {};
    const passageiro = erro.code !== undefined ? PASSAGEIROS.has(erro.code) : status >= 500;
    if (n < tentativas && passageiro) { await espera(pausa * n * n); continue; }
    return { ok: false, status, erro, mensagem: friendlyWaError(data, status) };
  }
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** O cliente pediu para não receber mais mensagens? (só frases claras; "quero parar de fumar" não conta) */
export function pediuParaParar(texto: string): boolean {
  const t = semAcento(texto);
  if (!t || t.length > 90) return false;
  if (/^(por favor )?(pare|parar|para|sair|stop|descadastrar|descadastre|me descadastre|remover|me remova)( por favor)?$/.test(t)) return true;
  return /\b(nao quero (mais )?(receber|que (me )?(mand|envi)\w+)|(pare|para|parem) de (me )?(mandar|enviar|chamar|perturbar)|nao (me )?(mande|mandem|envie|enviem|chame) mais|me (tira|tire|remova|remove) (da|dessa|desta|de) (lista|sua lista)|nao quero mais (mensagem|mensagens|contato))\b/.test(t);
}

/** Texto maior que o limite do WhatsApp (4.096) vira mais de uma mensagem, cortando em parágrafo, frase ou espaço. */
export function partesDoTexto(texto: string, max = 4000): string[] {
  const out: string[] = [];
  let resto = texto.trim();
  while (resto.length > max) {
    const janela = resto.slice(0, max);
    const corte = [janela.lastIndexOf('\n'), janela.lastIndexOf('. ') + 1, janela.lastIndexOf(' ')].find((i) => i > max / 2) ?? max;
    out.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) out.push(resto);
  return out;
}
