// Ponte para o serviço de voz (Kokoro, Python/FastAPI). O app publicado fala só com o Connector;
// o Connector fala com o serviço de voz (VOZ_URL), que pode estar na mesma máquina ou em outro servidor.
import { Readable } from 'node:stream';
import type { Deps } from './app.ts';
import { HttpError, readRaw, type Ctx, type Router } from './http.ts';

export function registerVoz(router: Router, { config, fetch, log }: Deps) {
  const pass = (path: string, method: 'GET' | 'POST') => async ({ req, res }: Ctx) => {
    if (!config.voz.url) throw new HttpError(503, 'O serviço de voz não está configurado no servidor (VOZ_URL).');
    const body = method === 'POST' ? await readRaw(req, 64 * 1024) : undefined;
    let r: Response;
    try {
      r = await fetch(`${config.voz.url}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(config.voz.token ? { Authorization: `Bearer ${config.voz.token}` } : {}) },
        body: body ? new Uint8Array(body) : undefined,
      });
    } catch (e) {
      log('voz', `Serviço de voz fora do ar: ${(e as Error).message}`);
      throw new HttpError(502, 'O serviço de voz não respondeu. Ele pode estar iniciando — tente de novo em instantes.');
    }
    const headers: Record<string, string> = { 'Content-Type': r.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' };
    for (const h of ['x-cache', 'x-duracao']) { const v = r.headers.get(h); if (v) headers[h] = v; }
    res.writeHead(r.status, headers);
    if (!r.body) { res.end(); return; }
    Readable.fromWeb(r.body as never).pipe(res);
    await new Promise<void>((resolve) => res.on('close', () => resolve()));
  };
  router.add('GET', '/api/voz/saude', pass('/saude', 'GET'));
  router.add('GET', '/api/voz/vozes', pass('/vozes', 'GET'));
  router.add('POST', '/api/voz/falar', pass('/falar', 'POST'));
}
