// Avaliações no Google: conferir o link, escrever o pedido e sugerir uma resposta. Puro.
// Regra do Google: não pode oferecer nada em troca nem pedir só para quem gostou. Por isso o pedido é igual para todos.
export function lerLinkGoogle(cru: string): string | null {
  try {
    // o "Compartilhar" do Google manda o nome junto com o link: pega só o link
    const t = cru.match(/https?:\/\/\S+/i)?.[0] ?? cru.trim(), u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    const h = u.hostname.toLowerCase();
    if (u.username || u.password || u.port) return null;
    return h === 'g.page' || h === 'maps.app.goo.gl' || h === 'goo.gl' || h === 'share.google' || /^(www|search|maps)?\.?google\.com(\.br)?$/.test(h) ? `https://${h}${u.pathname}${u.search}` : null;
  } catch { return null; }
}
/** o link que abre direto as estrelas, feito com o código do lugar no Google */
export const linkParaAvaliar = (lugar: string) => `https://search.google.com/local/writereview?placeid=${encodeURIComponent(lugar)}`;
/** sem nenhuma ligação: abre a empresa no Google Maps, onde a pessoa toca em avaliar */
export const linkDaBusca = (nome: string, cidade: string) => `https://www.google.com/maps/search/?api=1&query=${[nome, cidade].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).join('+')}`;
export const pedidoAvaliacao = (cliente: string, empresa: string, link: string) => `Oi, ${cliente.split(' ')[0]}! Obrigado por escolher ${empresa ? `a ${empresa}` : 'a gente'}. Pode contar no Google como foi? Leva 1 minuto e ajuda muito:\n${link}`;

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const RUIM = /\b(pessim\w*|horrivel|ruim|nao (gostei|recomendo|volto|foi bom)|demor\w*|atras\w*|mal (atendid\w*|educad\w*)|grosseir\w*|decepcion\w*|caro|sujo|frio|errad\w*|problema|reclam\w*|nunca mais|falta de)\b/;
export type Nota = 'boa' | 'ruim';
/** uma avaliação de verdade, lida do print ou colada */
export interface Avaliacao { id: string; nome: string; nota: number; texto: string; resposta: string; feita?: boolean; noSite?: boolean }
/** a mesma avaliação lida duas vezes não entra de novo */
export const chaveAvaliacao = (a: Pick<Avaliacao, 'nome' | 'texto'>) => strip(`${a.nome}|${a.texto}`).replace(/[^a-z0-9|]+/g, '').slice(0, 90);
export const notaDe = (t: string): Nota => (RUIM.test(strip(t)) && !/\b(nada a reclamar|sem (demora|problema|atraso)|nao (demorou|atrasou|tive problema))/.test(strip(t)) ? 'ruim' : 'boa');
/** resposta pronta sem IA: agradece ou acolhe, nunca discute e nunca expõe o cliente */
export function respostaAvaliacao(texto: string, nome: string, empresa: string, contato: string, nota: Nota = notaDe(texto)): string {
  const oi = nome.trim() ? `${nome.trim().split(' ')[0]}, ` : '';
  const M = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (nota === 'ruim') return M(`${oi}sentimos muito por isso. Não é assim que queremos atender você. ${contato ? `Fale com a gente pelo ${contato}` : 'Chame a gente no WhatsApp'} para entendermos o que aconteceu e resolver.${empresa ? ` Equipe ${empresa}.` : ''}`);
  const t = strip(texto);
  const sobre = /atend/.test(t) ? 'Que bom que gostou do atendimento' : /comida|sabor|delici|gostos/.test(t) ? 'Que bom que você gostou da comida' : /rapid|entreg/.test(t) ? 'Que bom que chegou rápido' : 'Ficamos muito felizes com o seu carinho';
  return M(`${oi}obrigado pela avaliação! ${sobre}. Esperamos você de novo.${empresa ? ` Equipe ${empresa}.` : ''}`);
}
