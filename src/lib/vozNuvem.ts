// Toca a voz da nuvem enquanto ela ainda está sendo gerada: o som chega aos pedaços, sai com uma folga pequena e para na hora.
// O tempo medido aqui é o que a pessoa sente: do pedido até o primeiro som sair do alto-falante.
import type { AgentId } from '../agents/registry';
import { connectorConf } from '../services/connector';
import { getApp } from '../store/store';

export const TAXA_NUVEM = 24_000;
const FOLGA = 0.12, FOLGA_MAIOR = 0.3; // segundos guardados antes de começar, e depois de um engasgo

/** Bytes que chegam em qualquer tamanho viram amostras inteiras (uma amostra tem 2 bytes e pode vir partida ao meio). */
export class Amostras {
  private resto: number | null = null;
  ler(b: Uint8Array): Float32Array<ArrayBuffer> {
    const todo = this.resto === null ? b : new Uint8Array([this.resto, ...b]), n = todo.length >> 1, v = new DataView(todo.buffer, todo.byteOffset, todo.byteLength), out = new Float32Array(n);
    this.resto = todo.length % 2 ? todo[todo.length - 1] : null;
    for (let i = 0; i < n; i++) out[i] = v.getInt16(i * 2, true) / 32768;
    return out;
  }
}

export interface FalaTocada { fornecedor: string; teste: string | null; ouvidoMs: number; audioMs: number; engasgos: number }
export class ErroDaVoz extends Error {}

let ctx: AudioContext | null = null, ganho: GainNode | null = null, tocando: { fim: AbortController; fontes: Set<AudioBufferSourceNode> } | null = null;

/** precisa ser chamado dentro do toque da pessoa: o navegador só libera o som assim */
export function abrirSaida() {
  if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); ganho = ctx.createGain(); ganho.connect(ctx.destination); }
  void ctx.resume().catch(() => undefined);
}
export function pararNuvem() {
  const t = tocando;
  tocando = null;
  if (!t) return;
  t.fim.abort(); // fecha a conexão: o servidor avisa o fornecedor, que para de gerar e de cobrar
  for (const f of t.fontes) { try { f.stop(); } catch { /* já tinha terminado */ } }
  void ctx?.resume().catch(() => undefined);
}
export const pausarNuvem = () => { void ctx?.suspend().catch(() => undefined); };
export const continuarNuvem = () => { void ctx?.resume().catch(() => undefined); };
export const volumeNuvem = (v: number) => { if (ganho) ganho.gain.value = v; };

/** Toca até o fim. Devolve null se foi interrompida; lança ErroDaVoz se nada chegou a tocar. */
export async function tocarNuvem(caminho: string, corpo: unknown, o: { volume: number; aoTocar?: () => void }): Promise<FalaTocada | null> {
  const conf = connectorConf(), pediu = performance.now();
  if (!conf) throw new ErroDaVoz('O servidor da empresa não está conectado.');
  pararNuvem();
  abrirSaida();
  const c = ctx!, eu = { fim: new AbortController(), fontes: new Set<AudioBufferSourceNode>() }, vivo = () => tocando === eu;
  tocando = eu;
  volumeNuvem(o.volume);
  let quando = 0, ouvidoMs = 0, total = 0, engasgos = 0, guardado: Float32Array<ArrayBuffer>[] = [], n = 0;
  const soltar = () => {
    if (!n) return;
    const b = c.createBuffer(1, n, TAXA_NUVEM), canal = b.getChannelData(0);
    let i = 0;
    for (const g of guardado) { canal.set(g, i); i += g.length; }
    const atrasou = quando > 0 && quando < c.currentTime;
    if (atrasou) engasgos++;
    if (!quando || atrasou) quando = c.currentTime + 0.02;
    const f = c.createBufferSource();
    f.buffer = b; f.connect(ganho!); f.start(quando);
    eu.fontes.add(f); f.onended = () => eu.fontes.delete(f);
    if (!total) {
      ouvidoMs = Math.round(performance.now() - pediu + (quando - c.currentTime + (c.outputLatency || c.baseLatency || 0)) * 1000);
      o.aoTocar?.();
    }
    quando += b.duration; total += n; guardado = []; n = 0;
  };
  try {
    const r = await fetch(conf.url + caminho, { method: 'POST', signal: eu.fim.signal, headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (!r.ok || !r.body) throw new ErroDaVoz(((await r.json().catch(() => null)) as { mensagem?: string } | null)?.mensagem ?? `A voz respondeu com erro ${r.status}.`);
    const le = r.body.getReader(), amostras = new Amostras();
    for (;;) {
      const { done, value } = await le.read();
      if (!vivo()) return null;
      if (done) break;
      const x = amostras.ler(value);
      guardado.push(x); n += x.length;
      const folga = !total ? FOLGA : quando < c.currentTime ? FOLGA_MAIOR : 0.04; // depois de um engasgo, junta mais antes de voltar
      if (n / TAXA_NUVEM >= folga) soltar();
    }
    soltar();
    if (!total) throw new ErroDaVoz('A voz não devolveu som.');
    while (vivo() && eu.fontes.size) await new Promise((ok) => setTimeout(ok, 40)); // pausado, o relógio do som para e isto espera
    if (!vivo()) return null;
    tocando = null;
    return { fornecedor: r.headers.get('x-voz-fornecedor') ?? '', teste: r.headers.get('x-voz-teste'), ouvidoMs, audioMs: Math.round((total / TAXA_NUVEM) * 1000), engasgos };
  } catch (e) {
    if (!vivo() || eu.fim.signal.aborted) return null;
    if (total) { while (vivo() && eu.fontes.size) await new Promise((ok) => setTimeout(ok, 40)); if (vivo()) tocando = null; return null; } // caiu no meio: o que já chegou toca até o fim
    tocando = null;
    throw e instanceof ErroDaVoz ? e : new ErroDaVoz('Sem conexão com o servidor da empresa.');
  }
}

// ── quem tem voz na nuvem ───────────────────────────────────────────────

let escolhidos: { lista: AgentId[]; em: number } | null = null;
export const esquecerEscolhidos = () => { escolhidos = null; };
/** o agente só usa a nuvem quando há chave no servidor e o administrador escolheu a voz dele */
export async function temVozNaNuvem(agente: AgentId): Promise<boolean> {
  const conf = connectorConf(), f = getApp().integrations.connector?.info?.features;
  if (!conf || !(f?.cartesia || f?.elevenlabs)) return false;
  if (!escolhidos || Date.now() - escolhidos.em > 60_000) {
    try {
      const r = await fetch(`${conf.url}/api/vozes/ligadas`, { headers: { Authorization: `Bearer ${conf.token}` }, signal: AbortSignal.timeout(2500) });
      escolhidos = { lista: r.ok ? (await r.json()) as AgentId[] : [], em: Date.now() };
    } catch { escolhidos = { lista: [], em: Date.now() }; }
  }
  return escolhidos.lista.includes(agente);
}
