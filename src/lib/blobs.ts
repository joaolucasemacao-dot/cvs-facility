import { chave } from './espaco';
// Arquivos pesados (áudios, fotos, artes, documentos) ficam no IndexedDB do aparelho.
// Com o CVS Connector, cada arquivo também vai para o servidor, e o outro aparelho baixa quando precisar.
import { createStore, get, set, del, keys } from 'idb-keyval';
import { uid } from './util';
import { connectorConf } from '../services/connector';

const store = createStore(chave('cvs-facility'), 'blobs');
const QUEUE_KEY = chave('cvs-blob-queue');

const readQueue = (): string[] => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
const writeQueue = (q: string[]) => { try { localStorage.setItem(QUEUE_KEY, JSON.stringify([...new Set(q)])); } catch { /* sem espaço */ } };

let flushing = false;
/** Envia ao servidor os arquivos que ainda não subiram (chamado a cada sincronização). */
export async function flushBlobQueue() {
  const conf = connectorConf();
  if (!conf || flushing) return;
  flushing = true;
  try {
    for (const key of readQueue()) {
      const blob = await get<Blob>(key, store);
      if (blob) {
        const r = await fetch(`${conf.url}/api/blobs/${encodeURIComponent(key)}`, {
          method: 'PUT', headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': blob.type || 'application/octet-stream' }, body: blob,
        }).catch(() => null);
        if (!r || r.status >= 500 || r.status === 401 || r.status === 403 || r.status === 429) break; // sem internet: tenta na próxima
        // arquivo recusado (grande demais, tipo errado): não pode travar a fila dos outros
      }
      writeQueue(readQueue().filter((k) => k !== key));
    }
  } finally {
    flushing = false;
  }
}

export async function putBlob(blob: Blob, prefix = 'b_'): Promise<string> {
  const key = uid(prefix);
  await set(key, blob, store);
  if (connectorConf()) {
    writeQueue([...readQueue(), key]);
    void flushBlobQueue();
  }
  return key;
}

export async function getBlob(key: string): Promise<Blob | undefined> {
  const local = await get<Blob>(key, store);
  if (local) return local;
  const conf = connectorConf();
  if (!conf) return undefined;
  // criado em outro aparelho: baixa do servidor e guarda aqui
  const r = await fetch(`${conf.url}/api/blobs/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${conf.token}` } }).catch(() => null);
  if (!r?.ok) return undefined;
  const blob = await r.blob();
  await set(key, blob, store);
  return blob;
}

export async function deleteBlob(key?: string) {
  if (!key) return;
  await del(key, store);
  writeQueue(readQueue().filter((k) => k !== key));
  const conf = connectorConf();
  if (conf) void fetch(`${conf.url}/api/blobs/${encodeURIComponent(key)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${conf.token}` } }).catch(() => null);
}

export async function clearBlobs() {
  const all = await keys(store);
  await Promise.all(all.map((k) => del(k, store)));
  writeQueue([]);
}

/** Todas as chaves guardadas neste aparelho (para enviar tudo ao conectar o servidor pela 1ª vez). */
export async function localBlobKeys(): Promise<string[]> {
  return (await keys(store)).map(String);
}
export function queueBlobs(keysToSend: string[]) {
  writeQueue([...readQueue(), ...keysToSend]);
}

const urlCache = new Map<string, string>();
export async function blobUrl(key?: string): Promise<string | undefined> {
  if (!key) return undefined;
  if (urlCache.has(key)) return urlCache.get(key);
  const b = await getBlob(key);
  if (!b) return undefined;
  const url = URL.createObjectURL(b);
  urlCache.set(key, url);
  return url;
}
