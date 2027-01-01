import { AVISO_SEM_AUDIO, transcrever } from './transcricao.ts';
import { nomeSeguro } from '../src/lib/promessas.ts';
import { notificar } from './push.ts';
// Joe no Instagram: responde o Direct (DM) e os comentários dos posts, com o app fechado.
// Tudo conforme a documentação oficial da Meta (Instagram Platform):
//  - webhook: GET com hub.challenge; POST assinado (X-Hub-Signature-256) com os campos "messages" e "comments"
//  - Direct: POST /me/messages { recipient: { id: IGSID }, message: { text } } (texto até 1000 bytes)
//  - foto no Direct: message.attachments [{ type: 'image', payload: { url } }] (a Meta baixa por link público)
//  - comentário: POST /{comment-id}/replies { message }
//  - resposta privada: POST /me/messages { recipient: { comment_id }, message: { text } } (1 vez, até 7 dias)
import { createHash, randomBytes } from 'node:crypto';
import { trazerDeVolta } from './arquivo.ts';
import type { ComentarioIG, Conversation } from '../src/store/types';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { canaisJoe, type Atendimento, type Envio } from './atendimento.ts';
import { igBase, igWebhook } from './config.ts';
import { addActivity, upsertConversation, view } from './docops.ts';
import { HttpError, readJson, readRaw, safeEqual, send, type Router } from './http.ts';
import { joeComentario, type FotoParaEnviar } from './joe.ts';
import { mutateState, readState } from './state.ts';
import { verifySignature } from './whatsapp.ts';

export interface DmIn { mid: string; igsid: string; text: string; at: string; fotos: string[]; audios?: string[] }
export interface ComentarioIn { commentId: string; fromId: string; username: string; text: string; mediaId: string; parentId: string; contaId: string }

const tsIso = (t: unknown) => {
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return nowISO();
  return nowISO(new Date(n < 1e12 ? n * 1000 : n)); // a Meta manda em segundos ou milissegundos
};

/** Lê o webhook do Instagram (os dois formatos de login: Instagram e Facebook). */
export function parseInstagram(body: unknown): { dms: DmIn[]; comentarios: ComentarioIn[] } {
  const dms: DmIn[] = [];
  const comentarios: ComentarioIn[] = [];
  const b = body as { object?: string; entry?: unknown[] };
  if (b?.object !== 'instagram') return { dms, comentarios };
  for (const e of (b.entry ?? []) as Record<string, unknown>[]) {
    const conta = String(e.id ?? '');
    for (const ev of (e.messaging ?? []) as Record<string, unknown>[]) {
      const sender = String((ev.sender as { id?: string })?.id ?? '');
      const msg = ev.message as { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; is_self?: boolean; is_unsupported?: boolean; attachments?: { type?: string; payload?: { url?: string } }[]; quick_reply?: { payload?: string } } | undefined;
      const postback = ev.postback as { mid?: string; title?: string } | undefined;
      if (!sender || sender === conta) continue; // mensagem enviada pela própria empresa (eco)
      if (msg) {
        if (msg.is_echo || msg.is_deleted || msg.is_self) continue;
        const fotos = (msg.attachments ?? []).filter((a) => a.type === 'image' && a.payload?.url).map((a) => String(a.payload!.url));
        const audios = (msg.attachments ?? []).filter((a) => a.type === 'audio' && a.payload?.url).map((a) => String(a.payload!.url));
        const outros = (msg.attachments ?? []).filter((a) => a.type !== 'image').map((a) => a.type);
        let text = String(msg.text ?? '').trim();
        if (!text && fotos.length) text = '(o cliente mandou uma foto)';
        if (!text && outros.length) text = outros.some((t) => t === 'audio') ? '(o cliente mandou um áudio)' : `(o cliente compartilhou ${outros.some((t) => /reel|post|share|media/.test(String(t))) ? 'um post' : 'um arquivo'})`;
        if (!text && msg.is_unsupported) text = '(o cliente mandou algo que o Instagram não repassa; peça para escrever)';
        if (!text) continue;
        const ad = (msg as { referral?: { ads_context_data?: { ad_title?: string } } }).referral?.ads_context_data?.ad_title;
        if ((msg as { referral?: unknown }).referral) text = `(o cliente chegou por um anúncio${ad ? `: "${String(ad).slice(0, 120)}"` : ''}) ${text}`;
        dms.push({ mid: String(msg.mid ?? uid('igm_')), igsid: sender, text, at: tsIso(ev.timestamp), fotos, ...(audios.length ? { audios } : {}) });
      } else if (postback?.title) {
        dms.push({ mid: String(postback.mid ?? uid('igm_')), igsid: sender, text: String(postback.title), at: tsIso(ev.timestamp), fotos: [] });
      }
    }
    // comentários: "changes" (login do Facebook) ou field/value direto na entrada (login do Instagram)
    const changes = [...((e.changes ?? []) as Record<string, unknown>[]), ...(e.field ? [{ field: e.field, value: e.value }] : [])];
    for (const ch of changes) {
      if (ch.field !== 'comments') continue; // live_comments: não respondemos durante lives
      const v = (ch.value ?? {}) as { id?: string; comment_id?: string; text?: string; parent_id?: string; from?: { id?: string; username?: string }; media?: { id?: string } };
      const commentId = String(v.id ?? v.comment_id ?? '');
      if (!commentId) continue;
      comentarios.push({ commentId, fromId: String(v.from?.id ?? ''), username: String(v.from?.username ?? ''), text: String(v.text ?? '').trim(), mediaId: String(v.media?.id ?? ''), parentId: String(v.parent_id ?? ''), contaId: conta });
    }
  }
  return { dms, comentarios };
}

/** Divide em pedaços de até 1000 bytes (limite do Direct), sem cortar palavras. */
export function partesDm(text: string, max = 1000): string[] {
  const out: string[] = [];
  let atual = '';
  for (const palavra of text.split(/(\s+)/)) {
    if (Buffer.byteLength(atual + palavra) > max && atual.trim()) { out.push(atual.trim()); atual = palavra.trimStart(); }
    else atual += palavra;
    while (Buffer.byteLength(atual) > max) { // palavra gigante (link)
      let n = max;
      while (Buffer.byteLength(atual.slice(0, n)) > max) n--;
      out.push(atual.slice(0, n)); atual = atual.slice(n);
    }
  }
  if (atual.trim()) out.push(atual.trim());
  return out;
}

export function friendlyIgError(data: { error?: { code?: number; error_subcode?: number; message?: string; error_user_msg?: string } }, status: number): string {
  const e = data.error;
  if (e?.code === 190) return 'O token do Instagram expirou ou é inválido. Gere um novo e cole em Conexões › Instagram.';
  if (e?.code === 10 || e?.error_subcode === 2534022) return 'Passou o prazo que o Instagram dá para responder (24 horas desde a última mensagem do cliente).';
  if (e?.code === 200 || e?.code === 3) return 'O app da Meta ainda não tem a permissão para isso (mensagens/comentários do Instagram). Confira no painel da Meta.';
  if (e?.code === 551) return 'Esta pessoa não está disponível para receber mensagens agora.';
  return e?.error_user_msg || e?.message || `Erro do Instagram (${status}).`;
}

export function registerInstagramDm(router: Router, deps: Deps, atendimento: Atendimento) {
  const { config, db, fetch, log } = deps;
  const pronto = () => !!(config.instagram.token && config.instagram.userId);
  const headers = () => ({ Authorization: `Bearer ${config.instagram.token}`, 'Content-Type': 'application/json' });

  async function post(path: string, payload: unknown): Promise<Envio> {
    if (!pronto()) return { ok: false, message: 'Instagram não configurado no servidor.' };
    try {
      const r = await fetch(`${igBase(config)}${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
      const data = await r.json().catch(() => ({})) as { message_id?: string; id?: string; error?: never };
      if (!r.ok || data.error) return { ok: false, message: friendlyIgError(data as never, r.status) };
      return { ok: true, id: String(data.message_id ?? data.id ?? '') };
    } catch (e) {
      return { ok: false, message: `Sem conexão com o Instagram (${(e as Error).message}).` };
    }
  }

  async function enviarTexto(igsid: string, text: string): Promise<Envio> {
    let last: Envio = { ok: false, message: 'Mensagem vazia.' };
    for (const parte of partesDm(text)) {
      last = await post('/me/messages', { recipient: { id: igsid }, message: { text: parte } });
      if (!last.ok) return last;
    }
    return last;
  }

  /** Foto no Direct: a Meta baixa por um link público, então publicamos uma cópia em /media/<id> (some em 3 dias). */
  async function enviarFoto(igsid: string, foto: FotoParaEnviar): Promise<Envio> {
    if (!config.publicUrl) return { ok: false, message: 'Defina o endereço público do servidor (PUBLIC_URL): o Instagram baixa a foto por link.' };
    const row = db.prepare('SELECT mime, bytes FROM blobs WHERE key = ?').get(foto.key) as { mime: string; bytes: Uint8Array } | undefined;
    if (!row) return { ok: false, message: 'a foto ainda não chegou ao servidor.' };
    if (!['image/jpeg', 'image/png'].includes(row.mime)) return { ok: false, message: 'o Direct só aceita fotos JPG ou PNG.' };
    if (row.bytes.length > 8 * 1024 * 1024) return { ok: false, message: 'a foto passa de 8 MB (limite do Instagram).' };
    const mediaId = `dm${randomBytes(18).toString('hex')}`;
    db.prepare('INSERT INTO media (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)').run(mediaId, row.mime, row.bytes, new Date().toISOString());
    const r = await post('/me/messages', { recipient: { id: igsid }, message: { attachments: [{ type: 'image', payload: { url: `${config.publicUrl}/media/${mediaId}.${row.mime === 'image/png' ? 'png' : 'jpg'}` } }] } });
    if (r.ok && foto.legenda) return enviarTexto(igsid, foto.legenda);
    return r;
  }

  atendimento.registrarCanal('instagram', {
    pronto,
    enviarTexto: (conv: Conversation, text: string) => (conv.igsid ? enviarTexto(conv.igsid, text) : Promise.resolve({ ok: false as const, message: 'Conversa sem o identificador do Instagram.' })),
    enviarFoto: (conv: Conversation, foto: FotoParaEnviar) => (conv.igsid ? enviarFoto(conv.igsid, foto) : Promise.resolve({ ok: false as const, message: 'Conversa sem o identificador do Instagram.' })),
  });

  async function perfil(igsid: string): Promise<{ nome: string; user: string }> {
    try {
      const r = await fetch(`${igBase(config)}/${encodeURIComponent(igsid)}?fields=name,username`, { headers: { Authorization: `Bearer ${config.instagram.token}` } });
      const d = await r.json().catch(() => ({})) as { name?: string; username?: string };
      if (!r.ok) return { nome: '', user: '' };
      return { nome: String(d.name ?? '').slice(0, 80), user: String(d.username ?? '').slice(0, 60) };
    } catch { return { nome: '', user: '' }; }
  }

  async function baixarFoto(url: string): Promise<string | null> {
    try {
      if (!/^https:\/\//.test(url)) return null;
      const r = await fetch(url);
      if (!r.ok) return null;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (!bytes.length || bytes.length > 16 * 1024 * 1024) return null;
      const mime = (r.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!mime.startsWith('image/')) return null;
      const key = `ig_in_${createHash('sha256').update(url).digest('hex').slice(0, 32)}`;
      db.prepare('INSERT INTO blobs (key, mime, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO NOTHING').run(key, mime, bytes, new Date().toISOString());
      return key;
    } catch { return null; }
  }

  const visto = (id: string) => Number(db.prepare('INSERT OR IGNORE INTO wa_seen (wamid, at) VALUES (?, ?)').run(id, nowISO()).changes) > 0;

  async function ingestDm(m: DmIn): Promise<string | null> {
    if (!visto(`igm_${m.mid}`)) return null; // a Meta reenviou
    const v0 = view(readState(db).data ?? {});
    const existente = v0.conversations.find((c) => c.channel === 'instagram' && c.igsid === m.igsid);
    const p = existente ? null : await perfil(m.igsid);
    const fotos: string[] = [];
    for (const url of m.fotos.slice(0, 3)) { const k = await baixarFoto(url); if (k) fotos.push(k); }
    // áudio no Direct: transcreve para o Joe entender (sem a chave do Google, ele pede para escrever)
    if (m.audios?.length) {
      let texto: string | null = null;
      try {
        const r = /^https:\/\//.test(m.audios[0]) ? await fetch(m.audios[0]) : null;
        if (r?.ok) texto = await transcrever(deps, new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type') || 'audio/mp4');
      } catch { texto = null; }
      m = { ...m, text: texto ? `🎤 (áudio) ${texto}` : m.text.replace('(o cliente mandou um áudio)', AVISO_SEM_AUDIO) };
    }
    let convId: string | null = null;
    let reply = false;
    const st = mutateState(db, (d) => {
      const v = view(d);
      let conv = v.conversations.find((c) => c.channel === 'instagram' && c.igsid === m.igsid) ?? trazerDeVolta(db, d, { user: m.igsid });
      if (!conv) {
        const nome = nomeSeguro(p?.nome) || (p?.user ? `@${p.user}` : 'Cliente do Instagram');
        conv = {
          id: uid('cv_'), contactName: nome, phone: '', messages: [], stage: 'novo', summary: '', interest: '',
          autopilot: true, unread: 0, updatedAt: m.at, needsHuman: false, channel: 'instagram', igsid: m.igsid, igUser: p?.user || undefined,
        };
        addActivity(d, 'joe', `Novo contato no Direct do Instagram: ${nome}.`, '#/agente/joe');
      }
      const novas = fotos.length
        ? fotos.map((k, i) => ({ id: `ig_${m.mid}${i ? `_${i}` : ''}`, from: 'cliente' as const, text: i === 0 ? m.text : '', at: m.at, imagem: k }))
        : [{ id: `ig_${m.mid}`, from: 'cliente' as const, text: m.text, at: m.at }];
      conv = { ...conv, messages: [...conv.messages, ...novas], unread: (conv.unread || 0) + 1, updatedAt: nowISO() };
      upsertConversation(d, conv);
      convId = conv.id;
      reply = conv.autopilot && canaisJoe(deps).instagramDm;
    });
    if (!st) { log('instagram', 'Mensagem do Direct recebida, mas o app ainda não sincronizou os dados da empresa com o servidor.'); return null; }
    if (reply && convId) atendimento.schedule(convId);
    return convId;
  }

  async function legendaDoPost(mediaId: string): Promise<string> {
    if (!mediaId) return '';
    const local = db.prepare('SELECT caption FROM ig_posts WHERE ig_media_id = ?').get(mediaId) as { caption: string } | undefined;
    if (local?.caption) return local.caption.slice(0, 600);
    try {
      const r = await fetch(`${igBase(config)}/${encodeURIComponent(mediaId)}?fields=caption`, { headers: { Authorization: `Bearer ${config.instagram.token}` } });
      const d = await r.json().catch(() => ({})) as { caption?: string };
      return r.ok ? String(d.caption ?? '').slice(0, 600) : '';
    } catch { return ''; }
  }

  function salvarComentario(c: ComentarioIG) {
    mutateState(db, (d) => {
      const list = ((d.comentarios ?? []) as ComentarioIG[]).filter((x) => x.id !== c.id);
      d.comentarios = [c, ...list].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300);
    });
  }

  async function ingestComentario(c: ComentarioIn): Promise<ComentarioIG | null> {
    // comentário da própria empresa (inclusive as respostas do Joe): nunca responde a si mesmo
    if (c.fromId && (c.fromId === c.contaId || c.fromId === config.instagram.userId)) return null;
    if (!visto(`igc_${c.commentId}`)) return null;
    if (!readState(db).data) { log('instagram', 'Comentário recebido, mas o app ainda não sincronizou os dados da empresa com o servidor.'); return null; }
    const reg: ComentarioIG = { id: `igc_${c.commentId}`, commentId: c.commentId, mediaId: c.mediaId, username: c.username, fromId: c.fromId, texto: c.text, at: nowISO(), status: 'pendente' };
    const canais = canaisJoe(deps);
    if (!canais.comentarios || !config.anthropic.key || !c.text) { salvarComentario(reg); return reg; }
    try {
      const dec = await joeComentario(deps, { username: c.username, texto: c.text, legendaPost: await legendaDoPost(c.mediaId), privadaPermitida: canais.respostaPrivada && !c.parentId && !!c.fromId });
      if (!dec) { salvarComentario({ ...reg, status: 'erro', erro: 'A inteligência não respondeu.' }); return reg; }
      if (dec.precisa_responsavel) void notificar(deps, '🙋 Comentário precisa de você', `@${c.username || 'cliente'}: ${c.text.slice(0, 140)}`);
      if (dec.precisa_responsavel) mutateState(db, (d) => { addActivity(d, 'joe', `Comentário de @${c.username || 'cliente'} precisa de você: ${dec.motivo || c.text.slice(0, 120)}`, '#/agente/joe'); });
      if (dec.acao === 'ignorar' || !dec.resposta_publica) { salvarComentario({ ...reg, status: 'ignorado', erro: dec.motivo || undefined }); return reg; }
      const pub = await post(`/${encodeURIComponent(c.commentId)}/replies`, { message: dec.resposta_publica });
      if (!pub.ok) { salvarComentario({ ...reg, status: 'erro', resposta: dec.resposta_publica, erro: pub.message }); log('instagram', `Não consegui responder o comentário: ${pub.message}`); return reg; }
      let privada: string | undefined;
      if (dec.mensagem_privada) {
        const pv = await post('/me/messages', { recipient: { comment_id: c.commentId }, message: { text: dec.mensagem_privada.slice(0, 900) } });
        if (pv.ok) {
          privada = dec.mensagem_privada;
          // abre a conversa do Direct já com a mensagem do Joe: quando a pessoa responder, ele continua daqui
          mutateState(db, (d) => {
            const v = view(d);
            const conv = v.conversations.find((x) => x.channel === 'instagram' && x.igsid === c.fromId);
            const msgs = [{ id: uid('m_'), from: 'cliente' as const, text: `(comentou no post: "${c.text.slice(0, 300)}")`, at: nowISO() }, { id: uid('m_'), from: 'agente' as const, text: dec.mensagem_privada, at: nowISO() }];
            if (conv) upsertConversation(d, { ...conv, messages: [...conv.messages, ...msgs], updatedAt: nowISO() });
            else upsertConversation(d, {
              id: uid('cv_'), contactName: c.username ? `@${c.username}` : 'Cliente do Instagram', phone: '', messages: msgs, stage: 'novo', summary: '', interest: '',
              autopilot: true, unread: 0, updatedAt: nowISO(), needsHuman: false, channel: 'instagram', igsid: c.fromId, igUser: c.username || undefined,
            });
          });
        } else log('instagram', `Resposta privada não enviada: ${pv.message}`);
      }
      const fim: ComentarioIG = { ...reg, status: 'respondido', resposta: dec.resposta_publica, privada };
      salvarComentario(fim);
      mutateState(db, (d) => { addActivity(d, 'joe', `Joe respondeu o comentário de @${c.username || 'cliente'}${privada ? ' e chamou no Direct' : ''}.`, '#/agente/joe'); });
      return fim;
    } catch (e) {
      salvarComentario({ ...reg, status: 'erro', erro: (e as Error).message.slice(0, 200) });
      log('instagram', `Erro ao responder comentário: ${(e as Error).message}`);
      return reg;
    }
  }

  // ------------------- rotas -------------------
  router.add('GET', '/webhooks/instagram', ({ res, url }) => {
    const { verifyToken } = igWebhook(config);
    const token = url.searchParams.get('hub.verify_token') ?? '';
    if (url.searchParams.get('hub.mode') === 'subscribe' && verifyToken && safeEqual(token, verifyToken)) {
      log('instagram', 'Webhook do Instagram verificado pela Meta.');
      return send(res, 200, url.searchParams.get('hub.challenge') ?? '');
    }
    throw new HttpError(403, 'Token de verificação inválido.');
  }, { auth: false });

  const fila: Promise<unknown>[] = [];
  router.add('POST', '/webhooks/instagram', async ({ req, res }) => {
    const raw = await readRaw(req, 2 * 1024 * 1024);
    const sig = req.headers['x-hub-signature-256'];
    if (!verifySignature(raw, Array.isArray(sig) ? sig[0] : sig, igWebhook(config).appSecret)) {
      log('instagram', 'Webhook do Instagram recusado: assinatura inválida (confira o segredo do app).');
      throw new HttpError(401, 'Assinatura inválida.');
    }
    send(res, 200, { ok: true }); // a Meta exige resposta rápida
    let body: unknown;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
    const { dms, comentarios } = parseInstagram(body);
    for (const m of dms) fila.push(ingestDm(m).catch((e) => log('instagram', `Erro no Direct: ${(e as Error).message}`)));
    for (const c of comentarios) fila.push(ingestComentario(c));
  }, { auth: false });

  // o dono (ou o app) responde no Direct à mão
  router.add('POST', '/api/instagram/dm/send', async ({ req, res }) => {
    const b = await readJson<{ igsid?: string; text?: string }>(req);
    if (!b.igsid || !b.text?.trim()) throw new HttpError(400, 'Informe a conversa e a mensagem.');
    const r = await enviarTexto(b.igsid, b.text.trim().slice(0, 4000));
    if (!r.ok) throw new HttpError(502, r.message);
    send(res, 200, r);
  });

  // o dono responde um comentário à mão (ou refaz um que deu erro)
  router.add('POST', '/api/instagram/comentarios/:commentId/responder', async ({ req, res, params }) => {
    const b = await readJson<{ texto?: string }>(req);
    const texto = (b.texto ?? '').trim();
    if (!texto || texto.length > 300) throw new HttpError(400, 'Escreva a resposta (até 300 caracteres).');
    const r = await post(`/${encodeURIComponent(params.commentId)}/replies`, { message: texto });
    if (!r.ok) throw new HttpError(502, r.message);
    mutateState(db, (d) => {
      const list = (d.comentarios ?? []) as ComentarioIG[];
      d.comentarios = list.map((x) => (x.commentId === params.commentId ? { ...x, status: 'respondido' as const, resposta: texto, erro: undefined } : x));
    });
    send(res, 200, { ok: true });
  });

  // liga as notificações de Direct e comentários desta conta (login do Instagram), conforme a doc oficial
  router.add('POST', '/api/instagram/notificacoes', async ({ res }) => {
    if (!pronto()) throw new HttpError(503, 'Instagram não configurado no servidor (token e ID da conta).');
    if (!config.instagram.token.startsWith('IG')) throw new HttpError(400, 'Com token de Página do Facebook, ative as notificações (comments e messages) no painel da Meta, em Webhooks.');
    const r = await fetch(`${igBase(config)}/${encodeURIComponent(config.instagram.userId)}/subscribed_apps?subscribed_fields=comments,messages`, { method: 'POST', headers: { Authorization: `Bearer ${config.instagram.token}` } })
      .catch((e: Error) => { throw new HttpError(502, `Sem conexão com o Instagram (${e.message}).`); });
    const d = await r.json().catch(() => ({})) as { success?: boolean };
    if (!r.ok || !d.success) throw new HttpError(502, friendlyIgError(d as never, r.status));
    log('instagram', 'Notificações de Direct e comentários ligadas.');
    send(res, 200, { ok: true });
  });

  // limpa as cópias públicas das fotos do Direct depois de 3 dias
  function limpar() {
    db.prepare("DELETE FROM media WHERE id LIKE 'dm%' AND created_at < ?").run(new Date(Date.now() - 3 * 86_400_000).toISOString());
  }

  return { ingestDm, ingestComentario, limpar, pendentes: () => Promise.all(fila.splice(0)) };
}
