/// <reference lib="webworker" />
// Entender a fala no próprio aparelho (Whisper), para navegadores que não têm ditado (Copilot, Edge e Chrome no iPhone, app instalado…).
// Baixa o modelo uma vez (~77 MB, fica no cache do navegador) e transcreve pedaço por pedaço. O áudio não sai do aparelho.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

declare const self: DedicatedWorkerGlobalScope;
export type ParaOuvido = { t: 'iniciar'; motor: string; leve: boolean } | { t: 'ouvir'; id: number; pcm: Float32Array };
export type DoOuvido = { t: 'progresso'; pct: number } | { t: 'pronto' } | { t: 'erro'; msg: string; id?: number } | { t: 'texto'; id: number; texto: string };
const post = (m: DoOuvido) => self.postMessage(m);

const MODELOS = {
  bom: { id: 'onnx-community/whisper-base', versao: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', bytes: 80_000_000 },
  leve: { id: 'onnx-community/whisper-tiny', versao: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', bytes: 45_000_000 }, // para celular com pouca memória
};
let modelo = MODELOS.bom;
let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

async function iniciar(motor: string): Promise<AutomaticSpeechRecognitionPipeline> {
  const r = await fetch(motor);
  if (!r.ok || !/audio|octet|wasm/.test(r.headers.get('content-type') ?? '')) throw new Error('O motor de áudio não está neste app.');
  const wasm = (env.backends.onnx as { wasm: Record<string, unknown> }).wasm;
  wasm.wasmBinary = (await r.arrayBuffer()).slice(44); // o arquivo vem embrulhado como .wav (44 bytes de cabeçalho)
  wasm.wasmPaths = undefined; wasm.numThreads = 1; wasm.proxy = false;
  env.useWasmCache = false; env.allowLocalModels = false;
  const bytes = new Map<string, [number, number]>();
  let ultimo = -1;
  return await pipeline('automatic-speech-recognition', modelo.id, {
    revision: modelo.versao, dtype: 'q8', device: 'wasm', session_options: { enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: 'disabled' }, // menos memória: o motor não guarda sobras
    progress_callback: (p) => {
      if (p.status !== 'progress') return;
      bytes.set(p.file, [p.loaded, p.total]);
      const feito = [...bytes.values()].reduce((a, [x]) => a + x, 0);
      const pct = Math.min(99, Math.round((feito / modelo.bytes) * 100));
      if (pct !== ultimo) { ultimo = pct; post({ t: 'progresso', pct }); }
    },
  });
}

let fila: Promise<void> = Promise.resolve();
let motor = '';
const garantir = () => (asr ??= iniciar(motor).then((p) => { post({ t: 'pronto' }); return p; }).catch((e) => { asr = null; throw e; }));
self.onmessage = (e: MessageEvent<ParaOuvido>) => {
  const m = e.data;
  if (m.t === 'iniciar') { motor = m.motor; if (m.leve) modelo = MODELOS.leve; garantir().catch((x) => post({ t: 'erro', msg: x instanceof Error ? x.message : String(x) })); return; }
  fila = fila.then(async () => {
    try {
      const p = await garantir();
      const r = await p(m.pcm, { language: 'portuguese', task: 'transcribe', max_new_tokens: 220 } as never) as { text: string };
      post({ t: 'texto', id: m.id, texto: r.text });
    } catch (x) { post({ t: 'erro', id: m.id, msg: x instanceof Error ? x.message : String(x) }); }
  });
};
