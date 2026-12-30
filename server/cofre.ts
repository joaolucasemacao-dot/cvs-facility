// Guarda uma chave cifrada na tabela kv (Mercado Pago, conta de anúncios…). Nunca volta para o app.
import type { Deps } from './app.ts';
import { cifrar, decifrar } from './credenciais.ts';

export function cofreDe<T extends object>({ db, config }: Deps, nome: string) {
  db.exec('CREATE TABLE IF NOT EXISTS kv (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)');
  const k = () => config.cofre ?? config.token;
  return {
    ler(): T | null {
      const r = db.prepare('SELECT valor FROM kv WHERE chave = ?').get(nome) as { valor: string } | undefined;
      try { return r ? JSON.parse(decifrar(k(), r.valor) ?? 'null') as T | null : null; } catch { return null; }
    },
    guardar(v: T | null) {
      if (v) db.prepare('INSERT INTO kv (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor').run(nome, cifrar(k(), JSON.stringify(v)));
      else db.prepare('DELETE FROM kv WHERE chave = ?').run(nome);
    },
  };
}
