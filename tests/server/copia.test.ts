import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { epocaDe, openDb } from '../../server/db.ts';
import { copiarHoje, copias } from '../../server/copia.ts';
import { putState, readState } from '../../server/state.ts';

const nova = () => mkdtempSync(join(tmpdir(), 'cvs-copia-'));
const estraga = (d: string) => { for (const f of readdirSync(d)) if (f.startsWith('cvs-connector.db')) writeFileSync(join(d, f), Buffer.alloc(8192, 65)); };

test('uma cópia por dia, guarda as duas mais novas e só copia de madrugada depois da primeira', () => {
  const d = nova(), db = openDb(d); putState(db, 0, { a: 1 });
  assert.equal(copiarHoje(db, d, new Date(2027, 0, 1, 15)), 'feita', 'a primeira não espera a madrugada');
  assert.equal(copiarHoje(db, d, new Date(2027, 0, 1, 23)), 'nada'); assert.equal(copiarHoje(db, d, new Date(2027, 0, 2, 1)), 'nada'); assert.equal(copiarHoje(db, d, new Date(2027, 0, 2, 3)), 'feita');
  assert.equal(copiarHoje(db, d, new Date(2027, 0, 3, 3)), 'feita'); assert.deepEqual(copias(d), ['2027-01-03.db', '2027-01-02.db']);
  db.close(); rmSync(d, { recursive: true });
});

test('arquivo estragado: volta a cópia sozinho, guarda o estragado e avisa os celulares para somar', () => {
  const d = nova(); let db = openDb(d); putState(db, 0, { clientes: ['Ana'] }); const antes = epocaDe(db);
  copiarHoje(db, d, new Date(2027, 0, 1, 3)); putState(db, 1, { clientes: ['Ana', 'Bia'] }); db.close();
  db = openDb(d); assert.equal(epocaDe(db), antes, 'abrir normal não muda nada'); assert.equal(readState(db).version, 2); db.close();
  estraga(d); db = openDb(d);
  assert.deepEqual(readState(db).data, { clientes: ['Ana'] }); assert.notEqual(epocaDe(db), antes); assert.ok(readdirSync(d).some((f) => f.startsWith('estragado-')), 'não apaga o estragado');
  assert.match(String((db.prepare("SELECT text FROM log WHERE kind = 'erro'").get() as { text: string }).text), /cópia de 01\/01\/2027/); db.close();
  // as cópias também estragadas: começa do zero em vez de não abrir
  for (const c of copias(d)) writeFileSync(join(d, 'copias', c), Buffer.alloc(9000, 66));
  estraga(d); db = openDb(d); assert.equal(readState(db).version, 0); db.close(); rmSync(d, { recursive: true });
});

test('cópia nunca troca uma boa por uma estragada', () => {
  const d = nova(), db = openDb(d); db.exec('CREATE TABLE g (x BLOB)'); for (let i = 0; i < 60; i++) db.prepare('INSERT INTO g VALUES (randomblob(9000))').run();
  copiarHoje(db, d, new Date(2027, 0, 1, 3)); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close();
  const f = join(d, 'cvs-connector.db'); mkdirSync(join(d, 'x')); // estraga só o meio do arquivo
  const fs = process.getBuiltinModule('node:fs'); const h = fs.openSync(f, 'r+'); fs.writeSync(h, Buffer.alloc(200_000, 0xff), 0, 200_000, 60_000); fs.closeSync(h);
  let aberto; try { aberto = openDb(d); } catch { aberto = null; }
  if (aberto) { try { copiarHoje(aberto, d, new Date(2027, 0, 2, 3)); } catch { /* recusou: certo */ } assert.ok(existsSync(join(d, 'copias', '2027-01-01.db'))); aberto.close(); }
  rmSync(d, { recursive: true });
});
