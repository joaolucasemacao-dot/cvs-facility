// Gerador de imagens opcional da Jesse (Google Gemini). A chave fica só aqui no servidor.
// A Jesse pede sempre a imagem SEM texto: a tipografia é desenhada depois pelo app, para sair correta em português.
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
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

export function registerImagem(router: Router, { config, fetch, log, db }: Deps) {
  router.add('POST', '/api/imagem/gerar', async ({ req, res }) => {
    if (!config.gemini.key) throw new HttpError(503, 'O gerador de imagens não está ligado (falta a chave do Google em Conexões › Gerador de imagens).');
    const b = await readJson<Pedido>(req, 24 * 1024 * 1024);
    const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';
    if (prompt.length < 10 || prompt.length > 6000) throw new HttpError(400, 'Descreva a imagem (entre 10 e 6000 caracteres).');
    const aspecto = typeof b.aspecto === 'string' && ASPECTOS.has(b.aspecto) ? b.aspecto : '4:5';
    const refs = Array.isArray(b.referencias) ? b.referencias.slice(0, 4) : [];
    const partes: Record<string, unknown>[] = [{ text: prompt }];
    for (const r of refs) {
      if (!r || typeof r.data !== 'string' || !MIMES.has(String(r.mime))) throw new HttpError(400, 'Referência inválida (use JPG, PNG ou WEBP).');
      if (r.data.length > 8 * 1024 * 1024) throw new HttpError(400, 'Referência grande demais.');
      partes.push({ inline_data: { mime_type: r.mime, data: r.data } });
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
    send(res, 200, { mime, data, aspecto });
  });
}
