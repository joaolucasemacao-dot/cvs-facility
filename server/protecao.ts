// Proteção contra abuso: quem está chamando de verdade, limites por endereço e cabeçalhos de segurança do app.
import type { IncomingMessage, ServerResponse } from 'node:http';

const privado = (ip: string) => !ip || /^(::1$|::ffff:127\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip);
const limpo = (x: unknown) => { const s = String(Array.isArray(x) ? x[0] : x ?? '').trim(); return /^[0-9a-f.:]{3,45}$/i.test(s) ? s : ''; };
/** O começo do x-forwarded-for é escrito por quem chama e pode ser mentira. Vale só o que o nosso próprio proxy acrescentou no fim. */
export function ipDe(req: Pick<IncomingMessage, 'headers' | 'socket'>, noRender = !!process.env.RENDER): string {
  const rede = limpo(req.socket?.remoteAddress);
  if (noRender) { const cf = limpo(req.headers['cf-connecting-ip']) || limpo(req.headers['true-client-ip']); if (cf) return cf; }
  if (!privado(rede)) return rede; // chegou direto, sem proxy na frente
  const l = String(req.headers['x-forwarded-for'] ?? '').split(',').map(limpo).filter(Boolean);
  for (let i = l.length - 1; i >= 0; i--) if (!privado(l[i])) return l[i];
  return l[l.length - 1] || rede || 'local';
}
/** contador com janela de tempo e tamanho máximo (não cresce sem fim se alguém trocar de endereço a cada pedido) */
export function criarLimite(max: number, janelaMs: number, tamanho = 20_000) {
  const m = new Map<string, { n: number; ate: number }>();
  const vale = (k: string) => { const x = m.get(k); if (x && x.ate <= Date.now()) { m.delete(k); return undefined; } return x; };
  return {
    passou: (k: string) => (vale(k)?.n ?? 0) >= max,
    somar(k: string) {
      const x = vale(k); if (x) return ++x.n;
      if (m.size >= tamanho) { for (const [c, v] of m) if (v.ate <= Date.now()) m.delete(c); while (m.size >= tamanho) m.delete(m.keys().next().value as string); }
      m.set(k, { n: 1, ate: Date.now() + janelaMs }); return 1;
    },
    zerar: (k: string) => { m.delete(k); }, get tamanho() { return m.size; },
  };
}
export const porSegredo = criarLimite(20, 10 * 60_000), porPedido = criarLimite(Number(process.env.LIMITE_POR_MINUTO) || 900, 60_000);
/** quantas tentativas erradas foram barradas desde que o servidor ligou (aparece em Proteção) */
export const contador = { barradas: 0 };

const https = (req: IncomingMessage) => String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
/** O app só roda o próprio código, ninguém o coloca dentro de outra página e o navegador só usa conexão com cadeado. */
export function cabecalhosDoApp(req: IncomingMessage): Record<string, string> {
  return {
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' data: blob: https:; frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), browsing-topics=()',
    ...(https(req) ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
}
export function protegerResposta(req: IncomingMessage, res: ServerResponse) { res.setHeader('X-Content-Type-Options', 'nosniff'); if (https(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000'); }
