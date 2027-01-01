// Os estilos que a pessoa pede com as palavras dela ("quero um site italiano"): cada um junta composição, letra, cores e enfeite. Puro (servidor e app).
// Os enfeites são desenhos em SVG dentro da página: não carregam nada de fora e pintam com as cores do site.
import type { Cores, VisualId } from './siteVisuais.ts';

// ---------- letras ----------
/** larg: largura média de uma letra, em relação ao tamanho. Com ela o título nunca estoura a tela */
export interface Letra { nome: string; fontes: [string, string][]; peso: number; larg: number; css: string; maius?: boolean }
const HANKEN: [string, string] = ['Hanken Grotesk', 'hanken'], FIG: [string, string] = ['Figtree', 'figtree'];
export const LETRAS = {
  cantina: { nome: 'Serifa de cantina', fontes: [['Young Serif', 'youngserif'], HANKEN], peso: 400, larg: 0.56, css: 'letter-spacing:-.015em;line-height:1.04' },
  vogue: { nome: 'Serifa de revista', fontes: [['Bodoni Moda', 'bodoni'], HANKEN], peso: 500, larg: 0.53, css: 'letter-spacing:-.03em;line-height:1' },
  romana: { nome: 'Romana clássica', fontes: [['Marcellus', 'marcellus'], HANKEN], peso: 400, larg: 0.53, css: 'letter-spacing:-.01em;line-height:1.08' },
  oriental: { nome: 'Traço oriental', fontes: [['Shippori Mincho', 'mincho'], HANKEN], peso: 400, larg: 0.55, css: 'letter-spacing:-.01em;line-height:1.12' },
  fiesta: { nome: 'Gorda de festa', fontes: [['Chango', 'chango'], FIG], peso: 400, larg: 0.79, css: 'letter-spacing:-.02em;line-height:1.06' },
  faroeste: { nome: 'Cartaz antigo', fontes: [['Rye', 'rye'], FIG], peso: 400, larg: 0.66, css: 'letter-spacing:0;line-height:1.1' },
  cinema: { nome: 'Letreiro de cinema', fontes: [['Limelight', 'limelight'], FIG], peso: 400, larg: 0.6, css: 'letter-spacing:-.01em;line-height:1.06' },
  disco: { nome: 'Anos 70', fontes: [['Shrikhand', 'shrikhand'], FIG], peso: 400, larg: 0.6, css: 'letter-spacing:0;line-height:1.06' },
  curva: { nome: 'Curva moderna', fontes: [['Righteous', 'righteous'], FIG], peso: 400, larg: 0.58, css: 'letter-spacing:-.01em;line-height:1.04' },
  bloco: { nome: 'Bloco pesado', fontes: [['Alfa Slab One', 'alfaslab'], HANKEN], peso: 400, larg: 0.68, css: 'letter-spacing:-.015em;line-height:1.06' },
  alegre: { nome: 'Alegre', fontes: [['Lilita One', 'lilita'], FIG], peso: 400, larg: 0.52, css: 'letter-spacing:0;line-height:1' },
  futuro: { nome: 'Futurista', fontes: [['Unbounded', 'unbounded'], FIG], peso: 600, larg: 0.72, css: 'letter-spacing:-.045em;line-height:1.08' },
  galeria: { nome: 'Galeria de arte', fontes: [['Syne', 'syne'], HANKEN], peso: 700, larg: 0.6, css: 'letter-spacing:-.04em;line-height:1' },
  flor: { nome: 'Delicada', fontes: [['Yeseva One', 'yeseva'], FIG], peso: 400, larg: 0.57, css: 'letter-spacing:-.01em;line-height:1.06' },
  fazenda: { nome: 'Serifa macia', fontes: [['Fraunces', 'fraunces'], HANKEN], peso: 650, larg: 0.53, css: 'letter-spacing:-.03em;line-height:1.02' },
  cartaz: { nome: 'Cartaz alto', fontes: [['Anton', 'anton'], HANKEN], peso: 400, larg: 0.47, css: 'letter-spacing:0;line-height:1.04', maius: true },
  limpa: { nome: 'Limpa', fontes: [['Schibsted Grotesk', 'schibsted']], peso: 600, larg: 0.54, css: 'letter-spacing:-.04em;line-height:1.03' },
  forte: { nome: 'Larga e forte', fontes: [['Archivo', 'archivo']], peso: 850, larg: 0.68, css: 'font-stretch:125%;letter-spacing:-.03em;line-height:1' },
  noturna: { nome: 'Alta e fina', fontes: [['Big Shoulders Display', 'bigshoulders'], FIG], peso: 900, larg: 0.44, css: 'letter-spacing:-.005em;line-height:.94', maius: true },
} satisfies Record<string, Letra>;
export type LetraId = keyof typeof LETRAS;
export const letraDe = (id?: string): Letra | undefined => (id && Object.hasOwn(LETRAS, id) ? (LETRAS as Record<string, Letra>)[id] : undefined);

// ---------- enfeites ----------
const M = 'style="fill:var(--marca)"', A = 'style="fill:var(--apoio)"', P = 'style="fill:var(--papel)"';
const TM = (w: number) => `style="fill:none;stroke:var(--marca);stroke-width:${w}"`;
/** cada enfeite: largura e altura do pedaço que se repete, altura da faixa e o desenho */
const DESENHOS: Record<string, { nome: string; w: number; h: number; faixa: number; d: string }> = {
  toalha: { nome: 'toalha xadrez de cantina', w: 24, h: 24, faixa: 48, d: `<path d="M0 0h24v24H0z" ${P}/><path d="M0 0h12v24H0z" ${M} opacity=".55"/><path d="M0 0h24v12H0z" ${M} opacity=".55"/>` },
  azulejo: { nome: 'azulejo português', w: 56, h: 56, faixa: 56, d: `<path d="M0 0h56v56H0z" ${P}/><path d="M28 3c5 9 16 20 25 25-9 5-20 16-25 25C23 44 12 33 3 28 12 23 23 12 28 3Z" ${M}/><path d="M28 15c3 5 8 10 13 13-5 3-10 8-13 13-3-5-8-10-13-13 5-3 10-8 13-13Z" ${P}/><circle cx="28" cy="28" r="5" ${M}/><path d="M0 14A14 14 0 0 0 14 0M42 0a14 14 0 0 0 14 14M56 42a14 14 0 0 0-14 14M14 56A14 14 0 0 0 0 42" ${TM(3)}/><path d="M.5 0v56M0 .5h56" ${TM(1)} opacity=".35"/>` },
  ondas: { nome: 'ondas japonesas', w: 48, h: 24, faixa: 48, d: `<path d="M0 0h48v24H0z" ${P}/><g ${TM(2)}><path d="M1 24a23 23 0 0 1 46 0M9 24a15 15 0 0 1 30 0M17 24a7 7 0 0 1 14 0M-23 12a23 23 0 0 1 46 0M25 12a23 23 0 0 1 46 0M-15 12a15 15 0 0 1 30 0M33 12a15 15 0 0 1 30 0"/></g>` },
  bandeirinhas: { nome: 'bandeirinhas', w: 84, h: 46, faixa: 46, d: `<path d="M0 3h84" ${TM(2)}/><path d="M4 3h34v38L21 29 4 41Z" ${M}/><path d="M46 3h34v38L63 29 46 41Z" ${A}/>` },
  toldo: { nome: 'toldo listrado', w: 56, h: 52, faixa: 52, d: `<path d="M0 0h28v36a14 14 0 0 1-28 0Z" ${M}/><path d="M28 0h28v36a14 14 0 0 1-28 0Z" ${A}/>` },
  folhas: { nome: 'ramos de folhas', w: 88, h: 44, faixa: 44, d: `<path d="M0 22c22-9 44 9 88 0" ${TM(1.6)}/><path d="M14 19C12 9 20 3 29 2c1 9-5 16-15 17ZM34 23c8-7 17-5 23 1-7 6-16 6-23-1ZM26 23c-3 9 2 16 11 19 3-9-2-17-11-19ZM62 24c-2-10 5-17 14-18 1 10-5 17-14 18ZM70 23c2 9 9 13 17 13-1-9-8-14-17-13Z" ${M}/>` },
  deco: { nome: 'leques art déco', w: 44, h: 44, faixa: 44, d: `<g ${TM(1.6)}><path d="M0 44A22 22 0 0 1 44 44M5 44a17 17 0 0 1 34 0M10 44a12 12 0 0 1 24 0M15 44a7 7 0 0 1 14 0"/><path d="M22 44V22M22 44 6 29M22 44 38 29M0 22A22 22 0 0 0 22 0M44 22A22 22 0 0 1 22 0M5 17A17 17 0 0 0 17 0M39 17A17 17 0 0 1 27 0"/></g>` },
  trama: { nome: 'trama mexicana', w: 48, h: 40, faixa: 40, d: `<path d="M0 0h48v40H0z" ${M}/><path d="M24 6 42 20 24 34 6 20Z" ${A}/><path d="M24 13 33 20 24 27 15 20Z" ${M}/><path d="M0 0h10L0 8ZM48 0v8L38 0ZM0 40v-8l10 8ZM48 40H38l10-8Z" ${P}/>` },
  cordel: { nome: 'sol de cordel', w: 76, h: 44, faixa: 44, d: `<path d="M0 41h76v3H0z" ${M}/><path d="M20 41a18 18 0 0 1 36 0Z" ${A}/><path d="m38 16-4-14h8ZM22 23 9 11l16 6ZM54 23l13-12-16 6ZM17 36 1 33l17-4ZM59 36l16-3-17-4Z" ${M}/>` },
  fio: { nome: 'fio duplo', w: 40, h: 10, faixa: 10, d: `<path d="M0 1h40" ${TM(2)}/><path d="M0 8h40" ${TM(1)}/>` },
  rasgo: { nome: 'papel rasgado', w: 260, h: 26, faixa: 26, d: `<path d="M0 0h260v9l-9 6-12-4-14 9-11-3-13 7-15-8-12 5-14-10-13 8-15-5-10 7-16-9-13 9-12-6-14 8-15-9-11 6-13-3-12 8-10-8-16 5Z" ${M}/>` },
  onda: { nome: 'onda do mar', w: 180, h: 34, faixa: 34, d: `<path d="M0 0h180v16c-30 20-60 20-90 2S30-2 0 16Z" ${A}/>` },
  bolinhas: { nome: 'bolinhas', w: 48, h: 40, faixa: 40, d: `<circle cx="12" cy="11" r="6" ${M}/><circle cx="36" cy="29" r="6" ${A}/>` },
  malha: { nome: 'malha de linhas', w: 28, h: 28, faixa: 56, d: `<path d="M0 .5h28M.5 0v28" ${TM(1)} opacity=".5"/><path d="M0 0h4v4H0z" ${A}/>` },
  faixas: { nome: 'faixas de obra', w: 48, h: 22, faixa: 22, d: `<path d="M0 0h48v22H0z" ${A}/><path d="M0 22 18 0h20L20 22Z" style="fill:var(--tinta)"/>` },
  renda: { nome: 'renda', w: 40, h: 30, faixa: 30, d: `<path d="M0 0h40v8a20 20 0 0 1-40 0Z" ${A}/><circle cx="20" cy="12" r="4.5" ${P}/><circle cx="6" cy="6" r="2" ${P}/><circle cx="34" cy="6" r="2" ${P}/><path d="M0 9a20 20 0 0 0 40 0" ${TM(1.6)}/>` },
  tricolor: { nome: 'três listras', w: 60, h: 15, faixa: 15, d: `<path d="M0 0h60v5H0z" ${A}/><path d="M0 5h60v5H0z" ${P}/><path d="M0 10h60v5H0z" ${M}/>` },
};
export type Enfeite = keyof typeof DESENHOS & string;
export const ENFEITES = Object.keys(DESENHOS);
export const nomeDoEnfeite = (e: string) => DESENHOS[e]?.nome ?? '';
/** uma faixa do enfeite, da largura da tela. `n` muda o nome do desenho quando a página usa mais de uma */
export function faixaDe(e: string | undefined, n: number): string {
  const x = e ? DESENHOS[e] : undefined; if (!x) return '';
  return `<svg class="faixa" aria-hidden="true" width="100%" height="${x.faixa}"><defs><pattern id="enf${n}" patternUnits="userSpaceOnUse" width="${x.w}" height="${x.h}">${x.d}</pattern></defs><rect width="100%" height="100%" fill="url(#enf${n})"/></svg>`;
}

// ---------- estilos ----------
export interface Tema { id: string; nome: string; r: RegExp; /** uma linha para a pessoa */ jeito: string; visual: VisualId; letra?: LetraId; enfeite?: string; cores: Cores[]; /** fotos que combinam, no acervo */ fotos?: string[]; /** só faz sentido com comida e bebida */ comida?: boolean }
const c = (papel: string, tinta: string, marca: string, apoio: string): Cores => ({ papel, tinta, marca, apoio });
export const TEMAS: Tema[] = [
  { id: 'italiano', nome: 'Italiano', r: /italian|cantina|toscan|napolit|roma\b|sicili|trattoria/, jeito: 'Cantina, toalha xadrez, tomate e manjericão', visual: 'cantina', letra: 'cantina', enfeite: 'toalha', comida: true, fotos: ['tomato basil', 'pasta', 'wine', 'italian street'],
    cores: [c('#fdf6ea', '#2c1710', '#a8261b', '#31603c'), c('#f6f4e8', '#1b2a1c', '#2f5d38', '#d2452f'), c('#2a1611', '#fbeee0', '#f0a27e', '#5d2018')] },
  { id: 'portugues', nome: 'Português', r: /portugu|lisbo|azulej|portugal/, jeito: 'Azulejo azul e branco, casa antiga', visual: 'cantina', letra: 'romana', enfeite: 'azulejo', cores: [c('#f7f8fb', '#13233f', '#1f4f96', '#e9b44c'), c('#fbf8f1', '#1b2b3a', '#1c5d73', '#e2a33c')] },
  { id: 'frances', nome: 'Francês', r: /franc[eê]s|frances|paris|bistr|provenc/, jeito: 'Bistrô de Paris, letra fina, preto e creme', visual: 'revista', letra: 'vogue', enfeite: 'fio', cores: [c('#f8f5ef', '#1b1b20', '#1f2f56', '#d9a7a0'), c('#f7f3f2', '#2a1419', '#7a1f33', '#e7d3b8')] },
  { id: 'japones', nome: 'Japonês', r: /japon|oriental|toquio|sakura|izakaya|sushi/, jeito: 'Ondas, vermelho de laca, muito espaço', visual: 'revista', letra: 'oriental', enfeite: 'ondas', fotos: ['japanese food', 'sushi'], comida: true, cores: [c('#f8f6f2', '#191a22', '#b3232b', '#23324f'), c('#14161d', '#f3efe8', '#e8746b', '#2c3550')] },
  { id: 'mexicano', nome: 'Mexicano', r: /mexic|tex.?mex|fiesta|taco/, jeito: 'Cor forte, trama e muita festa', visual: 'feira', letra: 'fiesta', enfeite: 'trama', fotos: ['mexican food'], comida: true, cores: [c('#fff6e6', '#33101f', '#c01d5b', '#ffb52e'), c('#f4fbf6', '#0d2f2b', '#0c6f62', '#ff8f4a')] },
  { id: 'arabe', nome: 'Árabe', r: /arab|liban|turc|marroq|marroc|oriente medio|mil e uma/, jeito: 'Ouro, arcos e mosaico', visual: 'atelie', letra: 'flor', enfeite: 'azulejo', cores: [c('#faf4e8', '#2b1a33', '#6a2c5f', '#dfab45'), c('#f5f6f0', '#10302f', '#0f5a57', '#e0ae52')] },
  { id: 'nordestino', nome: 'Nordestino', r: /nordest|cordel|sertan[eo]j[oa]? do sertao|sertao|bahia|baian|forro|junin|sao joao/, jeito: 'Cordel, sol e terra', visual: 'cartaz', letra: 'bloco', enfeite: 'cordel', cores: [c('#fdf1dc', '#2e160a', '#a63a12', '#f4b32f'), c('#f9f4e6', '#14312f', '#175f5a', '#f0973a')] },
  { id: 'rustico', nome: 'Rústico', r: /rustic|fazend|roca|caipir|interior|mineir|lenha|campo|artesanal|colonial/, jeito: 'Madeira, papel e forno a lenha', visual: 'cantina', letra: 'fazenda', enfeite: 'rasgo', fotos: ['farm', 'bread'], cores: [c('#f5ecdd', '#2d1c10', '#6a3b1a', '#c9822f'), c('#eff0e2', '#24301a', '#4a5f2a', '#d29a3c')] },
  { id: 'gaucho', nome: 'Gaúcho', r: /gauch|campeir|pampa|parrilla|churrascaria/, jeito: 'Fogo de chão, couro e ferro', visual: 'noite', letra: 'bloco', enfeite: 'fio', fotos: ['barbecue'], comida: true, cores: [c('#1b1310', '#f8ebdd', '#f0924a', '#532616'), c('#16191a', '#f0eee6', '#e0b15c', '#3e2c22')] },
  { id: 'praia', nome: 'Praia', r: /praia|mar\b|litor|surf|verao|caicar|nautic/, jeito: 'Areia, onda e céu aberto', visual: 'morada', letra: 'curva', enfeite: 'onda', fotos: ['beach', 'surf'], cores: [c('#fdf8ee', '#0e3344', '#0d6c8c', '#ffcf7a'), c('#f3fafa', '#12383a', '#0c706f', '#ffb59a')] },
  { id: 'tropical', nome: 'Tropical', r: /tropic|floresta|amazon|selva|brasilid|verde e amarelo/, jeito: 'Folhas grandes e cor viva', visual: 'feira', letra: 'alegre', enfeite: 'folhas', cores: [c('#f8fbef', '#10301c', '#12693c', '#ffc93c'), c('#fff8ef', '#33160f', '#c8431b', '#8fd3a8')] },
  { id: 'luxo', nome: 'Luxo', r: /lux[ou]|premium|elegant|sofistic|requint|alto padrao|black.?tie/, jeito: 'Escuro, dourado e silêncio', visual: 'noite', letra: 'romana', enfeite: 'deco', cores: [c('#14130f', '#f5efe2', '#d8b36a', '#3a301c'), c('#101a19', '#eef3ee', '#c9b682', '#1f3a36'), c('#1a1016', '#f7ecef', '#dcb4a0', '#46232f')] },
  { id: 'classico', nome: 'Clássico', r: /classic|tradicion|antig|seri[oa]|formal|conservador/, jeito: 'Serifa, fio duplo e respeito', visual: 'gabinete', letra: 'romana', enfeite: 'fio', cores: [c('#f6f5f1', '#161f2c', '#1d3557', '#cfb27a'), c('#f6f4f1', '#241518', '#5c1f2a', '#d9c3a0')] },
  { id: 'minimalista', nome: 'Minimalista', r: /minimal|simples|limpo|clean|discreto|apple/, jeito: 'Muito branco, uma cor e nada sobrando', visual: 'revista', letra: 'limpa', cores: [c('#ffffff', '#141414', '#141414', '#ececea'), c('#fbfbfa', '#1b2420', '#2f5a46', '#e6ebe4'), c('#fafbfd', '#141b2b', '#2a4a8c', '#e4e9f3')] },
  { id: 'moderno', nome: 'Moderno', r: /modern|atual|contempor|arrojad|ousad|jovem/, jeito: 'Letra larga, contraste e foto grande', visual: 'revista', letra: 'galeria', cores: [c('#f4f4f2', '#121417', '#2136c9', '#ff6a3d'), c('#111216', '#f4f4f0', '#c6f24e', '#2b2f3a'), c('#fbf7f4', '#1d1420', '#d1332e', '#ffd0bd')] },
  { id: 'industrial', nome: 'Industrial', r: /industri|concret|ferro|galpao|oficina|metal/, jeito: 'Concreto, aço e faixa de obra', visual: 'oficina', letra: 'forte', enfeite: 'faixas', cores: [c('#eff0ee', '#17191a', '#26292b', '#ffc21a'), c('#eef1f4', '#111c27', '#1c3a55', '#ff8b2e')] },
  { id: 'retro', nome: 'Retrô', r: /retr[oô]|anos (50|60|70)|vintage|brecho|vinil|diner/, jeito: 'Anos 70, letra redonda e cor quente', visual: 'festa', letra: 'disco', enfeite: 'toldo', cores: [c('#fdf3df', '#33180f', '#b4441a', '#f2b544'), c('#eff6ee', '#16302d', '#1d6460', '#f4a259')] },
  { id: 'oitenta', nome: 'Anos 80 neon', r: /neon|anos (80|90)|cyber|gamer|game\b|arcade/, jeito: 'Noite, luz neon e malha', visual: 'noite', letra: 'futuro', enfeite: 'malha', cores: [c('#120d24', '#f3edff', '#ff6fd0', '#2f2168'), c('#071722', '#e6f8ff', '#4fe3e0', '#123c56')] },
  { id: 'futurista', nome: 'Futurista', r: /futur|tecnolog|digital|tech|startup|robo/, jeito: 'Linhas finas, azul profundo e dados', visual: 'sereno', letra: 'futuro', enfeite: 'malha', cores: [c('#f4f7fc', '#0e1730', '#2347d8', '#bfe6ff'), c('#0c1120', '#e9eefb', '#8ab4ff', '#1c2a50')] },
  { id: 'romantico', nome: 'Romântico', r: /romant|delicad|feminin|fofo|princesa|noiva/, jeito: 'Renda, rosa claro e letra delicada', visual: 'atelie', letra: 'flor', enfeite: 'renda', cores: [c('#fdf3f3', '#3c1a26', '#a13a5c', '#f6cdd0'), c('#f8f3fa', '#2f1d3c', '#7a4a92', '#eed3ea')] },
  { id: 'boho', nome: 'Boho', r: /boho|hippie|macrame|etnic|indigen|cigan/, jeito: 'Barro, areia e trama feita à mão', visual: 'atelie', letra: 'fazenda', enfeite: 'trama', cores: [c('#f8efe4', '#33201a', '#964a30', '#e2b98c'), c('#f3f0e6', '#2b2a1c', '#6a6330', '#dcae84')] },
  { id: 'natural', nome: 'Natural', r: /natural|organic|vegan|saudavel|sustent|ecolog|planta|jardim|zen|calm/, jeito: 'Folhas, verde calmo e ar', visual: 'sereno', letra: 'fazenda', enfeite: 'folhas', fotos: ['salad', 'garden'], cores: [c('#f5f8ef', '#1c2f1e', '#3a6a3c', '#d6e5bd'), c('#f3f7f4', '#17302c', '#2c6a5d', '#cfe6d6')] },
  { id: 'infantil', nome: 'Infantil', r: /infantil|crianca|divertid|colorid|brincad|lud|alegre|baby|bebe/, jeito: 'Bolinhas, cor e letra gordinha', visual: 'festa', letra: 'alegre', enfeite: 'bolinhas', fotos: ['kids'], cores: [c('#fffaf0', '#2b1a52', '#5a35b0', '#ffce3d'), c('#f1fbff', '#0d3350', '#0d6fae', '#ffb0cc')] },
  { id: 'boteco', nome: 'Boteco', r: /botec|bar\b|cervej|carioc|feira|mercadao/, jeito: 'Toldo listrado, letreiro e mesa na calçada', visual: 'cartaz', letra: 'alegre', enfeite: 'toldo', fotos: ['bartender'], comida: true, cores: [c('#fff8e6', '#1d2a14', '#1f6a34', '#ffcf3a'), c('#fff7ec', '#2c0f0f', '#b3261f', '#ffd68a')] },
  { id: 'esportivo', nome: 'Esportivo', r: /esport|fitness|academia|treino|corrida|futebol|radical/, jeito: 'Energia, contraste e letra alta', visual: 'noite', letra: 'cartaz', enfeite: 'faixas', fotos: ['gym workout', 'soccer'], cores: [c('#121412', '#f2f6ee', '#c9f23c', '#2c3a1a'), c('#15100f', '#fbeeea', '#ff7a45', '#4b1f12')] },
  { id: 'hollywood', nome: 'Cinema antigo', r: /cinema|hollywood|teatro|art.?deco|cabare|jazz|anos (20|30)/, jeito: 'Letreiro, leques e veludo', visual: 'noite', letra: 'cinema', enfeite: 'deco', cores: [c('#1c0f12', '#faeee2', '#e8b95f', '#5a1a24'), c('#11151d', '#eef0f4', '#d9be84', '#28344b')] },
  { id: 'country', nome: 'Country', r: /country|faroeste|western|cowboy|rodeio|texas/, jeito: 'Cartaz de faroeste, couro e poeira', visual: 'cartaz', letra: 'faroeste', enfeite: 'rasgo', fotos: ['horse', 'farm'], cores: [c('#f8ead2', '#2b170c', '#7c3414', '#dfa243'), c('#f3efe3', '#1b2430', '#2b4664', '#d98b3f')] },
  { id: 'imobiliario', nome: 'Alto padrão', r: /imobil|imovei|corretor|apartament|condomin|construtora|arquitet/, jeito: 'Fotos grandes dos imóveis e ficha de cada um', visual: 'morada', letra: 'romana', cores: [c('#f7f7f4', '#17211f', '#1d4740', '#cdb27c'), c('#f5f7fa', '#141d2b', '#1e3a63', '#d3b98b'), c('#faf6f2', '#291c15', '#70432a', '#dcc3a1')] },
  { id: 'saude', nome: 'Saúde', r: /saude|clinic|medic|hospital|leve\b|suave/, jeito: 'Azul claro, ar e calma', visual: 'sereno', letra: 'limpa', enfeite: 'onda', cores: [c('#f3f8fd', '#12304a', '#1d5f9a', '#cfe4f7'), c('#f2f9f8', '#103536', '#0f6b70', '#cbe9e4')] },
];
export const temaDe = (id?: string) => TEMAS.find((t) => t.id === id);
const liso = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** o estilo que a pessoa descreveu, ou nada quando não dá para saber */
export const acharTema = (pedido: string): Tema | undefined => {
  const t = liso(pedido), pos = TEMAS.map((x, i) => ({ x, i, p: liso(x.nome) && new RegExp(`\\b${liso(x.nome)}`).test(t) ? -1 : t.search(x.r) })).filter((o) => o.p !== -1 || new RegExp(`\\b${liso(o.x.nome)}`).test(t));
  return pos.sort((a, b) => a.p - b.p || a.i - b.i)[0]?.x; // o que foi dito primeiro manda; o nome exato ganha
};
const PARA: [RegExp, string[]][] = [
  [/pizz|massa|cantina|italian/, ['italiano', 'rustico', 'retro', 'moderno', 'boteco', 'luxo']], [/sushi|japon/, ['japones', 'minimalista', 'luxo', 'moderno']], [/mexic|taco/, ['mexicano', 'retro', 'boteco']],
  [/churrasc|carnes|acougue|parrilla/, ['gaucho', 'rustico', 'country', 'industrial', 'luxo']], [/hambur|burger|lanch/, ['retro', 'industrial', 'country', 'moderno', 'oitenta', 'boteco']], [/cafe\b|cafeter|padari|paes|confeit|bolo|doce/, ['rustico', 'frances', 'romantico', 'portugues', 'retro', 'minimalista']],
  [/\bbar\b|cervej|drink|vinho/, ['boteco', 'hollywood', 'oitenta', 'rustico', 'luxo']], [/restaurant|comida|marmit|buffet/, ['rustico', 'italiano', 'nordestino', 'portugues', 'tropical', 'luxo']], [/acai|sorvet|gelat/, ['tropical', 'praia', 'infantil', 'retro']],
  [/imobil|corret|construtor|arquitet|imovei/, ['imobiliario', 'luxo', 'minimalista', 'moderno', 'classico', 'praia']], [/hotel|pousad|turism|viag/, ['praia', 'rustico', 'luxo', 'boho', 'tropical']],
  [/odont|dentist|clinic|medic|saude|fisio|psico|nutri|farmac|terap|veterin/, ['saude', 'natural', 'minimalista', 'moderno', 'classico']], [/advoc|advog|jurid|contab|consultor|segur|despachan/, ['classico', 'minimalista', 'luxo', 'moderno']],
  [/barb(e|a)/, ['hollywood', 'industrial', 'retro', 'luxo', 'country']], [/salao|cabel|beleza|estetic|unha|sobrancel|maquia|spa\b|massag/, ['romantico', 'luxo', 'natural', 'boho', 'minimalista']], [/noiv|casament|flor|joia/, ['romantico', 'luxo', 'frances', 'boho']],
  [/roupa|moda|boutique|calcad|acessor/, ['moderno', 'minimalista', 'frances', 'boho', 'retro', 'praia']], [/academ|treino|crossfit|luta|esport/, ['esportivo', 'industrial', 'moderno', 'oitenta']], [/festa|infantil|brinqued|escola|creche|pet/, ['infantil', 'retro', 'tropical', 'natural']],
  [/mecanic|oficina|auto|carro|moto|constru|reforma|eletric|encanad|marcen|serralh|limpez|transport/, ['industrial', 'moderno', 'classico', 'country']], [/mercad|hortifr|agro|fazend|flores/, ['rustico', 'natural', 'boteco', 'tropical']], [/tecnolog|software|informat|celular|market|agenc|game/, ['futurista', 'moderno', 'minimalista', 'oitenta']],
];
/** os estilos que costumam combinar com o ramo, os mais certos primeiro */
export const temasPara = (ramo: string): Tema[] => { const ids = PARA.find(([r]) => r.test(liso(ramo)))?.[1] ?? ['minimalista', 'moderno', 'classico', 'natural', 'retro', 'luxo']; return ids.map((i) => temaDe(i)).filter((x): x is Tema => !!x); };
