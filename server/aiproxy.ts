// Ponte para a API do Claude: a chave da Anthropic fica só no servidor.
// O app usa o SDK oficial apontando para {servidor}/api/ai, com o token do Connector no lugar da chave.
import { Readable } from 'node:stream';
import type { Deps } from './app.ts';
import { HttpError, readRaw, type Ctx, type Router } from './http.ts';

const FORWARD = ['content-type', 'anthropic-version', 'anthropic-beta', 'accept'];

export function registerAiProxy(router: Router, { config, fetch, log }: Deps) {
  const handler = async ({ req, res, url }: Ctx) => {
    if (!config.anthropic.key) throw new HttpError(503, 'O servidor não tem a chave da Anthropic (ANTHROPIC_API_KEY).');
    const path = url.pathname.replace(/^\/api\/ai/, '');
    if (!/^\/v1\/(messages|messages\/count_tokens)$/.test(path)) throw new HttpError(404, 'Rota da IA não permitida.');
    const body = await readRaw(req, 32 * 1024 * 1024);
    const headers: Record<string, string> = { 'x-api-key': config.anthropic.key };
    for (const h of FORWARD) {
      const v = req.headers[h];
      if (v) headers[h] = Array.isArray(v) ? v.join(',') : v;
    }
    let upstream: Response;
    try {
      upstream = await fetch(`${config.anthropic.base}${path}${url.search}`, { method: 'POST', headers, body: new Uint8Array(body) });
    } catch (e) {
      log('ia', `Falha ao falar com a Anthropic: ${(e as Error).message}`);
      throw new HttpError(502, 'Sem conexão com a Anthropic.');
    }
    const out: Record<string, string> = {};
    for (const h of ['content-type', 'request-id', 'retry-after', 'anthropic-ratelimit-requests-remaining']) {
      const v = upstream.headers.get(h);
      if (v) out[h] = v;
    }
    res.writeHead(upstream.status, out);
    if (!upstream.body) { res.end(); return; }
    Readable.fromWeb(upstream.body as never).pipe(res);
    await new Promise<void>((resolve) => res.on('close', () => resolve()));
  };
  router.add('POST', '/api/ai/v1/messages', handler);
  router.add('POST', '/api/ai/v1/messages/count_tokens', handler);
}
