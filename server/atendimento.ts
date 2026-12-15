import { notificar } from './push.ts';
// Atendimento automático do Joe, igual para todos os canais (WhatsApp e Direct do Instagram):
// espera o cliente terminar de digitar, gera a resposta, envia as fotos pedidas e depois o texto.
// O Joe nunca fica mudo: se a IA falhar, tenta de novo e, no fim, manda uma resposta educada e avisa a equipe.
import type { ChatMessage, Conversation } from '../src/store/types';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, upsertConversation, view } from './docops.ts';
import { joeReply, type FotoParaEnviar } from './joe.ts';
import { mutateState, readState } from './state.ts';

export type Envio = { ok: true; id: string } | { ok: false; message: string };

export interface Canal {
  /** o canal está ligado no servidor (chaves preenchidas) */
  pronto(): boolean;
  enviarTexto(conv: Conversation, text: string): Promise<Envio>;
  enviarFoto(conv: Conversation, foto: FotoParaEnviar): Promise<Envio>;
}

export type Atendimento = ReturnType<typeof criarAtendimento>;

export function criarAtendimento(deps: Deps) {
  const { db, log, config } = deps;
  const debounceMs = Number(process.env.JOE_DEBOUNCE_MS ?? 3000);
  const retryMs = Number(process.env.JOE_RETRY_MS ?? 2000);
  const canais = new Map<string, Canal>();
  const running = new Map<string, { again: boolean }>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const nomeCanal = (c: Conversation) => (c.channel === 'instagram' ? 'Instagram' : 'WhatsApp');

  /** Grava mensagens do Joe na conversa (e um aviso do sistema se algo não foi enviado). */
  function gravar(convId: string, novas: ChatMessage[]) {
    mutateState(db, (d) => {
      const c = findConversation(d, convId);
      if (!c) return false;
      upsertConversation(d, { ...c, messages: [...c.messages, ...novas], updatedAt: nowISO() });
    });
  }

  async function respond(convId: string, opts: { retomar?: boolean } = {}) {
    const cur = running.get(convId);
    if (cur) { cur.again = true; return; }
    const state = { again: false };
    running.set(convId, state);
    try {
      do {
        state.again = false;
        let r = { text: '', imagens: [] as FotoParaEnviar[] };
        let falhou = false;
        for (let tentativa = 0; tentativa < 3; tentativa++) {
          try { r = await joeReply(deps, convId, opts); falhou = false; break; }
          catch (e) {
            falhou = true;
            log('joe', `Joe: tentativa ${tentativa + 1} falhou (${(e as Error).message}).`);
            if (tentativa < 2) await new Promise((ok) => setTimeout(ok, retryMs * (tentativa + 1)));
          }
        }
        if (falhou && opts.retomar) break; // retomada que falhou: fica para a próxima, sem mensagem de desculpas
        if (falhou) {
          r = { text: 'Oi! Recebi sua mensagem e já vou te responder direitinho. Só um instante, por favor. 😊', imagens: [] };
          mutateState(db, (d) => {
            const c = findConversation(d, convId);
            if (!c) return false;
            upsertConversation(d, { ...c, needsHuman: true, updatedAt: nowISO() });
            void notificar(deps, '⚠️ O Joe precisa de você', `Não consegui responder ${c.contactName} agora. Confira a conversa.`);
            addActivity(d, 'joe', `O Joe teve um problema para responder ${c.contactName} (a inteligência não respondeu). Ele avisou o cliente e segue no piloto automático; confira a conversa.`, '#/agente/joe');
          });
        }
        if (!r.text && !r.imagens.length) break;
        const conv = view(readState(db).data ?? {}).conversations.find((c) => c.id === convId);
        if (!conv || !conv.autopilot) break; // o dono desligou o piloto automático enquanto o Joe pensava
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
          const novas: ChatMessage[] = [{ id: uid('m_'), from: 'agente', text: r.text, at: nowISO() }];
          if (!sent.ok) {
            novas.push({ id: uid('m_'), from: 'sistema', text: `Não enviado pelo ${nomeCanal(conv)}: ${sent.message}`, at: nowISO() });
            log(conv.channel, `Falha ao responder ${conv.contactName}: ${sent.message}`);
          }
          gravar(convId, novas);
        }
      } while (state.again);
    } catch (e) {
      log('joe', `Joe não conseguiu responder (${(e as Error).message}).`);
    } finally {
      running.delete(convId);
    }
  }

  function schedule(convId: string) {
    if (!config.anthropic.key) return;
    clearTimeout(timers.get(convId));
    timers.set(convId, setTimeout(() => { timers.delete(convId); void respond(convId); }, debounceMs));
  }

  /** Retoma, uma vez, quem parou de responder: última mensagem foi do Joe há 4 h ou mais, o cliente falou há menos de 22 h
   *  (a janela de 24 h do WhatsApp), em horário comercial (9h às 20h) e só em conversas ainda em negociação. */
  async function retomarParados(agora = new Date()): Promise<number> {
    if (!config.anthropic.key || !canaisJoe(deps).retomar) return 0;
    if (agora.getHours() < 9 || agora.getHours() >= 20) return 0;
    const H = 3600_000;
    let n = 0;
    for (const conv of view(readState(db).data ?? {}).conversations) {
      if ((conv.channel !== 'whatsapp' && conv.channel !== 'instagram') || !conv.autopilot || conv.needsHuman) continue;
      if (conv.stage !== 'novo' && conv.stage !== 'qualificado') continue;
      if (running.has(conv.id) || timers.has(conv.id)) continue;
      const msgs = conv.messages.filter((m) => m.from !== 'sistema');
      const ultima = msgs[msgs.length - 1];
      const doCliente = [...msgs].reverse().find((m) => m.from === 'cliente');
      if (!ultima || ultima.from !== 'agente' || !doCliente) continue;
      const tAgente = agora.getTime() - Date.parse(ultima.at), tCliente = agora.getTime() - Date.parse(doCliente.at);
      if (!(tAgente >= 4 * H && tCliente <= 22 * H)) continue;
      if (conv.retomadaEm && conv.retomadaEm >= doCliente.at) continue; // já retomou depois da última fala do cliente
      mutateState(db, (d) => { const c = findConversation(d, conv.id); if (!c) return false; upsertConversation(d, { ...c, retomadaEm: nowISO(), updatedAt: c.updatedAt }); });
      n++;
      void respond(conv.id, { retomar: true });
    }
    return n;
  }

  return {
    retomarParados,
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
