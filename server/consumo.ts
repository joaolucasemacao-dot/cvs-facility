// Consumo de IA no servidor (Joe no WhatsApp e pedidos do app pela ponte /api/ai): tokens por dia, para o dono controlar o custo.
import type { DB } from './db.ts';
import { send, type Router } from './http.ts';

export interface Uso { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** mês corrente (AAAA-MM) no mesmo fuso em que o consumo é gravado: em UTC, a última noite do mês já contaria como o mês seguinte */
export const mesAtual = () => hoje().slice(0, 7);

export function prepararConsumo(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS consumo (
    dia TEXT NOT NULL, origem TEXT NOT NULL, modelo TEXT NOT NULL,
    entrada INTEGER NOT NULL DEFAULT 0, saida INTEGER NOT NULL DEFAULT 0, cache_lido INTEGER NOT NULL DEFAULT 0, cache_criado INTEGER NOT NULL DEFAULT 0,
    chamadas INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, origem, modelo))`);
}

export function registrarConsumo(db: DB, origem: string, modelo: string, u: Uso | null | undefined) {
  if (!u) return;
  db.prepare(`INSERT INTO consumo (dia, origem, modelo, entrada, saida, cache_lido, cache_criado, chamadas) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(dia, origem, modelo) DO UPDATE SET entrada = entrada + excluded.entrada, saida = saida + excluded.saida,
    cache_lido = cache_lido + excluded.cache_lido, cache_criado = cache_criado + excluded.cache_criado, chamadas = chamadas + 1`)
    .run(hoje(), origem.slice(0, 40), (modelo || '?').slice(0, 60), u.input_tokens ?? 0, u.output_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0);
}

export function registerConsumo(router: Router, db: DB) {
  router.add('GET', '/api/consumo', ({ res, url }) => {
    const dias = Math.min(400, Math.max(1, Number(url.searchParams.get('dias') ?? '62') || 62));
    const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
    send(res, 200, { linhas: db.prepare('SELECT * FROM consumo WHERE dia >= ? ORDER BY dia DESC').all(desde) });
  });
}
