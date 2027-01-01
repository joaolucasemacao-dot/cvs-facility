// Documento sincronizado: a "memória" da empresa compartilhada entre celular, notebook e o próprio servidor.
// Cada gravação aumenta a versão. O app só grava se partir da versão atual (senão recebe 409 e mescla).
import type { DB } from './db.ts';

export type Doc = Record<string, unknown>;

export interface Stored { version: number; data: Doc | null; updatedAt: string | null }

export function readState(db: DB): Stored {
  const row = db.prepare('SELECT version, data, updated_at FROM state WHERE id = 1').get() as
    | { version: number; data: string; updated_at: string }
    | undefined;
  if (!row) return { version: 0, data: null, updatedAt: null };
  return { version: Number(row.version), data: JSON.parse(row.data) as Doc, updatedAt: row.updated_at };
}

function write(db: DB, version: number, data: Doc) {
  const at = new Date().toISOString();
  db.prepare(
    'INSERT INTO state (id, version, data, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version, data = excluded.data, updated_at = excluded.updated_at',
  ).run(version, JSON.stringify(data), at);
  return at;
}

export type PutResult = { ok: true; version: number; updatedAt: string } | { ok: false; current: Stored };

/** Gravação otimista: só aceita se baseVersion for a versão atual. */
export function putState(db: DB, baseVersion: number, data: Doc): PutResult {
  const cur = readState(db);
  if (cur.version !== baseVersion) return { ok: false, current: cur };
  const version = cur.version + 1;
  const updatedAt = write(db, version, data);
  return { ok: true, version, updatedAt };
}

/**
 * Alteração feita pelo próprio servidor (ex.: Joe respondeu no WhatsApp, post publicado).
 * Síncrona: no Node nada roda no meio, então é atômica.
 */
export function mutateState(db: DB, fn: (data: Doc) => boolean | void): Stored | null {
  // tudo ou nada: se o servidor cair no meio, o documento e o que a função gravou em outras tabelas voltam juntos
  db.exec('SAVEPOINT muda');
  try {
    const cur = readState(db); // leitura nova a cada chamada: pode alterar direto, sem copiar
    if (!cur.data || fn(cur.data) === false) { db.exec('RELEASE muda'); return cur.data ? readState(db) : null; } // null: o app ainda não enviou os dados da empresa
    const version = cur.version + 1, updatedAt = write(db, version, cur.data);
    db.exec('RELEASE muda');
    return { version, data: cur.data, updatedAt };
  } catch (e) { db.exec('ROLLBACK TO muda'); db.exec('RELEASE muda'); throw e; }
}
