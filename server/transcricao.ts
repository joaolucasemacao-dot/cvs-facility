// Áudio que o cliente manda no WhatsApp/Instagram: o servidor transcreve com o Gemini (Google) para o Joe entender.
// Sem a chave do Google, ou se a transcrição falhar, devolve null e o Joe pede com educação para o cliente escrever.
import type { Deps } from './app.ts';
import { registrarConsumo } from './consumo.ts';

export const AVISO_SEM_AUDIO = '(o cliente mandou um áudio — não consegui ouvir; peça gentilmente para escrever)';

export async function transcrever(deps: Deps, bytes: Uint8Array, mime: string, maximo = 4000): Promise<string | null> {
  const g = deps.config.gemini;
  if (!g.key || !bytes.length || bytes.length > 15 * 1024 * 1024) return null;
  const tipo = (mime || 'audio/ogg').split(';')[0].trim();
  try {
    const r = await deps.fetch(`${g.base}/v1beta/models/${encodeURIComponent(g.modeloAudio)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': g.key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [
        { text: 'Transcreva este áudio, em português do Brasil, exatamente como foi falado. Responda só com a transcrição, sem comentários. Se não houver fala, responda vazio.' },
        { inline_data: { mime_type: tipo, data: Buffer.from(bytes).toString('base64') } },
      ] }] }),
    });
    const d = await r.json().catch(() => ({})) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }; error?: { message?: string } };
    if (!r.ok) { deps.log('audio', `O Google não transcreveu o áudio (${d.error?.message ?? r.status}).`); return null; }
    registrarConsumo(deps.db, 'joe-audio', g.modeloAudio, { input_tokens: d.usageMetadata?.promptTokenCount ?? 0, output_tokens: d.usageMetadata?.candidatesTokenCount ?? 0 });
    const t = (d.candidates ?? []).flatMap((c) => c.content?.parts ?? []).map((p) => p.text ?? '').join(' ').trim();
    return t ? t.slice(0, maximo) : null;
  } catch (e) {
    deps.log('audio', `Sem conexão com o Google para transcrever (${(e as Error).message}).`);
    return null;
  }
}
