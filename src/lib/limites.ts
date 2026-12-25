// Limites das respostas dos agentes: entregar só o que foi pedido, na quantidade pedida e em poucas palavras.
// As instruções da IA já pedem isso; aqui o app garante, mesmo que ela exagere.
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const NUMEROS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 };
const COISAS = '(?:posts?|artes?|pecas?|imagens?|imagem|fotos?|stor(?:y|ies)|banners?|flyers?|opc(?:ao|oes)|vers(?:ao|oes)|ideias?|prompts?|legendas?|titulos?|frases?|textos?|modelos?)';
export const MAXIMO_POR_VEZ = 3;

/** Quantas peças a pessoa pediu ("3 posts", "duas opções"). Não disse número: 1. Nunca mais que 3 por vez. */
export function quantasPediu(mensagem: string): number {
  const m = semAcento(mensagem).match(new RegExp(`\\b(\\d{1,2}|${Object.keys(NUMEROS).join('|')})\\s+(?:\\p{L}+\\s+)?${COISAS}\\b`, 'u'));
  const n = m ? NUMEROS[m[1]] ?? Number(m[1]) : 1;
  return Math.min(MAXIMO_POR_VEZ, Math.max(1, n || 1));
}

/** Pediu só o texto do prompt (não a arte pronta)? "me dá um prompt para criar uma imagem" sim; "cria a arte com esse prompt" não. */
export function pedeSoPrompt(mensagem: string): boolean {
  const t = semAcento(mensagem);
  return /\bprompts?\b/.test(t) && !/\b(com|usando|use|usa|desse|deste|esse|este|nesse|neste|segundo|seguindo)\s+(o\s+|esse\s+|este\s+|meu\s+)?prompt\b/.test(t);
}

/** Quer post E story do mesmo assunto? */
export function pedePostEStory(pedido: string): boolean {
  const t = semAcento(pedido);
  return /\b(posts?|feed)\b/.test(t) && /\bstor(y|ies|ie)\b/.test(t);
}

/** Corta no fim de uma frase, sem deixar nada pela metade. */
export function enxugar(texto: string, max: number): string {
  const t = texto.trim();
  if (t.length <= max) return t;
  const parte = t.slice(0, max);
  const fins = [...parte.matchAll(/[.!?…](?=\s|$)|\n/g)].map((m) => (m.index ?? 0) + (m[0] === '\n' ? 0 : 1));
  const fim = fins.filter((i) => i >= max * 0.4).at(-1);
  if (fim) return parte.slice(0, fim).trim();
  return `${parte.slice(0, parte.lastIndexOf(' ') > 0 ? parte.lastIndexOf(' ') : max).replace(/[\s,;:–—-]+$/, '')}…`;
}

/** Tira a formatação que apareceria como símbolo na conversa, sem estragar #hashtag, @nome_assim ou valores. */
export const semMarkdown = (t: string) => t.replace(/```[a-z]*\n?/gi, '').replace(/`/g, '').replace(/\*+/g, '').replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*[-•]\s+/gm, '').replace(/(^|\s)__?([^_\n]+)__?(?=\s|[.,!?]|$)/g, '$1$2').replace(/\n{3,}/g, '\n\n').trim();

/** Tamanho máximo na conversa: resposta falada é curta; texto pronto (prompt, legenda, mensagem) pode ir um pouco além. */
export const LIMITE_CONVERSA = 600;
export const LIMITE_ENTREGA = 900;
export const pedeTextoPronto = (mensagem: string) => /\b(prompt|legenda|texto|mensagem|escrev|redij|roteiro|anuncio|descricao|hashtag|e-?mail|comunicado)/.test(semAcento(mensagem));

/** Prompt de imagem sem a inteligência: um só, curto e pronto para colar. */
export function promptBasico(mensagem: string, ramo = ''): string {
  let assunto = mensagem.replace(/[.!?]+$/, '')
    .replace(/^.*?\bprompts?\b\s*/i, '')
    .replace(/^(curto|simples|bom|legal|pronto)\s+/i, '')
    .replace(/^(para|pra|de|que)\s+(eu\s+)?(criar|gerar|fazer|crie|gere|fa[cç]a)?\s*/i, '')
    .replace(/^(uma?|a|o)\s+/i, '')
    .replace(/^(imagem|foto|arte|post|banner|figura|desenho)\b\s*/i, '')
    .replace(/^(de|do|da|sobre|para|pra|com)\s+(uma?\s+|o\s+|a\s+)?/i, '').trim();
  if (assunto.length < 3) assunto = ramo.trim() ? `ambiente de ${ramo.trim().toLowerCase()}` : '';
  if (!assunto) return '';
  return `Foto realista de ${assunto}, luz natural suave, um único destaque em primeiro plano, fundo limpo e desfocado, cores reais, espaço livre no topo para o título. Sem texto, sem logotipo.`;
}
