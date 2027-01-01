// WhatsApp Business (API oficial da Meta): recebe mensagens por webhook e responde pelo servidor.
// Assim o Joe atende mesmo com o app fechado.
import { nomeSeguro } from '../src/lib/promessas.ts';
import { registerModelos } from './wamodelos.ts';
import { trazerDeVolta } from './arquivo.ts';
import type { ModeloId } from '../src/lib/rotinaJoe.ts';
import { createHmac } from 'node:crypto';
import { AVISO_SEM_AUDIO, transcrever } from './transcricao.ts';
import type { Conversation } from '../src/store/types';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { addActivity, findConversation, normPhone, samePhone, upsertConversation, view } from './docops.ts';
import { mostrarFone } from '../src/lib/telefone.ts';
import { HttpError, readJson, readRaw, safeEqual, send, type Router } from './http.ts';
import type { Atendimento } from './atendimento.ts';
import { canaisJoe } from './atendimento.ts';
import type { FotoParaEnviar } from './joe.ts';
import { mutateState, readState } from './state.ts';
import { notificar } from './push.ts';
import { chamarMeta, friendlyWaError, partesDoTexto, pediuParaParar } from './wameta.ts';
import { registerConexao } from './waconexao.ts';
import type { Chave } from './credenciais.ts';

export { friendlyWaError };

export interface Inbound { wamid: string; /** telefone (vazio quando a pessoa usa nome de usuário e esconde o número) */ from: string; /** código da pessoa na Meta (BSUID): vem sempre, mesmo sem telefone */ user?: string; name: string; text: string; at: string; /** foto que o cliente mandou (id da mídia na Meta) */ midia?: string; /** áudio que o cliente mandou (id da mídia na Meta) */ audio?: string }

/** Cliente que chegou por anúncio (Click-to-WhatsApp): a Meta manda o "referral" com o título do anúncio. */
function anuncio(m: Record<string, unknown>): string {
  const r = m.referral as { headline?: string; body?: string; source_type?: string } | undefined;
  if (!r) return '';
  const t = String(r.headline ?? '').trim().slice(0, 120), b = String(r.body ?? '').trim().slice(0, 200);
  return `(o cliente chegou por um anúncio${t ? `: "${t}"` : ''}${b ? ` — ${b}` : ''}) `;
}

/** só os objetos de uma lista: um item torto no pacote não pode derrubar as mensagens boas que vieram junto */
const itens = <T>(x: unknown): T[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === 'object') as T[] : []);

/** Extrai as mensagens do formato de webhook da Meta (ignora confirmações de entrega/leitura). */
export function parseWebhook(body: unknown, phoneId = ''): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of itens<{ changes?: unknown }>((body as { entry?: unknown })?.entry)) {
    for (const change of itens<{ value?: Record<string, unknown> }>(entry.changes)) {
      const value = change.value ?? {};
      // a mesma conta pode ter outros números: o Joe só atende o número que foi conectado
      const para = String((value.metadata as { phone_number_id?: string } | undefined)?.phone_number_id ?? '');
      if (phoneId && para && para !== phoneId) continue;
      const contacts = itens<{ wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } }>(value.contacts);
      for (const m of itens<Record<string, unknown>>(value.messages)) {
        if (m.group_id) continue; // grupo: o Joe só fala em conversa individual
        const de = String(m.from ?? '').replace(/\D/g, ''), from = de && !de.startsWith('55') ? `+${de}` : de, user = String(m.from_user_id ?? '');
        if (!from && !user) continue; // de fora do Brasil fica com o "+": assim a resposta volta para o país certo
        const contato = contacts.find((c) => (de && c.wa_id === de) || (user && c.user_id === user));
        const name = contato?.profile?.name || (contato?.profile?.username ? `@${contato.profile.username}` : '');
        const type = String(m.type ?? '');
        const ts = Number(m.timestamp);
        const base = { wamid: String(m.id ?? uid('wa_')), from, ...(user ? { user } : {}), name, at: Number.isFinite(ts) && ts > 0 ? nowISO(new Date(ts * 1000)) : nowISO() };
        const media = (m[type] ?? {}) as { id?: string; caption?: string };
        let text = '';
        let extra: Pick<Inbound, 'midia' | 'audio'> = {};
        if (type === 'text') text = String((m.text as { body?: string })?.body ?? '');
        else if (type === 'button') text = String((m.button as { text?: string })?.text ?? '');
        else if (type === 'interactive') {
          const it = m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } };
          text = it?.button_reply?.title ?? it?.list_reply?.title ?? '(o cliente respondeu um formulário)';
        } else if (type === 'audio') {
          text = '(o cliente mandou um áudio)';
          extra = { audio: media.id ? String(media.id) : undefined };
        } else if (type === 'image') {
          text = media.caption ? String(media.caption) : '(o cliente mandou uma foto)';
          extra = { midia: media.id ? String(media.id) : undefined };
        } else if (type === 'document' || type === 'video' || type === 'sticker') {
          text = `(o cliente mandou ${type === 'document' ? 'um documento' : type === 'video' ? 'um vídeo' : 'uma figurinha'}${media.caption ? `: "${media.caption}"` : ''})`;
        } else if (type === 'location') text = '(o cliente mandou uma localização)';
        else if (type === 'contacts') {
          const c = itens<{ name?: { formatted_name?: string }; phones?: { phone?: string }[] }>(m.contacts)[0];
          text = `(o cliente mandou um contato${c?.name?.formatted_name ? `: ${c.name.formatted_name}` : ''}${c?.phones?.[0]?.phone ? ` ${c.phones[0].phone}` : ''})`;
        } else if (type === 'order') {
          const n = ((m.order as { product_items?: unknown[] })?.product_items ?? []).length;
          text = `(o cliente mandou um pedido pelo carrinho do WhatsApp${n ? ` com ${n} ${n === 1 ? 'item' : 'itens'}` : ''}; confirme com ele o que deseja)`;
        } else if (type === 'unsupported') text = '(o cliente mandou algo que o WhatsApp não deixa abrir aqui; peça para ele escrever)';
        else continue; // reação, mensagem apagada, aviso do sistema: não pede resposta
        if (!text.trim()) continue;
        out.push({ ...base, text: anuncio(m) + text, ...extra });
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

export function registerWhatsApp(router: Router, deps: Deps, atendimento: Atendimento, salvarChaves: (pares: [Chave, string][]) => void) {
  const { config, db, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS wa_media (key TEXT PRIMARY KEY, media_id TEXT NOT NULL, at TEXT NOT NULL)');
  // mensagens que chegaram antes de o app mandar os dados da empresa: ficam guardadas e são atendidas depois
  db.exec('CREATE TABLE IF NOT EXISTS wa_fila (wamid TEXT PRIMARY KEY, dados TEXT NOT NULL, at TEXT NOT NULL)');
  const conexao = registerConexao(router, deps, salvarChaves);
  let ouvinte: (convId: string, texto: string) => void = () => undefined;
  const pronto = () => !!(config.whatsapp.token && config.whatsapp.phoneId);
  const auth = () => ({ Authorization: `Bearer ${config.whatsapp.token}` });

  type Destino = Pick<Conversation, 'phone' | 'waUser'> & { id?: string };
  /** Telefone quando existe; senão, o código da pessoa (quem usa nome de usuário no WhatsApp pode esconder o número). */
  const destino = (c: Destino) => (c.phone ? { to: normPhone(c.phone) } : { recipient: c.waUser ?? '' });

  async function postMessage(c: Destino, payload: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
    if (!pronto()) return { ok: false, message: 'WhatsApp não configurado no servidor.' };
    if (!c.phone && !c.waUser) return { ok: false, message: 'Esta conversa não tem um número de WhatsApp.' };
    const r = await chamarMeta<{ messages?: { id: string }[] }>(fetch, `${config.graphBase}/${config.whatsapp.phoneId}/messages`, config.whatsapp.token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, tentativas: 3,
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...destino(c), ...payload }),
    });
    if (!r.ok) { conexao.erroDeEnvio(r.erro.code, r.mensagem); return { ok: false, message: r.mensagem }; }
    const id = r.data.messages?.[0]?.id ?? '';
    conexao.registrarEnvio(id, c.id);
    conexao.respondeu();
    return { ok: true, id };
  }

  async function sendText(c: Destino, text: string) {
    let r: Awaited<ReturnType<typeof postMessage>> = { ok: false, message: 'Mensagem vazia.' };
    for (const body of partesDoTexto(text)) {
      r = await postMessage(c, { type: 'text', text: { preview_url: false, body } });
      if (!r.ok) return r;
    }
    return r;
  }

  const modelos = registerModelos(router, deps, conexao.conta, pronto);
  /** mensagem que segue um modelo aprovado: a única que a Meta entrega depois de 24 horas de silêncio */
  const enviarModelo = (c: Destino, id: ModeloId, campos: string[]) => postMessage(c, { type: 'template', template: { name: id, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: campos.map((text) => ({ type: 'text', text })) }] } });

  /** Marca como lida e mostra "digitando…" para o cliente enquanto o Joe pensa. É só um capricho: se falhar, segue. */
  function digitando(conv: Conversation) {
    const ultima = [...conv.messages].reverse().find((m) => m.from === 'cliente' && m.id.startsWith('wa_wamid'));
    if (!ultima || !pronto()) return;
    void chamarMeta(fetch, `${config.graphBase}/${config.whatsapp.phoneId}/messages`, config.whatsapp.token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, limiteMs: 8000,
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: ultima.id.slice(3), typing_indicator: { type: 'text' } }),
    });
  }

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
      const r = await fetch(`${config.graphBase}/${config.whatsapp.phoneId}/media`, { method: 'POST', headers: auth(), body: fd, signal: AbortSignal.timeout(40_000) });
      const data = await r.json().catch(() => ({})) as { id?: string };
      if (!r.ok || !data.id) return { ok: false, message: friendlyWaError(data as never, r.status) };
      db.prepare('INSERT INTO wa_media (key, media_id, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET media_id = excluded.media_id, at = excluded.at').run(key, data.id, new Date().toISOString());
      return { ok: true, id: data.id };
    } catch (e) {
      return { ok: false, message: `Sem conexão com o WhatsApp (${(e as Error).message}).` };
    }
  }

  async function sendImage(to: Destino, foto: FotoParaEnviar) {
    const up = await uploadMedia(foto.key);
    if (!up.ok) return up;
    const r = await postMessage(to, { type: 'image', image: { id: up.id, ...(foto.legenda ? { caption: foto.legenda.slice(0, 1024) } : {}) } });
    // id expirado/removido pela Meta: sobe de novo uma vez
    if (!r.ok && /media|mídia|expired|expirad/i.test(r.message)) {
      db.prepare('DELETE FROM wa_media WHERE key = ?').run(foto.key);
      const up2 = await uploadMedia(foto.key);
      if (!up2.ok) return up2;
      return postMessage(to, { type: 'image', image: { id: up2.id, ...(foto.legenda ? { caption: foto.legenda.slice(0, 1024) } : {}) } });
    }
    return r;
  }

  atendimento.registrarCanal('whatsapp', {
    pronto,
    enviarTexto: (conv, text) => sendText(conv, text),
    enviarFoto: (conv, foto) => sendImage(conv, foto),
    digitando,
    cautela: conexao.cautela,
  });

  /** Baixa a foto que o cliente mandou (GET /{media-id} → url → download com o token) e guarda no servidor. */
  async function baixarMidia(mediaId: string): Promise<string | null> {
    try {
      const meta = await fetch(`${config.graphBase}/${encodeURIComponent(mediaId)}`, { headers: auth(), signal: AbortSignal.timeout(20_000) });
      const info = await meta.json().catch(() => ({})) as { url?: string; mime_type?: string };
      if (!meta.ok || !info.url) return null;
      const r = await fetch(info.url, { headers: auth(), signal: AbortSignal.timeout(40_000) });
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
    if (!readState(db).data) {
      db.prepare('INSERT OR IGNORE INTO wa_fila (wamid, dados, at) VALUES (?, ?, ?)').run(m.wamid, JSON.stringify(m), new Date().toISOString());
      log('whatsapp', 'Mensagem guardada: ela será atendida assim que o app terminar a configuração da empresa.');
      return null;
    }
    const seen = db.prepare('INSERT OR IGNORE INTO wa_seen (wamid, at) VALUES (?, ?)').run(m.wamid, nowISO());
    if (Number(seen.changes) === 0) return null; // a Meta reenviou: já processada
    const parar = pediuParaParar(m.text);
    let convId: string | null = null;
    let reply = false;
    const msgId = `wa_${m.wamid}`;
    const st = mutateState(db, (d) => {
      const v = view(d);
      let conv: Conversation | undefined = v.conversations.find((c) => c.channel === 'whatsapp' && ((m.user && c.waUser === m.user) || samePhone(c.phone, m.from))) ?? trazerDeVolta(db, d, { phone: m.from, user: m.user });
      if (!conv) {
        conv = {
          id: uid('cv_'), contactName: nomeSeguro(m.name) || (m.from ? mostrarFone(m.from) : 'Cliente do WhatsApp'), phone: m.from, messages: [], stage: 'novo', summary: '', interest: '',
          autopilot: true, unread: 0, updatedAt: m.at, needsHuman: false, channel: 'whatsapp',
        };
        addActivity(d, 'joe', `Novo contato no WhatsApp: ${conv.contactName}.`, '#/agente/joe');
      }
      // pediu para parar: o Joe confirma uma vez e fica quieto por 1 hora; e nunca mais puxa conversa com essa pessoa
      const quieto = !parar && !!conv.parouEm && Date.now() - Date.parse(conv.parouEm) < 3600_000;
      conv = {
        ...conv, phone: conv.phone || m.from, ...(m.user ? { waUser: m.user } : {}), ...(parar ? { parouEm: nowISO() } : {}),
        messages: [...conv.messages, { id: msgId, from: 'cliente', text: m.text, at: m.at }], unread: (conv.unread || 0) + 1, updatedAt: nowISO(),
      };
      if (parar) addActivity(d, 'joe', `${conv.contactName} pediu para não receber mais mensagens. O Joe não vai mais puxar conversa.`, '#/agente/joe');
      upsertConversation(d, conv);
      convId = conv.id;
      // o pedido de ajuda (needsHuman) é só um alerta: quem para o Joe é o dono, desligando o piloto automático
      reply = conv.autopilot && canaisJoe(deps).whatsapp && !parar && !quieto;
    });
    if (!st) return null;
    const id = convId as string | null;
    if (id && !parar) try { ouvinte(id, m.text); } catch (e) { log('erro', (e as Error).message); }
    if (parar && id) {
      const conv = findConversation(readState(db).data ?? {}, id);
      if (conv?.autopilot) void (async () => {
        const texto = 'Tudo bem, não vou mais te chamar. Se precisar de alguma coisa, é só mandar mensagem por aqui. 😊';
        const r = await sendText(conv, texto);
        mutateState(db, (d) => {
          const c = findConversation(d, id);
          if (!c) return false;
          upsertConversation(d, { ...c, messages: [...c.messages, { id: uid('m_'), from: 'agente', text: texto, at: nowISO() }, ...(r.ok ? [] : [{ id: uid('m_'), from: 'sistema' as const, text: `Não enviado pelo WhatsApp: ${r.message}`, at: nowISO() }])] });
        });
      })();
      return id;
    }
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

  /** Tudo o que a Meta manda: mensagens, avisos de entrega e avisos da conta. Um item com problema não derruba os outros. */
  function receber(body: unknown) {
    const seguro = (fn: () => void) => { try { fn(); } catch (e) { log('erro', `Aviso do WhatsApp não processado: ${(e as Error).message}`); } };
    const lista = parseWebhook(body, config.whatsapp.phoneId);
    if (lista.length) conexao.recebeu();
    for (const m of lista) seguro(() => ingest(m));
    for (const e of itens<{ changes?: unknown }>((body as { entry?: unknown })?.entry)) {
      for (const c of itens<{ field?: string; value?: Record<string, unknown> }>(e.changes)) {
        if (c.field === 'account_update' || c.field === 'phone_number_quality_update') seguro(() => conexao.avisoDaMeta(c.field!, c.value ?? {}));
        for (const s of itens<Parameters<typeof conexao.statusDeEnvio>[0]>(c.value?.statuses)) seguro(() => naoEntregue(s));
      }
    }
  }

  /** A Meta aceitou a mensagem, mas depois avisou que não entregou: mostra o motivo na conversa e avisa o dono. */
  function naoEntregue(s: Parameters<typeof conexao.statusDeEnvio>[0]) {
    const f = conexao.statusDeEnvio(s);
    if (!f) return;
    const motivo = friendlyWaError({ error: { ...s.errors?.[0], code: f.code } }, 0);
    log('whatsapp', `Mensagem não entregue (${f.code ?? 'sem código'}): ${motivo}`);
    conexao.erroDeEnvio(f.code, motivo);
    if (!f.conv) return;
    let nome = '';
    mutateState(db, (d) => {
      const c = findConversation(d, f.conv);
      if (!c) return false;
      nome = c.contactName;
      upsertConversation(d, { ...c, needsHuman: true, messages: [...c.messages, { id: uid('m_'), from: 'sistema', text: `A última mensagem não foi entregue: ${motivo}`, at: nowISO() }] });
    });
    if (nome) void notificar(deps, 'Mensagem não entregue', `${nome}: ${motivo}`);
  }

  /** Atende o que chegou antes de a empresa estar configurada (até 23 h: depois disso a Meta não deixa responder). */
  function esvaziarFila() {
    const linhas = db.prepare('SELECT wamid, dados, at FROM wa_fila ORDER BY at LIMIT 200').all() as { wamid: string; dados: string; at: string }[];
    if (!linhas.length || !readState(db).data) return 0;
    let n = 0;
    for (const l of linhas) {
      db.prepare('DELETE FROM wa_fila WHERE wamid = ?').run(l.wamid);
      if (Date.now() - Date.parse(l.at) > 23 * 3600_000) continue;
      try { if (ingest(JSON.parse(l.dados) as Inbound)) n++; } catch (e) { log('erro', `Mensagem guardada não processada: ${(e as Error).message}`); }
    }
    return n;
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
      if (config.whatsapp.appSecret && config.whatsapp.phoneId && sig && raw.includes(config.whatsapp.phoneId)) conexao.chaveErrada();
      throw new HttpError(401, 'Assinatura inválida.');
    }
    send(res, 200, { ok: true }); // a Meta exige resposta rápida; o resto roda em seguida
    let body: unknown;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
    receber(body);
  }, { auth: false });

  router.add('POST', '/api/whatsapp/send', async ({ req, res }) => {
    const b = await readJson<{ to?: string; convId?: string; text?: string }>(req);
    const conv = b.convId ? findConversation(readState(db).data ?? {}, b.convId) : undefined;
    if ((!b.to && !conv) || !b.text?.trim()) throw new HttpError(400, 'Informe o número e a mensagem.');
    const r = await sendText(conv ?? { phone: b.to! }, b.text.trim().slice(0, 16_000));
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
    const r = await chamarMeta<{ display_phone_number?: string; verified_name?: string }>(fetch, `${config.graphBase}/${config.whatsapp.phoneId}?fields=display_phone_number,verified_name`, config.whatsapp.token);
    if (!r.ok) throw new HttpError(502, r.mensagem);
    const data = r.data;
    send(res, 200, { ok: true, numero: data.display_phone_number, nome: data.verified_name });
  });

  return { ingest, receber, respond: atendimento.respond, sendImage, esvaziarFila, conexao, modelos, enviarModelo, aoReceber: (fn: typeof ouvinte) => { ouvinte = fn; } };
}
