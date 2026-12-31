// Chaves enviadas pelo próprio app (tela Conexões): ficam guardadas no servidor, criptografadas,
// e passam a valer na hora — sem precisar mexer nas variáveis do Render.
// Uma chave enviada pelo app tem prioridade; apagando-a, volta a valer a variável do servidor (se houver).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Config } from './config.ts';
import { features, museEstado } from './config.ts';
import type { DB } from './db.ts';
import { HttpError, readJson, send, type Router } from './http.ts';

export const CHAVES = [
  'ANTHROPIC_API_KEY',
  'WHATSAPP_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
  'INSTAGRAM_TOKEN',
  'INSTAGRAM_USER_ID',
  'INSTAGRAM_APP_SECRET',
  'INSTAGRAM_VERIFY_TOKEN',
  'FOCUS_TOKEN',
  'FOCUS_AMBIENTE',
  'VOZ_URL',
  'VOZ_TOKEN',
  'PUBLIC_URL',
  'GEMINI_API_KEY',
  'MUSE_API_KEY',
  'META_BIBLIOTECA_TOKEN',
  'ANUNCIOS_BRASIL_KEY',
  'GOOGLE_MAPS_KEY',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'FOCUS_CAMPOS_EXTRAS',
] as const;
export type Chave = (typeof CHAVES)[number];

/** Valores que podem aparecer de volta no app (não são senhas). */
const VISIVEIS = new Set<Chave>(['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'INSTAGRAM_USER_ID', 'INSTAGRAM_VERIFY_TOKEN', 'FOCUS_AMBIENTE', 'VOZ_URL', 'PUBLIC_URL', 'FOCUS_CAMPOS_EXTRAS', 'GOOGLE_CLIENT_ID']);

function ler(c: Config, k: Chave): string {
  switch (k) {
    case 'ANTHROPIC_API_KEY': return c.anthropic.key;
    case 'WHATSAPP_TOKEN': return c.whatsapp.token;
    case 'WHATSAPP_PHONE_NUMBER_ID': return c.whatsapp.phoneId;
    case 'WHATSAPP_APP_SECRET': return c.whatsapp.appSecret;
    case 'WHATSAPP_VERIFY_TOKEN': return c.whatsapp.verifyToken;
    case 'INSTAGRAM_TOKEN': return c.instagram.token;
    case 'INSTAGRAM_USER_ID': return c.instagram.userId;
    case 'INSTAGRAM_APP_SECRET': return c.instagram.appSecret;
    case 'INSTAGRAM_VERIFY_TOKEN': return c.instagram.verifyToken;
    case 'FOCUS_TOKEN': return c.focus.token;
    case 'FOCUS_AMBIENTE': return c.focus.env;
    case 'VOZ_URL': return c.voz.url;
    case 'VOZ_TOKEN': return c.voz.token;
    case 'PUBLIC_URL': return c.publicUrl;
    case 'GEMINI_API_KEY': return c.gemini.key;
    case 'MUSE_API_KEY': return c.muse?.key ?? '';
    case 'GOOGLE_MAPS_KEY': return c.mapa?.key ?? '';
    case 'META_BIBLIOTECA_TOKEN': return c.espiao?.token ?? '';
    case 'ANUNCIOS_BRASIL_KEY': return c.espiao?.br ?? '';
    case 'GOOGLE_CLIENT_ID': return c.google?.id ?? '';
    case 'GOOGLE_CLIENT_SECRET': return c.google?.secret ?? '';
    case 'FOCUS_CAMPOS_EXTRAS': return Object.keys(c.focus.extra).length ? JSON.stringify(c.focus.extra) : '';
  }
}

function gravar(c: Config, k: Chave, v: string) {
  switch (k) {
    case 'ANTHROPIC_API_KEY': c.anthropic.key = v; break;
    case 'WHATSAPP_TOKEN': c.whatsapp.token = v; break;
    case 'WHATSAPP_PHONE_NUMBER_ID': c.whatsapp.phoneId = v; break;
    case 'WHATSAPP_APP_SECRET': c.whatsapp.appSecret = v; break;
    case 'WHATSAPP_VERIFY_TOKEN': c.whatsapp.verifyToken = v; break;
    case 'INSTAGRAM_TOKEN': c.instagram.token = v; break;
    case 'INSTAGRAM_USER_ID': c.instagram.userId = v; break;
    case 'INSTAGRAM_APP_SECRET': c.instagram.appSecret = v; break;
    case 'INSTAGRAM_VERIFY_TOKEN': c.instagram.verifyToken = v; break;
    case 'FOCUS_TOKEN': c.focus.token = v; break;
    case 'FOCUS_AMBIENTE': c.focus.env = v === 'producao' ? 'producao' : 'homologacao'; break;
    case 'VOZ_URL': c.voz.url = v.replace(/\/+$/, ''); break;
    case 'VOZ_TOKEN': c.voz.token = v; break;
    case 'PUBLIC_URL': c.publicUrl = v.replace(/\/+$/, ''); break;
    case 'GEMINI_API_KEY': c.gemini.key = v; break;
    case 'MUSE_API_KEY': if (c.muse) { if (c.muse.key !== v) museEstado.parado = 0; c.muse.key = v; } else c.muse = { key: v, base: 'https://api.meta.ai/v1', modelo: 'muse-image-2.0' }; museEstado.parado = 0; break;
    case 'GOOGLE_MAPS_KEY': if (c.mapa) c.mapa.key = v; break;
    case 'ANUNCIOS_BRASIL_KEY': if (c.espiao) { if (c.espiao.br !== v) c.espiao.brProblema = ''; c.espiao.br = v; } break;
    case 'META_BIBLIOTECA_TOKEN': if (c.espiao) { if (c.espiao.token !== v) c.espiao.venceu = false; c.espiao.token = v; } break;
    case 'GOOGLE_CLIENT_ID': if (c.google) c.google.id = v; break;
    case 'GOOGLE_CLIENT_SECRET': if (c.google) c.google.secret = v; break;
    case 'FOCUS_CAMPOS_EXTRAS': try { const o = v ? JSON.parse(v) : {}; c.focus.extra = o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { c.focus.extra = {}; } break;
  }
}

/** Num espaço de cliente, ele só cola as chaves dos canais dele (WhatsApp, Instagram e, se tiver o Hamilton, o emissor de notas). */
export function chavePermitidaAoCliente(c: Config, k: Chave): boolean {
  const ag = c.agentes ?? [];
  if (k.startsWith('WHATSAPP_') || k.startsWith('INSTAGRAM_')) return ag.includes('joe') || ag.includes('mac') || ag.includes('sherlock');
  if (k.startsWith('FOCUS_')) return ag.includes('hamilton');
  if (k === 'GEMINI_API_KEY' || k === 'MUSE_API_KEY') return ag.includes('mac');
  return false; // chave do Claude, voz e endereço público: da revenda
}

/** Confere um valor antes de guardar. Devolve a mensagem de erro, ou null. */
function validar(k: Chave, v: string): string | null {
  if (v.length > 4000) return 'valor grande demais';
  if (/[\r\n\t]/.test(v)) return 'tem quebra de linha — copie de novo, só o código';
  if (k === 'FOCUS_AMBIENTE' && v !== 'homologacao' && v !== 'producao') return 'use homologacao ou producao';
  if ((k === 'VOZ_URL' || k === 'PUBLIC_URL') && !/^https?:\/\/[^\s/]+/.test(v)) return 'precisa começar com https://';
  if ((k === 'WHATSAPP_PHONE_NUMBER_ID' || k === 'INSTAGRAM_USER_ID') && !/^\d{1,30}$/.test(v)) return 'é um número (só dígitos)';
  if (k === 'ANTHROPIC_API_KEY' && !/^sk-ant-/.test(v)) return 'a chave da Anthropic começa com sk-ant-';
  if (k === 'FOCUS_CAMPOS_EXTRAS') {
    try { const o = JSON.parse(v); if (!o || typeof o !== 'object' || Array.isArray(o)) return 'precisa ser um objeto JSON, ex.: {"regime_especial_tributacao": 0}'; } catch { return 'JSON inválido. Exemplo: {"regime_especial_tributacao": 0}'; }
  }
  if (k === 'GEMINI_API_KEY' && !/^[A-Za-z0-9_-]{20,200}$/.test(v)) return 'a chave do Google tem só letras, números, - e _ (copie de novo)';
  if (k === 'MUSE_API_KEY' && !/^\S{20,600}$/.test(v)) return 'a chave do Muse começa com LLM e não tem espaços (copie de novo)';
  if (k === 'ANUNCIOS_BRASIL_KEY' && !/^[\w.-]{12,300}$/.test(v)) return 'a chave da busca de anúncios não tem espaços (copie de novo)';
  if (k === 'META_BIBLIOTECA_TOKEN' && !/^[\w|.-]{30,1000}$/.test(v)) return 'a chave da Meta é comprida e não tem espaços (copie de novo)';
  if (k === 'GOOGLE_CLIENT_ID' && !/^[\w-]{10,120}\.apps\.googleusercontent\.com$/.test(v)) return 'o ID do cliente do Google termina com .apps.googleusercontent.com (copie de novo)';
  if (k === 'GOOGLE_CLIENT_SECRET' && !/^[\w-]{20,120}$/.test(v)) return 'a chave secreta do Google começa com GOCSPX- (copie de novo, sem espaços)';
  return null;
}

// --- cofre: AES-256-GCM com chave derivada do token do servidor ---
const chaveCofre = (token: string) => createHash('sha256').update(`cvs-cofre|${token}`).digest();
export function cifrar(token: string, texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chaveCofre(token), iv);
  const ct = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
export function decifrar(token: string, b64: string): string | null {
  try {
    const raw = Buffer.from(b64, 'base64');
    const d = createDecipheriv('aes-256-gcm', chaveCofre(token), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null; // o token do servidor mudou: a chave antiga não abre mais
  }
}

export function registerCredenciais(router: Router, config: Config, db: DB, log: (k: string, t: string) => void) {
  db.exec('CREATE TABLE IF NOT EXISTS credenciais (chave TEXT PRIMARY KEY, valor TEXT NOT NULL, updated_at TEXT NOT NULL)');
  // o que veio das variáveis do servidor (fica valendo quando a chave do app é apagada)
  const doServidor = Object.fromEntries(CHAVES.map((k) => [k, ler(config, k)])) as Record<Chave, string>;
  const FOCUS_PADRAO = ['https://api.focusnfe.com.br', 'https://homologacao.focusnfe.com.br'];
  const focusBaseFixa = !FOCUS_PADRAO.includes(config.focus.base); // endereço próprio (FOCUS_BASE_URL) fica como está

  const guardadas = (): Partial<Record<Chave, string>> => {
    const out: Partial<Record<Chave, string>> = {};
    for (const row of db.prepare('SELECT chave, valor FROM credenciais').all() as { chave: string; valor: string }[]) {
      if (!(CHAVES as readonly string[]).includes(row.chave)) continue;
      const v = decifrar(config.cofre ?? config.token, row.valor);
      if (v === null) log('erro', `Não consegui abrir a chave ${row.chave} (o token do servidor mudou). Envie de novo pelo app.`);
      else out[row.chave as Chave] = v;
    }
    return out;
  };

  const aplicar = () => {
    const g = guardadas();
    for (const k of CHAVES) gravar(config, k, g[k] ?? doServidor[k]);
    if (!focusBaseFixa) config.focus.base = FOCUS_PADRAO[config.focus.env === 'producao' ? 0 : 1];
    return g;
  };

  // a palavra-senha do webhook do WhatsApp: o servidor cria sozinho (a pessoa só copia)
  if (!doServidor.WHATSAPP_VERIFY_TOKEN && !guardadas().WHATSAPP_VERIFY_TOKEN) {
    db.prepare('INSERT INTO credenciais (chave, valor, updated_at) VALUES (?, ?, ?) ON CONFLICT(chave) DO NOTHING')
      .run('WHATSAPP_VERIFY_TOKEN', cifrar(config.cofre ?? config.token, `cvs-${randomBytes(12).toString('hex')}`), new Date().toISOString());
  }
  aplicar();

  const resumo = () => {
    const g = guardadas();
    const chaves = Object.fromEntries(CHAVES.map((k) => {
      const v = ler(config, k);
      const origem = g[k] !== undefined ? 'app' : doServidor[k] ? 'servidor' : null;
      return [k, { definida: Boolean(v), origem, ...(v ? (VISIVEIS.has(k) ? { valor: v } : { fim: v.length > 8 ? v.slice(-4) : '' }) : {}) }];
    }));
    return {
      ok: true,
      chaves,
      features: features(config),
      webhookWhatsapp: config.publicUrl ? `${config.publicUrl}/webhooks/whatsapp` : null,
      webhookInstagram: config.publicUrl ? `${config.publicUrl}/webhooks/instagram` : null,
      // links públicos que a Meta pede no app (política de privacidade, termos e exclusão de dados)
      paginas: config.publicUrl ? { privacidade: `${config.publicUrl}/privacidade`, termos: `${config.publicUrl}/termos`, exclusao: `${config.publicUrl}/exclusao-de-dados` } : null,
      // palavra-senha do webhook do Instagram: a própria, ou a do WhatsApp (mesmo app da Meta)
      verificacaoInstagram: config.instagram.verifyToken || config.whatsapp.verifyToken || null,
    };
  };

  router.add('GET', '/api/credenciais', ({ res }) => send(res, 200, resumo()));

  router.add('PUT', '/api/credenciais', async ({ req, res }) => {
    const body = await readJson<{ valores?: Record<string, unknown> }>(req, 64 * 1024);
    const valores = body.valores;
    if (!valores || typeof valores !== 'object' || Array.isArray(valores)) throw new HttpError(400, 'Envie { valores: { CHAVE: "valor" } }.');
    const erros: string[] = [];
    const pares: [Chave, string][] = [];
    for (const [k, raw] of Object.entries(valores)) {
      if (!(CHAVES as readonly string[]).includes(k)) { erros.push(`${k}: não é uma chave aceita`); continue; }
      if (config.cliente && !chavePermitidaAoCliente(config, k as Chave)) { erros.push(`${k}: esta chave é cuidada pela sua revenda (já vem incluída)`); continue; }
      if (typeof raw !== 'string') { erros.push(`${k}: precisa ser texto`); continue; }
      const v = raw.trim();
      const e = v ? validar(k as Chave, v) : null;
      if (e) erros.push(`${k}: ${e}`);
      else pares.push([k as Chave, v]);
    }
    if (erros.length) throw new HttpError(400, `Confira: ${erros.join('; ')}.`);
    salvar(pares);
    send(res, 200, resumo());
  });

  function salvar(pares: [Chave, string][]) {
    const agora = new Date().toISOString();
    for (const [k, v] of pares) {
      if (v) db.prepare('INSERT INTO credenciais (chave, valor, updated_at) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at').run(k, cifrar(config.cofre ?? config.token, v), agora);
      else db.prepare('DELETE FROM credenciais WHERE chave = ?').run(k);
    }
    aplicar();
    log('sistema', `Chaves atualizadas pelo app: ${pares.map(([k, v]) => `${k}${v ? '' : ' (apagada)'}`).join(', ')}.`);
  }
  return { salvar };
}
