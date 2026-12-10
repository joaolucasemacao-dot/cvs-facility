// Português do Brasil → fonemas (IPA no estilo que o Kokoro aprendeu).
// 1) dicionário das palavras mais usadas (gerado uma vez, fica junto das vozes); 2) regras para o resto.
// Módulo puro: roda no navegador (dentro de um worker) e no Node (testes).

const VOG = 'aeiouáéíóúâêôãõàü';
const ehVog = (c: string | undefined) => !!c && VOG.includes(c);
const ACENTO_AGUDO_CIRC = 'áéíóúâêô';

/** Núcleos vocálicos (índices das letras que são vogais de sílaba). Ditongos decrescentes contam como um só. */
function nucleos(w: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    if (!ehVog(c)) continue;
    // "qu"/"gu" + e/i: o u não é vogal
    if (c === 'u' && (w[i - 1] === 'q' || w[i - 1] === 'g') && 'eiéíêü'.includes(w[i + 1] ?? '')) continue;
    if (c === 'ü') continue;
    const prev = w[i - 1];
    // semivogal de ditongo decrescente: i/u depois de vogal (ai, ei, oi, ui, au, eu, ou, iu) — mas não "ui" em fim acentuado
    if ((c === 'i' || c === 'u') && ehVog(prev) && out.length && out[out.length - 1] === i - 1) {
      const p = prev;
      // hiato quando a vogal i/u é seguida de nh, ou de consoante + fim (ra-iz, ju-iz, pa-ul), ou m/n + consoante (a-in-da)
      const nx = w[i + 1];
      const hiato = (nx === 'n' && w[i + 2] === 'h') || ((nx === 'z' || nx === 'r' || nx === 'l') && i + 2 === w.length) || ((nx === 'm' || nx === 'n') && !ehVog(w[i + 2]));
      if (!hiato && 'aeoéóâêôãõu'.includes(p) && !(p === 'u' && c === 'u')) continue;
    }
    // "ão", "ãe", "õe": a segunda vogal é semivogal
    if ((c === 'o' || c === 'e') && (prev === 'ã' || prev === 'õ')) continue;
    out.push(i);
  }
  return out;
}

/** Índice (na palavra) da vogal tônica. */
function tonica(w: string, nuc: number[]): number {
  if (!nuc.length) return -1;
  for (const i of nuc) if (ACENTO_AGUDO_CIRC.includes(w[i])) return i;
  for (const i of nuc) if (w[i] === 'ã' || w[i] === 'õ') return i;
  if (nuc.length === 1) return nuc[0];
  // oxítonas: terminam em r, l, z, x, i(s), u(s), im, um, om, n, ps
  if (/(r|l|z|x|is?|us?|ns?|im|um|om|ps)$/.test(w) && !/(ens|em)$/.test(w)) {
    // "ui", "ai" no fim já estão no último núcleo
    return nuc[nuc.length - 1];
  }
  return nuc[nuc.length - 2];
}

const NASAL_ALVO: Record<string, string> = { a: 'ɐ̃', â: 'ɐ̃', e: 'eɪ', ê: 'eɪ', é: 'eɪ', i: 'i', í: 'i', o: 'o', ô: 'o', ó: 'o', u: 'ũ', ú: 'ũ' };

/** Regras para uma palavra (minúscula, sem pontuação). */
export function regras(palavra: string): string {
  // consoantes dobradas de nomes estrangeiros (exceto rr/ss, que têm som próprio) e "sh"
  const w = palavra.replace(/([bcdfgklmnptvz])\1/g, '$1').replace(/sh/g, 'x');
  const nuc = nucleos(w);
  const t = tonica(w, nuc);
  const tPos = nuc.indexOf(t);
  let out = '';
  let i = 0;
  const n = w.length;
  const fimDaPalavra = (k: number) => k >= n;
  // a sílaba depois da tônica?
  const posTonica = (k: number) => t >= 0 && k > t;
  const ultimoNucleo = nuc[nuc.length - 1];
  // vogal final átona: "e"/"es" → y, "o"/"os" → ʊ, "a"/"as" → æ
  const finalAtona = (k: number) => k === ultimoNucleo && k !== t && /^[eoa]s?$/.test(w.slice(k));
  const secundaria = tPos >= 2 ? nuc[0] : -1;

  while (i < n) {
    const c = w[i];
    const nx = w[i + 1];
    const nx2 = w[i + 2];
    // ---------------- vogais ----------------
    if (ehVog(c) || c === 'ü') {
      if (c === 'ü') { out += 'w'; i++; continue; }
      // u mudo de "qu"/"gu" + e/i
      if (c === 'u' && (w[i - 1] === 'q' || w[i - 1] === 'g') && 'eiéíê'.includes(nx ?? '')) { i++; continue; }
      const marca = i === t ? 'ˈ' : i === secundaria ? 'ˌ' : '';
      // ão / ãe / õe / õ / ã
      if (c === 'ã') {
        if (nx === 'o') { out += marca + 'ɐ̃ʊ̃'; i += 2; continue; }
        if (nx === 'e') { out += marca + 'ɐ̃y'; i += 2; continue; }
        out += marca + 'ɐ̃'; i++; continue;
      }
      if (c === 'õ') {
        if (nx === 'e') { out += marca + 'õj'; i += 2; continue; }
        out += marca + 'õ'; i++; continue;
      }
      // final -am → ɐ̃ʊ̃ (falam), -em/-ens → eɪŋ
      if (c === 'a' && nx === 'm' && fimDaPalavra(i + 2)) { out += marca + 'ɐ̃ʊ̃'; i += 2; continue; }
      if ((c === 'e' || c === 'é' || c === 'ê') && nx === 'm' && fimDaPalavra(i + 2)) { out += marca + 'eɪŋ'; i += 2; continue; }
      if ((c === 'e' || c === 'é' || c === 'ê') && nx === 'n' && nx2 === 's' && fimDaPalavra(i + 3)) { out += marca + 'eɪŋs'; i += 3; continue; }
      // nasal em coda: V + m/n + consoante (ou fim)
      if ((nx === 'm' || nx === 'n') && nx2 !== 'h' && !ehVog(nx2) && NASAL_ALVO[c] !== undefined) {
        const alvo = NASAL_ALVO[c];
        const coda = (nx2 === 'p' || nx2 === 'b') ? 'm' : 'ŋ';
        out += marca + alvo + coda;
        i += 2;
        continue;
      }
      // a tônica antes de m/n + vogal ou nh → ɐ̃ (cama, banho)
      if ((c === 'a' || c === 'â') && i === t && (nx === 'm' || (nx === 'n' && (ehVog(nx2) || nx2 === 'h')))) { out += marca + 'ɐ̃'; i++; continue; }
      // ditongos
      const seg = w.slice(i, i + 2);
      const dit: Record<string, string> = { ai: 'aɪ', ei: 'eɪ', éi: 'ɛɪ', oi: 'oɪ', ói: 'ɔɪ', ui: 'uɪ', au: 'aʊ', eu: 'eʊ', éu: 'ɛʊ', ou: fimDaPalavra(i + 2) ? 'oʊ' : 'ow', iu: 'iw', ãi: 'ɐ̃ɪ' };
      if (dit[seg] && nuc.includes(i) && !nuc.includes(i + 1)) {
        out += marca + dit[seg];
        i += 2;
        continue;
      }
      // vogal + l em coda → ʊ
      const coda_l = nx === 'l' && (fimDaPalavra(i + 2) || (!ehVog(nx2) && nx2 !== 'h'));
      let v: string;
      if (finalAtona(i)) v = c === 'e' ? 'y' : c === 'o' ? 'ʊ' : 'æ';
      else if (c === 'á' || c === 'à') v = 'a';
      else if (c === 'â') v = 'ɐ';
      else if (c === 'é') v = 'ɛ';
      else if (c === 'ê') v = 'e';
      else if (c === 'í') v = 'i';
      else if (c === 'ó') v = 'ɔ';
      else if (c === 'ô') v = 'o';
      else if (c === 'ú') v = 'u';
      else if (c === 'a') v = posTonica(i) || ((nx === 'm' || nx === 'n') && ehVog(nx2) && i !== t) ? 'æ' : 'a';
      else if (c === 'i' && i !== t && posTonica(i) && ehVog(nx) && finalAtona(i + 1)) v = 'j';
      else if (c === 'e') v = i === t && coda_l ? 'ɛ' : 'e';
      else if (c === 'o') v = i === t && coda_l ? 'ɔ' : 'o';
      else v = c; // i, u
      if (coda_l) { out += marca + v + (v === 'u' ? 'w' : 'ʊ'); i += 2; continue; }
      out += marca + v;
      i++;
      continue;
    }
    // ---------------- consoantes ----------------
    const prevOut = out;
    switch (c) {
      case 'h': i++; continue;
      case 'c':
        if (nx === 'h') { out += 'ʃ'; i += 2; continue; }
        out += 'eéêiíy'.includes(nx ?? '') ? 's' : 'k'; i++; continue;
      case 'ç': out += 's'; i++; continue;
      case 'g':
        if (nx === 'u' && 'eiéíê'.includes(nx2 ?? '')) { out += 'ɡ'; i += 2; continue; }
        out += 'eéêiíy'.includes(nx ?? '') ? 'ʒ' : 'ɡ'; i++; continue;
      case 'q':
        if (nx === 'u') { out += 'eiéíê'.includes(nx2 ?? '') ? 'k' : 'kw'; i += 2; continue; }
        out += 'k'; i++; continue;
      case 'j': out += 'ʒ'; i++; continue;
      case 'l':
        if (nx === 'h') { out += 'lj'; i += 2; continue; }
        out += 'l'; i++; continue;
      case 'n':
        if (nx === 'h') { out += 'ɲ'; i += 2; continue; }
        out += 'n'; i++; continue;
      case 'r': {
        if (nx === 'r') { out += 'x'; i += 2; continue; }
        const ant = w[i - 1];
        if (i === 0 || ant === 'n' || ant === 'l' || ant === 's') { out += 'x'; i++; continue; }
        if (!ehVog(ant)) { out += 'r'; i++; continue; } // pr, tr, br...
        if (fimDaPalavra(i + 1)) { out += 'r'; i++; continue; }
        if (!ehVog(nx)) { out += 'ɾə'; i++; continue; } // porta → pɔɾətæ
        out += 'ɾ'; i++; continue;
      }
      case 's': {
        if (nx === 's') { out += 's'; i += 2; continue; }
        if (nx === 'c' && 'eéêií'.includes(nx2 ?? '')) { out += 's'; i += 2; continue; }
        const ant = w[i - 1];
        if (ehVog(ant) && ehVog(nx)) { out += 'z'; i++; continue; }
        if (ehVog(ant) && nx && 'bdgvzmnlrj'.includes(nx)) { out += 'z'; i++; continue; }
        out += 's'; i++; continue;
      }
      case 'x': {
        const ant = w[i - 1];
        if (nx === 'c' && 'eéêií'.includes(nx2 ?? '')) { out += 's'; i += 2; continue; }
        if (i === 0) { out += 'ʃ'; i++; continue; }
        if (i === 1 && w[0] === 'e' && ehVog(nx)) { out += 'z'; i++; continue; } // exame, exemplo
        if (i === 1 && w[0] === 'e') { out += 's'; i++; continue; } // explicar, extra
        if (ant === 'i' || ant === 'u' || ant === 'n') { out += 'ʃ'; i++; continue; } // caixa, deixa, enxada
        if (fimDaPalavra(i + 1)) { out += 'ks'; i++; continue; } // tórax, xerox
        out += 'ʃ'; i++; continue;
      }
      case 'z':
        out += fimDaPalavra(i + 1) ? 's' : 'z'; i++; continue;
      case 't': case 'd': {
        // t/d + i (ou e final átono, que vira y) → tʃ/dʒ
        const vira = nx === 'i' || nx === 'í' || (nx === 'e' && finalAtona(i + 1)) || (nx === 'e' && nx2 === 's' && finalAtona(i + 1));
        out += vira ? (c === 't' ? 'tʃ' : 'dʒ') : c; i++; continue;
      }
      case 'w': out += 'w'; i++; continue;
      case 'y': out += 'i'; i++; continue;
      case 'k': out += 'k'; i++; continue;
      case 'g' as string: break;
      default:
        if (/[bfmpv]/.test(c)) { out += c; i++; continue; }
        i++; // letra desconhecida
        continue;
    }
    if (out === prevOut) i++;
  }
  return out;
}

/** Ajustes entre palavras (como o espeak faz na frase): s final → z antes de vogal/sonora; y/ʊ final → j/w antes de vogal. */
function juntar(palavras: string[]): string[] {
  const out = [...palavras];
  for (let k = 0; k < out.length - 1; k++) {
    const a = out[k], b = out[k + 1].replace(/^[ˈˌ]/, '');
    if (!a || !b || /[.,!?;:]$/.test(a)) continue;
    const comecaVogal = /^[aeiouɐɛɔæyʊõũ]/.test(b);
    const comecaSonora = /^[bdɡvzʒmnlɾrjw]/.test(b);
    if (/s$/.test(a) && (comecaVogal || comecaSonora)) out[k] = a.slice(0, -1) + 'z';
    if (/[yʊ]$/.test(a) && comecaVogal && !/[ˈˌ]$/.test(a.slice(0, -1))) out[k] = a.slice(0, -1) + (a.endsWith('y') ? 'j' : 'w');
  }
  return out;
}

export type Dicionario = Record<string, string>;

/** Frase → fonemas. O dicionário tem prioridade; o resto vai pelas regras. */
export function fonemizar(texto: string, dic: Dicionario = {}): string {
  const partes = texto.toLowerCase().match(/[a-zà-öø-ÿç]+(?:-[a-zà-öø-ÿç]+)*|[.,!?;:—…]+/g) ?? [];
  const palavras: string[] = [];
  for (const p of partes) {
    if (/^[.,!?;:—…]+$/.test(p)) {
      const sinal = p === '…' ? '.' : p === '—' ? ',' : p.slice(0, 1);
      if (palavras.length) palavras[palavras.length - 1] += sinal;
      continue;
    }
    // palavras com hífen: cada pedaço (ex.: "fale-me")
    const pedacos = p.split('-').map((x) => dic[x] ?? regras(x)).filter(Boolean);
    palavras.push(pedacos.join(' '));
  }
  return juntar(palavras).join(' ').replace(/\s+/g, ' ').trim();
}
