// Créditos do mês de cada cliente da revenda: quanto tem, quanto gastou, e o pedido de mais.
import { CREDITO_US, type Saldo } from '../src/lib/creditos.ts';
import { custoUS } from '../src/lib/precos.ts';
import type { Deps } from './app.ts';
import type { Config } from './config.ts';
import type { DB } from './db.ts';
import { HttpError, readJson, send, type Router } from './http.ts';

export const mesAtual = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
interface L { origem: string; modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number; chamadas: number }
const linhasDoMes = (db: DB): L[] => { try { return db.prepare('SELECT origem, modelo, entrada, saida, cache_lido, cache_criado, chamadas FROM consumo WHERE dia LIKE ?').all(`${mesAtual()}%`) as unknown as L[]; } catch { return []; } };
export const gastoDoMesUS = (db: DB) => linhasDoMes(db).reduce((a, r) => a + custoUS(r), 0);

/** null = a revenda não definiu créditos (sem limite) */
export function saldo(config: Config, db: DB): Saldo | null {
  const c = config.cliente?.creditos?.();
  if (!c) return null;
  const usados = Math.min(c.total, Math.round(gastoDoMesUS(db) / CREDITO_US)), d = new Date();
  const prox = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return { total: c.total, usados, restam: Math.max(0, c.total - usados), renova: `${mesAtual(prox)}-01`, pedido: c.pedido, extra: c.extra };
}
export const semCreditos = (config: Config, db: DB) => { const s = saldo(config, db); return !!s && s.restam <= 0; };
export const ACABOU = 'Os seus créditos deste mês acabaram. Peça mais na tela Créditos.';

/** em que o cliente gastou, com nome que ele entende */
const grupo = (o: string) => (/^joe/.test(o) ? 'Atendimento' : /prospec/.test(o) ? 'Prospecção' : /imagem|muse|^app:mac/.test(o) ? 'Artes e posts' : 'Conversas no app');

export function registerCreditos(router: Router, { config, db }: Deps) {
  router.add('GET', '/api/creditos', ({ res }) => {
    const por = new Map<string, number>();
    for (const l of linhasDoMes(db)) por.set(grupo(l.origem), (por.get(grupo(l.origem)) ?? 0) + custoUS(l) / CREDITO_US);
    send(res, 200, { saldo: saldo(config, db), gastos: [...por].map(([nome, v]) => ({ nome, creditos: Math.round(v) })).filter((x) => x.creditos > 0).sort((a, b) => b.creditos - a.creditos) });
  });
  router.add('POST', '/api/creditos/pedir', async ({ req, res }) => {
    if (!config.cliente?.pedirCreditos) throw new HttpError(404, 'Só o app do cliente pede créditos.');
    const b = await readJson<{ recado?: string }>(req);
    config.cliente.pedirCreditos(String(b.recado ?? '').replace(/\s+/g, ' ').trim().slice(0, 200));
    send(res, 200, { ok: true, saldo: saldo(config, db) });
  });
}
