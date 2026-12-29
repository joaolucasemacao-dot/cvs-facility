// Preços da API do Claude (US$ por milhão de tokens), usados no app e no servidor (sem dependências).
export interface LinhaPreco { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number }
export const PRECOS: Record<string, { nome: string; entrada: number; saida: number; cache: number }> = {
  'claude-opus-5-5': { nome: 'Claude Opus 5.5', entrada: 4, saida: 20, cache: 0.2 },
  'claude-sonnet-5-5': { nome: 'Claude Sonnet 5.5', entrada: 2, saida: 10, cache: 0.1 },
  'claude-haiku-5-5': { nome: 'Claude Haiku 5.5', entrada: 0.1, saida: 0.5, cache: 0.01 },
};
// imagens do Google: o preço por imagem é informado no painel do dono (não é cobrado por token aqui)
const SEM_PRECO = { nome: 'Google (imagens)', entrada: 0, saida: 0, cache: 0 };
// Muse Image (Meta): US$ 0,01 por imagem — anotado como 1 "token" de saída por imagem
const MUSE = { nome: 'Meta Muse (imagens)', entrada: 0, saida: 0.01 * 1e6, cache: 0 };
// busca na internet do Claude: US$ 0,01 por busca, anotada como 1 "token" de saída por busca
const BUSCA = { nome: 'Busca na internet', entrada: 0, saida: 0.01 * 1e6, cache: 0 };
const precoDe = (modelo: string) => (/^busca-web/.test(modelo) ? BUSCA : /^muse-image/.test(modelo) ? MUSE : /gemini/.test(modelo) ? SEM_PRECO : PRECOS[Object.keys(PRECOS).find((k) => modelo.startsWith(k)) ?? (/haiku/.test(modelo) ? 'claude-haiku-5-5' : /sonnet/.test(modelo) ? 'claude-sonnet-5-5' : 'claude-opus-5-5')]);

export function custoUS(l: LinhaPreco): number {
  const p = precoDe(l.modelo);
  return (l.entrada * p.entrada + l.saida * p.saida + l.cache_lido * p.cache + l.cache_criado * p.entrada * 1.25) / 1e6;
}
