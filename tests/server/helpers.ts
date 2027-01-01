// Infra de teste: sobe o Connector numa porta livre com APIs externas falsas.
import { conferirPedido } from './manualClaude.ts';
import { conferirMeta } from './manualMeta.ts';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../server/app.ts';
import { loadConfig, type Config } from '../../server/config.ts';
import { openDb } from '../../server/db.ts';

export const TOKEN = 'teste-token-com-mais-de-24-caracteres';

export interface Call { method: string; url: string; headers: Record<string, string>; body: string }
export type FakeHandler = (call: Call) => Response | Promise<Response> | undefined;

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

export async function start(over: Partial<Config> = {}, handler: FakeHandler = () => undefined) {
  const calls: Call[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined)).forEach((v, k) => { headers[k] = v; });
    let body = '';
    if (init.body instanceof FormData) {
      // multipart (upload de foto): registra os campos de texto e o tipo/tamanho do arquivo
      const parts: Record<string, string> = {};
      for (const [k, v] of init.body.entries()) parts[k] = typeof v === 'string' ? v : `[arquivo ${v.type} ${v.size} bytes]`;
      body = JSON.stringify(parts);
    } else if (init.body) body = typeof init.body === 'string' ? init.body : Buffer.from(init.body as Uint8Array).toString('utf8');
    else if (input instanceof Request) body = await input.text();
    const call = { method: (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), url, headers, body };
    calls.push(call);
    const r = await handler(call);
    if (/\/v1\/messages(\?|$)/.test(url) && call.method === 'POST' && call.body.startsWith('{"')) {
      const p = JSON.parse(call.body), ruim = p.messages?.length ? conferirPedido(p) : []; if (ruim.length) foraDoManual.push(...ruim);
    }
    if (/graph\.(?:[a-z]+\.com|test)\/.*\/messages(\?|$)/.test(url) && call.method === 'POST' && call.body.startsWith('{')) foraDoManual.push(...conferirMeta(url, JSON.parse(call.body)));
    if (!r) throw new Error(`fetch inesperado: ${call.method} ${url}`);
    return r;
  }) as typeof fetch;

  const base = loadConfig();
  const config: Config = { ...base, token: TOKEN, dataDir: ':memory:', staticDir: '/nonexistent', publicUrl: 'https://cvs.example.com', ...over };
  const db = openDb(':memory:');
  const app = createApp(config, db, { fetch: fakeFetch });
  const server: Server = createServer((req, res) => { void app.handle(req, res); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(url + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const close = () => new Promise<void>((r) => server.close(() => { db.close(); r(); }));
  return { url, api, close, calls, app, db, config };
}

/** Pedido de "lida + digitando…" ao WhatsApp (não é mensagem para o cliente). */
export const digitando = (c: Call) => c.url.endsWith('/messages') && c.url.includes('graph') && c.body.includes('"status":"read"');

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until(fn: () => boolean | Promise<boolean>, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return; await wait(20); }
  throw new Error('condição não atingida a tempo');
}

/** pedidos ao Claude e à Meta que o manual oficial recusaria: qualquer um derruba o teste */
const foraDoManual: string[] = [];
process.on('exit', () => { if (foraDoManual.length) { console.error('FORA DO MANUAL:', [...new Set(foraDoManual)]); process.exitCode = 1; } });
