// Nome que o dono deu para cada agente (ex.: o Joe pode se chamar "Ana"). Vale na tela e na conversa com os clientes.
// Puro: o app e o servidor usam o mesmo código. Os ids internos (joe, mac…) nunca mudam.
import { rx } from './rx.ts';
import { chave } from './espaco.ts';

export type Genero = 'o' | 'a';
export interface NomeAgente { nome: string; genero: Genero }
export type Nomes = Partial<Record<string, NomeAgente>>;

export const NOMES_PADRAO: Record<string, NomeAgente> = {
  hamilton: { nome: 'Hamilton', genero: 'o' }, joe: { nome: 'Joe', genero: 'o' }, mac: { nome: 'Jesse', genero: 'a' }, finn: { nome: 'Milton', genero: 'o' },
  op: { nome: 'Lex', genero: 'a' }, harvey: { nome: 'Harvey', genero: 'o' }, sherlock: { nome: 'Sherlock', genero: 'o' }, espiao: { nome: 'Espião', genero: 'o' },
};

/** "  ana  paula " → "Ana Paula" (só letras, espaço, ponto e hífen; até 24). Vazio se não servir. */
export function limparNome(v: unknown): string {
  const t = String(v ?? '').replace(/[^\p{L}\p{M}\d .'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24).trim();
  return /\p{L}/u.test(t) ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export function nomeDe(nomes: Nomes | undefined, id: string): NomeAgente {
  const x = nomes?.[id], nome = limparNome(x?.nome);
  return nome ? { nome, genero: x!.genero === 'a' ? 'a' : 'o' } : NOMES_PADRAO[id];
}

const PARA_A: Record<string, string> = { o: 'a', do: 'da', no: 'na', ao: 'à', pelo: 'pela', pro: 'pra', um: 'uma', seu: 'sua', ele: 'ela' };
const PARA_O: Record<string, string> = Object.fromEntries(Object.entries(PARA_A).map(([a, b]) => [b, a]));

/** Troca os nomes padrão de um texto pelos escolhidos, acertando o artigo: "Teste o Joe" → "Teste a Ana". */
export function trocarNomes(texto: string, nomes: Nomes | undefined): string {
  if (!nomes || !texto) return texto;
  // tudo numa passada: se o Joe virar "Lex" e a Lex virar "Bia", uma troca não atropela a outra
  const mudou = Object.keys(NOMES_PADRAO).filter((id) => { const n = nomeDe(nomes, id); return n.nome !== NOMES_PADRAO[id].nome || n.genero !== NOMES_PADRAO[id].genero; });
  if (!mudou.length) return texto;
  const re = rx(`(?:(?<![\\p{L}\\d])(o|a|do|da|no|na|ao|à|pelo|pela|pro|pra|um|uma|seu|sua) )?(?<![\\p{L}\\d@/])(${mudou.map((id) => NOMES_PADRAO[id].nome).join('|')})(?![\\p{L}\\d])`, 'giu');
  return texto.replace(re, (tudo, art: string | undefined, nome: string) => {
    const id = mudou.find((k) => NOMES_PADRAO[k].nome === nome);
    if (!id) return tudo; // "joe" minúsculo é endereço ou id, não é o nome
    const n = nomeDe(nomes, id);
    if (!art) return n.nome;
    const mapa = n.genero === NOMES_PADRAO[id].genero ? null : n.genero === 'a' ? PARA_A : PARA_O;
    const b = art.toLowerCase(), novo = mapa?.[b] ?? b;
    return `${art[0] !== b[0] ? novo.charAt(0).toUpperCase() + novo.slice(1) : novo} ${n.nome}`;
  });
}

// ---- neste aparelho: lido na abertura (antes das telas) e atualizado quando muda ----
const K = chave('cvs-nomes');
let atuais: Nomes = (() => { try { return JSON.parse(localStorage.getItem(K) || '{}') as Nomes; } catch { return {}; } })();
export const nomesAtuais = () => atuais;
export function guardarNomes(n: Nomes) {
  atuais = n;
  try { localStorage.setItem(K, JSON.stringify(n)); } catch { /* sem espaço */ }
}
/** texto de tela com os nomes escolhidos */
export const n = (t: string) => trocarNomes(t, atuais);

/** concordância com o nome escolhido: gen('joe', 'pronto', 'pronta') */
export const gen = (id: string, masc: string, fem: string) => (nomeDe(nomesAtuais(), id).genero === 'a' ? fem : masc);
/** o dono trocou o gênero do agente: o rosto e a voz originais já não combinam */
export const trocouGenero = (id: string) => nomeDe(nomesAtuais(), id).genero !== NOMES_PADRAO[id].genero;
