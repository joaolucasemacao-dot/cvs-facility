/// <reference lib="webworker" />
// Kokoro rodando dentro do navegador (sem servidor). Fica num worker para a tela não travar.
// Baixa o modelo uma vez (guarda no IndexedDB), fonemiza o português e gera o áudio trecho a trecho.
import * as ort from 'onnxruntime-web/wasm';
import { fonemizar, type Dicionario } from './fonetica';
import { dividirFala, normalizarFala } from './falaTexto';
import { VOCAB } from './kokoroVocab';

declare const self: DedicatedWorkerGlobalScope;

interface Manifesto { versao: string; cabecalho: number; modelo: string[]; bytesModelo: number; ort: string; dic: string; vozes: Record<string, string> }
export type ParaWorker =
  | { t: 'iniciar'; base: string }
  | { t: 'falar'; id: string; texto: string; agente: string; velocidade: number }
  | { t: 'cancelar'; id: string };
export type DoWorker =
  | { t: 'progresso'; feito: number; total: number; etapa: string }
  | { t: 'pronto' }
  | { t: 'erro'; msg: string; id?: string }
  | { t: 'audio'; id: string; pcm: Float32Array; ordem: number }
  | { t: 'fim'; id: string; trechos: number };

const post = (m: DoWorker, transfer: Transferable[] = []) => self.postMessage(m, transfer);

let base = '';
let manifesto: Manifesto | null = null;
let sessao: ort.InferenceSession | null = null;
let dic: Dicionario = {};
const vozes = new Map<string, Float32Array>();
let iniciando: Promise<void> | null = null;
let atual: string | null = null;
const cancelados = new Set<string>();

// ---------------- cache no IndexedDB ----------------
function db(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('cvs-voz-navegador', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('arquivos');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}
async function lerCache(chave: string): Promise<ArrayBuffer | null> {
  try {
    const d = await db();
    return await new Promise((ok) => {
      const r = d.transaction('arquivos').objectStore('arquivos').get(chave);
      r.onsuccess = () => ok((r.result as ArrayBuffer | undefined) ?? null);
      r.onerror = () => ok(null);
    });
  } catch { return null; }
}
async function gravarCache(chave: string, dados: ArrayBuffer) {
  try {
    const d = await db();
    await new Promise<void>((ok) => {
      const tx = d.transaction('arquivos', 'readwrite');
      // versão antiga sai para não ocupar espaço
      const st = tx.objectStore('arquivos');
      const lim = st.getAllKeys();
      lim.onsuccess = () => { for (const k of lim.result) if (String(k).split('|')[0] !== chave.split('|')[0]) st.delete(k); st.put(dados, chave); };
      tx.oncomplete = () => ok();
      tx.onerror = () => ok(); // sem espaço: segue sem cache
    });
  } catch { /* navegador sem IndexedDB: segue sem cache */ }
}

/** Baixa um arquivo .wav do app e devolve só os bytes (sem o cabeçalho), contando o progresso. */
async function baixar(nome: string, onBytes: (n: number) => void): Promise<Uint8Array> {
  const r = await fetch(new URL(nome, base).href);
  if (!r.ok || !r.body) throw new Error(`Não consegui baixar ${nome} (${r.status}).`);
  const leitor = r.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    pedacos.push(value);
    total += value.length;
    onBytes(value.length);
  }
  const tudo = new Uint8Array(total);
  let o = 0;
  for (const p of pedacos) { tudo.set(p, o); o += p.length; }
  return tudo.subarray(manifesto!.cabecalho);
}

async function iniciar() {
  const r = await fetch(new URL('manifesto.json', base).href);
  if (!r.ok) throw new Error('As vozes do navegador não estão instaladas neste app.');
  manifesto = await r.json() as Manifesto;
  const m = manifesto;
  const chaveModelo = `${m.versao}|modelo`;
  let modelo = await lerCache(chaveModelo);
  const total = (modelo ? 0 : m.bytesModelo) + 15_000_000 + 1_300_000;
  let feito = 0;
  const conta = (etapa: string) => (n: number) => { feito += n; post({ t: 'progresso', feito, total, etapa }); };
  post({ t: 'progresso', feito: 0, total, etapa: 'baixando' });
  // motor
  const wasm = await baixar(m.ort, conta('motor'));
  ort.env.wasm.wasmBinary = wasm.slice().buffer;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  // dicionário (é JSON puro, sem cabeçalho)
  const rd = await fetch(new URL(m.dic, base).href);
  if (!rd.ok) throw new Error('Não consegui baixar o dicionário de pronúncia.');
  const txt = await rd.text();
  conta('pronúncia')(txt.length);
  dic = JSON.parse(txt) as Dicionario;
  // modelo (4 partes) — do cache quando já baixado
  if (!modelo) {
    const partes: Uint8Array[] = [];
    for (const p of m.modelo) partes.push(await baixar(p, conta('modelo')));
    const junto = new Uint8Array(m.bytesModelo);
    let o = 0;
    for (const p of partes) { junto.set(p, o); o += p.length; }
    if (o !== m.bytesModelo) throw new Error('O modelo de voz veio incompleto. Tente de novo.');
    modelo = junto.buffer;
    void gravarCache(chaveModelo, modelo);
  }
  post({ t: 'progresso', feito: total, total, etapa: 'preparando' });
  sessao = await ort.InferenceSession.create(new Uint8Array(modelo), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  post({ t: 'pronto' });
}

async function vozDo(agente: string): Promise<Float32Array> {
  const v = vozes.get(agente);
  if (v) return v;
  const arq = manifesto!.vozes[agente];
  if (!arq) throw new Error(`Voz do agente ${agente} não encontrada.`);
  const b = await baixar(arq, () => undefined);
  const f = new Float32Array(b.slice().buffer);
  vozes.set(agente, f);
  return f;
}

function tokens(fonemas: string): number[] {
  const out: number[] = [];
  for (const ch of fonemas) { const id = VOCAB[ch]; if (id !== undefined) out.push(id); }
  return out.slice(0, 510);
}

async function falar(id: string, texto: string, agente: string, velocidade: number) {
  atual = id;
  const voz = await vozDo(agente);
  const trechos = dividirFala(normalizarFala(texto), 200);
  // o primeiro trecho curto: o som começa logo, e o resto é gerado enquanto ele toca
  if (trechos[0] && trechos[0].length > 90) {
    const t0 = trechos[0];
    let corte = Math.max(t0.lastIndexOf(', ', 80), t0.lastIndexOf('. ', 80), t0.lastIndexOf('! ', 80), t0.lastIndexOf('? ', 80));
    if (corte < 25) corte = t0.lastIndexOf(' ', 70);
    if (corte > 0) trechos.splice(0, 1, t0.slice(0, corte + 1).trim(), t0.slice(corte + 1).trim());
  }
  let ordem = 0;
  for (const trecho of trechos) {
    if (cancelados.has(id) || atual !== id) break;
    const tk = tokens(fonemizar(trecho, dic));
    if (!tk.length) continue;
    const estilo = voz.slice((tk.length - 1) * 256, tk.length * 256);
    const ids = BigInt64Array.from([0, ...tk, 0].map((x) => BigInt(x)));
    const saida = await sessao!.run({
      input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
      style: new ort.Tensor('float32', estilo, [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([velocidade]), [1]),
    });
    if (cancelados.has(id) || atual !== id) break;
    const pcm = new Float32Array((saida.waveform ?? saida[sessao!.outputNames[0]]).data as Float32Array);
    post({ t: 'audio', id, pcm, ordem: ordem++ }, [pcm.buffer]);
  }
  cancelados.delete(id);
  post({ t: 'fim', id, trechos: ordem });
}

// fila: um pedido por vez (o último pedido vence)
let fila: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<ParaWorker>) => {
  const m = e.data;
  if (m.t === 'iniciar') {
    base = m.base;
    iniciando ??= iniciar().catch((err) => { iniciando = null; post({ t: 'erro', msg: err instanceof Error ? err.message : String(err) }); });
    return;
  }
  if (m.t === 'cancelar') { cancelados.add(m.id); if (atual === m.id) atual = null; return; }
  if (m.t === 'falar') {
    fila = fila.then(async () => {
      try {
        if (!sessao) { if (!iniciando) { iniciando = iniciar(); } await iniciando; }
        if (!sessao) throw new Error('As vozes não carregaram.');
        if (cancelados.has(m.id)) { cancelados.delete(m.id); return post({ t: 'fim', id: m.id, trechos: 0 }); }
        await falar(m.id, m.texto, m.agente, m.velocidade);
      } catch (err) {
        post({ t: 'erro', id: m.id, msg: err instanceof Error ? err.message : String(err) });
      }
    });
  }
};
