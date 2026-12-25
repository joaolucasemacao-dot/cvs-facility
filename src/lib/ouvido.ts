// Ponte com o motor que entende a fala no próprio aparelho (ouvido.worker).
import { create } from 'zustand';
import type { DoOuvido, ParaOuvido } from './ouvido.worker';
import { desligarVozNavegador } from './vozNavegador';
import { limparFala } from './audioFala';
import { CELULAR } from './aparelho';

/** `esperando`: a pessoa terminou de falar e o app ainda está entendendo (mostra a janelinha) */
export const useOuvido = create<{ estado: 'parado' | 'baixando' | 'pronto' | 'erro'; pct: number; esperando: boolean; feitos: number; total: number }>(() => ({ estado: 'parado', pct: 0, esperando: false, feitos: 0, total: 0 }));

let worker: Worker | null = null;
let seq = 0;
// no celular já é o motor leve: se nem ele coube na memória, não tenta de novo naquele aparelho (a pessoa escreve ou usa o 🎤 do teclado)
const CAIU = CELULAR ? 'cvs-ouvido-nao-cabe' : 'cvs-ouvido-caiu';
const caiu = () => { try { return localStorage.getItem(CAIU) !== null; } catch { return false; } };
const jaCaiu = caiu();
let usandoLeve = false;
const sobreviveu = () => { if (worker && (CELULAR || !usandoLeve)) try { localStorage.removeItem(CAIU); } catch { /* sem armazenamento */ } };
if (typeof window !== 'undefined') window.addEventListener('pagehide', sobreviveu); // saiu por vontade própria: não caiu
let desligar: ReturnType<typeof setTimeout> | undefined;
const espera = new Map<number, { ok: (t: string) => void; erro: (e: Error) => void }>();
const motor = () => new URL('./voz-navegador/ort.wav', document.baseURI).href;

export const podeOuvir = () => typeof Worker === 'function' && typeof WebAssembly === 'object' && !(CELULAR && jaCaiu);

function soltar(msg: string) { for (const p of espera.values()) p.erro(new Error(msg)); espera.clear(); }
function garantir(): Worker {
  clearTimeout(desligar);
  if (worker) return worker;
  desligarVozNavegador(); // no celular não cabem os dois motores na memória ao mesmo tempo
  worker = new Worker(new URL('./ouvido.worker.ts', import.meta.url), { type: 'module' });
  useOuvido.setState({ estado: 'baixando', pct: 0 });
  worker.onmessage = (e: MessageEvent<DoOuvido>) => {
    const m = e.data;
    if (m.t !== 'progresso' && !espera.size) sobreviveu();
    if (m.t === 'progresso') { if (m.pct !== useOuvido.getState().pct) useOuvido.setState({ pct: m.pct }); }
    else if (m.t === 'pronto') useOuvido.setState({ estado: 'pronto', pct: 100 });
    else if (m.t === 'texto') { espera.get(m.id)?.ok(limparFala(m.texto)); espera.delete(m.id); if (!espera.size) sobreviveu(); descansar(); }
    else if (m.id !== undefined) { espera.get(m.id)?.erro(new Error(m.msg)); espera.delete(m.id); }
    else { useOuvido.setState({ estado: 'erro' }); soltar(m.msg); }
  };
  worker.onerror = () => { useOuvido.setState({ estado: 'erro' }); soltar('O motor de áudio parou.'); worker?.terminate(); worker = null; };
  // a marca só fica se o navegador fechou a página no meio (faltou memória): na próxima, usa o motor menor
  const leve = CELULAR || jaCaiu;
  try { localStorage.setItem(CAIU, '1'); } catch { /* sem armazenamento */ }
  usandoLeve = leve;
  worker.postMessage({ t: 'iniciar', motor: motor(), leve } satisfies ParaOuvido);
  return worker;
}
/** sem uso por um tempo: devolve a memória do celular (o modelo continua no cache) */
function descansar() {
  clearTimeout(desligar);
  if (!espera.size) desligar = setTimeout(() => { if (espera.size) return; worker?.terminate(); worker = null; useOuvido.setState({ estado: 'parado' }); }, CELULAR ? 800 : 120_000); // no celular devolve a memória na hora
}

/** já começa a baixar, para estar pronto quando a pessoa terminar de falar */
export function prepararOuvido() { if (podeOuvir()) { garantir(); descansar(); } }

export function entenderPedaco(pcm: Float32Array): Promise<string> {
  const w = garantir(), id = ++seq;
  return new Promise((ok, erro) => { espera.set(id, { ok, erro }); w.postMessage({ t: 'ouvir', id, pcm } satisfies ParaOuvido, [pcm.buffer]); });
}
