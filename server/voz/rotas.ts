// Vozes na nuvem: o app e o motor de reuniões pedem uma fala e recebem o som aos pedaços, sem saber quem gerou.
// A chave fica aqui; quem interrompe a fala fecha a conexão, e o fornecedor para de gerar (e de cobrar) na hora.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Deps } from '../app.ts';
import { normalizarFala } from '../../src/lib/falaTexto.ts';
import { cifrar } from '../credenciais.ts';
import { HttpError, readJson, safeEqual, send, tokenFrom, type Ctx, type Router } from '../http.ts';
import { fornecedores, fragmentar, TAXA, type Fio, type Fornecedor, type IdFornecedor, type Jeito } from './fornecedores.ts';
import { laboratorio } from './laboratorio.ts';
import { AGENTES, lerJeito, perfis } from './perfis.ts';
import type { AgentId } from '../../src/agents/registry';

const MIN = 60_000, DIA = 24 * 60 * MIN;
const TIPOS = /^audio\/(wav|x-wav|webm|ogg|mpeg|mp4|m4a|x-m4a|flac)(;.*)?$/;
export const AUTORIZACAO = 'Autorizo a CVS a criar uma voz digital a partir desta gravação e a enviá-la ao fornecedor escolhido, só para gerar as falas dos agentes desta conta. Sei que posso retirar a autorização quando quiser.';

interface Linha { id: string; nome: string; pessoa: string; fornecedor: IdFornecedor; voz: string; autorizacao: string; sha256: string; bytes: number; criado_em: number; criado_por: string; revogado_em: number | null }
interface Fala { f: Fornecedor; voz: string; jeito: Jeito; texto: string; fio?: Fio }

export function registerVozes(router: Router, { config, db, fetch, log }: Deps) {
  const fs = fornecedores(config, fetch, (t) => log('voz', t)), lista = Object.values(fs), ps = perfis(db), lab = laboratorio(db, fs);
  const cliente = config.cliente?.id ?? 'revenda', letrasPorDia = Number(process.env.VOZ_LETRAS_DIA) || 200_000;
  db.exec(`CREATE TABLE IF NOT EXISTS voz_uso (dia TEXT NOT NULL, fornecedor TEXT NOT NULL, letras INTEGER NOT NULL DEFAULT 0, audio_ms INTEGER NOT NULL DEFAULT 0, falas INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, fornecedor)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS voz_clones (id TEXT PRIMARY KEY, nome TEXT NOT NULL, pessoa TEXT NOT NULL, fornecedor TEXT NOT NULL, voz TEXT NOT NULL, autorizacao TEXT NOT NULL, audio TEXT, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, criado_em INTEGER NOT NULL, criado_por TEXT NOT NULL, revogado_em INTEGER)`);
  const hoje = () => new Date().toISOString().slice(0, 10);
  const fornecedor = (id: unknown): Fornecedor => { const f = fs[id as IdFornecedor]; if (!f || typeof id !== 'string' || !Object.hasOwn(fs, id)) throw new HttpError(400, 'Fornecedor de voz desconhecido.'); return f; };
  const soDono = (c: Ctx) => { if (c.user?.papel !== 'dono') throw new HttpError(403, 'Só o dono da conta cuida das vozes.'); };
  const clones = () => db.prepare('SELECT id, nome, pessoa, fornecedor, voz, autorizacao, sha256, bytes, criado_em, criado_por, revogado_em FROM voz_clones ORDER BY criado_em DESC').all() as unknown as Linha[];
  /** voz clonada aqui e com a autorização retirada não fala mais, nem se ainda existir no fornecedor */
  const revogada = (f: IdFornecedor, voz: string) => !!db.prepare('SELECT 1 FROM voz_clones WHERE fornecedor = ? AND voz = ? AND revogado_em IS NOT NULL').get(f, voz);

  function contar(f: IdFornecedor, letras: number, audio: number) {
    db.prepare('INSERT INTO voz_uso (dia, fornecedor, letras, audio_ms, falas) VALUES (?, ?, ?, ?, 1) ON CONFLICT(dia, fornecedor) DO UPDATE SET letras = letras + excluded.letras, audio_ms = audio_ms + excluded.audio_ms, falas = falas + 1').run(hoje(), f, letras, Math.round(audio));
  }

  /** Gera e transmite. Só devolve erro à tela enquanto nada saiu; depois do primeiro som, o que resta é cortar a conexão. */
  async function transmitir(res: ServerResponse, falas: Fala[], cabecalhos: Record<string, string> = {}, chegou = performance.now()) {
    const fim = new AbortController();
    const saiu = () => { if (!res.writableEnded) fim.abort(); };
    res.once('close', saiu);
    let erro: unknown;
    for (const { f, voz, jeito, texto, fio: antes } of falas) {
      if (!f.pronto()) { erro ??= new HttpError(409, `Falta a chave da ${f.nome}. Cole em Conexões, ou preencha ${f.chave} no servidor.`); continue; }
      if (revogada(f.id, voz)) { erro ??= new HttpError(403, 'A autorização desta voz foi retirada.'); continue; }
      const gasto = (db.prepare('SELECT sum(letras) n FROM voz_uso WHERE dia = ?').get(hoje()) as { n: number | null }).n ?? 0;
      if (gasto + texto.length > letrasPorDia) throw new HttpError(429, 'O limite de fala na nuvem de hoje foi atingido (VOZ_LETRAS_DIA). Amanhã volta sozinho.');
      let fio = antes, bytes = 0, resto = Buffer.alloc(0), servidor = 0, letras = 0;
      try {
        for (const parte of fragmentar(texto)) {
          letras += parte.length;
          const som = f.falar({ voz, texto: parte, jeito, fio }, fim.signal);
          for (;;) {
            const p = await som.next();
            if (fim.signal.aborted) { await som.return({ texto: '' }); throw new Error('interrompida'); }
            if (p.done) { fio = p.value; break; }
            const b = Buffer.concat([resto, p.value]), par = b.length & ~1; // uma amostra tem 2 bytes: nunca manda meia
            resto = b.subarray(par);
            if (!par) continue;
            if (!bytes) {
              servidor = performance.now() - chegou;
              res.writeHead(200, { 'Content-Type': `audio/pcm;rate=${TAXA}`, 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Voz-Fornecedor': f.id, 'X-Voz-Modelo': f.modelo(), 'X-Voz-Primeiro-Ms': String(Math.round(servidor)), ...cabecalhos, 'Access-Control-Expose-Headers': 'X-Voz-Fornecedor, X-Voz-Modelo, X-Voz-Primeiro-Ms, X-Voz-Teste' });
            }
            bytes += par;
            if (!res.write(b.subarray(0, par))) await new Promise<void>((ok) => { const segue = () => { res.off('drain', segue); res.off('close', segue); ok(); }; res.on('drain', segue); res.on('close', segue); });
          }
        }
        if (!bytes) throw new HttpError(502, `A ${f.nome} não devolveu som para esta frase.`);
        res.end();
        const audio = bytes / 2 / TAXA * 1000;
        contar(f.id, letras, audio);
        return { f, fio, servidor, total: performance.now() - chegou, audio };
      } catch (e) {
        if (letras && (bytes || fim.signal.aborted)) contar(f.id, letras, bytes / 2 / TAXA * 1000); // o que já foi pedido é cobrado
        if (fim.signal.aborted) return null;
        if (bytes) { log('voz', `A ${f.nome} parou no meio da fala: ${(e as Error).message}`); res.destroy(); return null; }
        erro = e;
      }
    }
    throw erro ?? new HttpError(409, 'Nenhuma voz na nuvem foi escolhida.');
  }

  /** as vozes do agente, a preferida primeiro; a outra só entra se a primeira falhar */
  function doAgente(agente: AgentId, texto: string, emocao?: unknown): Fala[] {
    const p = ps.ler(agente), jeito = lerJeito({ emocao }, p);
    if (!p.fornecedor) return [];
    const ordem = [p.fornecedor, ...lista.map((f) => f.id).filter((i) => i !== p.fornecedor)];
    return ordem.flatMap((i) => (p.vozes[i] && fs[i].pronto() ? [{ f: fs[i], voz: p.vozes[i]!.id, jeito, texto }] : []));
  }
  const prontos = () => lista.some((f) => f.pronto());
  const preparar = (v: unknown, max: number) => { const t = normalizarFala(String(v ?? '').slice(0, max), false); if (!t) throw new HttpError(400, 'Não há o que falar.'); return t; };

  // ── o app ───────────────────────────────────────────────────────────────

  const uso = () => (db.prepare('SELECT fornecedor, sum(letras) letras, sum(audio_ms) audio, sum(falas) falas FROM voz_uso WHERE dia >= ? GROUP BY fornecedor').all(new Date(Date.now() - 30 * DIA).toISOString().slice(0, 10)) as { fornecedor: IdFornecedor; letras: number; audio: number; falas: number }[])
    .map((u) => ({ ...u, custo: (u.letras / 1000) * lab.preco(u.fornecedor) }));
  const ver = (c: Ctx) => ({
    fornecedores: lista.map((f) => ({ id: f.id, nome: f.nome, modelo: f.modelo(), chave: f.chave, site: f.site, pronto: f.pronto(), preco: lab.preco(f.id), precoDe: f.precoDe })),
    agentes: ps.todos(), laboratorio: lab.ver(), uso: uso(), autorizacao: AUTORIZACAO, cuido: c.user?.papel === 'dono',
    clones: clones().map(({ autorizacao: _a, ...k }) => k),
  });

  router.add('GET', '/api/vozes', (c) => send(c.res, 200, ver(c)));
  router.add('GET', '/api/vozes/ligadas', ({ res }) => send(res, 200, AGENTES.filter((a) => doAgente(a, '').length)));
  router.add('GET', '/api/vozes/catalogo/:fornecedor', async ({ res, params, url }) => {
    const f = fornecedor(params.fornecedor), g = url.searchParams.get('genero') ?? '';
    if (!f.pronto()) throw new HttpError(409, `Falta a chave da ${f.nome}.`);
    const v = (await f.vozes((url.searchParams.get('busca') ?? '').slice(0, 60), g === 'feminina' || g === 'masculina' ? g : '')).filter((x) => !revogada(f.id, x.id));
    send(res, 200, v.sort((a, b) => Number(b.minha) - Number(a.minha) || Number(b.brasileira) - Number(a.brasileira) || a.nome.localeCompare(b.nome)));
  });
  router.add('PUT', '/api/vozes/agentes/:agente', async (c) => { soDono(c); ps.salvar(c.params.agente, await readJson(c.req, 4000)); send(c.res, 200, ver(c)); });
  router.add('POST', '/api/vozes/falar', async ({ req, res }) => {
    const chegou = performance.now(), b = await readJson<{ agente?: string; texto?: string; emocao?: string }>(req, 32_000);
    if (!AGENTES.includes(b.agente as AgentId)) throw new HttpError(404, 'Agente não encontrado.');
    await transmitir(res, doAgente(b.agente as AgentId, preparar(b.texto, 6000), b.emocao), {}, chegou);
  });

  // ── laboratório ─────────────────────────────────────────────────────────

  router.add('POST', '/api/vozes/testes', async (c) => {
    soDono(c);
    const chegou = performance.now(), b = await readJson<Record<string, unknown>>(c.req, 8000), f = fornecedor(b.fornecedor), voz = String(b.voz ?? ''), texto = preparar(b.frase, 600), id = randomBytes(8).toString('hex');
    if (!/^[\w-]{8,80}$/.test(voz)) throw new HttpError(400, 'Escolha uma voz.');
    lab.comecar({ id, quem: c.user!.nome, frase: String(b.frase).slice(0, 600), fornecedor: f.id, voz, voz_nome: String(b.vozNome ?? '').slice(0, 80), modelo: f.modelo(), letras: texto.length });
    try {
      const r = await transmitir(c.res, [{ f, voz, jeito: lerJeito(b), texto }], { 'X-Voz-Teste': id }, chegou);
      if (r) lab.medir(id, r); else lab.descartar(id); // interrompido no meio: não é medida
    } catch (e) { lab.descartar(id); throw e; }
  });
  router.add('PUT', '/api/vozes/testes/:id', async (c) => { soDono(c); lab.anotar(c.params.id, await readJson(c.req, 2000)); send(c.res, 200, lab.ver()); });
  router.add('DELETE', '/api/vozes/testes', (c) => { soDono(c); lab.apagar(); send(c.res, 200, lab.ver()); });
  router.add('PUT', '/api/vozes/precos/:fornecedor', async (c) => { soDono(c); lab.mudarPreco(fornecedor(c.params.fornecedor).id, (await readJson<{ porMil?: number }>(c.req, 200)).porMil); send(c.res, 200, ver(c)); });

  // ── clonagem autorizada ─────────────────────────────────────────────────

  router.add('POST', '/api/vozes/clones', async (c) => {
    soDono(c);
    const b = await readJson<{ nome?: string; pessoa?: string; fornecedor?: string; propria?: boolean; autorizo?: boolean; audio?: string; tipo?: string }>(c.req, 16 * 1024 * 1024);
    const f = fornecedor(b.fornecedor), nome = String(b.nome ?? '').trim().slice(0, 60), pessoa = String(b.pessoa ?? '').trim().slice(0, 80), tipo = String(b.tipo ?? '').toLowerCase();
    if (nome.length < 2 || pessoa.length < 5 || !pessoa.includes(' ')) throw new HttpError(400, 'Diga o nome da voz e o nome completo da pessoa que gravou.');
    if (b.autorizo !== true) throw new HttpError(403, 'Sem a autorização da pessoa que gravou, a voz não pode ser clonada.');
    if (!f.pronto()) throw new HttpError(409, `Falta a chave da ${f.nome}.`);
    if (!TIPOS.test(tipo)) throw new HttpError(400, 'Envie um áudio (WAV, MP3, M4A, OGG, WebM ou FLAC).');
    const audio = Buffer.from(String(b.audio ?? ''), 'base64');
    if (audio.length < 20_000) throw new HttpError(400, 'A gravação é curta demais. Grave pelo menos 10 segundos, num lugar silencioso.');
    if (audio.length > 11 * 1024 * 1024) throw new HttpError(413, 'A gravação é grande demais (máximo 11 MB).');
    const voz = await f.clonar({ nome: `CVS ${nome}`, audio, tipo: tipo.split(';')[0] }), id = randomBytes(8).toString('hex');
    db.prepare('INSERT INTO voz_clones (id, nome, pessoa, fornecedor, voz, autorizacao, audio, sha256, bytes, criado_em, criado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, nome, pessoa, f.id, voz,
      JSON.stringify({ texto: AUTORIZACAO, propria: b.propria === true, em: new Date().toISOString(), por: c.user!.nome }), cifrar(config.cofre ?? config.token, audio.toString('base64')), createHash('sha256').update(audio).digest('hex'), audio.length, Date.now(), c.user!.nome);
    log('voz', `Voz "${nome}" clonada na ${f.nome}, com autorização registrada por ${c.user!.nome}.`);
    send(c.res, 200, ver(c));
  });
  router.add('DELETE', '/api/vozes/clones/:id', async (c) => {
    soDono(c);
    const k = clones().find((x) => x.id === c.params.id && !x.revogado_em);
    if (!k) throw new HttpError(404, 'Voz não encontrada.');
    // primeiro para de falar e some daqui; depois sai do fornecedor
    db.prepare('UPDATE voz_clones SET revogado_em = ?, audio = NULL WHERE id = ?').run(Date.now(), k.id);
    ps.soltar(k.fornecedor, k.voz);
    let fora = true;
    try { await fs[k.fornecedor].apagar(k.voz); } catch (e) { fora = false; log('voz', `A voz "${k.nome}" parou de ser usada, mas a ${fs[k.fornecedor].nome} não confirmou a exclusão: ${(e as Error).message}`); }
    log('voz', `Autorização da voz "${k.nome}" retirada por ${c.user!.nome}.`);
    send(c.res, 200, { ...ver(c), aviso: fora ? null : `A voz já não fala aqui e a gravação foi apagada, mas a ${fs[k.fornecedor].nome} não confirmou a exclusão. Apague também em ${fs[k.fornecedor].site}.` });
  });

  // ── o motor de reuniões ─────────────────────────────────────────────────

  const assinar = (ate: number) => `${ate}.${createHmac('sha256', config.token).update(`gemeo-voz|${cliente}|${ate}`).digest('hex')}`;
  const fios = new Map<string, { fio: Fio; ate: number }>(); // o tom de cada conversa continua de uma frase para a outra
  router.add('POST', '/api/vozes/motor', async ({ req, res }) => {
    const chegou = performance.now(), [ate, ...resto] = tokenFrom(req).split('.');
    if (!resto.length || !(Number(ate) > Date.now()) || !safeEqual(tokenFrom(req), assinar(Number(ate)))) throw new HttpError(401, 'Acesso negado.');
    if (config.agentes && !config.agentes.includes('gemeo')) throw new HttpError(403, 'O clone digital não faz parte do plano.');
    const b = await readJson<{ text?: string; emocao?: string; sessao?: string; voz?: Record<string, unknown> }>(req, 32_000), v = b.voz ?? {}, texto = preparar(b.text, 4000);
    const falas = AGENTES.includes(v.agente as AgentId) ? doAgente(v.agente as AgentId, texto, b.emocao) : [{ f: fornecedor(v.fornecedor), voz: String(v.voz ?? ''), jeito: lerJeito({ ...v, ...(b.emocao ? { emocao: b.emocao } : {}) }), texto }];
    if (falas.some((x) => !/^[\w-]{8,80}$/.test(x.voz))) throw new HttpError(400, 'Escolha uma voz.');
    const agora = Date.now(), chave = String(b.sessao ?? '').slice(0, 80);
    for (const [k, x] of fios) if (x.ate < agora) fios.delete(k);
    const qual = (x: Fala) => `${chave}|${x.f.id}|${x.voz}`;
    const r = await transmitir(res, falas.map((x) => ({ ...x, fio: chave ? fios.get(qual(x))?.fio : undefined })), {}, chegou);
    if (r?.fio && chave) fios.set(qual(falas.find((x) => x.f === r.f)!), { fio: r.fio, ate: agora + 5 * MIN });
  }, { auth: false });

  /** endereço e chave provisória para uma conversa falar com estas vozes; sem nenhuma ligada, o motor usa as dele */
  const paraMotor = (base: string, ate: number) => (prontos() ? { url: `${base}/api/vozes/motor`, chave: assinar(ate) } : undefined);
  return { paraMotor };
}
