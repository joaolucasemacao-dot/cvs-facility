// Jesse: atalhos usados pelo chat e pela tela (o trabalho de verdade fica em src/jesse/estudio.ts).
import type { Post } from '../store/types';
import { getBlob } from '../lib/blobs';
import { downloadBlob } from '../lib/util';

export interface ResultadoCriacao { posts: Post[]; falhas: number; erro?: string }

/** Gera as peças com as fotos do dia (estúdio da Jesse: análise, direção de arte, revisão e versões). */
export async function createFromPhotos(files: File[], brief: string, onStep?: (s: string) => void): Promise<ResultadoCriacao> {
  const { criarPecas } = await import('../jesse/estudio');
  const r = await criarPecas({ pedido: brief, fotos: files }, onStep);
  return { posts: r.posts, falhas: 0, erro: r.avisos.join(' ') || undefined };
}

export { dividirRecado } from '../jesse/texto';

/** Sem fotos novas: a Jesse cria a partir do recado (gerador de imagens, fotos do negócio ou peça tipográfica). */
export async function createFromBrief(brief: string, qtd: number, onStep?: (s: string) => void): Promise<ResultadoCriacao> {
  const { criarPecas } = await import('../jesse/estudio');
  const r = await criarPecas({ pedido: brief, fotos: [], qtd }, onStep);
  return { posts: r.posts, falhas: 0, erro: r.avisos.join(' ') || undefined };
}

export function fullCaption(p: Post) {
  return [p.caption.trim(), p.hashtags.join(' ')].filter(Boolean).join('\n\n');
}

/** Compartilha a arte (no celular abre direto o Instagram, WhatsApp etc.). */
export async function sharePost(p: Post): Promise<'shared' | 'downloaded' | 'error'> {
  const blob = p.renderKey ? await getBlob(p.renderKey) : undefined;
  if (!blob) return 'error';
  const file = new File([blob], `cvs-${p.format}-${p.id}.jpg`, { type: 'image/jpeg' });
  const text = fullCaption(p);
  try {
    if (navigator.canShare?.({ files: [file] })) {
      if (text) await navigator.clipboard?.writeText(text).catch(() => undefined);
      await navigator.share({ files: [file], text });
      return 'shared';
    }
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return 'error';
  }
  // sem "compartilhar" (computador, ou dentro do Claude): baixa a arte (dentro do Claude, o próprio Claude salva) e copia a legenda
  downloadBlob(blob, file.name);
  if (text) await navigator.clipboard?.writeText(text).catch(() => undefined);
  return 'downloaded';
}
