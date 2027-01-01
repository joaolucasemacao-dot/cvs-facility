import { erroClaro } from '../lib/erroClaro.ts';
import { chave } from '../lib/espaco';
// Sincronização entre aparelhos pelo CVS Connector.
// Puxa ao abrir, ao voltar para o app e a cada 20 s; envia 1,5 s depois de cada mudança.
// Se dois aparelhos mudarem ao mesmo tempo, mescla pelos três lados (src/lib/merge.ts): nada se perde.
import { create } from 'zustand';
import { PADROES, useApp } from '../store/store';
import { arrumar } from '../lib/arrumar';
import { apagar, gravar, ler } from '../lib/aperto';
import { mergeDocs } from '../lib/merge';
import { meuPapel, cApi, connectorConf } from './connector';
import { flushBlobQueue, localBlobKeys, queueBlobs } from '../lib/blobs';

type Rec = Record<string, unknown>;
const META_KEY = chave('cvs-sync-meta');
/** Ficam só neste aparelho: chaves/tokens e preferências do aparelho. */
const LOCAL_ONLY = new Set(['integrations', 'settings']);

export interface SyncStatus { state: 'desligado' | 'sincronizando' | 'ok' | 'offline' | 'erro'; lastAt: string | null; message: string }
export const useSync = create<SyncStatus>(() => ({ state: 'desligado', lastAt: null, message: '' }));

interface Meta { version: number; base: Rec | null; url: string; epoca?: string }
const readMeta = async (): Promise<Meta> => { try { return JSON.parse((await ler(META_KEY)) || '') as Meta; } catch { return { version: 0, base: null, url: '' }; } };
// sem espaço: esquece a base, em vez de misturar com uma velha
const writeMeta = async (m: Meta) => { if (!(await gravar(META_KEY, JSON.stringify(m)))) await apagar(META_KEY); };

/** Os dados da empresa que vão para o servidor. */
export function extractDoc(): Rec {
  const s = useApp.getState() as unknown as Rec;
  const out: Rec = {};
  for (const [k, v] of Object.entries(s)) if (typeof v !== 'function' && !LOCAL_ONLY.has(k)) out[k] = v;
  const settings = s.settings as { model?: string; effort?: string; modeloJoe?: string; onboarded?: boolean };
  out.settings = { model: settings.model, effort: settings.effort, modeloJoe: settings.modeloJoe ?? '', ...(settings.onboarded && (s.company as { sobre?: string })?.sobre ? { onboarded: true } : {}) }; // o Joe do servidor usa estas escolhas
  return JSON.parse(JSON.stringify(out)) as Rec;
}

let applying = false;
function applyDoc(doc: Rec) {
  const patch: Rec = {};
  for (const [k, v] of Object.entries(doc)) if (!LOCAL_ONLY.has(k)) patch[k] = v;
  const remoteSettings = (doc.settings ?? {}) as { model?: string; effort?: 'low' | 'medium' | 'high'; modeloJoe?: string; onboarded?: boolean };
  const cur = useApp.getState().settings;
  patch.settings = { ...cur, ...(remoteSettings.onboarded ? { onboarded: true } : {}), // já configurou em outro aparelho: não repete a entrada
     ...(remoteSettings.model ? { model: remoteSettings.model } : {}), ...(remoteSettings.effort ? { effort: remoteSettings.effort } : {}), ...(remoteSettings.modeloJoe !== undefined ? { modeloJoe: remoteSettings.modeloJoe } : {}) };
  applying = true;
  try { useApp.setState(patch as never); } finally { applying = false; }
}

/** comprime antes de enviar (poupa o plano de dados); navegador antigo manda como está */
async function apertar(t: string): Promise<RequestInit> {
  if (t.length < 20_000 || typeof CompressionStream === 'undefined') return { body: t };
  try { const b = await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).blob(); return { body: b, headers: { 'Content-Encoding': 'gzip' } }; } catch { return { body: t }; }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
let running: Promise<void> | null = null;
let dirty = false;

async function cycle(): Promise<void> {
  const conf = connectorConf();
  if (!conf) { useSync.setState({ state: 'desligado', message: '' }); return; }
  let meta = await readMeta();
  if (meta.url !== conf.url) meta = { version: 0, base: null, url: conf.url }; // outro servidor: começa do zero
  useSync.setState({ state: 'sincronizando' });
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await cApi<{ version: number; data?: Rec | null; unchanged?: boolean; epoca?: string }>(`/api/sync?since=${meta.version}&epoca=${meta.epoca ?? ''}`);
      // o servidor voltou de uma cópia (ou nasceu de novo): o que falta lá não foi apagado. Soma tudo e manda de novo, com as fotos
      const voltou = meta.version > 0 && ((!!meta.epoca && !!remote.epoca && remote.epoca !== meta.epoca) || remote.version < meta.version);
      dirty = false; // a partir daqui, qualquer mudança feita durante o envio pede mais uma volta
      const local = extractDoc();
      let target = local;
      if (!remote.unchanged && (voltou || remote.version !== meta.version)) {
        // servidor tem novidade: mescla com o que mudou aqui
        // sem base em comum (aparelho novo/reconectado): o servidor vale nos campos simples e as listas se somam
        target = !remote.data ? local : voltou ? mergeDocs(local, remote.data, null) : meta.base ? mergeDocs(local, remote.data, meta.base) : mergeDocs(remote.data, local, null);
        target = arrumar(target, PADROES); // item estragado é consertado aqui e volta certo para o servidor
        if (!same(target, local)) applyDoc(target);
        meta = { version: remote.version, base: remote.data ?? null, url: conf.url, epoca: remote.epoca };
        await writeMeta(meta);
        if (voltou) queueBlobs(await localBlobKeys());
      }
      if (meta.base && same(target, meta.base)) break; // nada a enviar
      // acesso só de consulta: recebe as novidades, mas nunca envia alterações
      if (meuPapel() === 'consulta') break;
      const put = await cApi<{ version: number; conflict?: boolean; data?: Rec; epoca?: string }>('/api/sync', { method: 'PUT', ...(await apertar(JSON.stringify({ baseVersion: meta.version, epoca: meta.epoca, data: target }))) });
      if (put.conflict) continue; // outro aparelho gravou no meio: puxa e mescla de novo
      meta = { version: put.version, base: target, url: conf.url, epoca: put.epoca ?? meta.epoca };
      await writeMeta(meta);
      break;
    }
    await flushBlobQueue();
    useSync.setState({ state: 'ok', lastAt: new Date().toISOString(), message: '' });
  } catch (e) {
    const offline = !navigator.onLine || (e as { status?: number }).status === 0;
    useSync.setState({ state: offline ? 'offline' : 'erro', message: erroClaro(e) });
  }
}

/** Sincroniza agora (se já estiver sincronizando, espera e roda de novo). */
export function syncNow(): Promise<void> {
  if (running) { dirty = true; return running; }
  running = cycle().finally(() => {
    running = null;
    if (dirty) { dirty = false; void syncNow(); }
  });
  return running;
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;

/** Liga a sincronização (uma vez, ao abrir o app). */
export function startSync() {
  if (started) return;
  started = true;
  useApp.subscribe((s, prev) => {
    if (applying || !connectorConf()) return;
    const changed = Object.keys(s).some((k) => !LOCAL_ONLY.has(k) && typeof (s as unknown as Rec)[k] !== 'function' && (s as unknown as Rec)[k] !== (prev as unknown as Rec)[k]);
    const modelChanged = s.settings.model !== prev.settings.model || s.settings.onboarded !== prev.settings.onboarded;
    if (!changed && !modelChanged) return;
    dirty = true;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { void syncNow(); }, 1500);
  });
  const pull = () => { if (connectorConf() && document.visibilityState === 'visible') void syncNow(); };
  setInterval(pull, 20_000);
  document.addEventListener('visibilitychange', pull);
  window.addEventListener('online', pull);
  window.addEventListener('focus', pull);
  void syncNow();
}

/** Primeira conexão deste aparelho a um servidor: envia todos os arquivos daqui. */
export async function onConnectorConnected() {
  await writeMeta({ version: 0, base: null, url: connectorConf()?.url ?? '' });
  queueBlobs(await localBlobKeys());
  await syncNow();
}

/** Desconectar: esquece a versão (os dados ficam neste aparelho). */
export function onConnectorDisconnected() {
  void apagar(META_KEY);
  useSync.setState({ state: 'desligado', lastAt: null, message: '' });
}
