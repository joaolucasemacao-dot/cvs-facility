import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync } from 'vite';
import { demoExtract } from '../src/lib/extract.ts';

type Cria = (s: string, f?: string) => RegExp;
const G = globalThis as unknown as { __rx?: Cria; __rxForcar?: boolean };
const ligar = () => { G.__rxForcar = true; (0, eval)(readFileSync('public/antigo.js', 'utf8')); const t = G.__rx!; G.__rx = undefined; return t; };

/** todos os padrões do app que olham para trás */
function padroes(): [string, string][] {
  const out: [string, string][] = [];
  const pasta = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? pasta(join(d, x.name)) : /\.tsx?$/.test(x.name) ? [join(d, x.name)] : []));
  for (const f of pasta('src')) {
    const t = readFileSync(f, 'utf8'); if (!/\(\?<[=!]/.test(t)) continue;
    (function anda(x: unknown): void { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(anda); const n = x as { type?: string; regex?: { pattern: string; flags: string } }; if (n.type === 'Literal' && n.regex) { if (/\(\?<[=!]/.test(n.regex.pattern)) out.push([n.regex.pattern, n.regex.flags]); return; } Object.values(x).forEach(anda); })(parseSync(f, t).program);
  }
  // os montados na hora
  out.push(['(?<![\\p{L}\\d])(?:dois|tres|mil|\\d+)(?:(?:\\s+e)?\\s+(?:dois|tres|mil|\\d+))*(?![\\p{L}])', 'giu'], ['(?:(?<!\\p{L})(custa|paguei)\\s+)?(?:(a partir de|de)\\s+)?(r\\$\\s*)?(?<![\\d:])\\b(\\d{1,3}(?:\\.\\d{3})+|\\d+)', 'giu'],
    ['(?:(?<![\\p{L}\\d])(o|a|no|na|pro) )?(?<![\\p{L}\\d@/])(Joe|Jesse|Hamilton)(?![\\p{L}\\d])', 'gu'], ['(?<!\\d)[.;\\n]|[.;\\n](?!\\d)|,(?!\\d)|\\btambem\\b|(?<!\\bmil)\\s+e\\s+(?=(?:r\\$\\s*)?\\d|paguei)', 'i'], ['(?<=(?:^|\\n))linha (?<n>\\d)', 'g']);
  return out;
}
const TEXTOS = ['', 'a', 'Oi! Tudo bem? Quero 2 pizzas. Custa R$ 1.500,00? Sim... Não! É isso.', 'paguei internet 99,90 e luz 210 e 2 mil e 500 de aluguel', 'contato: ana@x.com.br, bia@y.com e mais@z.co', 'não pode dizer o preço, pode passar a base de preço', 'O que o dono explicou: Atendo seg a sex. Não faço fiado!\nAceito Pix. “Ok” Sim.', 'a partir de 50 reais até R$ 80; 3 e meia', 'é, e a Ana? às 15h. Dr. João (ok!) foi. Fim', '😀 oi! 😀 tchau. ção não', 'linha 1\nlinha 2.\n\nlinha 3! x', 'eu também quero; além disso no WhatsApp e outra coisa', 'paguei R$ 30 no Joe e na Jesse, pro Hamilton', `${'palavra '.repeat(60)}. Fim? ${'x'.repeat(300)}! ok`];

test('iPhone antigo: o tradutor das buscas dá o mesmo resultado que o navegador novo, em todos os padrões do app', () => {
  const t = ligar(), l = padroes(); assert.ok(l.length >= 18, `achei ${l.length}`);
  const ver = (r: RegExpExecArray | RegExpMatchArray | null) => (r ? { i: r.index, v: [...r] } : null);
  for (const [s, f] of l) for (const x of TEXTOS) {
    const g = f.includes('g') ? f : `${f}g`, onde = `/${s}/${f} em ${x.slice(0, 50)}`;
    assert.deepEqual(x.split(t(s, f)), x.split(new RegExp(s, f)), `split ${onde}`);
    assert.deepEqual([...x.matchAll(t(s, g))].map(ver), [...x.matchAll(new RegExp(s, g))].map(ver), `matchAll ${onde}`);
    assert.equal(x.replace(t(s, f), '[$&|$1]'), x.replace(new RegExp(s, f), '[$&|$1]'), `replace ${onde}`);
    assert.deepEqual(ver(x.match(t(s, f.replace('g', '')))), ver(x.match(new RegExp(s, f.replace('g', '')))), `match ${onde}`);
    assert.equal(t(s, f).test(x), new RegExp(s, f).test(x), `test ${onde}`);
  }
});
test('iPhone antigo: o resto do app não percebe a diferença', () => {
  const frase = 'Pago 3.500 de aluguel todo mês dia 5, 900 de luz, comprei 12 cadeiras por 300 reais e vendi 800 reais de produto hoje', certo = JSON.stringify(demoExtract(frase));
  G.__rx = ligar(); try { assert.equal(JSON.stringify(demoExtract(frase)), certo); } finally { G.__rx = undefined; }
});
