// Laboratório vocal: guarda o que foi medido e a nota de quem ouviu, e só recomenda depois de haver o que comparar.
import type { DB } from '../db.ts';
import { HttpError } from '../http.ts';
import type { Fornecedor, IdFornecedor } from './fornecedores.ts';

export const NOTAS = ['naturalidade', 'pronuncia', 'expressividade', 'qualidade'] as const;
const PESO = { naturalidade: 0.35, pronuncia: 0.2, expressividade: 0.2, qualidade: 0.1 }; // os 0,15 que faltam são da espera
export const MINIMO = 3; // falas com nota, por fornecedor, antes de recomendar

interface Teste { id: string; em: number; quem: string; frase: string; fornecedor: IdFornecedor; voz: string; voz_nome: string; modelo: string; letras: number; servidor_ms: number | null; ouvido_ms: number | null; total_ms: number | null; audio_ms: number | null; notas: string }
export interface Resumo { fornecedor: IdFornecedor; testes: number; comNota: number; notas: Record<string, number | null>; ouvidoMs: number | null; servidorMs: number | null; vezesTempoReal: number | null; custoMinuto: number | null; pontos: number | null }

const mediana = (l: number[]) => { if (!l.length) return null; const o = [...l].sort((a, b) => a - b), m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
const media = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);

/** Quem ouve decide: 85% é nota humana, 15% é espera. Empate técnico (menos de 0,15 em 5) fica com o mais barato. */
export function recomendar(resumos: Resumo[]): { fornecedor: IdFornecedor | null; porque: string } {
  const prontos = resumos.filter((r) => r.pontos !== null && r.comNota >= MINIMO).sort((a, b) => b.pontos! - a.pontos!);
  if (prontos.length < 2) return { fornecedor: null, porque: `Ainda não dá para recomendar: preciso de pelo menos ${MINIMO} falas com nota em cada fornecedor.` };
  const [melhor, ...outros] = prontos, rival = outros.find((o) => melhor.pontos! - o.pontos! < 0.15 && o.custoMinuto !== null && melhor.custoMinuto !== null && o.custoMinuto < melhor.custoMinuto * 0.95);
  if (rival) return { fornecedor: rival.fornecedor, porque: 'Quem ouviu achou os dois praticamente iguais, e este custa menos por minuto.' };
  return { fornecedor: melhor.fornecedor, porque: `Teve a melhor nota de quem ouviu (${melhor.pontos!.toFixed(1).replace('.', ',')} de 5, já contando a espera).` };
}

export function laboratorio(db: DB, fs: Record<IdFornecedor, Fornecedor>) {
  db.exec(`CREATE TABLE IF NOT EXISTS voz_testes (id TEXT PRIMARY KEY, em INTEGER NOT NULL, quem TEXT NOT NULL, frase TEXT NOT NULL, fornecedor TEXT NOT NULL, voz TEXT NOT NULL, voz_nome TEXT NOT NULL DEFAULT '', modelo TEXT NOT NULL, letras INTEGER NOT NULL,
      servidor_ms INTEGER, ouvido_ms INTEGER, total_ms INTEGER, audio_ms INTEGER, notas TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS voz_precos (fornecedor TEXT PRIMARY KEY, por_mil REAL NOT NULL)`);
  const preco = (f: IdFornecedor) => (db.prepare('SELECT por_mil FROM voz_precos WHERE fornecedor = ?').get(f) as { por_mil: number } | undefined)?.por_mil ?? fs[f].preco;
  const todos = () => db.prepare('SELECT * FROM voz_testes ORDER BY em DESC LIMIT 200').all() as unknown as Teste[];

  function resumo(f: IdFornecedor, lista: Teste[]): Resumo {
    const t = lista.filter((x) => x.fornecedor === f && x.audio_ms), dadas = t.map((x) => JSON.parse(x.notas) as Record<string, number>).filter((n) => NOTAS.every((k) => n[k]));
    const notas = Object.fromEntries(NOTAS.map((k) => [k, media(dadas.map((n) => n[k]))]));
    const ouvidoMs = mediana(t.flatMap((x) => x.ouvido_ms ?? [])), audio = t.reduce((s, x) => s + x.audio_ms!, 0), letras = t.reduce((s, x) => s + x.letras, 0);
    const espera = ouvidoMs === null ? null : Math.min(5, Math.max(1, 5 - (ouvidoMs - 300) / 300)); // 300 ms vale 5; 1,5 s vale 1
    return {
      fornecedor: f, testes: t.length, comNota: dadas.length, notas, ouvidoMs, servidorMs: mediana(t.flatMap((x) => x.servidor_ms ?? [])), vezesTempoReal: mediana(t.flatMap((x) => (x.total_ms ? x.audio_ms! / x.total_ms : []))),
      custoMinuto: audio ? (letras / 1000) * preco(f) / (audio / 60_000) : null, pontos: dadas.length && espera !== null ? NOTAS.reduce((s, k) => s + PESO[k] * notas[k]!, 0) + 0.15 * espera : null,
    };
  }

  return {
    preco,
    mudarPreco(f: IdFornecedor, v: unknown) {
      const n = Number(v);
      if (!(n > 0 && n < 10)) throw new HttpError(400, 'O preço é em dólares por mil letras, por exemplo 0.04.');
      db.prepare('INSERT INTO voz_precos (fornecedor, por_mil) VALUES (?, ?) ON CONFLICT(fornecedor) DO UPDATE SET por_mil = excluded.por_mil').run(f, n);
    },
    comecar(t: Pick<Teste, 'id' | 'quem' | 'frase' | 'fornecedor' | 'voz' | 'voz_nome' | 'modelo' | 'letras'>) {
      db.prepare('INSERT INTO voz_testes (id, em, quem, frase, fornecedor, voz, voz_nome, modelo, letras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(t.id, Date.now(), t.quem, t.frase, t.fornecedor, t.voz, t.voz_nome, t.modelo, t.letras);
    },
    medir(id: string, m: { servidor: number; total: number; audio: number }) { db.prepare('UPDATE voz_testes SET servidor_ms = ?, total_ms = ?, audio_ms = ? WHERE id = ?').run(Math.round(m.servidor), Math.round(m.total), Math.round(m.audio), id); },
    descartar(id: string) { db.prepare('DELETE FROM voz_testes WHERE id = ?').run(id); },
    anotar(id: string, d: Record<string, unknown>) {
      const t = db.prepare('SELECT * FROM voz_testes WHERE id = ?').get(id) as unknown as Teste | undefined;
      if (!t) throw new HttpError(404, 'Teste não encontrado.');
      const notas = JSON.parse(t.notas) as Record<string, number>, dadas = (d.notas ?? {}) as Record<string, unknown>;
      for (const k of NOTAS) if (k in dadas) { const n = Number(dadas[k]); if (!Number.isInteger(n) || n < 1 || n > 5) throw new HttpError(400, 'As notas vão de 1 a 5.'); notas[k] = n; }
      const ouvido = Number(d.ouvidoMs), vale = d.ouvidoMs !== undefined && ouvido > 0 && ouvido < 60_000;
      db.prepare('UPDATE voz_testes SET notas = ?, ouvido_ms = ? WHERE id = ?').run(JSON.stringify(notas), vale ? Math.round(ouvido) : t.ouvido_ms, id);
    },
    apagar() { db.exec('DELETE FROM voz_testes'); },
    ver() {
      const lista = todos(), resumos = (Object.keys(fs) as IdFornecedor[]).map((f) => resumo(f, lista));
      return {
        resumos, recomendado: recomendar(resumos), testes: lista.slice(0, 40).map((t) => ({
          id: t.id, em: t.em, quem: t.quem, frase: t.frase, fornecedor: t.fornecedor, voz: t.voz_nome || t.voz, modelo: t.modelo, servidorMs: t.servidor_ms, ouvidoMs: t.ouvido_ms, totalMs: t.total_ms, audioMs: t.audio_ms, notas: JSON.parse(t.notas),
          custo: (t.letras / 1000) * preco(t.fornecedor),
        })),
      };
    },
  };
}
