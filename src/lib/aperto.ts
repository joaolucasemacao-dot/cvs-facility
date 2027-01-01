// O celular reserva pouco espaço por aplicativo (cerca de 5 milhões de letras). Dados grandes ficam comprimidos.
import lz from 'lz-string';
const SELO = 'LZ1:', GRANDE = 700_000;
export const fecharTexto = (t: string) => (t.length < GRANDE ? t : SELO + lz.compressToUTF16(t));
export const abrirTexto = (t: string) => (t.startsWith(SELO) ? lz.decompressFromUTF16(t.slice(SELO.length)) ?? '' : t);
