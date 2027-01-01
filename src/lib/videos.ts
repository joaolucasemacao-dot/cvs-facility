// O vídeo que o cliente grava e a revenda aprova. Puro: servidor, app e testes.
import type { Cena } from './campeao.ts';

export type EstadoVideo = 'subindo' | 'enviado' | 'mudar' | 'aprovado' | 'trafego';
export interface VideoCliente { id: string; tema: string; recado: string; querTrafego: boolean; roteiro: Cena[]; seg: number; tamanho: number; capa: string; estado: EstadoVideo; /** o que a revenda respondeu */ resposta: string; creditos: number; /** a revenda já devolveu o vídeo editado */ editado: boolean; em: string; mudouEm: string }
export const NOME_ESTADO: Record<EstadoVideo, string> = { subindo: 'Falta enviar', enviado: 'Em análise', mudar: 'Gravar de novo', aprovado: 'Aprovado', trafego: 'Em anúncio' };
export const LUZ_ESTADO: Record<EstadoVideo, string> = { subindo: 'nada', enviado: 'media', mudar: 'alta', aprovado: 'ok', trafego: 'ok' };
export const MAX_SEG = 120, MAX_MB = 150, PREMIO_PADRAO = 300, PREMIOS_NO_MES = 8;
/** o arquivo é mesmo um vídeo? Olha os primeiros bytes, não o nome. */
export function tipoDoVideo(b: Uint8Array): 'video/mp4' | 'video/quicktime' | 'video/webm' | null {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  const t = (i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (t(4) === 'ftyp') return t(8) === 'qt  ' ? 'video/quicktime' : /^(M4A|M4B|heic|heix|mif1|avif)/.test(t(8)) ? null : 'video/mp4';
  return /^(moov|mdat|wide|free)$/.test(t(4)) ? 'video/quicktime' : null;
}
export const capaValida = (v: unknown): v is string => typeof v === 'string' && v.length < 120_000 && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(v);
/** "bytes=0-" ou "bytes=100-200" ou "bytes=-500"; null = pedido inválido */
export function faixaDeBytes(r: string | undefined, total: number): [number, number] | null {
  const m = r?.match(/^bytes=(\d*)-(\d*)$/); if (!m || (!m[1] && !m[2])) return null;
  const a = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2])), b = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  return a <= b && a < total ? [a, b] : null;
}
