// Banco do Connector: SQLite embutido no Node (um arquivo em DATA_DIR).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;

export function openDb(dataDir: string): DB {
  let file = ':memory:';
  if (dataDir !== ':memory:') {
    mkdirSync(dataDir, { recursive: true });
    file = join(dataDir, 'cvs-connector.db');
  }
  const db = new DatabaseSync(file);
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
  `);
  return db;
}

export function writeLog(db: DB, kind: string, text: string) {
  db.prepare('INSERT INTO log (at, kind, text) VALUES (?, ?, ?)').run(new Date().toISOString(), kind, text.slice(0, 2000));
  db.prepare('DELETE FROM log WHERE id < (SELECT MAX(id) - 2000 FROM log)').run();
}
