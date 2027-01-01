// HTTP mínimo e sem dependências: rotas, corpo, autenticação, CORS e arquivos do app.
import { brotliCompress, constants, gunzipSync, gzip, gzipSync } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { cabecalhosDoApp, contador, ipDe, porSegredo } from './protecao.ts';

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

/** endereço com % quebrado é pedido errado, não defeito do servidor */
export const solto = (s: string) => { try { return decodeURIComponent(s); } catch { throw new HttpError(400, 'Endereço inválido.'); } };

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
        if (r.parts[i].startsWith(':')) params[r.parts[i].slice(1)] = solto(segs[i]);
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
  const isText = typeof body === 'string', txt = isText ? body : JSON.stringify(body);
  // resposta grande vai comprimida: no 4G, os dados da empresa chegam até dez vezes menores
  const zip = txt !== undefined && txt.length > 4000 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] ?? ''));
  res.writeHead(status, {
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(zip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
    ...headers,
  });
  res.end(zip ? gzipSync(txt, { level: 4 }) : txt);
}

export async function readRaw(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, `Arquivo grande demais (máximo ${Math.round(limit / 1024 / 1024)} MB).`);
    chunks.push(chunk as Buffer);
  }
  const cru = Buffer.concat(chunks);
  if (req.headers['content-encoding'] !== 'gzip') return cru;
  // o limite vale para o tamanho aberto: um arquivo pequeno que "explode" ao abrir não derruba o servidor
  try { return gunzipSync(cru, { maxOutputLength: limit }); } catch (e) { throw (e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? new HttpError(413, 'Arquivo grande demais.') : new HttpError(400, 'Não consegui abrir o que foi enviado.'); }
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

/** Trava contra quem tenta adivinhar o segredo: 20 erros por endereço a cada 10 minutos (endereço verdadeiro, não o que a pessoa diz). */
export function authOk(req: IncomingMessage, token: string | ((t: string) => boolean)): boolean {
  const t = tokenFrom(req), ip = ipDe(req);
  if (porSegredo.passou(ip)) { contador.barradas++; return false; }
  if (t.length <= 2000 && (typeof token === 'function' ? token(t) : safeEqual(t, token))) return true;
  if (t) { porSegredo.somar(ip); contador.barradas++; } // sem senha nenhuma é só um app desconectado, não uma tentativa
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

// cada arquivo do app é comprimido uma vez só e fica pronto na memória (o pacote principal cai de 1 MB para perto de 300 mil letras)
const prontos = new Map<string, Promise<Buffer>>();
const APERTA = new Set(['.js', '.css', '.html', '.json', '.svg', '.webmanifest', '.txt']);
function comprimido(file: string, jeito: 'br' | 'gzip', marca: string): Promise<Buffer> {
  const k = `${jeito}|${file}|${marca}`; let p = prontos.get(k);
  if (!p) {
    if (prontos.size > 400) prontos.clear();
    p = readFile(file).then((b) => new Promise<Buffer>((ok, no) => { const f = (e: Error | null, r: Buffer) => (e ? no(e) : ok(r)); if (jeito === 'br') brotliCompress(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }, f); else gzip(b, { level: 7 }, f); }));
    p.catch(() => prontos.delete(k)); prontos.set(k, p);
  }
  return p;
}

/** Serve o app (pasta dist). Tudo que não é arquivo cai no index.html (o app usa rotas com #). */
export function serveStatic(root: string, pathname: string, res: ServerResponse, req?: IncomingMessage): boolean {
  const base = resolve(root);
  const pedido = solto(pathname);
  if (pedido.includes('\0')) throw new HttpError(400, 'Endereço inválido.');
  let file = normalize(join(base, pedido));
  if ((file !== base && !file.startsWith(base + sep)) || file.slice(base.length).split(sep).some((x) => x.startsWith('.') && x !== '.well-known')) return false;
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    statSync(file);
  } catch {
    // arquivo de uma versão antiga do app: responder a página no lugar dele quebraria a tela
    if (/^\/(assets|fontes|fotos-livres|icons|agents)\//.test(pedido) || /\.(js|css|map|json|env|php|sql|bak|zip|ya?ml)$/i.test(pedido)) return false;
    file = join(base, 'index.html');
    try { statSync(file); } catch { return false; }
  }
  const ext = extname(file);
  const immutable = file.includes(`${join(base, 'assets')}`) || file.includes(join(base, 'fontes'));
  const info = statSync(file), aceita = String(req?.headers['accept-encoding'] ?? ''), jeito = !APERTA.has(ext) || info.size < 1000 ? null : /\bbr\b/.test(aceita) ? 'br' as const : /\bgzip\b/.test(aceita) ? 'gzip' as const : null;
  const cab = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    ...(APERTA.has(ext) ? { Vary: 'Accept-Encoding' } : {}),
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...(ext === '.html' && req ? cabecalhosDoApp(req) : {}),
  };
  const cru = () => { if (res.destroyed) return; res.writeHead(200, { ...cab, 'Content-Length': info.size }); if (req?.method === 'HEAD') return void res.end(); const s = createReadStream(file); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res); };
  if (!jeito) { cru(); return true; }
  void comprimido(file, jeito, `${info.size}-${info.mtimeMs}`).then((b) => { if (res.destroyed) return; res.writeHead(200, { ...cab, 'Content-Encoding': jeito, 'Content-Length': b.length }); res.end(req?.method === 'HEAD' ? undefined : b); }, cru);
  return true;
}
