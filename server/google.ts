// "Entrar com o Google" para enviar e-mails pela conta da própria pessoa (Gmail API, por HTTPS).
// Funciona também em servidor que bloqueia as portas de e-mail (SMTP). A permissão pedida é só a de enviar: o app não lê a caixa de entrada.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Config } from './config.ts';
import type { Fetch } from './app.ts';
import { HttpError, readRaw, send, type Router } from './http.ts';

export interface ContaGoogle { email: string; refresh: string }
const ENVIAR = 'https://www.googleapis.com/auth/gmail.send';
const TOKEN = 'https://oauth2.googleapis.com/token';

export const googlePronto = (c: Config) => !!(c.google?.id && c.google.secret && c.google.volta);

/** falha do envio com uma frase para a pessoa: parar = não adianta tentar os próximos; tentarDepois = o Google está fora do ar */
export class ErroGoogle extends Error {
  parar: boolean; tentarDepois: boolean; desligar: boolean;
  constructor(m: string, o: { parar?: boolean; tentarDepois?: boolean; desligar?: boolean } = {}) { super(m); this.parar = !!o.parar; this.tentarDepois = !!o.tentarDepois; this.desligar = !!o.desligar; }
}

// ---- pedidos em andamento: do toque em "Entrar com o Google" até a volta (10 minutos, só na memória) ----
interface Pedido { config: Config; cracha: string; empresa: string; app: string; ate: number; concluir: (c: ContaGoogle) => void; codigo?: string }
const pedidos = new Map<string, Pedido>();
const novo = () => randomBytes(24).toString('base64url');
const limpar = () => { const t = Date.now(); for (const [k, p] of pedidos) if (p.ate < t) pedidos.delete(k); };

/** monta o endereço do Google; o crachá vai num cookie e prova que quem voltou é quem pediu */
export function pedirConta(config: Config, empresa: string, concluir: (c: ContaGoogle) => void): { url: string; cookie: string } {
  if (!googlePronto(config)) throw new HttpError(503, 'O envio automático ainda não foi ligado neste servidor.');
  limpar();
  if (pedidos.size > 500) throw new HttpError(429, 'Muita gente entrando agora. Tente em alguns minutos.');
  const state = novo(), cracha = novo();
  pedidos.set(state, { config, cracha, empresa, app: `${config.publicUrl}/#/prospeccao`, ate: Date.now() + 10 * 60_000, concluir });
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: config.google!.id, redirect_uri: config.google!.volta, response_type: 'code', scope: `openid email ${ENVIAR}`, access_type: 'offline', prompt: 'consent select_account', state })}`;
  return { url, cookie: `cvs_g=${cracha}; Path=/api/google; Max-Age=600; HttpOnly; SameSite=Lax${config.google!.volta.startsWith('https:') ? '; Secure' : ''}` };
}

async function trocarCodigo(p: Pedido, fetch: Fetch): Promise<ContaGoogle> {
  const g = p.config.google!;
  const r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: p.codigo!, client_id: g.id, client_secret: g.secret, redirect_uri: g.volta, grant_type: 'authorization_code' }).toString(), signal: AbortSignal.timeout(20_000) });
  const d = (await r.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; id_token?: string; error?: string };
  if (!r.ok) throw new ErroGoogle(d.error === 'invalid_client' ? 'A chave do Google deste servidor está errada. Avise quem te passou o app.' : 'O Google não concluiu a entrada. Tente de novo.');
  if (!(d.scope ?? '').split(' ').includes(ENVIAR)) throw new ErroGoogle('Faltou marcar a caixinha "Enviar e-mails em seu nome". Tente de novo e deixe ela marcada.');
  let email = '';
  try { email = String((JSON.parse(Buffer.from(d.id_token!.split('.')[1], 'base64url').toString('utf8')) as { email?: string }).email ?? '').toLowerCase(); } catch { /* sem e-mail */ }
  if (!email || !d.refresh_token) throw new ErroGoogle('O Google não mandou a autorização completa. Tente de novo.');
  return { email, refresh: d.refresh_token };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pagina = (emoji: string, titulo: string, texto: string, extra = '', ir = '') => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title>${ir ? `<meta http-equiv="refresh" content="1;url=${esc(ir)}">` : ''}<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100dvh;display:grid;place-items:center;background:#fff;color:#0f172a;text-align:center}main{padding:28px;max-width:360px}span{font-size:64px}h1{font-size:26px;margin:14px 0 8px}p{font-size:17px;line-height:1.45;color:#475569}a,button{display:block;width:100%;box-sizing:border-box;margin-top:18px;padding:16px;border:0;border-radius:18px;background:#15803d;box-shadow:0 5px 0 #14532d;color:#fff;font:700 17px system-ui;text-decoration:none;cursor:pointer}</style><main><span aria-hidden="true">${emoji}</span><h1>${esc(titulo)}</h1><p>${esc(texto)}</p>${extra}</main></html>`;
const html = { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };

/** volta do Google: um endereço só, no servidor principal, para todos os clientes */
export function registerGoogle(router: Router, config: Config, fetch: Fetch, log: (k: string, t: string) => void) {
  router.add('GET', '/api/google', ({ res }) => send(res, 200, { pronto: googlePronto(config), volta: config.google?.volta ?? '' }));
  // confere a chave com o Google: com um código inventado, chave certa responde "código inválido" e chave errada responde "cliente inválido"
  router.add('POST', '/api/google/testar', async ({ res }) => {
    if (!googlePronto(config)) throw new HttpError(400, 'Cole o ID do cliente e a chave secreta primeiro.');
    const g = config.google!;
    let d: { error?: string };
    try { d = (await (await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: '4/teste', client_id: g.id, client_secret: g.secret, redirect_uri: g.volta, grant_type: 'authorization_code' }).toString(), signal: AbortSignal.timeout(15_000) })).json()) as { error?: string }; } catch { throw new HttpError(502, 'O Google não respondeu. Tente de novo.'); }
    if (d.error === 'invalid_client' || d.error === 'unauthorized_client') throw new HttpError(400, 'O Google não reconheceu essa chave. Copie de novo o ID e a chave secreta.');
    if (d.error === 'redirect_uri_mismatch') throw new HttpError(400, 'Falta colar o endereço de volta no Google (passo 4).');
    send(res, 200, { ok: true });
  });
  // mesmo = voltou no mesmo navegador do app; em outro, a pessoa só fecha a página (lá ela não está com a conta aberta)
  const fechar = async (state: string, p: Pedido, mesmo: boolean) => {
    const link = mesmo ? `<a href="${esc(p.app)}">Voltar para o app</a>` : '', como = mesmo ? '' : ' Feche esta página e abra o app de novo.';
    pedidos.delete(state);
    try {
      const c = await trocarCodigo(p, fetch); p.concluir(c); log('google', 'Conta do Gmail ligada.');
      return pagina('✅', 'Gmail ligado!', `${c.email} está pronto para enviar.${como}`, link, mesmo ? p.app : '');
    } catch (e) {
      log('google', `Entrada não concluída: ${(e as Error).message}`);
      return pagina('😕', 'Quase!', `${e instanceof ErroGoogle ? e.message : 'O Google não respondeu. Tente de novo.'}${como}`, link);
    }
  };
  router.add('GET', '/api/google/volta', async ({ req, res, url }) => {
    limpar();
    const state = url.searchParams.get('state') ?? '', p = pedidos.get(state), code = url.searchParams.get('code');
    if (!p) return send(res, 410, pagina('⌛', 'Este pedido venceu', 'Volte para o app e toque em Entrar com o Google de novo.'), html);
    if (!code) { pedidos.delete(state); return send(res, 200, pagina('👋', 'Nada foi ligado', 'Você não deu a permissão, e está tudo bem. Volte para o app quando quiser tentar de novo.', `<a href="${esc(p.app)}">Voltar para o app</a>`), html); }
    p.codigo = code;
    const c = Buffer.from(/(?:^|;\s*)cvs_g=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''), certo = Buffer.from(p.cracha);
    if (c.length === certo.length && timingSafeEqual(c, certo)) return send(res, 200, await fechar(state, p, true), html);
    // voltou por outro navegador (comum em app instalado): confere com a pessoa para qual empresa é
    send(res, 200, pagina('✉️', 'Só confirmar', `Os e-mails da empresa ${p.empresa} vão sair pela conta do Google que você acabou de escolher.`, `<form method="post" action="/api/google/volta"><input type="hidden" name="state" value="${esc(state)}"><button>Confirmar</button></form>`), html);
  }, { auth: false });
  router.add('POST', '/api/google/volta', async ({ req, res }) => {
    limpar();
    const state = new URLSearchParams((await readRaw(req, 4000)).toString('utf8')).get('state') ?? '', p = pedidos.get(state);
    if (!p?.codigo) return send(res, 410, pagina('⌛', 'Este pedido venceu', 'Volte para o app e toque em Entrar com o Google de novo.'), html);
    send(res, 200, await fechar(state, p, false), html);
  }, { auth: false });
}

// ---- envio ----
const chaves = new Map<string, { token: string; ate: number }>(); // o passe de uma hora de cada conta
async function passe(config: Config, conta: ContaGoogle, fetch: Fetch, outro = false): Promise<string> {
  const g = chaves.get(conta.refresh);
  if (g && !outro && g.ate > Date.now()) return g.token;
  let r: Response;
  try { r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ refresh_token: conta.refresh, client_id: config.google?.id ?? '', client_secret: config.google?.secret ?? '', grant_type: 'refresh_token' }).toString(), signal: AbortSignal.timeout(20_000) }); } catch { throw new ErroGoogle('Sem conexão com o Google.', { tentarDepois: true }); }
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (r.ok && d.access_token) { if (chaves.size > 500) chaves.clear(); chaves.set(conta.refresh, { token: d.access_token, ate: Date.now() + ((d.expires_in ?? 3600) - 120) * 1000 }); return d.access_token; }
  if (d.error === 'invalid_grant') throw new ErroGoogle('O Google desligou a sua conta deste app. Toque em enviar e entre de novo.', { parar: true, desligar: true });
  if (r.status >= 500) throw new ErroGoogle('O Google está fora do ar.', { tentarDepois: true });
  throw new ErroGoogle('A chave do Google deste servidor foi recusada. Avise quem te passou o app.', { parar: true });
}
export async function enviarPeloGoogle(config: Config, conta: ContaGoogle, mime: Buffer, fetch: Fetch): Promise<void> {
  for (let v = 0; ; v++) {
    const token = await passe(config, conta, fetch, v > 0);
    let r: Response;
    try { r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: mime.toString('base64url') }), signal: AbortSignal.timeout(40_000) }); }
    // sem resposta depois de mandar: pode ter ido. Não repete, para o cliente não receber duas vezes
    catch { throw new ErroGoogle('O Google não confirmou este envio. Confira nos Enviados do seu Gmail.'); }
    if (r.ok) return;
    if (r.status === 401 && !v) continue;
    const d = (await r.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
    const m = `${d.error?.message ?? ''} ${(d.error?.errors ?? []).map((x) => x.reason).join(' ')} ${(d.error?.details ?? []).map((x) => x.reason).join(' ')}`;
    if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project/i.test(m)) throw new ErroGoogle('Falta ativar a Gmail API no Google Cloud. Avise quem te passou o app.', { parar: true });
    if (/dailyLimitExceeded|user-rate limit exceeded|sending limit|quota/i.test(m) && r.status !== 429) throw new ErroGoogle('O Gmail avisou que o limite de envios do dia acabou. Continue amanhã.', { parar: true });
    if (r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(m)) throw new ErroGoogle('O Gmail pediu para esperar um pouco.', { tentarDepois: true });
    if (r.status === 401 || /insufficient/i.test(m)) throw new ErroGoogle('O Gmail não deixou enviar. Toque em enviar e entre de novo.', { parar: true, desligar: true });
    if (r.status === 403) throw new ErroGoogle('O Gmail bloqueou o envio por esta conta. Abra o seu Gmail e veja se há algum aviso.', { parar: true });
    throw new ErroGoogle('O Gmail recusou este endereço.');
  }
}
export async function desligarDoGoogle(conta: ContaGoogle, fetch: Fetch) {
  chaves.delete(conta.refresh);
  await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: conta.refresh }).toString(), signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
}
