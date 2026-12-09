// Quando o app roda dentro do Claude (claude.ai), ele pode usar recursos do próprio Claude:
// - sample: o cérebro dos agentes pelo SEU plano do Claude (sem chave de API, sem pagar à parte)
// - dictation: transformar sua fala em texto (no lugar do microfone do navegador)
// - downloads: salvar arquivos (cópia de segurança, agenda, contratos)
// Fora do Claude, tudo isso fica ausente e o app usa o caminho normal.
import { create } from 'zustand';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export interface HostState { checked: boolean; sample: boolean; dictation: boolean; downloads: boolean; tts: boolean }
export const useHost = create<HostState>(() => ({ checked: false, sample: false, dictation: false, downloads: false, tts: false }));

let sampleFn: Any = null;
let dictationNs: Any = null;
let downloadsNs: Any = null;
let ttsNs: Any = null;

/** Liga as pontes (uma vez, ao abrir). */
export async function initHost() {
  const c = (window as Any).claude;
  if (!c || typeof c.use !== 'function') { useHost.setState({ checked: true }); return; }
  // cada recurso chega no seu tempo (um ausente pode demorar a responder): liga o que já veio
  const one = async (name: string) => { try { return await c.use(name); } catch { return null; } };
  await Promise.all([
    one('sample').then((s) => { sampleFn = s; useHost.setState({ sample: !!s }); }),
    one('dictation').then((d) => { dictationNs = d; useHost.setState({ dictation: !!d }); }),
    one('tts').then((t) => { ttsNs = t; useHost.setState({ tts: !!t }); }),
    one('downloads').then((dl) => { downloadsNs = dl; if (dl) (globalThis as Any).__cvsDownloads = dl; useHost.setState({ downloads: !!dl }); }),
  ]);
  useHost.setState({ checked: true });
}

export const hostSample = () => sampleFn;
export const hostDictation = () => dictationNs;
export const hostDownloads = () => downloadsNs;
export const hostTts = () => ttsNs;
