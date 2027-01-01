// Acessos da equipe: cada pessoa entra com o próprio token, e o servidor decide o que ela pode fazer.
// O token principal (CONNECTOR_TOKEN) é o do dono. Tokens de pessoas ficam guardados só como hash (SHA-256).
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { DB } from './db.ts';
import { HttpError, readJson, safeEqual, send, tokenFrom, type Router } from './http.ts';

export type Papel = 'dono' | 'fiscal' | 'equipe' | 'consulta';
export interface Usuario { id: string; nome: string; papel: Papel }

export const PAPEIS: Record<Exclude<Papel, 'dono'>, string> = {
  fiscal: 'Fiscal: usa o app e emite/cancela notas; não mexe em chaves nem em acessos',
  equipe: 'Equipe: usa o app no dia a dia; não emite nem cancela notas; não mexe em chaves nem em acessos',
  consulta: 'Consulta: só vê (notas, documentos, relatórios); não altera nada',
};

const hash = (t: string) => createHash('sha256').update(`cvs-usuario|${t}`).digest('hex');

export function prepararUsuarios(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS usuarios (id TEXT PRIMARY KEY, nome TEXT NOT NULL, papel TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, criado_em TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1)`);
}

/** Quem está chamando (ou null se o token não vale). */
export function identificar(db: DB, req: IncomingMessage, tokenDono: string): Usuario | null {
  const t = tokenFrom(req);
  if (!t) return null;
  if (safeEqual(t, tokenDono)) return { id: 'dono', nome: 'Dono', papel: 'dono' };
  if (!t.startsWith('cvsu_')) return null;
  const row = db.prepare('SELECT id, nome, papel FROM usuarios WHERE token_hash = ? AND ativo = 1').get(hash(t)) as Usuario | undefined;
  return row ?? null;
}

/** contas da empresa e compras: só o dono liga, troca ou paga */
const SO_DONO = /^\/api\/(whatsapp\/(conectar|rascunho)|prospeccao\/(gmail|google)|google\/volta|vitrine\/(dominio|endereco)|(espiao|mapa)\/ligar|instagram\/notificacoes)(\/|$)/;
export const soDono = (method: string, path: string) => method !== 'GET' && method !== 'HEAD' && SO_DONO.test(path);

/** O que cada papel pode fazer (decidido no servidor, nunca só na tela). */
export function permitido(u: Usuario, method: string, path: string): boolean {
  if (u.papel === 'dono') return true;
  if (path.startsWith('/api/credenciais') || path.startsWith('/api/usuarios') || path.startsWith('/api/clientes')) return false;
  const leitura = method === 'GET' || method === 'HEAD';
  if (!leitura && path.startsWith('/api/anuncios')) return false; // gastar dinheiro e trocar a conta: só o dono
  if (soDono(method, path)) return false;
  if (u.papel === 'consulta') {
    if (leitura) return true;
    // conversar com os agentes e ouvir a voz não altera dados
    return path.startsWith('/api/ai/') || path === '/api/voz' || path.startsWith('/api/voz/');
  }
  const operacaoFiscal = ['/api/nfse/emitir', '/api/nfse/lote', '/api/nfse/cancelar'].includes(path) && !leitura;
  if (u.papel === 'equipe' && operacaoFiscal) return false;
  return true;
}

export function registerUsuarios(router: Router, db: DB, log: (k: string, t: string) => void) {
  router.add('GET', '/api/usuarios', ({ res }) => {
    send(res, 200, { usuarios: db.prepare('SELECT id, nome, papel, criado_em FROM usuarios WHERE ativo = 1 ORDER BY criado_em').all(), papeis: PAPEIS });
  });
  router.add('POST', '/api/usuarios', async ({ req, res }) => {
    const b = await readJson<{ nome?: string; papel?: string }>(req);
    const nome = String(b.nome ?? '').trim().slice(0, 60);
    if (nome.length < 2) throw new HttpError(400, 'Informe o nome da pessoa.');
    if (!(b.papel && b.papel in PAPEIS)) throw new HttpError(400, 'Papel inválido (fiscal, equipe ou consulta).');
    const token = `cvsu_${randomBytes(24).toString('hex')}`;
    const id = `us_${randomBytes(6).toString('hex')}`;
    db.prepare('INSERT INTO usuarios (id, nome, papel, token_hash, criado_em) VALUES (?, ?, ?, ?, ?)').run(id, nome, b.papel, hash(token), new Date().toISOString());
    log('sistema', `Acesso criado para ${nome} (${b.papel}).`);
    // o token aparece só agora: depois o servidor guarda apenas o hash
    send(res, 200, { id, nome, papel: b.papel, token });
  });
  router.add('DELETE', '/api/usuarios/:id', ({ res, params }) => {
    const r = db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = ? AND ativo = 1').run(params.id);
    if (!Number(r.changes)) throw new HttpError(404, 'Acesso não encontrado.');
    log('sistema', `Acesso ${params.id} removido.`);
    send(res, 200, { ok: true });
  });
}
