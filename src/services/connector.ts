import { erroClaro } from '../lib/erroClaro.ts';
import { ESPACO } from '../lib/espaco';
import { definirPlano, planoCliente } from '../agents/registry';
// Conversa do app com o CVS Connector (o servidor da empresa).
import { getApp } from '../store/store';
import type { ConnectorInfo } from '../store/types';
import { nowISO } from '../lib/util';

export interface ConnectorConf { url: string; token: string }

export const cleanUrl = (u: string) => u.trim().replace(/\/+$/, '').replace(/\/api$/, '');

/** Endereço e token, se o servidor estiver conectado. */
export function connectorConf(): ConnectorConf | null {
  const c = getApp().integrations.connector;
  if (!c || c.status !== 'conectado' || !c.fields.url || !c.fields.token) return null;
  return { url: cleanUrl(c.fields.url), token: c.fields.token };
}

/** quem está no endereço do próprio servidor, com a senha do painel, é a revenda: o app dela é o painel das empresas, não o app dos agentes */
export function ehRevenda(): boolean {
  const c = connectorConf(), aqui = cleanUrl((window.location.origin + window.location.pathname).replace(/index\.html$/, ''));
  if (!c || ESPACO || planoCliente() || cleanUrl(c.url) !== aqui) return false;
  const eu = getApp().integrations.connector.info?.eu;
  return !eu || eu.papel === 'dono';
}

export function connectorFeatures(): ConnectorInfo['features'] | null {
  return connectorConf() ? getApp().integrations.connector.info?.features ?? null : null;
}

export class ConnectorError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ConnectorError'; // a mensagem já vem pronta do servidor
    this.status = status;
  }
}

/** Chamada autenticada ao servidor. Erros viram mensagens em português. */
export async function cApi<T = unknown>(path: string, init: RequestInit = {}, conf = connectorConf()): Promise<T> {
  if (!conf) throw new ConnectorError(0, 'O servidor ainda não está conectado. Toque em Conectar.');
  let r: Response;
  try {
    r = await fetch(conf.url + path, {
      signal: AbortSignal.timeout?.(!init.method || init.method === 'GET' ? 45_000 : 240_000), // ninguém fica olhando para uma espera que não acaba
      ...init,
      headers: { Authorization: `Bearer ${conf.token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
  } catch (e) {
    if ((e as Error)?.name === 'TimeoutError') throw new ConnectorError(0, 'Demorou demais. Tente de novo daqui a pouco.');
    throw new ConnectorError(0, navigator.onLine === false ? 'Você está sem internet. Tente de novo quando ela voltar.' : 'Não consegui falar com o servidor. Tente de novo em um minuto.');
  }
  const text = await r.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  // 409 com "conflict" é a sincronização pedindo para mesclar; qualquer outro 409 é erro de verdade
  if (!r.ok && !(r.status === 409 && (data as { conflict?: boolean } | null)?.conflict)) {
    const msg = (data as { mensagem?: string } | null)?.mensagem;
    if (r.status === 403 && ESPACO && /suspenso/.test(msg ?? '')) getApp().setIntegration('connector', { lastError: 'suspenso' }); // a revenda desativou: o app para na hora
    if (r.status === 401) throw new ConnectorError(401, 'Token do servidor inválido. Confira em Conexões › Servidor da empresa.');
    throw new ConnectorError(r.status, msg || `O servidor respondeu com erro ${r.status}.`);
  }
  return data as T;
}

/** Testa o endereço e o token e devolve o que o servidor tem ligado. */
export async function checkConnector(url: string, token: string): Promise<{ ok: boolean; message: string; info?: ConnectorInfo }> {
  const conf = { url: cleanUrl(url), token: token.trim() };
  if (!/^https?:\/\//.test(conf.url)) return { ok: false, message: 'O endereço precisa começar com https://' };
  try {
    const st = await cApi<{ ok: boolean; features: ConnectorInfo['features']; calendarUrl: string | null; eu?: ConnectorInfo['eu']; plano?: ConnectorInfo['plano'] }>('/api/status', {}, conf);
    if (!st?.ok) return { ok: false, message: 'Esse endereço não é um CVS Connector.' };
    const on = Object.entries({ IA: st.features.ia, WhatsApp: st.features.whatsapp, Instagram: st.features.instagram, 'Notas fiscais': st.features.nfse, Agenda: st.features.agenda })
      .filter(([, v]) => v).map(([k]) => k);
    return {
      ok: true,
      message: `Servidor conectado${st.eu && st.eu.papel !== 'dono' ? ` como ${st.eu.nome} (${st.eu.papel})` : ''}.${on.length ? ` Ligado: ${on.join(', ')}.` : ' Nenhum serviço ligado ainda — configure as variáveis no servidor.'}`,
      info: { features: st.features, calendarUrl: st.calendarUrl, checkedAt: nowISO(), eu: st.eu ?? null, plano: st.plano ?? null },
    };
  } catch (e) {
    return { ok: false, message: erroClaro(e) };
  }
}

/** Atualiza o que o servidor tem ligado (ao abrir o app). */
export async function refreshConnector() {
  const conf = connectorConf();
  if (!conf) return;
  const r = await checkConnector(conf.url, conf.token);
  if (!r.ok && ESPACO && /suspenso/i.test(r.message)) { getApp().setIntegration('connector', { lastError: 'suspenso' }); return; } // desativado: quando a revenda religa, volta sozinho
  // cliente da revenda com senha trocada: volta para a tela de entrar
  if (!r.ok && ESPACO && /inválido/i.test(r.message)) { getApp().setIntegration('connector', { status: 'desconectado', fields: {}, lastError: r.message }); return; }
  if (r.ok && r.info) {
    definirPlano(r.info.plano?.agentes, r.info.plano?.ferramentas);
    getApp().setIntegration('connector', { info: r.info, lastError: undefined });
    // o Hamilton passa a usar o emissor real quando o servidor tem um configurado
    const h = getApp().hamilton;
    if (r.info.features.nfse && h.provider === 'simulador') getApp().setHamilton({ provider: 'focusnfe' });
    if (!r.info.features.nfse && h.provider !== 'simulador') getApp().setHamilton({ provider: 'simulador', environment: 'homologacao' });
  }
}

export type Papel = 'dono' | 'fiscal' | 'equipe' | 'consulta';
/** Papel de quem usa este aparelho. Sem servidor, o aparelho é do dono. O servidor confere de novo em cada pedido. */
export function meuPapel(): Papel {
  return connectorConf() ? getApp().integrations.connector.info?.eu?.papel ?? 'dono' : 'dono';
}
export const podeEmitirNotas = () => ['dono', 'fiscal'].includes(meuPapel());
export const podeAlterar = () => meuPapel() !== 'consulta';
export const getPapelNome = () => { const e = connectorConf() ? getApp().integrations.connector.info?.eu : null; return e && e.papel !== 'dono' ? `${e.nome} (${e.papel})` : 'dono'; };

/** Link de instalação do cliente da revenda (#/entrar/<token>): conecta este aparelho ao espaço do cliente sozinho. */
export function entrarPeloConvite(): boolean {
  const m = window.location.hash.match(/^#\/entrar\/(cvsc_[0-9a-f]{48})$/);
  if (!m) return false;
  const url = (window.location.origin + window.location.pathname).replace(/index\.html$/, '').replace(/\/+$/, '');
  getApp().setIntegration('connector', { status: 'conectado', fields: { url, token: m[1] }, connectedAt: nowISO(), lastError: undefined });
  history.replaceState(null, '', window.location.pathname + '#/');
  return true;
}

/** um arquivo do servidor (foto), com a mesma entrada das outras chamadas */
export async function cBlob(path: string, conf = connectorConf()): Promise<Blob> {
  if (!conf) throw new ConnectorError(0, 'O servidor não está conectado.');
  const r = await fetch(`${conf.url}${path}`, { headers: { Authorization: `Bearer ${conf.token}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new ConnectorError(r.status, ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'A foto não abriu.');
  return r.blob();
}
