// O que chega das empresas para a revenda decidir: o vídeo, o tema e como é o trabalho da pessoa. Só o dono do painel entra aqui (/api/clientes/*).
import { creditosDoCliente, CREDITO_US, MARGEM_PADRAO } from '../src/lib/creditos.ts';
import { PREMIO_PADRAO, PREMIOS_NO_MES } from '../src/lib/videos.ts';
import { mesAtual } from './creditos.ts';
import type { AppCliente } from './clientes.ts';
import type { DB } from './db.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { readState } from './state.ts';

interface LinhaC { id: string; nome: string; ativo: number; custo_us: number | null; margem: number | null; extra_us: number | null; extra_mes: string | null; telefone?: string | null }
export function registrarSolicitacoes(router: Router, db: DB, x: { linhas: () => LinhaC[]; linha: (id: string) => LinhaC | undefined; abrir: (l: LinhaC) => AppCliente; log: (k: string, t: string) => void }) {
  const premio = (): number => { const r = db.prepare("SELECT valor FROM kv WHERE chave = 'premio-video'").get() as { valor: string } | undefined, n = r ? Number(r.valor) : PREMIO_PADRAO; return Number.isFinite(n) && n >= 0 ? Math.min(20_000, Math.round(n)) : PREMIO_PADRAO; };
  /** quem não tem limite de créditos não precisa de prêmio */
  const premioDe = (id: string) => { const l = x.linha(id); return l?.custo_us ? premio() : 0; };
  const cliente = (id: string) => { const l = x.linha(id); if (!l) throw new HttpError(404, 'Empresa não encontrada.'); return l; };
  const trabalho = (a: AppCliente) => {
    const d = (readState(a.db).data ?? {}) as { company?: Record<string, unknown>; produtos?: { nome?: string; preco?: number; ativo?: boolean }[]; brand?: { logoKey?: string }; ferramentas?: { vitrine?: { ligada?: boolean; site?: { tema?: string } } } }, c = d.company ?? {}, s = (k: string, n: number) => String(c[k] ?? '').trim().slice(0, n);
    return { empresa: s('tradeName', 80) || s('name', 80), ramo: s('segment', 80), sobre: s('sobre', 600), cidade: [s('city', 60), s('uf', 2)].filter(Boolean).join(', '), instagram: s('instagram', 40), vende: (d.produtos ?? []).filter((p) => p.ativo !== false && p.nome).slice(0, 8).map((p) => String(p.nome).slice(0, 60)), estilo: String(d.ferramentas?.vitrine?.site?.tema ?? '').slice(0, 40) };
  };
  const lista = () => x.linhas().filter((l) => l.ativo).flatMap((l) => { let a: AppCliente; try { a = x.abrir(l); } catch { return []; } const v = a.videos.todos().filter((q) => q.estado !== 'subindo'); if (!v.length) return []; const t = trabalho(a), p = premioDe(l.id); return v.map((q) => ({ ...q, cliente: l.id, nome: l.nome, telefone: l.telefone ?? '', trabalho: t, premio: q.creditos ? 0 : p })); })
    .sort((a, b) => Number(b.estado === 'enviado') - Number(a.estado === 'enviado') || b.em.localeCompare(a.em)).slice(0, 200);
  router.add('GET', '/api/clientes/solicitacoes', ({ res }) => send(res, 200, { lista: lista(), premio: premio() }));
  router.add('PUT', '/api/clientes/solicitacoes/premio', async ({ req, res }) => {
    const n = Number((await readJson<{ creditos?: unknown }>(req)).creditos); if (!Number.isFinite(n) || n < 0 || n > 20_000) throw new HttpError(400, 'Use de 0 a 20.000 créditos.');
    db.prepare("INSERT INTO kv (chave, valor) VALUES ('premio-video', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(String(Math.round(n))); send(res, 200, { lista: lista(), premio: premio() });
  });
  router.add('GET', '/api/clientes/:id/videos/:video/ver', ({ res, params }) => { const l = cliente(params.id), a = x.abrir(l), v = a.videos.linha(params.video); send(res, 200, { video: `c/${l.id}/${a.videos.endereco(v.id, false)}`, editado: v.editado ? `c/${l.id}/${a.videos.endereco(v.id, true)}` : '' }); });
  router.add('POST', '/api/clientes/:id/videos/:video', async ({ req, res, params }) => {
    const l = cliente(params.id), b = await readJson<{ acao?: string; resposta?: string }>(req), a = x.abrir(l), v = a.videos.linha(params.video), resposta = String(b.resposta ?? '');
    if (!['aprovar', 'mudar', 'trafego'].includes(String(b.acao))) throw new HttpError(400, 'Escolha aprovar, pedir mudança ou anunciar.');
    if (b.acao === 'mudar' && resposta.trim().length < 3) throw new HttpError(400, 'Diga o que precisa mudar.');
    // o crédito entra uma vez por vídeo, com teto por mês
    let ganhou = 0;
    if (b.acao !== 'mudar' && !v.creditos && l.custo_us && a.videos.premiadosNoMes(new Date().toISOString().slice(0, 7)) < PREMIOS_NO_MES) ganhou = premio();
    const novo = a.videos.responder(v.id, b.acao === 'mudar' ? 'mudar' : b.acao === 'trafego' ? 'trafego' : 'aprovado', resposta, ganhou);
    if (ganhou) {
      const antes = l.extra_mes === mesAtual() ? l.extra_us ?? 0 : 0, margem = l.margem ?? MARGEM_PADRAO; let us = (ganhou * CREDITO_US) / (1 - Math.min(90, margem) / 100);
      while (creditosDoCliente(antes + us, margem) - creditosDoCliente(antes, margem) < ganhou && us < 500) us += 0.01; // a conta arredonda de 100 em 100: garante o prometido
      db.prepare('UPDATE clientes SET extra_us = ?, extra_mes = ? WHERE id = ?').run(antes + us, mesAtual(), l.id);
    }
    a.avisarDono?.(b.acao === 'mudar' ? 'Seu vídeo precisa de um ajuste' : b.acao === 'trafego' ? 'Seu vídeo virou anúncio' : 'Seu vídeo foi aprovado', b.acao === 'mudar' ? resposta.slice(0, 120) : ganhou ? `Você ganhou ${ganhou.toLocaleString('pt-BR')} créditos.` : 'Abra para ver.', '#/videos');
    x.log('clientes', `${l.nome}: vídeo "${v.tema}" ${b.acao === 'mudar' ? 'voltou para gravar de novo' : b.acao === 'trafego' ? 'aprovado para anúncio' : 'aprovado'}.`);
    send(res, 200, { video: novo, ganhou, lista: lista(), premio: premio() });
  });
  // o vídeo já editado volta para o cliente
  router.add('PUT', '/api/clientes/:id/videos/:video/editado', async ({ req, res, params }) => { const l = cliente(params.id), a = x.abrir(l); await a.videos.editado(params.video, req); a.avisarDono?.('Seu vídeo editado chegou', 'Abra para ver como ficou.', '#/videos'); send(res, 200, { lista: lista(), premio: premio() }); });
  return { premioDe };
}
