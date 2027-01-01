// O celular reserva pouco espaço "rápido" por aplicativo (cerca de 5 milhões de letras). Dado grande vai para o
// armazenamento grande do navegador (IndexedDB) e, no lugar dele, fica só um aviso de onde está.
export const GRANDE = 900_000, SELO = 'NO-IDB:';
let banco: Promise<IDBDatabase> | null = null;
const abrir = () => (banco ??= new Promise((ok, no) => { const r = indexedDB.open('cvs-grande', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => { banco = null; no(r.error ?? new Error('sem banco')); }; }));
const fazer = async <T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const t = (await abrir()).transaction('kv', modo), r = fn(t.objectStore('kv')); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error ?? new Error('não gravou')); }); };

/** grava no lugar certo; devolve falso se não coube em lugar nenhum */
export async function gravar(nome: string, texto: string): Promise<boolean> {
  if (texto.length < GRANDE) try { const era = localStorage.getItem(nome)?.startsWith(SELO); localStorage.setItem(nome, texto); if (era) void fazer('readwrite', (s) => s.delete(nome)).catch(() => undefined); return true; } catch { /* cheio: tenta o grande */ }
  try { await fazer('readwrite', (s) => s.put(texto, nome)); localStorage.setItem(nome, SELO + texto.length); return true; } catch { /* navegador sem IndexedDB */ }
  try { localStorage.setItem(nome, texto); return true; } catch { return false; }
}
export const estaNoGrande = (t: string | null) => !!t?.startsWith(SELO);
export async function ler(nome: string): Promise<string | null> { const t = localStorage.getItem(nome); return estaNoGrande(t) ? (await fazer<string | undefined>('readonly', (s) => s.get(nome)).catch(() => undefined)) ?? null : t; }
export async function apagar(nome: string) { localStorage.removeItem(nome); await fazer('readwrite', (s) => s.delete(nome)).catch(() => undefined); }
