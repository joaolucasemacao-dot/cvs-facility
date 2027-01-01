// Cópia de segurança de cada empresa, todo dia, e a volta sozinha quando o arquivo estraga.
// Fica em <pasta da empresa>/copias/AAAA-MM-DD.db (as 2 mais novas). Protege de arquivo estragado e de
// desligamento no meio; contra perda do disco inteiro, vale a cópia do próprio servidor contratado.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from './db.ts';

export const ARQUIVO = 'cvs-connector.db';
const DIA = /^\d{4}-\d{2}-\d{2}\.db$/, GUARDAR = 2;
const pasta = (dataDir: string) => join(dataDir, 'copias');
export const copias = (dataDir: string) => { try { return readdirSync(pasta(dataDir)).filter((f) => DIA.test(f)).sort().reverse(); } catch { return []; } };
/** 11 = arquivo estragado; 26 = não é um banco. Disco cheio ou ocupado não entra: o arquivo está bom. */
export const estragou = (e: unknown) => [11, 26].includes(Number((e as { errcode?: number })?.errcode) & 0xff);

/** uma cópia a cada 20 segundos no servidor inteiro, para ninguém sentir */
let ultima = 0;
export const vezDaCopia = () => Date.now() - ultima > 20_000;
export const copiei = () => { ultima = Date.now(); };

/** Uma cópia por dia, de madrugada (ou já, se ainda não existe nenhuma e é pequena). Devolve o que fez. */
export function copiarHoje(db: DB, dataDir: string, agora = new Date()): 'feita' | 'nada' | 'sem-espaco' {
  if (dataDir === ':memory:') return 'nada';
  const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`, tem = copias(dataDir);
  if (tem[0] && tem[0] >= `${hoje}.db`) return 'nada';
  const tamanho = statSync(join(dataDir, ARQUIVO)).size, madrugada = agora.getHours() >= 2 && agora.getHours() < 6;
  const atrasada = !tem[0] || agora.getTime() - new Date(`${tem[0].slice(0, 10)}T12:00:00`).getTime() > 40 * 36e5;
  if (!madrugada && !(atrasada && tamanho < 60 * 1048576)) return 'nada';
  const disco = statfsSync(dataDir); if (Number(disco.bavail) * Number(disco.bsize) < tamanho * 1.3 + 200 * 1048576) return 'sem-espaco';
  mkdirSync(pasta(dataDir), { recursive: true });
  const fim = join(pasta(dataDir), `${hoje}.db`), meio = `${fim}.meio`;
  rmSync(meio, { force: true });
  db.prepare('VACUUM INTO ?').run(meio); // lê tudo: se algo estiver estragado, falha aqui e a cópia boa de ontem fica
  renameSync(meio, fim);
  for (const velha of copias(dataDir).slice(GUARDAR)) rmSync(join(pasta(dataDir), velha), { force: true });
  return 'feita';
}

/** Separa o arquivo estragado (não apaga) e põe no lugar a cópia `n` (0 = a mais nova). null = acabaram as cópias. */
export function voltarCopia(dataDir: string, n: number): string | null {
  const la = join(dataDir, `estragado-${Date.now()}-${n}`);
  for (const f of [ARQUIVO, `${ARQUIVO}-wal`, `${ARQUIVO}-shm`]) if (existsSync(join(dataDir, f))) { mkdirSync(la, { recursive: true }); renameSync(join(dataDir, f), join(la, f)); }
  const c = copias(dataDir)[n];
  if (!c) return null;
  copyFileSync(join(pasta(dataDir), c), join(dataDir, ARQUIVO));
  return c.slice(0, 10);
}
