// Banco do Connector: SQLite embutido no Node (um arquivo em DATA_DIR).
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ARQUIVO, estragou, voltarCopia } from './copia.ts';

export type DB = DatabaseSync;

export function openDb(dataDir: string): DB {
  if (dataDir === ':memory:') return preparar(':memory:');
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, ARQUIVO);
  let motivo = '';
  for (let n = 0; ; n++) {
    try {
      const db = preparar(file);
      if (motivo) { // outra "vida" do arquivo: os celulares somam o que têm, em vez de apagar o que não veio na cópia
        db.prepare('UPDATE espaco SET epoca = ? WHERE id = 1').run(randomUUID());
        writeLog(db, 'erro', motivo); console.error(`[erro] ${motivo}`);
      }
      return db;
    } catch (e) {
      if (!estragou(e)) throw e;
      const dia = voltarCopia(dataDir, n);
      motivo = dia ? `O arquivo de dados estragou. Voltei sozinho a cópia de ${dia.split('-').reverse().join('/')}; o que mudou depois volta pelos celulares.` : 'O arquivo de dados estragou e não havia cópia. Comecei um novo; os celulares devolvem o que têm.';
    }
  }
}

function preparar(file: string): DB {
  const db = new DatabaseSync(file);
  try { tabelas(db); db.prepare('SELECT LENGTH(data) FROM state').get(); db.prepare('SELECT COUNT(*) FROM log').get(); return db; } catch (e) { try { db.close(); } catch { /* já fechado */ } throw e; }
}
function tabelas(db: DB) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ig_posts (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      media_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      caption TEXT NOT NULL,
      publish_at TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      ig_media_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ig_due ON ig_posts (status, publish_at);
    CREATE TABLE IF NOT EXISTS blobs (
      key TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wa_seen (
      wamid TEXT PRIMARY KEY,
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS espaco (id INTEGER PRIMARY KEY CHECK (id = 1), epoca TEXT NOT NULL);
  `);
  if (!(db.prepare('PRAGMA table_info(ig_posts)').all() as { name: string }[]).some((c) => c.name === 'container')) db.exec('ALTER TABLE ig_posts ADD COLUMN container TEXT');
  db.prepare('INSERT OR IGNORE INTO espaco (id, epoca) VALUES (1, ?)').run(randomUUID());
}
/** muda quando o arquivo nasce ou volta de uma cópia: avisa os celulares para somar, nunca apagar */
export const epocaDe = (db: DB) => String((db.prepare('SELECT epoca FROM espaco WHERE id = 1').get() as { epoca: string }).epoca);

export function writeLog(db: DB, kind: string, text: string) {
  db.prepare('INSERT INTO log (at, kind, text) VALUES (?, ?, ?)').run(new Date().toISOString(), kind, text.slice(0, 2000));
  db.prepare('DELETE FROM log WHERE id < (SELECT MAX(id) - 2000 FROM log)').run();
}
