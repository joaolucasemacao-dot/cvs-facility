// Gerador de imagens opcional da Jesse: Muse Image (Meta Model API) quando tem a chave, senão Google Gemini.
// Se o Muse estiver fora do ar e houver chave do Google, a Jesse usa o Google naquela imagem. As chaves ficam só aqui no servidor.
// A Jesse pede sempre a imagem SEM texto: a tipografia é desenhada depois pelo app, para sair correta em português.
import type { Deps } from './app.ts';
import { museEstado, museParado } from './config.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { ACABOU, semCreditos } from './creditos.ts';
import { registrarConsumo } from './consumo.ts';

const ASPECTOS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface Pedido { prompt?: string; aspecto?: string; referencias?: { mime?: string; data?: string }[] }
interface Parte { text?: string; inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }
interface Resposta {
  candidates?: { content?: { parts?: Parte[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string };
}

interface RespostaMuse { data?: { b64_json?: string }[]; output_format?: string; error?: { message?: string } | string }

/** "4:5" → "1229x1536": o Muse usa só a proporção do tamanho (lado maior 1536). */
export function tamanhoMuse(aspecto: string): string {
  const [a, b] = aspecto.split(':').map(Number);
  const m = Math.max(a, b);
  return `${Math.round((1536 * a) / m)}x${Math.round((1536 * b) / m)}`;
}

class MuseFora extends Error {}

export function registerImagem(router: Router, { config, fetch, log, db }: Deps) {
  /** Muse Image: /images/generations (só texto) ou /images/edits (com fotos de referência, em JSON). */
  async function gerarComMuse(prompt: string, aspecto: string, refs: { mime: string; data: string }[]) {
    const m = config.muse!;
    const corpo: Record<string, unknown> = { model: m.modelo, prompt, n: 1, size: tamanhoMuse(aspecto), output_format: 'jpeg', response_format: 'b64_json' };
    if (refs.length) corpo.images = refs.map((r) => ({ image_url: `data:${r.mime};base64,${r.data}` }));
    let r: Response;
    try {
      r = await fetch(`${m.base}/images/${refs.length ? 'edits' : 'generations'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${m.key}` },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(150_000),
      });
    } catch (e) {
      log('imagem', `Sem conexão com o Muse: ${(e as Error).message}`);
      throw new MuseFora('sem conexão');
    }
    const d = (await r.json().catch(() => ({}))) as RespostaMuse;
    if (!r.ok) {
      const msg = (typeof d.error === 'string' ? d.error : d.error?.message) ?? `erro ${r.status}`;
      log('imagem', `Muse recusou (${r.status}): ${msg}`);
      if (r.status === 401 || r.status === 403) throw new HttpError(400, 'A chave do Muse foi recusada. Confira em Conexões › Muse.');
      if (r.status === 402) {
        museEstado.parado = Date.now(); museEstado.link = msg.match(/https:\/\/dev\.meta\.ai\/billing\/\?team_id=\d+/)?.[0] ?? '';
        if (config.gemini.key) throw new MuseFora('sem cobrança');
        throw new HttpError(config.cliente ? 503 : 402, config.cliente ? 'As imagens novas ainda não foram ligadas.' : 'Falta ativar a cobrança do Muse: entre em dev.meta.ai › Billing e cadastre um cartão.');
      }
      if (r.status === 429 || r.status >= 500) throw new MuseFora(msg);
      throw new HttpError(r.status === 400 || r.status === 422 ? 422 : 502, `O Muse não aceitou o pedido (${msg}). Reformule e tente de novo.`);
    }
    const data = d.data?.[0]?.b64_json;
    if (!data) throw new MuseFora('respondeu sem imagem');
    const fmt = d.output_format === 'jpeg' || d.output_format === 'webp' ? d.output_format : 'png';
    museEstado.parado = 0; museEstado.ok = true;
    registrarConsumo(db, 'jesse-imagem', m.modelo, { input_tokens: 0, output_tokens: 1 });
    return { mime: `image/${fmt}`, data };
  }

  // painel da revenda: como está o Muse e um teste de verdade (cria uma imagem, US$ 0,01)
  if (!config.cliente) {
    const estado = () => ({ chave: Boolean(config.muse?.key), semCobranca: museParado(), link: museEstado.link || 'https://dev.meta.ai/billing/', modelo: config.muse?.modelo ?? '' });
    router.add('GET', '/api/muse', ({ res }) => send(res, 200, estado()));
    router.add('POST', '/api/muse/testar', async ({ res }) => {
      if (!config.muse?.key) throw new HttpError(409, 'Cole a chave do Muse primeiro.');
      try {
        const i = await gerarComMuse('Professional advertising photo of a colorful gourmet lunch box on a light wooden table, natural window light, shallow depth of field, vivid fresh ingredients, magazine quality. No text.', '4:5', []);
        send(res, 200, { ...estado(), ok: true, imagem: i });
      } catch (e) {
        if (museParado()) return send(res, 200, { ...estado(), ok: false });
        throw e instanceof MuseFora ? new HttpError(502, 'O Muse não respondeu agora. Tente de novo em alguns minutos.') : e;
      }
    });
  }

  router.add('POST', '/api/imagem/gerar', async ({ req, res }) => {
    if (semCreditos(config, db)) throw new HttpError(402, ACABOU);
    const temMuse = Boolean(config.muse?.key) && !(museParado() && config.gemini.key);
    if (!temMuse && !config.gemini.key) throw new HttpError(503, 'O gerador de imagens não está ligado (cole a chave do Muse ou do Google em Conexões › Gerador de imagens).');
    const b = await readJson<Pedido>(req, 24 * 1024 * 1024);
    const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';
    if (prompt.length < 10 || prompt.length > 6000) throw new HttpError(400, 'Descreva a imagem (entre 10 e 6000 caracteres).');
    const aspecto = typeof b.aspecto === 'string' && ASPECTOS.has(b.aspecto) ? b.aspecto : '4:5';
    const refs = Array.isArray(b.referencias) ? b.referencias.slice(0, 4) : [];
    const partes: Record<string, unknown>[] = [{ text: prompt }];
    const validas: { mime: string; data: string }[] = [];
    for (const r of refs) {
      if (!r || typeof r.data !== 'string' || !MIMES.has(String(r.mime))) throw new HttpError(400, 'Referência inválida (use JPG, PNG ou WEBP).');
      if (r.data.length > 8 * 1024 * 1024) throw new HttpError(400, 'Referência grande demais.');
      partes.push({ inline_data: { mime_type: r.mime, data: r.data } });
      validas.push({ mime: String(r.mime), data: r.data });
    }
    if (temMuse) {
      try {
        send(res, 200, { ...(await gerarComMuse(prompt, aspecto, validas)), aspecto, gerador: 'muse' });
        return;
      } catch (e) {
        if (!(e instanceof MuseFora)) throw e;
        if (!config.gemini.key) throw new HttpError(502, 'O Muse está fora do ar agora. Tente de novo em alguns minutos.');
        log('imagem', 'Muse fora do ar: usando o Google nesta imagem.');
      }
    }
    let r: Response;
    try {
      r = await fetch(`${config.gemini.base}/v1beta/models/${encodeURIComponent(config.gemini.modelo)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': config.gemini.key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: partes }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspecto } },
        }),
      });
    } catch (e) {
      log('imagem', `Sem conexão com o Google: ${(e as Error).message}`);
      throw new HttpError(502, 'Sem conexão com o gerador de imagens do Google.');
    }
    const d = (await r.json().catch(() => ({}))) as Resposta;
    if (!r.ok) {
      const msg = d.error?.message ?? `erro ${r.status}`;
      log('imagem', `Google recusou: ${msg}`);
      throw new HttpError(r.status === 400 || r.status === 403 ? 400 : 502, r.status === 403 || r.status === 401 ? 'A chave do Google foi recusada. Confira em Conexões › Gerador de imagens.' : `O gerador de imagens não aceitou o pedido (${msg}).`);
    }
    if (d.promptFeedback?.blockReason) throw new HttpError(422, 'O Google recusou gerar essa imagem. Reformule o pedido.');
    // a resposta pode trazer texto e imagem em qualquer ordem
    const parte = (d.candidates ?? []).flatMap((c) => c.content?.parts ?? []).find((p) => p.inlineData?.data || p.inline_data?.data);
    const data = parte?.inlineData?.data ?? parte?.inline_data?.data;
    const mime = parte?.inlineData?.mimeType ?? parte?.inline_data?.mime_type ?? 'image/png';
    if (!data) throw new HttpError(502, 'O gerador respondeu sem imagem. Tente de novo.');
    registrarConsumo(db, 'jesse-imagem', config.gemini.modelo, {
      input_tokens: d.usageMetadata?.promptTokenCount ?? 0, output_tokens: d.usageMetadata?.candidatesTokenCount ?? 0,
    });
    send(res, 200, { mime, data, aspecto, gerador: 'google' });
  });
}
