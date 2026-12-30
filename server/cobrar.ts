// Cobrança com o Mercado Pago do próprio cliente: cria o link (Pix ou cartão) e confere sozinho quem pagou.
import type { Deps } from './app.ts';
import type { Charge } from '../src/store/types';
import { cofreDe } from './cofre.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { notificar } from './push.ts';
import { mutateState } from './state.ts';

const MP = 'https://api.mercadopago.com';
const TRINTA_DIAS = 30 * 864e5;
interface Linha { id: string; ref: string; valor: number; nome: string; link: string; estado: string; criado: number; visto: number }

export function registerCobrar(router: Router, deps: Deps) {
  const { db, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS cobrar_links (id TEXT PRIMARY KEY, ref TEXT NOT NULL, valor REAL NOT NULL, nome TEXT NOT NULL, link TEXT NOT NULL, estado TEXT NOT NULL, criado INTEGER NOT NULL, visto INTEGER NOT NULL)');
  const cofre = cofreDe<{ token: string }>(deps, 'mercadopago');

  async function mp(caminho: string, token: string, corpo?: unknown): Promise<Record<string, unknown>> {
    let r: Response;
    try { r = await fetch(MP + caminho, { method: corpo ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}), signal: AbortSignal.timeout(20_000) }); }
    catch { throw new HttpError(502, 'O Mercado Pago não respondeu agora. Tente de novo em instantes.'); }
    if (r.status === 401 || r.status === 403) throw new HttpError(400, 'O Mercado Pago não aceitou a chave. Copie de novo o Access Token de produção.');
    if (!r.ok) { log('cobrar', `Mercado Pago respondeu ${r.status} em ${caminho.split('?')[0]}.`); throw new HttpError(502, 'O Mercado Pago recusou o pedido.'); }
    return await r.json() as Record<string, unknown>;
  }

  router.add('GET', '/api/cobrar', ({ res }) => send(res, 200, { ligado: !!cofre.ler(), pagas: (db.prepare("SELECT id FROM cobrar_links WHERE estado = 'pago'").all() as { id: string }[]).map((x) => x.id) }));

  router.add('POST', '/api/cobrar/ligar', async ({ req, res }) => {
    const token = String((await readJson<{ token?: string }>(req)).token ?? '').trim();
    if (!token) { cofre.guardar(null); return send(res, 200, { ligado: false }); }
    if (!/^[\w-]{20,300}$/.test(token)) throw new HttpError(400, 'Copie de novo: o Access Token começa com APP_USR- e não tem espaços.');
    if (token.startsWith('TEST-')) throw new HttpError(400, 'Esta é a chave de teste. Copie a de Credenciais de produção.');
    await mp('/users/me', token);
    cofre.guardar({ token });
    log('cobrar', 'Mercado Pago ligado.');
    send(res, 200, { ligado: true });
  });

  router.add('POST', '/api/cobrar/link', async ({ req, res }) => {
    const c = cofre.ler();
    if (!c) throw new HttpError(503, 'O Mercado Pago não está ligado.');
    const b = await readJson<{ id?: string; nome?: string; valor?: number; descricao?: string }>(req);
    const id = String(b.id ?? ''), valor = Math.round(Number(b.valor) * 100) / 100;
    if (!/^[\w-]{3,60}$/.test(id) || !(valor >= 1 && valor <= 100_000)) throw new HttpError(400, 'Confira o valor da cobrança.');
    const ja = db.prepare('SELECT link, valor FROM cobrar_links WHERE id = ?').get(id) as { link: string; valor: number } | undefined;
    if (ja && ja.valor === valor) return send(res, 200, { link: ja.link });
    const ref = `cvs-${id}-${Date.now().toString(36)}`;
    const p = await mp('/checkout/preferences', c.token, { items: [{ title: String(b.descricao || 'Pagamento').slice(0, 120), quantity: 1, unit_price: valor, currency_id: 'BRL' }], external_reference: ref });
    const link = String(p.init_point ?? '');
    if (!/^https:\/\//.test(link)) throw new HttpError(502, 'O Mercado Pago não devolveu o link.');
    db.prepare("INSERT INTO cobrar_links (id, ref, valor, nome, link, estado, criado, visto) VALUES (?, ?, ?, ?, ?, 'aberto', ?, 0) ON CONFLICT(id) DO UPDATE SET ref = excluded.ref, valor = excluded.valor, link = excluded.link, estado = 'aberto', criado = excluded.criado, visto = 0").run(id, ref, valor, String(b.nome ?? '').slice(0, 80), link, Date.now());
    send(res, 200, { link });
  });

  let olhando = false;
  /** confere os links em aberto: de minuto em minuto no primeiro dia, depois a cada 15 minutos, por 30 dias */
  async function tique(agora = Date.now()) {
    const c = cofre.ler();
    if (!c || olhando) return;
    olhando = true;
    try {
      const l = (db.prepare("SELECT * FROM cobrar_links WHERE estado = 'aberto' AND criado > ? ORDER BY visto LIMIT 40").all(agora - TRINTA_DIAS) as unknown as Linha[]).filter((x) => agora - x.visto > (agora - x.criado < 864e5 ? 55_000 : 15 * 60_000)).slice(0, 10);
      for (const x of l) {
        db.prepare('UPDATE cobrar_links SET visto = ? WHERE id = ?').run(agora, x.id);
        const r = await mp(`/v1/payments/search?external_reference=${encodeURIComponent(x.ref)}&sort=date_created&criteria=desc`, c.token);
        const pagos = (Array.isArray(r.results) ? r.results : []) as { status?: string; transaction_amount?: number; external_reference?: string }[];
        if (!pagos.some((p) => p.status === 'approved' && p.external_reference === x.ref && Number(p.transaction_amount) >= x.valor)) continue;
        db.prepare("UPDATE cobrar_links SET estado = 'pago' WHERE id = ?").run(x.id);
        mutateState(db, (d) => { const ch = (d.charges ?? []) as Charge[]; if (!ch.some((k) => k.id === x.id && k.status !== 'paga')) return false; d.charges = ch.map((k) => (k.id === x.id ? { ...k, status: 'paga' } : k)); });
        void notificar(deps, `💸 ${x.nome || 'Um cliente'} pagou`, `R$ ${x.valor.toFixed(2).replace('.', ',')} no Mercado Pago.`, '#/cobrar');
      }
    } catch (e) { log('cobrar', `Não consegui conferir os pagamentos: ${(e as Error).message}`); } finally { olhando = false; }
  }
  return { tique };
}
