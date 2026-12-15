import { AVISO_SEM_AUDIO, transcrever } from './transcricao.ts';
// WhatsApp Business (API oficial da Meta): recebe mensagens por webhook e responde pelo servidor.
// Assim o Joe atende mesmo com o app fechado.
import { createHmac } from 'node:crypto';
import type { Conversation } from '../src/store/types';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, normPhone, samePhone, upsertConversation, view } from './docops.ts';
import { HttpError, readJson, readRaw, safeEqual, send, type Router } from './http.ts';
import type { Atendimento } from './atendimento.ts';
import { canaisJoe } from './atendimento.ts';
import type { FotoParaEnviar } from './joe.ts';
import { mutateState } from './state.ts';

export interface Inbound { wamid: string; from: string; name: string; text: string; at: string; /** foto que o cliente mandou (id da mídia na Meta) */ midia?: string; /** áudio que o cliente mandou (id da mídia na Meta) */ audio?: string }

/** Cliente que chegou por anúncio (Click-to-WhatsApp): a Meta manda o "referral" com o título do anúncio. */
function anuncio(m: Record<string, unknown>): string {
  const r = m.referral as { headline?: string; body?: string; source_type?: string } | undefined;
  if (!r) return '';
  const t = String(r.headline ?? '').trim().slice(0, 120), b = String(r.body ?? '').trim().slice(0, 200);
  return `(o cliente chegou por um anúncio${t ? `: "${t}"` : ''}${b ? ` — ${b}` : ''}) `;
}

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
        } else if (type === 'audio') {
          const au = m.audio as { id?: string } | undefined;
          const ts = Number(m.timestamp);
          out.push({ wamid: String(m.id ?? uid('wa_')), from, name, text: anuncio(m) + '(o cliente mandou um áudio)', at: Number.isFinite(ts) && ts > 0 ? nowISO(new Date(ts * 1000)) : nowISO(), audio: au?.id ? String(au.id) : undefined });
          continue;
        }
        else if (type === 'image') {
          const img = m.image as { caption?: string; id?: string } | undefined;
          text = anuncio(m) + (img?.caption ? String(img.caption) : '(o cliente mandou uma foto)');
          const ts = Number(m.timestamp);
          out.push({ wamid: String(m.id ?? uid('wa_')), from, name, text, at: Number.isFinite(ts) && ts > 0 ? nowISO(new Date(ts * 1000)) : nowISO(), midia: img?.id ? String(img.id) : undefined });
          continue;
        } else if (type === 'document' || type === 'video' || type === 'sticker') {
          const cap = (m[type] as { caption?: string })?.caption;
          text = `(o cliente mandou ${type === 'document' ? 'um documento' : type === 'video' ? 'um vídeo' : 'uma figurinha'}${cap ? `: "${cap}"` : ''})`;
        } else if (type === 'location') text = '(o cliente mandou uma localização)';
        else continue;
        text = anuncio(m) + text;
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

export function registerWhatsApp(router: Router, deps: Deps, atendimento: Atendimento) {
  const { config, db, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS wa_media (key TEXT PRIMARY KEY, media_id TEXT NOT NULL, at TEXT NOT NULL)');
  const pronto = () => !!(config.whatsapp.token && config.whatsapp.phoneId);
  const auth = () => ({ Authorization: `Bearer ${config.whatsapp.token}` });

  async function postMessage(payload: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
    if (!pronto()) return { ok: false, message: 'WhatsApp não configurado no servidor.' };
    try {
      const r = await fetch(`${config.graphBase}/${config.whatsapp.phoneId}/messages`, {
        method: 'POST',
        headers: { ...auth(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
      });
      const data = await r.json().catch(() => ({})) as { messages?: { id: string }[] };
      if (!r.ok) return { ok: false, message: friendlyWaError(data as never, r.status) };
      return { ok: true, id: data.messages?.[0]?.id ?? '' };
    } catch (e) {
      return { ok: false, message: `Sem conexão com o WhatsApp (${(e as Error).message}).` };
    }
  }

  const sendText = (to: string, text: string) => postMessage({ to: normPhone(to), type: 'text', text: { preview_url: false, body: text } });

  /**
   * Foto do catálogo: sobe o arquivo para a Meta (POST /{phone-id}/media) e envia pelo id, como recomenda a
   * documentação oficial. O id vale 30 dias; guardamos por 29 para não subir a mesma foto toda hora.
   */
  async function uploadMedia(key: string): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
    const cache = db.prepare('SELECT media_id, at FROM wa_media WHERE key = ?').get(key) as { media_id: string; at: string } | undefined;
    if (cache && Date.now() - Date.parse(cache.at) < 29 * 86_400_000) return { ok: true, id: cache.media_id };
    const row = db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(key) as { mime: string; bytes: Uint8Array } | undefined;
    if (!row) return { ok: false, message: 'a foto ainda não chegou ao servidor.' };
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(row.mime)) return { ok: false, message: 'o WhatsApp só aceita fotos JPG, PNG ou WEBP.' };
    if (row.bytes.length > 5 * 1024 * 1024) return { ok: false, message: 'a foto passa de 5 MB (limite do WhatsApp). Cadastre de novo pelo app, que reduz o tamanho.' };
    try {
      const fd = new FormData();
      fd.append('messaging_product', 'whatsapp');
      fd.append('type', row.mime);
      fd.append('file', new Blob([Buffer.from(row.bytes)], { type: row.mime }), row.mime === 'image/png' ? 'foto.png' : row.mime === 'image/webp' ? 'foto.webp' : 'foto.jpg');
      const r = await fetch(`${config.graphBase}/${config.whatsapp.phoneId}/media`, { method: 'POST', headers: auth(), body: fd });
      const data = await r.json().catch(() => ({})) as { id?: string };
      if (!r.ok || !data.id) return { ok: false, message: friendlyWaError(data as never, r.status) };
      db.prepare('INSERT INTO wa_media (key, media_id, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET media_id = excluded.media_id, at = excluded.at').run(key, data.id, new Date().toISOString());
      return { ok: true, id: data.id };
    } catch (e) {
      return { ok: false, message: `Sem conexão com o WhatsApp (${(e as Error).message}).` };
    }
  }

  async function sendImage(to: string, foto: FotoParaEnviar) {
    const up = await uploadMedia(foto.key);
    if (!up.ok) return up;
    const r = await postMessage({ to: normPhone(to), type: 'image', image: { id: up.id, ...(foto.legenda ? { caption: foto.legenda.slice(0, 1024) } : {}) } });
    // id expirado/removido pela Meta: sobe de novo uma vez
    if (!r.ok && /media|mídia|expired|expirad/i.test(r.message)) {
      db.prepare('DELETE FROM wa_media WHERE key = ?').run(foto.key);
      const up2 = await uploadMedia(foto.key);
      if (!up2.ok) return up2;
      return postMessage({ to: normPhone(to), type: 'image', image: { id: up2.id, ...(foto.legenda ? { caption: foto.legenda.slice(0, 1024) } : {}) } });
    }
    return r;
  }

  atendimento.registrarCanal('whatsapp', {
    pronto,
    enviarTexto: (conv, text) => sendText(conv.phone, text),
    enviarFoto: (conv, foto) => sendImage(conv.phone, foto),
  });

  /** Baixa a foto que o cliente mandou (GET /{media-id} → url → download com o token) e guarda no servidor. */
  async function baixarMidia(mediaId: string): Promise<string | null> {
    try {
      const meta = await fetch(`${config.graphBase}/${encodeURIComponent(mediaId)}`, { headers: auth() });
      const info = await meta.json().catch(() => ({})) as { url?: string; mime_type?: string };
      if (!meta.ok || !info.url) return null;
      const r = await fetch(info.url, { headers: auth() });
      if (!r.ok) return null;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (!bytes.length || bytes.length > 16 * 1024 * 1024) return null;
      const mime = (r.headers.get('content-type') || info.mime_type || 'image/jpeg').split(';')[0].trim();
      const key = `wa_in_${mediaId.replace(/[^\w-]/g, '').slice(0, 60)}`;
      db.prepare('INSERT INTO blobs (key, mime, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO NOTHING').run(key, mime, bytes, new Date().toISOString());
      return key;
    } catch (e) {
      log('whatsapp', `Não consegui baixar a foto do cliente (${(e as Error).message}).`);
      return null;
    }
  }

  /** Guarda a mensagem na conversa certa e, se o Joe estiver no automático, agenda a resposta. */
  function ingest(m: Inbound): string | null {
    const seen = db.prepare('INSERT OR IGNORE INTO wa_seen (wamid, at) VALUES (?, ?)').run(m.wamid, nowISO());
    if (Number(seen.changes) === 0) return null; // a Meta reenviou: já processada
    let convId: string | null = null;
    let reply = false;
    const msgId = `wa_${m.wamid}`;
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
      conv = { ...conv, messages: [...conv.messages, { id: msgId, from: 'cliente', text: m.text, at: m.at }], unread: (conv.unread || 0) + 1, updatedAt: nowISO() };
      upsertConversation(d, conv);
      convId = conv.id;
      // o pedido de ajuda (needsHuman) é só um alerta: quem para o Joe é o dono, desligando o piloto automático
      reply = conv.autopilot && canaisJoe(deps).whatsapp;
    });
    if (!st) {
      log('whatsapp', `Mensagem de ${m.from} recebida, mas o app ainda não sincronizou os dados da empresa com o servidor.`);
      return null;
    }
    const id = convId as string | null;
    if (m.audio && id) {
      // áudio: baixa, transcreve e só então o Joe responde (já entendendo o que o cliente falou)
      void (async () => {
        const key = await baixarMidia(m.audio!);
        const row = key ? db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(key) as { mime: string; bytes: Uint8Array } | undefined : undefined;
        const texto = row ? await transcrever(deps, row.bytes, row.mime) : null;
        mutateState(db, (d) => {
          const c = findConversation(d, id);
          if (!c) return false;
          upsertConversation(d, { ...c, messages: c.messages.map((x) => (x.id === msgId ? { ...x, text: texto ? `${x.text.replace('(o cliente mandou um áudio)', '')}🎤 (áudio) ${texto}` : x.text.replace('(o cliente mandou um áudio)', AVISO_SEM_AUDIO) } : x)) });
        });
        if (reply) atendimento.schedule(id);
      })();
    } else if (m.midia && id) {
      // primeiro baixa a foto (o Joe precisa ver), depois responde
      void baixarMidia(m.midia).then((key) => {
        if (key) mutateState(db, (d) => {
          const c = findConversation(d, id);
          if (!c) return false;
          upsertConversation(d, { ...c, messages: c.messages.map((x) => (x.id === msgId ? { ...x, imagem: key } : x)) });
        });
        if (reply) atendimento.schedule(id);
      });
    } else if (reply && id) atendimento.schedule(id);
    return id;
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
    void atendimento.respond(params.convId);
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

  return { ingest, respond: atendimento.respond, sendImage };
}
