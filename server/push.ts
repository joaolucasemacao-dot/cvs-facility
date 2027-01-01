// Notificações no celular/computador (Web Push, padrão dos navegadores): o dono recebe um aviso quando o Joe
// marca uma reunião, quando ele pede ajuda e um resumo do dia. Funciona com o app fechado.
// No iPhone, só com o app instalado na Tela de Início (iOS 16.4 ou mais novo).
import { relogioDaEmpresa } from '../src/lib/fuso.ts';
import { diaDe } from '../src/lib/dates.ts';
import { trocarNomes, type Nomes } from '../src/lib/nomes.ts';
import webpush from 'web-push';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { readState } from './state.ts';
import { view } from './docops.ts';

interface Inscricao { endpoint: string; keys: { p256dh: string; auth: string } }

function chaves(deps: Deps): { publicKey: string; privateKey: string } {
  const { db } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS push_inscricoes (endpoint TEXT PRIMARY KEY, dados TEXT NOT NULL, criado_em TEXT NOT NULL)');
  const row = db.prepare("SELECT valor FROM kv WHERE chave = 'vapid'").get() as { valor: string } | undefined;
  if (row) return JSON.parse(row.valor);
  const k = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO kv (chave, valor) VALUES ('vapid', ?)").run(JSON.stringify(k));
  return k;
}

/** Manda a notificação para todos os aparelhos do dono que ativaram. Nunca derruba quem chamou. */
export async function notificar(deps: Deps, titulo: string, corpo: string, link = '#/agente/joe'): Promise<number> {
  try {
    const nomes = (readState(deps.db).data?.nomes ?? {}) as Nomes; // o aviso usa o nome que o dono escolheu
    titulo = trocarNomes(titulo, nomes); corpo = trocarNomes(corpo, nomes);
    const k = chaves(deps);
    const subs = deps.db.prepare('SELECT endpoint, dados FROM push_inscricoes').all() as { endpoint: string; dados: string }[];
    let ok = 0;
    for (const s of subs) {
      try {
        const det = webpush.generateRequestDetails(JSON.parse(s.dados) as Inscricao, JSON.stringify({ titulo, corpo, link }), {
          vapidDetails: { subject: deps.config.publicUrl.startsWith('https://') ? deps.config.publicUrl.replace(/\/c\/[^/]+$/, '') : 'https://localhost', publicKey: k.publicKey, privateKey: k.privateKey },
          TTL: 24 * 3600,
        });
        const r = await deps.fetch(det.endpoint, { method: det.method, headers: det.headers as Record<string, string>, body: det.body as unknown as BodyInit });
        if (r.status === 404 || r.status === 410) deps.db.prepare('DELETE FROM push_inscricoes WHERE endpoint = ?').run(s.endpoint); // aparelho desinstalou ou desativou
        else if (r.ok) ok++;
        else deps.log('push', `Aviso não entregue (${r.status}).`);
      } catch (e) { deps.log('push', `Falha ao avisar um aparelho: ${(e as Error).message}`); }
    }
    return ok;
  } catch (e) { deps.log('push', `Notificações indisponíveis: ${(e as Error).message}`); return 0; }
}

const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Resumo do dia às 19h (uma vez por dia): conversas atendidas e reuniões marcadas pelo Joe. */
export async function resumoDoDia(deps: Deps, agora = new Date()): Promise<boolean> {
  const v = view(readState(deps.db).data ?? {});
  if (relogioDaEmpresa(v.company, agora).getHours() < 19) return false;
  chaves(deps);
  const dia = hojeLocal();
  const ja = deps.db.prepare("SELECT valor FROM kv WHERE chave = 'resumo'").get() as { valor: string } | undefined;
  if (ja?.valor === dia) return false;
  if (!(deps.db.prepare('SELECT 1 FROM push_inscricoes LIMIT 1').get())) return false;
  const ligado = !!(deps.config.whatsapp.token || deps.config.instagram.token);
  if (!ligado && !v.conversations.some((c) => c.channel !== 'simulacao')) return false; // sem canal ligado, não há dia para resumir
  deps.db.prepare("INSERT INTO kv (chave, valor) VALUES ('resumo', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(dia);
  const reuniao = (n: number) => `${n} ${n > 1 ? 'reuniões' : 'reunião'}`;
  const conversas = v.conversations.filter((c) => c.channel !== 'simulacao' && c.messages.some((m) => m.from === 'cliente' && diaDe(m.at) === dia)).length;
  const reunioes = v.events.filter((e) => e.source === 'joe' && diaDe(e.createdAt) === dia && e.status !== 'cancelado').length;
  const pedem = v.conversations.filter((c) => c.needsHuman).length;
  const corpo = conversas
    ? `Hoje o Joe atendeu ${conversas} conversa${conversas > 1 ? 's' : ''} e ${reunioes ? `marcou ${reuniao(reunioes)}` : 'não marcou reuniões'}.${pedem ? ` ${pedem} precisa${pedem > 1 ? 'm' : ''} de você.` : ''}`
    : 'Hoje ninguém chamou no WhatsApp nem no Instagram. O Joe segue de plantão.';
  await notificar(deps, reunioes ? `📅 ${reuniao(reunioes)} marcada${reunioes > 1 ? 's' : ''} hoje` : '📊 Resumo do dia do Joe', corpo, '#/agente/joe');
  return true;
}

export function registerPush(router: Router, deps: Deps) {
  router.add('GET', '/api/push/chave', ({ res }) => send(res, 200, { publicKey: chaves(deps).publicKey }));
  router.add('POST', '/api/push/inscrever', async ({ req, res }) => {
    const b = await readJson<{ inscricao?: Inscricao }>(req);
    const s = b.inscricao;
    if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw new HttpError(400, 'Inscrição de notificação inválida.');
    chaves(deps);
    deps.db.prepare('INSERT INTO push_inscricoes (endpoint, dados, criado_em) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET dados = excluded.dados')
      .run(s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: s.keys }), new Date().toISOString());
    send(res, 200, { ok: true });
  });
  router.add('POST', '/api/push/teste', async ({ res }) => {
    const n = await notificar(deps, '🔔 Notificações ligadas', 'Você vai ser avisado quando o Joe marcar uma reunião ou precisar de você.', '#/');
    if (!n) throw new HttpError(409, 'Nenhum aparelho recebeu. Ative as notificações neste aparelho e tente de novo.');
    send(res, 200, { ok: true, aparelhos: n });
  });
}
