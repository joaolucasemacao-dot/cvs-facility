// WhatsApp Business (API oficial da Meta): recebe mensagens por webhook e responde pelo servidor.
// Assim o Joe atende mesmo com o app fechado.
import { createHmac } from 'node:crypto';
import type { Conversation } from '../src/store/types';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, normPhone, samePhone, upsertConversation, view } from './docops.ts';
import { HttpError, readJson, readRaw, safeEqual, send, type Router } from './http.ts';
import { joeReply } from './joe.ts';
import { mutateState, readState } from './state.ts';

export interface Inbound { wamid: string; from: string; name: string; text: string; at: string }

/** Extrai as mensagens do formato de webhook da Meta (ignora confirmações de entrega/leitura). */
export function parseWebhook(body: unknown): Inbound[] {
  const out: Inbound[] = [];
  const entries = (body as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries as { changes?: { value?: Record<string, unknown> }[] }[]) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contacts = (value.contacts ?? []) as { wa_id?: string; profile?: { name?: string } }[];
      for (const m of (value.messages ?? []) as Record<string, unknown>[]) {
        const from = String(m.from ?? '');
        const name = contacts.find((c) => c.wa_id === from)?.profile?.name ?? '';
        const type = String(m.type ?? '');
        let text = '';
        if (type === 'text') text = String((m.text as { body?: string })?.body ?? '');
        else if (type === 'button') text = String((m.button as { text?: string })?.text ?? '');
        else if (type === 'interactive') {
          const it = m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } };
          text = it?.button_reply?.title ?? it?.list_reply?.title ?? '';
        } else if (type === 'audio') text = '(o cliente mandou um áudio — o Joe ainda não escuta áudios; peça gentilmente para escrever)';
        else if (type === 'image' || type === 'document' || type === 'video' || type === 'sticker') {
          const cap = (m[type] as { caption?: string })?.caption;
          text = `(o cliente mandou ${type === 'image' ? 'uma imagem' : type === 'document' ? 'um documento' : type === 'video' ? 'um vídeo' : 'uma figurinha'}${cap ? `: "${cap}"` : ''})`;
        } else if (type === 'location') text = '(o cliente mandou uma localização)';
        else continue;
        const ts = Number(m.timestamp);
        out.push({ wamid: String(m.id ?? uid('wa_')), from, name, text, at: Number.isFinite(ts) && ts > 0 ? nowISO(new Date(ts * 1000)) : nowISO() });
      }
    }
  }
  return out;
}

export function verifySignature(raw: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith('sha256=') || !appSecret) return false;
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex');
  return safeEqual(header, expected);
}

export function friendlyWaError(data: { error?: { code?: number; message?: string; error_data?: { details?: string } } }, status: number): string {
  const e = data.error;
  if (e?.code === 131047 || e?.code === 470) return 'Passaram 24 horas desde a última mensagem do cliente: o WhatsApp só permite responder com um modelo aprovado (template).';
  if (e?.code === 190) return 'O token do WhatsApp expirou ou é inválido. Gere um token permanente no Business Manager.';
  if (e?.code === 131030) return 'Este número não está na lista de destinatários de teste do app da Meta.';
  return e?.error_data?.details || e?.message || `Erro do WhatsApp (${status}).`;
}

export function registerWhatsApp(router: Router, deps: Deps) {
  const { config, db, fetch, log } = deps;
  const debounceMs = Number(process.env.JOE_DEBOUNCE_MS ?? 3000);
  const retryMs = Number(process.env.JOE_RETRY_MS ?? 2000);
  const running = new Map<string, { again: boolean }>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  async function sendText(to: string, text: string): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
    if (!config.whatsapp.token || !config.whatsapp.phoneId) return { ok: false, message: 'WhatsApp não configurado no servidor.' };
    try {
      const r = await fetch(`${config.graphBase}/${config.whatsapp.phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.whatsapp.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: normPhone(to), type: 'text', text: { preview_url: false, body: text } }),
      });
      const data = await r.json().catch(() => ({})) as { messages?: { id: string }[] };
      if (!r.ok) return { ok: false, message: friendlyWaError(data as never, r.status) };
      return { ok: true, id: data.messages?.[0]?.id ?? '' };
    } catch (e) {
      return { ok: false, message: `Sem conexão com o WhatsApp (${(e as Error).message}).` };
    }
  }

  /** Roda o Joe para a conversa; se chegar mensagem nova enquanto ele pensa, roda de novo. */
  async function respond(convId: string) {
    const cur = running.get(convId);
    if (cur) { cur.again = true; return; }
    const state = { again: false };
    running.set(convId, state);
    try {
      do {
        state.again = false;
        // o Joe nunca fica mudo: tenta de novo e, se a IA continuar fora, manda uma resposta educada
        let text = '';
        let falhou = false;
        for (let tentativa = 0; tentativa < 3; tentativa++) {
          try { text = await joeReply(deps, convId); falhou = false; break; }
          catch (e) {
            falhou = true;
            log('joe', `Joe: tentativa ${tentativa + 1} falhou (${(e as Error).message}).`);
            if (tentativa < 2) await new Promise((r) => setTimeout(r, retryMs * (tentativa + 1)));
          }
        }
        if (falhou) {
          text = 'Oi! Recebi sua mensagem e já vou te responder direitinho. Só um instante, por favor. 😊';
          mutateState(db, (d) => {
            const c = findConversation(d, convId);
            if (!c) return false;
            upsertConversation(d, { ...c, needsHuman: true, updatedAt: nowISO() });
            addActivity(d, 'joe', `O Joe teve um problema para responder ${c.contactName} (a inteligência não respondeu). Ele avisou o cliente e segue no piloto automático; confira a conversa.`, '#/agente/joe');
          });
        }
        if (!text) break;
        const conv = view(readState(db).data ?? {}).conversations.find((c) => c.id === convId);
        if (!conv || !conv.autopilot) break; // o dono desligou o piloto automático enquanto o Joe pensava
        if (state.again) continue; // chegou mensagem nova: responde tudo de uma vez
        const sent = await sendText(conv.phone, text);
        mutateState(db, (d) => {
          const c = findConversation(d, convId);
          if (!c) return false;
          const messages = [...c.messages, { id: uid('m_'), from: 'agente' as const, text, at: nowISO() }];
          if (!sent.ok) messages.push({ id: uid('m_'), from: 'sistema' as const, text: `Não enviado pelo WhatsApp: ${sent.message}`, at: nowISO() });
          upsertConversation(d, { ...c, messages, updatedAt: nowISO() });
        });
        if (!sent.ok) log('whatsapp', `Falha ao responder ${conv.phone}: ${sent.message}`);
      } while (state.again);
    } catch (e) {
      log('joe', `Joe não conseguiu responder (${(e as Error).message}).`);
    } finally {
      running.delete(convId);
    }
  }

  function schedule(convId: string) {
    clearTimeout(timers.get(convId));
    timers.set(convId, setTimeout(() => { timers.delete(convId); void respond(convId); }, debounceMs));
  }

  /** Guarda a mensagem na conversa certa e, se o Joe estiver no automático, agenda a resposta. */
  function ingest(m: Inbound): string | null {
    const seen = db.prepare('INSERT OR IGNORE INTO wa_seen (wamid, at) VALUES (?, ?)').run(m.wamid, nowISO());
    if (Number(seen.changes) === 0) return null; // a Meta reenviou: já processada
    let convId: string | null = null;
    let reply = false;
    const st = mutateState(db, (d) => {
      const v = view(d);
      let conv: Conversation | undefined = v.conversations.find((c) => c.channel === 'whatsapp' && samePhone(c.phone, m.from));
      if (!conv) {
        conv = {
          id: uid('cv_'), contactName: m.name || `+${m.from}`, phone: m.from, messages: [], stage: 'novo', summary: '', interest: '',
          autopilot: true, unread: 0, updatedAt: m.at, needsHuman: false, channel: 'whatsapp',
        };
        addActivity(d, 'joe', `Novo contato no WhatsApp: ${conv.contactName}.`, '#/agente/joe');
      }
      conv = { ...conv, messages: [...conv.messages, { id: `wa_${m.wamid}`, from: 'cliente', text: m.text, at: m.at }], unread: (conv.unread || 0) + 1, updatedAt: nowISO() };
      upsertConversation(d, conv);
      convId = conv.id;
      // o pedido de ajuda (needsHuman) é só um alerta: quem para o Joe é o dono, desligando o piloto automático
      reply = conv.autopilot;
    });
    if (!st) {
      log('whatsapp', `Mensagem de ${m.from} recebida, mas o app ainda não sincronizou os dados da empresa com o servidor.`);
      return null;
    }
    if (reply && convId && config.anthropic.key) schedule(convId);
    return convId;
  }

  router.add('GET', '/webhooks/whatsapp', ({ res, url }) => {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token') ?? '';
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    if (mode === 'subscribe' && config.whatsapp.verifyToken && safeEqual(token, config.whatsapp.verifyToken)) {
      log('whatsapp', 'Webhook verificado pela Meta.');
      return send(res, 200, challenge);
    }
    throw new HttpError(403, 'Token de verificação inválido.');
  }, { auth: false });

  router.add('POST', '/webhooks/whatsapp', async ({ req, res }) => {
    const raw = await readRaw(req, 2 * 1024 * 1024);
    const sig = req.headers['x-hub-signature-256'];
    if (!verifySignature(raw, Array.isArray(sig) ? sig[0] : sig, config.whatsapp.appSecret)) {
      log('whatsapp', 'Webhook recusado: assinatura inválida (confira WHATSAPP_APP_SECRET).');
      throw new HttpError(401, 'Assinatura inválida.');
    }
    send(res, 200, { ok: true }); // a Meta exige resposta rápida; o resto roda em seguida
    let body: unknown;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
    for (const m of parseWebhook(body)) ingest(m);
  }, { auth: false });

  router.add('POST', '/api/whatsapp/send', async ({ req, res }) => {
    const b = await readJson<{ to?: string; text?: string }>(req);
    if (!b.to || !b.text?.trim()) throw new HttpError(400, 'Informe o número e a mensagem.');
    const r = await sendText(b.to, b.text.trim().slice(0, 4096));
    if (!r.ok) throw new HttpError(502, r.message);
    send(res, 200, r);
  });

  router.add('POST', '/api/whatsapp/responder/:convId', ({ res, params }) => {
    if (!config.anthropic.key) throw new HttpError(503, 'O servidor não tem a chave da Anthropic.');
    void respond(params.convId);
    send(res, 202, { ok: true });
  });

  router.add('GET', '/api/whatsapp/test', async ({ res }) => {
    if (!config.whatsapp.token || !config.whatsapp.phoneId) throw new HttpError(503, 'WhatsApp não configurado no servidor.');
    const r = await fetch(`${config.graphBase}/${config.whatsapp.phoneId}?fields=display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${config.whatsapp.token}` },
    }).catch((e: Error) => { throw new HttpError(502, `Sem conexão com a Meta (${e.message}).`); });
    const data = await r.json().catch(() => ({})) as Record<string, unknown>;
    if (!r.ok) throw new HttpError(502, friendlyWaError(data as never, r.status));
    send(res, 200, { ok: true, numero: data.display_phone_number, nome: data.verified_name });
  });

  return { ingest, respond };
}
