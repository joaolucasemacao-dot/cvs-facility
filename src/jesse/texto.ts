// Texto do recado do dono → título e linha de apoio da arte.
/** "Promoção de clareamento até sexta com 20% de desconto" → título "Promoção de clareamento", apoio "ATÉ SEXTA COM 20% DE DESCONTO". */
/** quando o pedido já traz a frase da arte entre aspas (com a frase "…", escrito "…") e a legenda pronta, é isso que vale */
export function textoPedido(pedido: string): { frase: string; legenda: string } {
  const frase = pedido.match(/\b(?:com a frase|frase|escrit[oa]|escreva|dizendo|t[ií]tulo)\s*:?\s*["“]([^"”]{3,90})["”]/i)?.[1]?.trim() ?? '';
  return { frase, legenda: frase ? (pedido.match(/\blegenda:\s*([\s\S]{5,900})$/i)?.[1]?.trim() ?? '') : '' };
}
export function dividirRecado(recado: string): { titulo: string; apoio: string; frase: string } {
  const t = recado.trim().replace(/^(ei,?\s*)?jesse[,:\s]+/i, '').replace(/^(cria|crie|faz|faça|faca|monta|posta)\s+(um|uns|o|os)?\s*(post|posts|story|stories)\s+(da|do|de|sobre|com)?\s*/i, '').trim();
  const frase = t ? t.charAt(0).toUpperCase() + t.slice(1).replace(/[.!]*$/, '.') : '';
  const corte = t.search(/\s(até|com|para|pra|no|na|nesta|neste|a partir|de \d|por apenas|por r\$|-|—|:)\s/i);
  let titulo = corte > 8 ? t.slice(0, corte) : t;
  if (titulo.length > 38) { titulo = titulo.slice(0, 38); titulo = titulo.slice(0, titulo.lastIndexOf(' ') > 10 ? titulo.lastIndexOf(' ') : 38); }
  const resto = t.slice(titulo.length).trim();
  let apoio = resto.length > 60 ? resto.slice(0, 60).slice(0, resto.slice(0, 60).lastIndexOf(' ')) : resto;
  if (!apoio) apoio = 'Fale com a gente';
  return { titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), apoio, frase };
}

