// Instagram — o CVS Connector guarda a arte e publica sozinho no horário (feed ou story).
import { erroClaro } from '../lib/erroClaro.ts';
import { n } from '../lib/nomes';
import type { Post } from '../store/types';
import { getBlob } from '../lib/blobs';
import { fileToBase64 } from '../lib/util';
import { cApi, connectorFeatures } from './connector';
import { fullCaption } from './mac';

export const instagramReady = () => !!connectorFeatures()?.instagram;

/** Envia a arte e a legenda para o servidor publicar no horário marcado (sem horário: publica já). */
export async function scheduleOnInstagram(p: Post): Promise<{ ok: boolean; message: string }> {
  if (!instagramReady()) return { ok: false, message: 'O Instagram ainda não está ligado. Abra Conectar › Instagram.' };
  const blob = p.renderKey ? await getBlob(p.renderKey) : undefined;
  if (!blob) return { ok: false, message: 'A arte deste post não está neste aparelho. Gere de novo em Refazer arte.' };
  try {
    await cApi('/api/instagram/agendar', {
      method: 'POST',
      body: JSON.stringify({ postId: p.id, kind: p.format, caption: fullCaption(p), publishAt: p.scheduledFor, image: await fileToBase64(blob) }),
    });
    return { ok: true, message: p.scheduledFor ? n('Agendado no Instagram: a Jesse publica sozinha no horário.') : n('Enviado: a Jesse publica em instantes.') };
  } catch (e) {
    return { ok: false, message: erroClaro(e) };
  }
}

export async function cancelOnInstagram(postId: string) {
  if (!instagramReady()) return;
  await cApi(`/api/instagram/agendar/${encodeURIComponent(postId)}`, { method: 'DELETE' }).catch(() => undefined);
}
