// Configuração do CVS Connector — tudo por variáveis de ambiente (nada de segredo no código).
import { createHmac } from 'node:crypto';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export interface Config {
  port: number;
  dataDir: string;
  /** endereço público do servidor (https://...), usado para links de mídia e de agenda */
  publicUrl: string;
  /** senha do app para falar com o servidor */
  token: string;
  staticDir: string;
  anthropic: { key: string; base: string };
  whatsapp: { token: string; phoneId: string; verifyToken: string; appSecret: string };
  /** appSecret/verifyToken: webhook do Direct e dos comentários (vazio = usa os do WhatsApp, mesmo app da Meta) */
  instagram: { token: string; userId: string; appSecret: string; verifyToken: string };
  graphBase: string;
  focus: { token: string; env: 'homologacao' | 'producao'; base: string; extra: Record<string, unknown> };
  /** serviço de voz Kokoro (Python) — o Connector faz a ponte, o app nunca chama localhost em produção */
  voz: { url: string; token: string };
  /** gerador de imagens opcional da Jesse (Google Gemini) */
  gemini: { key: string; base: string; modelo: string; /** modelo que transcreve os áudios dos clientes */ modeloAudio: string };
  /** Muse Image (Meta Model API): gerador de imagens principal da Jesse quando tem chave */
  muse?: { key: string; base: string; modelo: string };
  // (a cobrança do Muse é da conta da Meta: museEstado.parado guarda quando ela recusou)
  /** "Entrar com o Google": envia pelo Gmail de cada empresa. volta = endereço cadastrado no Google Cloud (um só, no servidor principal) */
  /** chave da Biblioteca de Anúncios da Meta (Espião): uma só, da revenda */
  /** token = Biblioteca de Anúncios da Meta (Europa); br = busca de anúncios do Brasil (ScrapeCreators) */
  espiao?: { token: string; venceu?: boolean; br?: string; brProblema?: '' | 'chave' | 'credito'; brSaldo?: number };
  /** Google Maps (Places API): uma chave só, da revenda */
  mapa?: { key: string };
  google?: { id: string; secret: string; readonly volta: string };
  timezone: string;
  /** servidor de demonstração (plano grátis, sem disco): cria clientes de exemplo e deixa o painel restaurar os que sumiram */
  demo?: boolean;
  /** espaço de um cliente da revenda: só estes agentes funcionam (vazio/ausente = todos) */
  agentes?: string[];
  /** ferramentas ligadas para este cliente (ausente = todas) */
  ferramentas?: string[];
  cliente?: { id: string; nome: string; /** créditos que um vídeo aprovado rende (0 = não rende) */ premioVideo?: () => number; videoChegou?: (tema: string) => void; /** endereço do site (curto e próprio), que fica no painel da revenda */ site?: ReturnType<import('./dominios.ts').Dominios['para']>; /** créditos do mês (null = sem limite) */ creditos?: () => { total: number; extra: number; pedido: string | null } | null; /** a revenda tem a inteligência ligada (mesmo que os créditos deste cliente tenham acabado) */ temIa?: () => boolean; /** a revenda desativou? (false = nada funciona) */ ativo?: () => boolean; pedirCreditos?: (recado: string) => void };
  /** segredo fixo do cofre de chaves (espaço de cliente): não muda quando a senha muda */
  cofre?: string;
}

function parseExtra(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    throw new Error('FOCUS_CAMPOS_EXTRAS precisa ser um JSON válido, ex.: {"regime_especial_tributacao": 0}');
  }
}

export function loadConfig(): Config {
  const focusEnv = env('FOCUS_AMBIENTE', 'homologacao') === 'producao' ? 'producao' : 'homologacao';
  const c: Config = {
    port: Number(env('PORT', '8787')) || 8787,
    dataDir: env('DATA_DIR', './data'),
    // no Render, RENDER_EXTERNAL_URL já vem preenchido com o endereço do servidor
    publicUrl: (env('PUBLIC_URL') || env('RENDER_EXTERNAL_URL')).replace(/\/$/, ''),
    token: env('CONNECTOR_TOKEN'),
    staticDir: env('STATIC_DIR', './dist'),
    anthropic: { key: env('ANTHROPIC_API_KEY'), base: env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com').replace(/\/$/, '') },
    whatsapp: {
      token: env('WHATSAPP_TOKEN'),
      phoneId: env('WHATSAPP_PHONE_NUMBER_ID'),
      verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
      appSecret: env('WHATSAPP_APP_SECRET'),
    },
    instagram: { token: env('INSTAGRAM_TOKEN'), userId: env('INSTAGRAM_USER_ID'), appSecret: env('INSTAGRAM_APP_SECRET'), verifyToken: env('INSTAGRAM_VERIFY_TOKEN') },
    graphBase: env('GRAPH_BASE_URL', 'https://graph.facebook.com/v23.0').replace(/\/$/, ''),
    focus: {
      token: env('FOCUS_TOKEN'),
      env: focusEnv,
      base: env('FOCUS_BASE_URL', focusEnv === 'producao' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br').replace(/\/$/, ''),
      extra: parseExtra(env('FOCUS_CAMPOS_EXTRAS')),
    },
    voz: { url: env('VOZ_URL').replace(/\/$/, ''), token: env('VOZ_TOKEN') },
    gemini: {
      key: env('GEMINI_API_KEY'),
      base: env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com').replace(/\/$/, ''),
      modelo: env('GEMINI_MODELO_IMAGEM', 'gemini-3.1-flash-image-preview'),
      modeloAudio: env('GEMINI_MODELO_AUDIO', 'gemini-2.5-flash'),
    },
    muse: {
      key: env('MUSE_API_KEY') || env('MODEL_API_KEY'),
      base: env('MUSE_BASE_URL', 'https://api.meta.ai/v1').replace(/\/$/, ''),
      modelo: env('MUSE_MODELO', 'muse-image-2.0'),
    },
    timezone: env('TZ', 'America/Sao_Paulo'),
    demo: env('DEMO') === '1',
  };
  c.espiao = { token: env('META_BIBLIOTECA_TOKEN'), br: env('ANUNCIOS_BRASIL_KEY') };
  c.mapa = { key: env('GOOGLE_MAPS_KEY') };
  c.google = { id: env('GOOGLE_CLIENT_ID'), secret: env('GOOGLE_CLIENT_SECRET'), get volta() { return c.publicUrl ? `${c.publicUrl}/api/google/volta` : ''; } };
  return c;
}

export function validateConfig(c: Config): string[] {
  const problems: string[] = [];
  if (c.token.length < 24) problems.push('CONNECTOR_TOKEN ausente ou curto (mínimo 24 caracteres). Gere um com: openssl rand -hex 24');
  return problems;
}

/** Segredo estável do link da agenda (derivado do token: trocar o token troca o link). */
export const calendarSecret = (c: Config) => createHmac('sha256', c.token).update('cvs-calendar').digest('hex').slice(0, 32);

/**
 * Endereço da API do Instagram, conforme a documentação oficial da Meta:
 * token do "Login do Instagram" (começa com IG) → graph.instagram.com; token de Página do Facebook → graph.facebook.com.
 * Mantém a mesma versão configurada em GRAPH_BASE_URL.
 */
export function igBase(c: Config): string {
  const fixo = (process.env.INSTAGRAM_GRAPH_BASE ?? '').trim().replace(/\/$/, '');
  if (fixo) return fixo;
  if (!c.instagram.token.startsWith('IG')) return c.graphBase;
  const versao = c.graphBase.match(/\/(v\d+\.\d+)$/)?.[1] ?? 'v23.0';
  return `https://graph.instagram.com/${versao}`;
}

/** Segredo e token do webhook do Instagram (se não tiver próprio, usa os do WhatsApp: é o mesmo app da Meta). */
export const igWebhook = (c: Config) => ({
  appSecret: c.instagram.appSecret || c.whatsapp.appSecret,
  verifyToken: c.instagram.verifyToken || c.whatsapp.verifyToken,
});

/** a Meta recusou por falta de cartão: por 30 minutos a Jesse nem tenta (faz a arte sem imagem nova) e depois tenta de novo sozinha */
export const museEstado = { parado: 0, link: '', /** já criou uma imagem de verdade */ ok: false };
export const museParado = () => Date.now() - museEstado.parado < 30 * 60_000;

/** O que está ligado — mostrado ao app em /api/status (nunca os segredos). */
export function features(c: Config) {
  return {
    ia: Boolean(c.anthropic.key),
    whatsapp: Boolean(c.whatsapp.token && c.whatsapp.phoneId),
    whatsappWebhook: Boolean(c.whatsapp.verifyToken && c.whatsapp.appSecret),
    instagram: Boolean(c.instagram.token && c.instagram.userId && c.publicUrl),
    /** o Joe atende o Direct e os comentários (precisa do webhook assinado) */
    instagramDm: Boolean(c.instagram.token && c.instagram.userId && igWebhook(c).appSecret && igWebhook(c).verifyToken),
    nfse: Boolean(c.focus.token),
    nfseAmbiente: c.focus.env,
    agenda: Boolean(c.publicUrl),
    voz: Boolean(c.voz.url),
    imagem: Boolean(c.gemini.key || (c.muse?.key && !museParado())),
    audio: Boolean(c.gemini.key), // o servidor transcreve o que o dono fala
    /** a Jesse cria as imagens com o Muse (Meta) */
    /** o Espião busca anúncios sozinho */
    mapa: Boolean(c.mapa?.key),
    espiao: Boolean((c.espiao?.br && c.espiao.brProblema !== 'chave') || (c.espiao?.token && !c.espiao.venceu)),
    muse: Boolean(c.muse?.key && !museParado()),
  };
}
