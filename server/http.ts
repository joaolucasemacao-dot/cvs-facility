// HTTP mínimo e sem dependências: rotas, corpo, autenticação, CORS e arquivos do app.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  /** quem chamou (dono ou pessoa da equipe com acesso próprio) */
  user?: { id: string; nome: string; papel: 'dono' | 'fiscal' | 'equipe' | 'consulta' };
}
export type Handler = (ctx: Ctx) => Promise<void> | void;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Route { method: string; parts: string[]; handler: Handler; auth: boolean }

export class Router {
  private routes: Route[] = [];
  add(method: string, path: string, handler: Handler, opts: { auth?: boolean } = {}) {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), handler, auth: opts.auth ?? true });
  }
  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | 'method' | null {
    const segs = pathname.split('/').filter(Boolean);
    let wrongMethod = false;
    for (const r of this.routes) {
      if (r.parts.length !== segs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < segs.length; i++) {
        if (r.parts[i].startsWith(':')) params[r.parts[i].slice(1)] = decodeURIComponent(segs[i]);
        else if (r.parts[i] !== segs[i]) { ok = false; break; }
      }
      if (!ok) continue;
      if (r.method !== method) { wrongMethod = true; continue; }
      return { route: r, params };
    }
    return wrongMethod ? 'method' : null;
  }
}

export function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  if (res.headersSent) return;
  const isText = typeof body === 'string';
  res.writeHead(status, {
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isText ? body : JSON.stringify(body));
}

export async function readRaw(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, `Arquivo grande demais (máximo ${Math.round(limit / 1024 / 1024)} MB).`);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export async function readJson<T = Record<string, unknown>>(req: IncomingMessage, limit = 8 * 1024 * 1024): Promise<T> {
  const raw = await readRaw(req, limit);
  if (!raw.length) return {} as T;
  try {
    return JSON.parse(raw.toString('utf8')) as T;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Aceita "Authorization: Bearer <token>" ou "x-api-key: <token>" (o SDK da Anthropic usa este). */
export function tokenFrom(req: IncomingMessage): string {
  const auth = req.headers.authorization ?? '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const k = req.headers['x-api-key'];
  return (Array.isArray(k) ? k[0] : k ?? '').trim();
}

/** Trava simples contra tentativa de adivinhar o token: 20 erros por IP a cada 10 minutos. */
const failures = new Map<string, { n: number; until: number }>();
export function authOk(req: IncomingMessage, token: string | ((t: string) => boolean)): boolean {
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
  const now = Date.now();
  const f = failures.get(ip);
  if (f && f.until > now && f.n >= 20) return false;
  const t = tokenFrom(req);
  if (typeof token === 'function' ? token(t) : safeEqual(t, token)) return true;
  const next = f && f.until > now ? { n: f.n + 1, until: f.until } : { n: 1, until: now + 10 * 60_000 };
  failures.set(ip, next);
  return false;
}

export function cors(req: IncomingMessage, res: ServerResponse) {
  // autenticação é por token (não por cookie), então liberar a origem é seguro
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', String(req.headers['access-control-request-headers'] ?? 'authorization, content-type, x-api-key'));
  res.setHeader('Access-Control-Max-Age', '600');
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

/** Serve o app (pasta dist). Tudo que não é arquivo cai no index.html (o app usa rotas com #). */
export function serveStatic(root: string, pathname: string, res: ServerResponse): boolean {
  const base = resolve(root);
  let file = normalize(join(base, decodeURIComponent(pathname)));
  if (!file.startsWith(base)) return false;
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    statSync(file);
  } catch {
    file = join(base, 'index.html');
    try { statSync(file); } catch { return false; }
  }
  const ext = extname(file);
  const immutable = file.includes(`${join(base, 'assets')}`) || file.includes(join(base, 'fontes'));
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  createReadStream(file).pipe(res);
  return true;
}
