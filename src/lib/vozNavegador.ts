// Ponte com o worker das vozes no navegador + reprodução contínua dos trechos (Web Audio).
import { create } from 'zustand';
import type { AgentId } from '../agents/registry';
import type { DoWorker, ParaWorker } from './vozNavegador.worker';
import { CELULAR } from './aparelho';

export interface EstadoNavegador { estado: 'inativo' | 'baixando' | 'pronto' | 'erro'; progresso: number; erro: string | null }
export const useVozNavegador = create<EstadoNavegador>(() => ({ estado: 'inativo', progresso: 0, erro: null }));

const BASE = () => new URL('./voz-navegador/', document.baseURI).href;
let existe: Promise<boolean> | null = null;

/** As vozes do navegador estão instaladas neste app? (manifesto presente) */
export function vozesNoNavegadorInstaladas(): Promise<boolean> {
  existe ??= fetch(new URL('manifesto.json', BASE()).href, { cache: 'no-cache' })
    .then((r) => r.ok && (r.headers.get('content-type') ?? '').includes('json'))
    .catch(() => false);
  return existe;
}

/** O aparelho dá conta? (WebAssembly e worker; não roda em modo "economia de dados", nem no celular: os ~500 MB de memória travam a página) */
export function aparelhoSuporta(): boolean {
  if (CELULAR) return false;
  if (typeof WebAssembly !== 'object' || typeof Worker !== 'function' || typeof AudioContext !== 'function') return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !c?.saveData;
}

let worker: Worker | null = null;
let prontoPromessa: Promise<void> | null = null;
const ouvintes = new Set<(m: DoWorker) => void>();

function garantirWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./vozNavegador.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<DoWorker>) => {
    const m = e.data;
    if (m.t === 'progresso') useVozNavegador.setState({ estado: 'baixando', progresso: m.total ? m.feito / m.total : 0 });
    if (m.t === 'pronto') useVozNavegador.setState({ estado: 'pronto', progresso: 1, erro: null });
    if (m.t === 'erro' && !m.id) useVozNavegador.setState({ estado: 'erro', erro: m.msg });
    for (const f of ouvintes) f(m);
  };
  worker.onerror = (e) => { useVozNavegador.setState({ estado: 'erro', erro: e.message || 'O motor de voz parou.' }); };
  return worker;
}
const enviar = (m: ParaWorker) => garantirWorker().postMessage(m);

/** Libera a memória das vozes (elas voltam do cache quando alguém for falar). */
export function desligarVozNavegador() {
  if (!worker) return;
  worker.terminate(); worker = null; prontoPromessa = null; ouvintes.clear();
  useVozNavegador.setState({ estado: 'inativo', progresso: 0 });
}

/** Começa a preparar as vozes (baixa ~110 MB na primeira vez; depois vem do cache do navegador). */
export function prepararVozesNavegador(): Promise<void> {
  if (useVozNavegador.getState().estado === 'pronto') return Promise.resolve();
  prontoPromessa ??= new Promise<void>((ok, erro) => {
    const f = (m: DoWorker) => {
      if (m.t === 'pronto') { ouvintes.delete(f); ok(); }
      if (m.t === 'erro' && !m.id) { ouvintes.delete(f); prontoPromessa = null; erro(new Error(m.msg)); }
    };
    ouvintes.add(f);
    useVozNavegador.setState({ estado: 'baixando', erro: null });
    enviar({ t: 'iniciar', base: BASE() });
  });
  return prontoPromessa;
}

// ------------------------------ reprodução ------------------------------
let ctx: AudioContext | null = null;
let ganho: GainNode | null = null;
let fontes: AudioBufferSourceNode[] = [];
let pedidoAtual: string | null = null;

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    ganho = ctx.createGain();
    ganho.connect(ctx.destination);
  }
  return ctx;
}

/** Desbloqueia o áudio (chamar dentro de um toque do usuário). */
export function liberarAudio() {
  try { void audio().resume(); } catch { /* sem áudio */ }
}

export function volumeNavegador(v: number) { if (ganho) ganho.gain.value = v; }

export function pararNavegador() {
  if (pedidoAtual) enviar({ t: 'cancelar', id: pedidoAtual });
  pedidoAtual = null;
  for (const f of fontes) { try { f.onended = null; f.stop(); } catch { /* já parou */ } }
  fontes = [];
}
export function pausarNavegador() { void ctx?.suspend(); }
export function continuarNavegador() { void ctx?.resume(); }

/**
 * Fala o texto com a voz do agente. Toca cada trecho assim que fica pronto (sem esperar o texto inteiro).
 * `aoTocar` avisa quando o som começou; a promessa termina quando acabou de falar (ou foi parada).
 */
export function falarNavegador(agente: AgentId, texto: string, opts: { ritmo: number; tom: number; volume: number; aoTocar?: () => void }): Promise<'fim' | 'parado'> {
  pararNavegador();
  const id = `n${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  pedidoAtual = id;
  const ac = audio();
  if (ganho) ganho.gain.value = opts.volume;
  void ac.resume().catch(() => undefined);
  let proximo = 0;
  let tocando = 0;
  let acabouGerar = false;
  let avisou = false;
  return new Promise((ok, erro) => {
    const terminar = (r: 'fim' | 'parado') => { ouvintes.delete(f); ok(r); };
    const conferir = () => { if (acabouGerar && tocando === 0) terminar(pedidoAtual === id ? 'fim' : 'parado'); };
    const f = (m: DoWorker) => {
      if ('id' in m && m.id !== id) return;
      if (m.t === 'erro') { ouvintes.delete(f); erro(new Error(m.msg)); return; }
      if (pedidoAtual !== id) { terminar('parado'); return; }
      if (m.t === 'audio') {
        const buf = ac.createBuffer(1, m.pcm.length, 24000);
        buf.copyToChannel(new Float32Array(m.pcm), 0);
        const src = ac.createBufferSource();
        src.buffer = buf;
        // tom < 1 deixa a voz mais grave (e mais lenta — compensado na velocidade pedida ao modelo)
        src.playbackRate.value = opts.tom;
        src.connect(ganho!);
        const inicio = Math.max(ac.currentTime + 0.04, proximo);
        src.start(inicio);
        proximo = inicio + buf.duration / opts.tom + 0.06;
        tocando++;
        fontes.push(src);
        src.onended = () => { tocando--; fontes = fontes.filter((x) => x !== src); conferir(); };
        if (!avisou) { avisou = true; opts.aoTocar?.(); }
      }
      if (m.t === 'fim') { acabouGerar = true; conferir(); }
    };
    ouvintes.add(f);
    enviar({ t: 'falar', id, texto, agente, velocidade: Math.min(1.5, Math.max(0.6, opts.ritmo / opts.tom)) });
  });
}
