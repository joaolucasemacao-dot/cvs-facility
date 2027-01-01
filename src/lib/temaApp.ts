// As cores do aplicativo de cada cliente: nascem do ramo da empresa, ou da logo dela. Só muda a cor; o desenho das telas é o mesmo.
import { contraste } from './contraste.ts';

export interface TemaApp { id: string; nome: string; r: RegExp; /** botão e destaque */ cor: string; /** fundo da tela */ fundo: string }
const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** a ordem importa: o primeiro ramo que combina vale */
export const TEMAS_APP: TemaApp[] = [
  { id: 'animais', nome: 'Roxo claro', r: /\bpets?\b|veterin|\bbanho e tosa|racao|animais|infantil|crian|brinquedo|creche|bercario|buffet|festa/, cor: '#5b3fa0', fundo: '#f7f5fc' },
  { id: 'saude', nome: 'Azul clínica', r: /clinic|odonto|dentis|medic|saude|hospital|fisio|psico|nutri|farmac|laborat|otica|\boculos|enferm|cuidador|repouso|fono|pediatr|drogaria|terapi/, cor: '#1a5f97', fundo: '#f1f7fc' },
  { id: 'beleza', nome: 'Rosé', r: /salao|beleza|estetic|cabelei|manicure|unha|maquia|cilios|sobrancelh|depila|cosmetic|noiva|perfum|semijoi|joalher|lingerie/, cor: '#94395a', fundo: '#fcf5f6' },
  { id: 'barba', nome: 'Couro', r: /barbear|barbeiro|tatua|tattoo|sapataria|marcenar|moveis|madeir|cafeteria|\bcafe\b|cervej|charut/, cor: '#6b431f', fundo: '#f8f5f1' },
  { id: 'comida', nome: 'Tomate', r: /restaur|pizz|lanch|hambur|burg|padar|confeit|doce|bolo|marmit|churras|cantina|sushi|japon|acai|sorvet|espet|comida|buffet|bar\b|pastel|salgad|massa|food|cozinha|gastro/, cor: '#a5391c', fundo: '#fbf6ef' },
  { id: 'lei', nome: 'Azul-marinho', r: /advoc|advog|juridic|contab|contador|cartorio|despach|consultor|segur(o|ad|anca)|financ|corretora|banco|auditor/, cor: '#1f3a5f', fundo: '#f5f6f8' },
  { id: 'casa', nome: 'Verde-petróleo', r: /imobil|imove|corretor|arquitet|interiores|decora|condomin|hotel|pousada|hosped/, cor: '#1d4740', fundo: '#f6f7f4' },
  { id: 'oficina', nome: 'Grafite', r: /oficina|mecanic|auto|carro|moto|pneu|funilar|lava.?jato|lavagem|constru|obra|pedreiro|eletricis|encanad|serralh|ferrag|vidrac|industr|usinag|transport|frete|mudanca|guincho|refriger|ar.?condicionado/, cor: '#2b3a48', fundo: '#f5f5f3' },
  { id: 'campo', nome: 'Verde-folha', r: /mercad|hortifrut|agro|fazenda|jardin|flor|planta|natural|organic|paisag|fruta|verdura|acougue|sitio/, cor: '#2b6b2f', fundo: '#f4f8f1' },
  { id: 'estudo', nome: 'Azul-escola', r: /escola|curso|aula|professor|faculd|ensino|educa|idioma|ingles|reforco|livrar|papelar|autoescola/, cor: '#2b4fa8', fundo: '#f3f6fd' },
  { id: 'movimento', nome: 'Laranja', r: /academia|personal|crossfit|pilates|yoga|danca|esport|luta|jiu|futebol|natac|suplement/, cor: '#a8420c', fundo: '#faf6f2' },
  { id: 'tec', nome: 'Índigo', r: /tecnolog|informat|celular|software|internet|computad|eletron|agencia|marketing|design|fotogra|video|grafica/, cor: '#3b43a6', fundo: '#f4f5fc' },
];
export const PADRAO_APP: TemaApp = { id: 'cvs', nome: 'Verde CVS', r: /$^/, cor: '#14653f', fundo: '#f5f6f8' };
export const temaDoRamo = (ramo: string): TemaApp => { const t = sem(ramo); return (t && TEMAS_APP.find((x) => x.r.test(t))) || PADRAO_APP; };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (v: number[]) => `#${v.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
const mistura = (a: string, b: string, p: number) => hex(rgb(a).map((v, i) => v * (1 - p) + rgb(b)[i] * p));
/** qualquer cor de logo vira um botão em que o texto branco dá para ler */
export const corSegura = (c: string): string => { let x = c; for (let i = 0; i < 24 && contraste(x, '#ffffff') < 5.6; i++) x = mistura(x, '#0b0d10', 0.08); return x; };
/** escolha: vazio = pelo ramo · 'logo' = pela logo · o id de um tema */
export function coresDoApp(ramo: string, escolha?: string, corLogo?: string): Record<string, string> {
  const t = escolha === 'logo' && /^#[0-9a-f]{6}$/i.test(corLogo ?? '') ? { cor: corSegura(corLogo!), fundo: mistura('#ffffff', corLogo!, 0.045) } : [...TEMAS_APP, PADRAO_APP].find((x) => x.id === escolha) ?? temaDoRamo(ramo);
  return { '--verde': t.cor, '--verde-base': mistura(t.cor, '#000000', 0.28), '--verde-claro': mistura('#ffffff', t.cor, 0.07), '--bg': t.fundo, '--surface-2': mistura(t.fundo, '#ffffff', 0.45), '--line': mistura(t.fundo, t.cor, 0.07), '--line-strong': mistura(t.fundo, t.cor, 0.15) };
}
