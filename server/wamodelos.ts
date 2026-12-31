// Modelos de mensagem do WhatsApp (templates): sem um modelo aprovado, a Meta não deixa falar com quem está calado há mais de 24 horas.
// O app cria os 5 modelos com um toque, acompanha a aprovação e só usa os aprovados.
import type { Deps } from './app.ts';
import { HttpError, send, type Router } from './http.ts';
import { chamarMeta } from './wameta.ts';
import { MODELOS, type ModeloId } from '../src/lib/rotinaJoe.ts';

export type EstadoModelo = 'falta' | 'analise' | 'pronto' | 'recusado';
const estadoDe = (s = ''): EstadoModelo => (s === 'APPROVED' ? 'pronto' : /REJECTED|DISABLED|PAUSED/.test(s) ? 'recusado' : s ? 'analise' : 'falta');
export type Modelos = ReturnType<typeof registerModelos>;

export function registerModelos(router: Router, deps: Deps, waba: () => string, pronto: () => boolean) {
  const { db, config, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS wa_modelos (id TEXT PRIMARY KEY, conta TEXT NOT NULL, status TEXT NOT NULL, visto INTEGER NOT NULL)');
  const guardar = (id: string, status: string) => { db.prepare('INSERT INTO wa_modelos (id, conta, status, visto) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET conta = excluded.conta, status = excluded.status, visto = excluded.visto').run(id, waba(), status, Date.now()); };
  const linhas = () => db.prepare('SELECT id, status, visto FROM wa_modelos WHERE conta = ?').all(waba()) as { id: string; status: string; visto: number }[];
  const aprovado = (id: ModeloId) => !!waba() && linhas().some((l) => l.id === id && l.status === 'APPROVED');
  const situacao = () => { const l = linhas(); return { conta: pronto() && !!waba(), modelos: MODELOS.map((m) => ({ id: m.id, nome: m.nome, texto: m.texto.replace(/\{\{(\d)\}\}/g, (_, n: string) => m.exemplo[Number(n) - 1]), estado: estadoDe(l.find((x) => x.id === m.id)?.status) })) }; };

  async function atualizar() {
    if (!pronto() || !waba()) return;
    const r = await chamarMeta<{ data?: { name: string; status: string; language?: string }[] }>(fetch, `${config.graphBase}/${waba()}/message_templates?fields=name,status,language&limit=200`, config.whatsapp.token);
    if (!r.ok) { log('whatsapp', `Modelos: ${r.mensagem}`); return; }
    for (const m of MODELOS) { const x = r.data.data?.find((d) => d.name === m.id && d.language === 'pt_BR'); if (x) guardar(m.id, x.status); else db.prepare('DELETE FROM wa_modelos WHERE id = ?').run(m.id); }
  }
  let olhou = 0;
  /** enquanto a Meta analisa, confere a cada 10 minutos; depois, duas vezes por dia */
  const vigiar = async (agora = Date.now()) => {
    const l = linhas(); if (!l.length) return;
    if (agora - olhou < (l.some((x) => estadoDe(x.status) === 'analise') ? 10 : 720) * 60_000) return;
    olhou = agora; await atualizar();
  };

  router.add('GET', '/api/whatsapp/modelos', async ({ res }) => { if (linhas().some((x) => estadoDe(x.status) === 'analise' && Date.now() - x.visto > 60_000)) await atualizar(); send(res, 200, situacao()); });
  router.add('POST', '/api/whatsapp/modelos', async ({ res }) => {
    if (!pronto()) throw new HttpError(409, 'Conecte o WhatsApp primeiro.');
    if (!waba()) throw new HttpError(409, 'Conecte o WhatsApp de novo pela tela Conectar: falta o número da conta.');
    await atualizar();
    const tem = new Set(linhas().map((l) => l.id)); let erro = '';
    for (const m of MODELOS) {
      if (tem.has(m.id)) continue;
      const r = await chamarMeta<{ status?: string }>(fetch, `${config.graphBase}/${waba()}/message_templates`, config.whatsapp.token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, tentativas: 2,
        body: JSON.stringify({ name: m.id, language: 'pt_BR', category: m.categoria, components: [{ type: 'BODY', text: m.texto, example: { body_text: [m.exemplo] } }] }),
      });
      if (r.ok) guardar(m.id, r.data.status ?? 'PENDING');
      else { erro = r.mensagem; log('whatsapp', `Modelo ${m.id} não criado: ${r.mensagem}`); if (r.erro.code === 190 || r.erro.code === 200 || r.erro.code === 10) break; }
    }
    if (erro && !linhas().length) throw new HttpError(502, `A Meta não aceitou criar os modelos: ${erro}`);
    olhou = Date.now(); send(res, 200, { ...situacao(), ...(erro ? { erro } : {}) });
  });
  return { aprovado, vigiar, situacao };
}
