// Contas do áudio (puro, para testar): reduz para 16 kHz, corta em pedaços no silêncio e limpa a transcrição.
export const TAXA = 16000;

/** reduz a taxa tirando a média das amostras (evita chiado) */
export function reduzir(x: Float32Array, de: number): Float32Array {
  if (de === TAXA) return new Float32Array(x);
  const r = de / TAXA, n = Math.floor(x.length / r), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * r), b = Math.max(a + 1, Math.min(x.length, Math.floor((i + 1) * r)));
    let s = 0;
    for (let k = a; k < b; k++) s += x[k];
    out[i] = s / (b - a);
  }
  return out;
}
export const forca = (x: Float32Array): number => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / Math.max(1, x.length)); };

/** Junta o som que chega e entrega pedaços de 12 a 28 s, cortando numa pausa da fala. */
export class Cortador {
  private partes: Float32Array[] = [];
  private n = 0;
  /** segundos com voz de verdade (não silêncio) */
  voz = 0;
  private readonly aoCortar: (p: Float32Array) => void;
  constructor(aoCortar: (p: Float32Array) => void) { this.aoCortar = aoCortar; }
  receber(x: Float32Array) {
    this.partes.push(x); this.n += x.length;
    const f = forca(x);
    if (f > 0.012) this.voz += x.length / TAXA;
    if (this.n >= 28 * TAXA || (this.n >= 12 * TAXA && f < 0.006)) this.cortar();
  }
  cortar() {
    if (!this.n) return;
    const p = juntar(this.partes); this.partes = []; this.n = 0;
    if (p.length > TAXA * 0.4 && pico(p) > 0.008) this.aoCortar(nivelar(p));
  }
}
export function juntar(l: Float32Array[]): Float32Array {
  const out = new Float32Array(l.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of l) { out.set(x, o); o += x.length; }
  return out;
}
/** trecho de 0,1 s mais forte: diz se há fala no pedaço */
export function pico(x: Float32Array): number { let m = 0; for (let i = 0; i < x.length; i += 1600) m = Math.max(m, forca(x.subarray(i, i + 1600))); return m; }
/** fala baixa (celular longe) sobe para um volume bom de entender */
function nivelar(x: Float32Array): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m < 0.01 || m > 0.5) return x;
  const g = Math.min(12, 0.7 / m);
  return x.map((v) => v * g);
}

/** o motor às vezes "ouve" frases prontas no silêncio ou repete a mesma em laço */
export function limparFala(t: string): string {
  let x = t.replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(legendas?( pela| por)?.*|(muito )?obrigad[oa]( por assistir)?|e a[ií]|tchau|m[uú]sica|inscreva-se.*|\W*)[.!]*$/i.test(x)) return '';
  x = x.replace(/legendas? (pela|por)[^.]*(amara\.org)?\.?/gi, ' ');
  x = x.replace(/(\b.{3,60}?\b[,.!?]?)(?:\s+\1){2,}/gi, '$1');
  return x.replace(/\s+/g, ' ').trim();
}
export const palavras = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** Junta os resultados do ditado do navegador. No Android cada resultado pode repetir o anterior inteiro. */
export function juntarDitado(l: string[]): string {
  const out: string[] = [];
  for (const cru of l) {
    const x = cru.trim();
    if (!x) continue;
    const u = out.at(-1);
    if (u && x.toLowerCase().startsWith(u.toLowerCase())) out[out.length - 1] = x;
    else if (!u || !u.toLowerCase().endsWith(x.toLowerCase())) out.push(x);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** WAV 16 kHz mono, para mandar ao servidor */
export function paraWav(x: Float32Array): Uint8Array<ArrayBuffer> {
  const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b);
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, TAXA, true); v.setUint32(28, TAXA * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Uint8Array(b);
}
