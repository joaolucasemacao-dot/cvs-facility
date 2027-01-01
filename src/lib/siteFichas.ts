// Imóvel e carro não se vendem com uma linha de texto: esta parte lê a descrição que a pessoa escreveu e monta a ficha (quartos, vagas, área; ano, km, câmbio). Puro.
// Só mostra o que está escrito. Nada é completado nem calculado.
import type { ProdutoSite } from './site.ts';
export interface Ficha { /** venda ou aluguel, quando a pessoa disse */ modo: 've' | 'al' | ''; selo: string; itens: { icone: string; texto: string }[]; resto: string; chamada: string }
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  cama: svg('<path d="M3 18V6M3 15h18M21 18v-5a3 3 0 0 0-3-3h-7v5M7 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/>'), banho: svg('<path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM6 12V6a2.5 2.5 0 0 1 5 0M7 19l-1 2M17 19l1 2"/>'),
  carro: svg('<path d="M4 16v3M20 16v3M3 16h18v-4l-2-1-2-5H7l-2 5-2 1ZM7 13.5h.01M17 13.5h.01M5 11h14"/>'), area: svg('<path d="M4 4h16v16H4ZM4 9h3M4 14h3M10 4v3M15 4v3"/>'), data: svg('<path d="M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4"/>'),
  km: svg('<path d="M4 18a9 9 0 1 1 16 0M12 14l4-5"/>'), cambio: svg('<path d="M6 5v14M12 5v14M18 5v7H6"/>'), gota: svg('<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.600 6-11 6-11Z"/>'), gente: svg('<path d="M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM3 20a6 6 0 0 1 12 0M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500a6 6 0 0 1 3 5.500"/>'),
};
const liso = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const IMOVEL = /imobil|imovei|corretor|construtora|incorporad|loteament/, CARRO = /carro|veicul|seminov|automove|concession|motos?\b|caminh/;
const N = '(\\d{1,2}|uma?|dois|duas|tres|três|quatro|cinco|seis)', NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, três: 3, quatro: 4, cinco: 5, seis: 6 };
const n = (x: string) => NUM[x.toLowerCase()] ?? Number(x), muitos = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;

export function fichaDe(p: ProdutoSite, segmento: string): Ficha | null {
  const seg = liso(segmento), imovel = IMOVEL.test(seg), carro = !imovel && CARRO.test(seg) && !/mecanic|oficina|lava|pneu|peca|eletric|som\b|funilar|estetica/.test(seg);
  if (!imovel && !carro) return null;
  let t = p.descricao ?? ''; const itens: Ficha['itens'] = [], tira = (r: RegExp, f: (m: RegExpMatchArray) => { icone: string; texto: string } | null) => { const m = t.match(r); if (!m) return; const x = f(m); if (x) { itens.push(x); t = t.replace(m[0], ''); } };
  if (imovel) {
    tira(new RegExp(`${N}\\s*(?:quartos?|dormit[oó]rios?|dorms?\\b)`, 'i'), (m) => ({ icone: I.cama, texto: muitos(n(m[1]), 'quarto', 'quartos') }));
    tira(new RegExp(`(?:sendo\\s+)?${N}\\s*su[ií]tes?`, 'i'), (m) => ({ icone: I.cama, texto: muitos(n(m[1]), 'suíte', 'suítes') }));
    tira(new RegExp(`${N}\\s*banheiros?`, 'i'), (m) => ({ icone: I.banho, texto: muitos(n(m[1]), 'banheiro', 'banheiros') }));
    tira(new RegExp(`${N}\\s*(?:vagas?(?:\\s+(?:de|na)\\s+garagem)?|garagens?)`, 'i'), (m) => ({ icone: I.carro, texto: muitos(n(m[1]), 'vaga', 'vagas') }));
    tira(/(\d{1,3}(?:\.\d{3})+|\d{1,6})(,\d+)?\s*(?:m2|m²|metros quadrados|metros)/i, (m) => ({ icone: I.area, texto: `${m[1]}${m[2] ?? ''} m²` }));
  } else {
    tira(/\b((?:19|20)\d{2}(?:\s*\/\s*(?:19|20)?\d{2})?)\b/, (m) => ({ icone: I.data, texto: m[1].replace(/\s/g, '') }));
    tira(/(\d{1,3}(?:\.\d{3})+|\d{1,6})\s*(mil\s*)?(?:km|quil[oô]metros)(?:\s+rodados)?/i, (m) => ({ icone: I.km, texto: `${m[1]}${m[2] ? ' mil' : ''} km` }));
    tira(/c[aâ]mbio\s+(?:autom[aá]tic[oa]|manual|cvt)|autom[aá]tic[oa]|manual\b|\bcvt\b/i, (m) => { const x = liso(m[0]); return { icone: I.cambio, texto: /cvt/.test(x) ? 'CVT' : /manual/.test(x) ? 'Manual' : 'Automático' }; });
    tira(/\b(flex|gasolina|etanol|diesel|el[eé]tric[oa]|h[ií]brid[oa])\b/i, (m) => ({ icone: I.gota, texto: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() }));
  }
  const tudo = liso(`${p.nome} ${p.descricao}`), al = imovel && /\b(alug|locac|loca[cç]|temporada)/.test(tudo), ve = imovel && /(a|para|pra) venda|\bvend[ae]|comprar/.test(tudo), modo = al && !ve ? 'al' : ve && !al ? 've' : '';
  if (modo) t = t.replace(/(?:[àa]|para|pra)\s+(?:venda|vender|alugar|aluguel|loca[cç][aã]o)|\balug(?:uel|a-se|o)\b|\bvende-se\b/gi, '');
  // o que sobrou vira a frase, sem vírgula solta
  const resto = t.replace(/\s+([,.;])/g, '$1').replace(/(?:[,;.]|\s+e)(?=\s*(?:[,;.]|$))/gi, '').replace(/^[\s,;.]+|[\s,;]+$/g, '').replace(/^(?:e|com|de)\s+/i, '').replace(/\s{2,}/g, ' ').trim();
  return { modo, selo: modo === 'al' ? 'Aluguel' : modo === 've' ? 'Venda' : '', itens, resto: /[a-zà-ú]{3}/i.test(resto) ? resto.charAt(0).toUpperCase() + resto.slice(1) : '', chamada: imovel ? 'Quero visitar' : 'Quero ver este' };
}
