// Hamilton: acha o código do serviço pelo jeito que a pessoa fala ("limpeza de dente", "corte de cabelo").
// Tabelas oficiais (Portal da NFS-e): lista nacional de serviços (Anexo I) e correlação item × NBS × IBS/CBS (Anexo VIII, 26/10/2026).
// O vocabulário de palavras do dia a dia é do projeto nfse-consulta (MIT). Quem confirma o código é o contador.
import dados from './servicosNota.json' with { type: 'json' };

interface Dados { s: [string, string][]; i: Record<string, { k: string; n: [string, string, string, string][] }> }
const D = dados as unknown as Dados;
const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const VAZIAS = new Set('de da do das dos e em no na nos nas com para por um uma o a os as ao meu minha meus servico servicos trabalho faco fazer faz sou tenho atendimento geral outros tipo'.split(' '));
/** tira o plural e o gênero: "cabeleireiras" e "cabeleireiro" viram a mesma coisa */
const raiz = (p: string) => (p.length > 4 ? p.replace(/(oes|aes)$/, 'ao').replace(/s$/, '').replace(/(a|o|e)$/, '') : p);
const palavras = (s: string) => liso(s).split(' ').filter((p) => p.length > 1 && !VAZIAS.has(p)).map(raiz);

const INDICE = D.s.map(([codigo, nome]) => { const item = `${codigo.slice(0, 2)}.${codigo.slice(2, 4)}`, k = D.i[item]?.k ?? ''; return { codigo, nome, item, termos: k.split(';').map((t) => palavras(t)).filter((t) => t.length), nomeP: palavras(nome) }; });
const FREQ = new Map<string, number>();
for (const x of INDICE) for (const p of new Set([...x.termos.flat(), ...x.nomeP])) FREQ.set(p, (FREQ.get(p) ?? 0) + 1);
const peso = (p: string) => Math.log(1 + INDICE.length / (FREQ.get(p) ?? 1));
/** uma letra trocada, sobrando ou faltando */
function quase(a: string, b: string): boolean {
  if (a === b) return true; if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return e + (a.length - i) + (b.length - j) <= 1;
}

export interface ServicoNota { codigo: string; item: string; nome: string }
export function acharServicos(texto: string, quantos = 4): ServicoNota[] {
  const num = texto.replace(/\D/g, '');
  if (num.length === 6) { const x = INDICE.find((y) => y.codigo === num); if (x) return [{ codigo: x.codigo, item: x.item, nome: x.nome }]; }
  const q = [...new Set(palavras(texto))]; if (!q.length) return [];
  const pts = INDICE.map((x) => {
    let p = 0, casou = 0;
    for (const w of q) {
      const noNome = x.nomeP.some((t) => quase(w, t)), noTermo = x.termos.some((t) => t.some((y) => quase(w, y)));
      if (noNome || noTermo) { casou++; p += peso(w) * (noNome ? 1.25 : 1) * (x.nomeP.includes(w) || x.termos.some((t) => t.includes(w)) ? 1 : 0.45); }
    }
    // a expressão inteira da pessoa bate com uma expressão conhecida
    if (x.termos.some((t) => t.length === q.length && q.every((w) => t.some((y) => quase(w, y))))) p += 6;
    // quanto mais curta a expressão conhecida, mais certeira ("eletricista predial" ganha de um item com dez profissões)
    p += 2 * Math.max(0, ...x.termos.map((t) => q.filter((w) => t.some((y) => quase(w, y))).length / t.length));
    return { x, p: p * (casou / q.length) };
  }).filter((r) => r.p > 1.2).sort((a, b) => b.p - a.p || a.x.codigo.localeCompare(b.x.codigo));
  const corte = (pts[0]?.p ?? 0) * 0.3;
  // um de cada assunto primeiro: quatro desdobros do mesmo item não podem esconder o certo
  const bons = pts.filter((r) => r.p >= corte), itens = new Set<string>(), lista = [...bons.filter((r) => !itens.has(r.x.item) && itens.add(r.x.item)), ...bons].filter((r, i, t) => t.indexOf(r) === i);
  return lista.slice(0, quantos).map(({ x }) => ({ codigo: x.codigo, item: x.item, nome: x.nome }));
}

export const servicoPorCodigo = (codigo: string): ServicoNota | undefined => { const x = INDICE.find((y) => y.codigo === (codigo || '').replace(/\D/g, '')); return x && { codigo: x.codigo, item: x.item, nome: x.nome }; };

export interface Classificacao { nbs: string; nome: string; indicador: string; classe: string; situacao: string }
/** os códigos da CBS e do IBS que combinam com o serviço (a pessoa não precisa saber que existem) */
export function classificacoes(codigo: string): Classificacao[] {
  const c = (codigo || '').replace(/\D/g, ''), i = D.i[`${c.slice(0, 2)}.${c.slice(2, 4)}`]; if (!i) return [];
  return i.n.filter((n) => /^\d{9}$/.test(n[0]) && /^\d{6}$/.test(n[2]) && /^\d{6}$/.test(n[3])).map(([nbs, nome, indicador, classe]) => ({ nbs, nome, indicador, classe, situacao: classe.slice(0, 3) }));
}
/** a mais provável: a que tem mais palavras em comum com o nome e a descrição do serviço */
export function classificar(codigo: string, texto = '', nbs = ''): Classificacao | undefined {
  const l = classificacoes(codigo), fixa = nbs && l.find((x) => x.nbs === nbs.replace(/\D/g, '')); if (fixa) return fixa;
  const q = palavras(texto), nota = (x: Classificacao) => { const p = palavras(x.nome); return q.filter((w) => p.some((t) => quase(w, t))).length; };
  return l.slice().sort((a, b) => nota(b) - nota(a))[0];
}

/** venda de mercadoria não é nota de serviço: quem cuida é o estado (ICMS) */
export function ehProduto(texto: string): boolean {
  const t = ` ${liso(texto)} `;
  if (/ (conserto|reparo|manutencao|aluguel|locacao|limpeza|servico|entrega|aula|curso|projeto|instalacao|buffet|montagem|assistencia|lavagem) /.test(t)) return false;
  return / (pizzas?|pizzaria|lanches?|lanchonete|hamburguer(ia)?|restaurante|marmitas?|marmitex|acai|sorvetes?|sorveteria|padaria|bolos?|doces?|salgados?|bebidas?|cafeteria|churrascaria|roupas?|vestidos?|camisas?|sapatos?|tenis|joias?|oculos|perfumes?|cosmeticos|racao|mercado|mercadinho|mercearia|hortifruti|acougue|farmacia|drogaria|celulares?|moveis|pecas|flores|brinquedos?|livros?|produtos?|mercadorias?) /.test(t);
}
