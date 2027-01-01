// Atendimento automático do Joe, igual para todos os canais (WhatsApp e Direct do Instagram):
// espera o cliente terminar de digitar, gera a resposta, envia as fotos pedidas e depois o texto.
// O Joe nunca fica mudo: se a IA falhar, tenta de novo e, no fim, manda uma resposta educada e avisa a equipe.
import { relogioDaEmpresa } from '../src/lib/fuso.ts';
import type { AjustesFerramentas, ChatMessage, Conversation } from '../src/store/types';
import { pedidoAvaliacao } from '../src/lib/avaliacoes.ts';
import { notificar } from './push.ts';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, upsertConversation, view } from './docops.ts';
import { joeReply, type FotoParaEnviar } from './joe.ts';
import { lerRotina } from '../src/lib/rotinaJoe.ts';
import { mutateState, readState } from './state.ts';

export type Envio = { ok: true; id: string } | { ok: false; message: string };

export interface Canal {
  /** o canal está ligado no servidor (chaves preenchidas) */
  pronto(): boolean;
  enviarTexto(conv: Conversation, text: string): Promise<Envio>;
  enviarFoto(conv: Conversation, foto: FotoParaEnviar): Promise<Envio>;
  /** mostra "digitando…" para o cliente (se o canal tiver) */
  digitando?(conv: Conversation): void;
  /** a conta está com restrição ou reputação baixa: só responder quem chama, sem puxar conversa */
  cautela?(): boolean;
}

const SEGUNDA = 'ele não respondeu nem à sua mensagem nem à primeira retomada. Escreva a ÚLTIMA mensagem, em uma frase: traga um motivo novo e útil (uma dúvida comum sobre o que ele queria, ou uma opção mais simples) e deixe a porta aberta, sem cobrar resposta';
export type Atendimento = ReturnType<typeof criarAtendimento>;

export function criarAtendimento(deps: Deps) {
  const { db, log, config } = deps;
  const debounceMs = Number(process.env.JOE_DEBOUNCE_MS ?? 1200);
  const retryMs = Number(process.env.JOE_RETRY_MS ?? 1200);
  // conversas que ficaram sem resposta (a IA falhou ou o servidor reiniciou no meio): o Joe volta nelas sozinho
  db.exec('CREATE TABLE IF NOT EXISTS joe_refazer (conv TEXT PRIMARY KEY, msg TEXT NOT NULL, vezes INTEGER NOT NULL, proxima INTEGER NOT NULL)');
  /** respostas por conversa em 1 hora: acima disso é robô falando com robô (gasta dinheiro e queima o número) */
  const LIMITE_HORA = 40;
  const DESCULPA = 'Oi! Recebi sua mensagem e já vou te responder direitinho. Só um instante, por favor. 😊';
  const canais = new Map<string, Canal>();
  const running = new Map<string, { again: boolean }>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** quanto demoraram as últimas respostas (para o painel mostrar se está rápido) */
  function guardarTempo(ms: number) {
    if (!(ms >= 0 && ms < 600_000)) return; // resposta retomada depois de queda não conta
    db.exec('CREATE TABLE IF NOT EXISTS kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)');
    let l: number[] = []; try { l = JSON.parse((db.prepare("SELECT valor FROM kv WHERE chave = 'joe-tempos'").get() as { valor: string } | undefined)?.valor ?? '[]') as number[]; } catch { /* começa de novo */ }
    db.prepare("INSERT INTO kv (chave, valor) VALUES ('joe-tempos', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").run(JSON.stringify([...l, Math.round(ms)].slice(-30)));
  }

  const nomeCanal = (c: Conversation) => (c.channel === 'instagram' ? 'Instagram' : 'WhatsApp');

  /** Grava mensagens do Joe na conversa (e um aviso do sistema se algo não foi enviado). */
  function gravar(convId: string, novas: ChatMessage[]) {
    mutateState(db, (d) => {
      const c = findConversation(d, convId);
      if (!c) return false;
      upsertConversation(d, { ...c, messages: [...c.messages, ...novas], updatedAt: nowISO() });
    });
  }

  const conversa = (id: string) => view(readState(db).data ?? {}).conversations.find((c) => c.id === id);
  const ultimaDoCliente = (c: Conversation) => [...c.messages].reverse().find((m) => m.from === 'cliente');
  /** O cliente ainda espera uma resposta de verdade? (o "só um instante" do Joe não conta como resposta) */
  function esperando(c: Conversation): ChatMessage | null {
    const u = [...c.messages].reverse().find((m) => m.from !== 'sistema' && !(m.from === 'agente' && m.text === DESCULPA));
    return u?.from === 'cliente' ? u : null;
  }
  function marcarRefazer(c: Conversation, minutos: number) {
    const msg = ultimaDoCliente(c)?.id ?? '';
    const a = db.prepare('SELECT msg, vezes FROM joe_refazer WHERE conv = ?').get(c.id) as { msg: string; vezes: number } | undefined;
    const vezes = a?.msg === msg ? a.vezes + 1 : 1;
    db.prepare('INSERT INTO joe_refazer (conv, msg, vezes, proxima) VALUES (?, ?, ?, ?) ON CONFLICT(conv) DO UPDATE SET msg = excluded.msg, vezes = excluded.vezes, proxima = excluded.proxima').run(c.id, msg, vezes, Date.now() + minutos * 60_000 * vezes);
    return vezes;
  }

  /** a revenda desativou este cliente: o Joe não fala mais nada, nem o que já estava escrevendo */
  const desativado = () => config.cliente?.ativo?.() === false;

  async function respond(convId: string, opts: { retomar?: boolean | string } = {}) {
    if (desativado()) return;
    const cur = running.get(convId);
    if (cur) { cur.again = true; return; }
    const inicio = conversa(convId);
    if (inicio && !opts.retomar) {
      const hora = Date.now() - 3600_000;
      if (inicio.messages.filter((m) => m.from === 'agente' && Date.parse(m.at) > hora).length >= LIMITE_HORA) {
        if (!inicio.needsHuman) {
          mutateState(db, (d) => {
            const c = findConversation(d, convId);
            if (!c) return false;
            upsertConversation(d, { ...c, needsHuman: true });
            addActivity(d, 'joe', `Conversa fora do normal com ${c.contactName}: ${LIMITE_HORA} respostas em 1 hora. Pode ser um robô do outro lado. O Joe deu uma pausa nela.`, '#/agente/joe');
          });
          void notificar(deps, 'O Joe deu uma pausa em uma conversa', `${inicio.contactName}: respostas demais em 1 hora. Pode ser um robô do outro lado.`);
        }
        return;
      }
    }
    const state = { again: false };
    running.set(convId, state);
    try {
      do {
        state.again = false;
        let r = { text: '', imagens: [] as FotoParaEnviar[] };
        let falhou = false;
        const antes = conversa(convId);
        if (antes?.autopilot && !opts.retomar && (!debounceMs || state.again)) canais.get(antes.channel)?.digitando?.(antes);
        for (let tentativa = 0; tentativa < 3; tentativa++) {
          try { r = await joeReply(deps, convId, opts); falhou = false; break; }
          catch (e) {
            falhou = true;
            log('joe', `Joe: tentativa ${tentativa + 1} falhou (${(e as Error).message}).`);
            if (tentativa < 2) await new Promise((ok) => setTimeout(ok, retryMs * (tentativa + 1)));
          }
        }
        if (falhou && opts.retomar) break; // retomada que falhou: fica para a próxima, sem mensagem de desculpas
        if (falhou && antes) {
          // já pediu desculpas por esta mensagem: não repete, só agenda uma nova tentativa
          const jaPediu = [...antes.messages].reverse().find((m) => m.from !== 'sistema')?.text === DESCULPA;
          marcarRefazer(antes, 3);
          if (jaPediu) break;
        } else if (antes) db.prepare('DELETE FROM joe_refazer WHERE conv = ?').run(convId);
        if (falhou) {
          r = { text: DESCULPA, imagens: [] };
          mutateState(db, (d) => {
            const c = findConversation(d, convId);
            if (!c) return false;
            upsertConversation(d, { ...c, needsHuman: true, updatedAt: nowISO() });
            void notificar(deps, '⚠️ O Joe precisa de você', `Não consegui responder ${c.contactName} agora. Vou tentar de novo em alguns minutos.`);
            addActivity(d, 'joe', `O Joe teve um problema para responder ${c.contactName} (a inteligência não respondeu). Ele avisou o cliente e vai tentar de novo sozinho em alguns minutos.`, '#/agente/joe');
          });
        }
        if (!r.text && !r.imagens.length) {
          // o Joe achou que não precisava responder: não insiste nesta mensagem
          if (antes && !opts.retomar) { marcarRefazer(antes, 3); db.prepare('UPDATE joe_refazer SET vezes = 99 WHERE conv = ?').run(convId); }
          break;
        }
        const conv = view(readState(db).data ?? {}).conversations.find((c) => c.id === convId);
        if (!conv || !conv.autopilot || desativado()) break; // o dono desligou o piloto automático enquanto o Joe pensava
        if (state.again) continue; // chegou mensagem nova: responde tudo de uma vez
        const canal = canais.get(conv.channel);
        if (!canal) break;
        // fotos primeiro, depois o texto (como uma pessoa faria)
        for (const foto of r.imagens) {
          const sent = await canal.enviarFoto(conv, foto);
          const novas: ChatMessage[] = [{ id: uid('m_'), from: 'agente', text: foto.legenda, at: nowISO(), imagem: foto.key, produtoId: foto.produtoId }];
          if (!sent.ok) {
            novas.push({ id: uid('m_'), from: 'sistema', text: `Foto não enviada pelo ${nomeCanal(conv)}: ${sent.message}`, at: nowISO() });
            log(conv.channel, `Falha ao enviar foto para ${conv.contactName}: ${sent.message}`);
          }
          gravar(convId, novas);
        }
        if (r.text) {
          const sent = await canal.enviarTexto(conv, r.text);
          const chegou = ultimaDoCliente(conv);
          if (sent.ok && !falhou && !opts.retomar && chegou) guardarTempo(Date.now() - Date.parse(chegou.at));
          const novas: ChatMessage[] = [{ id: uid('m_'), from: 'agente', text: r.text, at: nowISO() }];
          if (!sent.ok) {
            novas.push({ id: uid('m_'), from: 'sistema', text: `Não enviado pelo ${nomeCanal(conv)}: ${sent.message}`, at: nowISO() });
            log(conv.channel, `Falha ao responder ${conv.contactName}: ${sent.message}`);
            void notificar(deps, '⚠️ Resposta não enviada', `${conv.contactName}: ${sent.message}`);
          }
          gravar(convId, novas);
          if (!sent.ok) mutateState(db, (d) => { const c = findConversation(d, convId); if (!c) return false; upsertConversation(d, { ...c, needsHuman: true }); });
        }
      } while (state.again);
    } catch (e) {
      log('joe', `Joe não conseguiu responder (${(e as Error).message}).`);
    } finally {
      running.delete(convId);
    }
  }

  /**
   * Ninguém fica no vácuo: procura conversas em que o cliente falou e ficou sem resposta
   * (servidor reiniciou, IA fora do ar…) e responde, sempre dentro da janela de 24 h da Meta.
   */
  function retomarPendentes(agora = Date.now()): number {
    if (!config.anthropic.key) return 0;
    const ligados = canaisJoe(deps);
    let n = 0;
    for (const c of view(readState(db).data ?? {}).conversations) {
      if (c.channel === 'simulacao' || !c.autopilot || !canais.get(c.channel)?.pronto()) continue;
      if (c.channel === 'whatsapp' ? !ligados.whatsapp : !ligados.instagramDm) continue;
      if (running.has(c.id) || timers.has(c.id)) continue;
      const m = esperando(c);
      if (!m) continue;
      const idade = agora - Date.parse(m.at);
      if (!(idade > 2 * 60_000 && idade < 23 * 3600_000)) continue;
      if (c.parouEm && Date.parse(m.at) < Date.parse(c.parouEm) + 3600_000) continue; // pediu para parar: silêncio
      const t = db.prepare('SELECT msg, vezes, proxima FROM joe_refazer WHERE conv = ?').get(c.id) as { msg: string; vezes: number; proxima: number } | undefined;
      if (t?.msg === m.id && (t.vezes >= 6 || agora < Number(t.proxima))) continue;
      marcarRefazer(c, 3);
      if (++n > 10) break; // aos poucos, para não disparar tudo de uma vez depois de uma queda
      void respond(c.id);
    }
    return n;
  }

  function schedule(convId: string) {
    if (!config.anthropic.key) return;
    // o "digitando…" aparece na hora em que a mensagem chega
    if (debounceMs && !timers.has(convId)) { const c = conversa(convId); if (c?.autopilot) canais.get(c.channel)?.digitando?.(c); }
    clearTimeout(timers.get(convId));
    timers.set(convId, setTimeout(() => { timers.delete(convId); void respond(convId); }, debounceMs));
  }

  /** Retoma, uma vez, quem parou de responder: última mensagem foi do Joe há 4 h ou mais, o cliente falou há menos de 22 h
   *  (a janela de 24 h do WhatsApp), em horário comercial (9h às 20h) e só em conversas ainda em negociação. */
  async function retomarParados(agora = new Date()): Promise<number> {
    if (!config.anthropic.key || !canaisJoe(deps).retomar) return 0;
    { const h = relogioDaEmpresa(view(readState(db).data ?? {}).company, agora).getHours(); if (h < 9 || h >= 20) return 0; }
    const H = 3600_000, vezes = lerRotina((readState(db).data ?? {}).rotinaJoe).vezes;
    let n = 0;
    for (const conv of view(readState(db).data ?? {}).conversations) {
      if ((conv.channel !== 'whatsapp' && conv.channel !== 'instagram') || !conv.autopilot || conv.needsHuman) continue;
      if (conv.parouEm) continue; // pediu para não receber: o Joe só fala se a pessoa chamar
      if (canais.get(conv.channel)?.cautela?.()) continue; // reputação baixa ou restrição: não puxa conversa
      if (conv.stage !== 'novo' && conv.stage !== 'qualificado') continue;
      if (running.has(conv.id) || timers.has(conv.id)) continue;
      const msgs = conv.messages.filter((m) => m.from !== 'sistema');
      const ultima = msgs[msgs.length - 1];
      const doCliente = [...msgs].reverse().find((m) => m.from === 'cliente');
      if (!ultima || ultima.from !== 'agente' || !doCliente) continue;
      const tAgente = agora.getTime() - Date.parse(ultima.at), tCliente = agora.getTime() - Date.parse(doCliente.at);
      if (conv.retorno) continue; // ele disse quando quer ser chamado
      const jaFui = conv.retomadaEm && conv.retomadaEm >= doCliente.at ? conv.retomadas ?? 1 : 0;
      if (jaFui >= Math.min(2, vezes)) continue;
      // 1ª: umas horas depois. 2ª: perto de fechar as 24 horas (na manhã seguinte ou no fim do dia), com outro motivo
      if (jaFui === 0 ? !(tAgente >= 4 * H && tCliente <= 22 * H) : !(tAgente >= 4 * H && tCliente <= 23.5 * H && (tCliente >= 18 * H || (tCliente >= 9 * H && agora.getHours() >= 18)))) continue;
      mutateState(db, (d) => { const c = findConversation(d, conv.id); if (!c) return false; upsertConversation(d, { ...c, retomadaEm: nowISO(agora), retomadas: jaFui + 1, updatedAt: c.updatedAt }); });
      n++;
      void respond(conv.id, { retomar: jaFui ? SEGUNDA : true });
    }
    return n;
  }

  /** Pede a avaliação no Google logo depois do atendimento: uma vez por pessoa, dentro das 24 h da Meta, em horário comercial. */
  async function pedirAvaliacoes(agora = new Date()): Promise<number> {
    const d0 = (readState(db).data ?? {}) as { ferramentas?: AjustesFerramentas; company?: { tradeName?: string; name?: string } }, f = d0.ferramentas ?? {};
    if (!f.joePede || !f.linkGoogle || (config.ferramentas && !config.ferramentas.includes('avaliacoes'))) return 0;
    { const h = relogioDaEmpresa(view(readState(db).data ?? {}).company, agora).getHours(); if (h < 9 || h >= 20) return 0; }
    const canal = canais.get('whatsapp');
    if (!canal?.pronto() || canal.cautela?.()) return 0;
    const { conversations, events } = view(d0 as never);
    let n = 0;
    for (const conv of conversations) {
      if (conv.channel !== 'whatsapp' || conv.stage !== 'fechado' || conv.needsHuman || conv.parouEm || f.pedidos?.[conv.id]) continue;
      if (running.has(conv.id) || timers.has(conv.id)) continue;
      const doCliente = [...conv.messages].reverse().find((m) => m.from === 'cliente');
      if (!doCliente || agora.getTime() - Date.parse(doCliente.at) > 23 * 3600_000) continue;
      const ev = events.filter((e) => e.conversationId === conv.id && e.status !== 'cancelado').map((e) => Date.parse(e.start) + e.durationMin * 60_000);
      if (!ev.length || Math.max(...ev) + 30 * 60_000 > agora.getTime()) continue; // ainda não foi atendido (sem hora marcada, a pessoa pede com um toque)
      const texto = pedidoAvaliacao(conv.contactName, d0.company?.tradeName || d0.company?.name || '', f.linkGoogle);
      const r = await canal.enviarTexto(conv, texto);
      // marca mesmo se falhar: melhor não pedir do que pedir duas vezes
      mutateState(db, (d) => { const x = (d.ferramentas ?? {}) as AjustesFerramentas; d.ferramentas = { ...x, pedidos: { ...x.pedidos, [conv.id]: nowISO(agora) } }; });
      if (r.ok) { gravar(conv.id, [{ id: uid('m_'), from: 'agente', text: texto, at: nowISO(agora) }]); n++; } else log('avaliacoes', `Pedido não enviado para ${conv.contactName}: ${r.message}`);
    }
    return n;
  }

  return {
    pedirAvaliacoes,
    retomarParados,
    retomarPendentes,
    registrarCanal: (nome: Conversation['channel'], canal: Canal) => { canais.set(nome, canal); },
    canal: (nome: string) => canais.get(nome),
    respond,
    schedule,
  };
}

/** Os canais em que o dono deixou o Joe atender sozinho (padrão: todos ligados). */
export function canaisJoe(deps: Deps) {
  const c = ((readState(deps.db).data ?? {}).canaisJoe ?? {}) as Partial<Record<'whatsapp' | 'instagramDm' | 'comentarios' | 'respostaPrivada' | 'retomar', boolean>>;
  return { whatsapp: c.whatsapp !== false, instagramDm: c.instagramDm !== false, comentarios: c.comentarios !== false, respostaPrivada: c.respostaPrivada !== false, retomar: c.retomar !== false };
}
