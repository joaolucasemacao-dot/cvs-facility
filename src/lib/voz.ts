import { gen, trocouGenero } from './nomes';
// Vozes dos agentes. Três motores, sempre com a mesma interface (e a mesma voz de cada agente nos dois primeiros):
// 1) Kokoro pelo serviço de voz (computador 127.0.0.1:8880, só quando o app roda no computador, ou o servidor CVS Connector /api/voz).
// 2) Kokoro DENTRO do navegador (sem servidor): baixa o modelo uma vez e gera a fala no próprio aparelho — funciona até dentro do Claude.
// 3) Voz do Claude (dentro do claude.ai), só se as duas acima não estiverem disponíveis.
// 4) No celular: a voz que o próprio celular já tem (não baixa nada, não pesa), só quando a pessoa toca em ouvir.
// 0) Voz da nuvem (Cartesia ou ElevenLabs, vozNuvem.ts), quando o administrador escolheu uma para o agente: toca por streaming. Se falhar, segue para as de cima.
// Um áudio por vez; o texto falado é exatamente a resposta do agente (o serviço só troca "R$ 10" por "dez reais").
import { create } from 'zustand';
import type { AgentId } from '../agents/registry';
import type { VozConfig } from '../store/types';
import { getApp, useApp } from '../store/store';
import { connectorConf } from '../services/connector';
import { hostTts } from './host';
import { VOZES_AGENTES, type ClaudeVoice } from './vozesAgentes';
import { aparelhoSuporta, continuarNavegador, falarNavegador, liberarAudio, pararNavegador, pausarNavegador, prepararVozesNavegador, useVozNavegador, volumeNavegador, vozesNoNavegadorInstaladas } from './vozNavegador';

import { CELULAR } from './aparelho';
import { abrirSaida, continuarNuvem, pararNuvem, pausarNuvem, temVozNaNuvem, tocarNuvem, volumeNuvem } from './vozNuvem';

export type { ClaudeVoice };

/** Identidade de cada agente com as vozes reais do Kokoro (as 3 de português + misturas de timbre). */
export const VOZES_PADRAO: Record<AgentId, { voz: string; ritmo: number; perfil: string }> = Object.fromEntries(
  Object.entries(VOZES_AGENTES).map(([id, v]) => [id, { voz: v.voz, ritmo: v.ritmo, perfil: v.perfil }]),
) as Record<AgentId, { voz: string; ritmo: number; perfil: string }>;
const CLAUDE_PADRAO = Object.fromEntries(Object.entries(VOZES_AGENTES).map(([id, v]) => [id, v.claude])) as Record<AgentId, ClaudeVoice>;
const tomDoAgente = (agent: AgentId) => VOZES_AGENTES[agent].tom;

export const VOZ_FABRICA: VozConfig = { ativo: true, modo: 'auto', mudo: false, volume: 0.9, velocidade: 1, vozes: {}, vozesClaude: {}, servico: '', navegador: true };
export const vozConfig = (): VozConfig => ({ ...VOZ_FABRICA, ...(getApp().settings.voz ?? {}) });
export const useVozConfig = (): VozConfig => {
  const v = useApp((s) => s.settings.voz);
  return { ...VOZ_FABRICA, ...(v ?? {}) };
};
export function setVoz(p: Partial<VozConfig>) {
  getApp().setSettings({ voz: { ...vozConfig(), ...p } });
  if (p.volume !== undefined) { if (audio) audio.volume = p.volume; volumeNavegador(p.volume); volumeNuvem(p.volume); }
  if ((p.mudo || p.ativo === false) && usePlayer.getState().estado !== 'parado') parar();
}

// ------------------------- onde está o serviço Kokoro -------------------------
interface Servico { url: string; headers: Record<string, string>; onde: 'computador' | 'servidor' | 'personalizado' }

const ehLocal = () => typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

/** Nunca aponta o app publicado para o computador do desenvolvedor: localhost só quando o próprio app roda no computador. */
export function servicoKokoro(): Servico | null {
  const cfg = vozConfig();
  if (cfg.servico.trim()) return { url: cfg.servico.trim().replace(/\/+$/, ''), headers: {}, onde: 'personalizado' };
  const conf = connectorConf();
  if (conf && getApp().integrations.connector.info?.features.voz) return { url: `${conf.url}/api/voz`, headers: { Authorization: `Bearer ${conf.token}` }, onde: 'servidor' };
  if (ehLocal()) return { url: 'http://127.0.0.1:8880', headers: {}, onde: 'computador' };
  return null;
}

export type Motor = { tipo: 'kokoro'; servico: Servico } | { tipo: 'navegador' } | { tipo: 'claude' } | { tipo: 'aparelho' } | null;
let ultimoMotor: { motor: Motor; em: number } | null = null;

/** Descobre qual motor de voz está disponível agora (resultado guardado por 30 s). */
export async function motorDisponivel(forcar = false): Promise<Motor> {
  if (!forcar && ultimoMotor && Date.now() - ultimoMotor.em < 30_000) return ultimoMotor.motor;
  let motor: Motor = null;
  const s = servicoKokoro();
  if (s) {
    try {
      const r = await fetch(`${s.url}/saude`, { headers: s.headers, signal: AbortSignal.timeout(2500) });
      if (r.ok) motor = { tipo: 'kokoro', servico: s };
    } catch { /* serviço desligado */ }
  }
  if (!motor && vozConfig().navegador !== false && aparelhoSuporta() && useVozNavegador.getState().estado !== 'erro' && await vozesNoNavegadorInstaladas()) motor = { tipo: 'navegador' };
  if (!motor && hostTts()) motor = { tipo: 'claude' };
  if (!motor && CELULAR && typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance === 'function') motor = { tipo: 'aparelho' };
  ultimoMotor = { motor, em: Date.now() };
  useVozInfo.setState({ motor: motor?.tipo ?? null, onde: motor?.tipo === 'kokoro' ? motor.servico.onde : null, checado: true });
  return motor;
}
export const useVozInfo = create<{ motor: 'kokoro' | 'navegador' | 'claude' | 'aparelho' | null; onde: Servico['onde'] | null; checado: boolean }>(() => ({ motor: null, onde: null, checado: false }));

/** Ao abrir o app: se as vozes vão rodar no navegador, já começa a prepará-las em segundo plano (só baixa uma vez). */
export async function prepararVozesSeNecessario() {
  const cfg = vozConfig();
  if (!cfg.ativo) return;
  const m = await motorDisponivel(true);
  if (m?.tipo === 'navegador') void prepararVozesNavegador().catch(() => { ultimoMotor = null; });
}

/** Vozes realmente instaladas no serviço (para as listas de escolha). */
export async function listarVozes(): Promise<{ id: string; idioma: string; genero: string; portugues: boolean }[]> {
  const m = await motorDisponivel();
  if (m?.tipo !== 'kokoro') return [];
  const r = await fetch(`${m.servico.url}/vozes`, { headers: m.servico.headers });
  if (!r.ok) return [];
  return ((await r.json()) as { vozes: { id: string; idioma: string; genero: string; portugues: boolean }[] }).vozes;
}

// ------------------------------- player único -------------------------------
export type Estado = 'parado' | 'gerando' | 'tocando' | 'pausado';
export const usePlayer = create<{ estado: Estado; chave: string | null; agente: AgentId | null; erro: string | null }>(() => ({ estado: 'parado', chave: null, agente: null, erro: null }));

let audio: HTMLAudioElement | null = null;
let controle: AbortController | null = null;
let claudeFalando = false;
let navegadorFalando = false;
let aparelhoFalando = false;
let nuvemFalando = false;
const cacheAudio = new Map<string, string>(); // chave+voz+ritmo → objectURL (sessão)

const vozDoAgente = (agent: AgentId) => vozConfig().vozes[agent] || VOZES_PADRAO[trocouGenero(agent) ? (gen(agent, 'joe', 'op') as AgentId) : agent].voz;
const ritmoDoAgente = (agent: AgentId) => Math.min(1.4, Math.max(0.7, VOZES_PADRAO[agent].ritmo * vozConfig().velocidade));

export function parar() {
  controle?.abort();
  controle = null;
  if (audio) { audio.pause(); audio.src = ''; audio = null; }
  if (claudeFalando) { void hostTts()?.stop().catch(() => undefined); claudeFalando = false; }
  if (navegadorFalando) { pararNavegador(); navegadorFalando = false; }
  if (nuvemFalando) { nuvemFalando = false; pararNuvem(); }
  if (aparelhoFalando) { aparelhoFalando = false; speechSynthesis.cancel(); }
  usePlayer.setState({ estado: 'parado', chave: null, agente: null });
}

export function pausar() {
  const st = usePlayer.getState();
  if (st.estado !== 'tocando') return;
  if (audio) audio.pause();
  else if (nuvemFalando) pausarNuvem();
  else if (navegadorFalando) pausarNavegador();
  else if (aparelhoFalando) speechSynthesis.pause();
  else if (claudeFalando) void hostTts()?.pause().catch(() => undefined);
  usePlayer.setState({ estado: 'pausado' });
}

export function continuar() {
  if (usePlayer.getState().estado !== 'pausado') return;
  if (audio) void audio.play().catch(() => undefined);
  else if (nuvemFalando) continuarNuvem();
  else if (navegadorFalando) continuarNavegador();
  else if (aparelhoFalando) speechSynthesis.resume();
  else if (claudeFalando) void hostTts()?.resume().catch(() => undefined);
  usePlayer.setState({ estado: 'tocando' });
}

/** Voz do próprio celular: escolhe uma em português, mais grave ou mais aguda conforme o agente. */
function falarNoAparelho(agent: AgentId, texto: string, chave: string, volume: number): Promise<string | null> {
  const vozes = speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang));
  const br = vozes.filter((v) => /br/i.test(v.lang));
  const homem = gen(agent, 'm', 'f') === 'm';
  const nomeH = /felipe|daniel|antonio|ricardo|male\b|masculin/i;
  const lista = br.length ? br : vozes;
  const u = new SpeechSynthesisUtterance(texto.slice(0, 2000));
  u.lang = 'pt-BR'; u.volume = volume; u.rate = Math.min(1.3, ritmoDoAgente(agent)); u.pitch = homem ? 0.8 : 1.05;
  const v = lista.find((x) => nomeH.test(x.name) === homem) ?? lista[0];
  if (v) u.voice = v;
  aparelhoFalando = true;
  usePlayer.setState({ estado: 'tocando', chave, agente: agent, erro: null });
  return new Promise((ok) => {
    const fim = (erro: string | null) => () => {
      if (usePlayer.getState().chave === chave) { aparelhoFalando = false; usePlayer.setState({ estado: 'parado', chave: null, agente: null }); }
      ok(erro);
    };
    u.onend = fim(null);
    u.onerror = (e) => fim(['interrupted', 'canceled'].includes(e.error) ? null : 'Não consegui falar neste celular agora.')();
    speechSynthesis.speak(u);
  });
}

/**
 * O agente fala o texto. `auto`: chamada automática depois de uma resposta — respeita "desligado", "mudo" e
 * "manual". Devolve uma mensagem de erro para mostrar, ou null.
 */
export async function falar(agent: AgentId, texto: string, chave: string, opts: { auto?: boolean; voz?: string } = {}): Promise<string | null> {
  const cfg = vozConfig();
  if (opts.auto && (!cfg.ativo || cfg.mudo || cfg.modo === 'manual')) return null;
  if (!texto.trim()) return null;
  parar(); // nunca duas respostas ao mesmo tempo
  if (!opts.voz && !(opts.auto && CELULAR)) {
    abrirSaida(); // ainda dentro do toque da pessoa
    usePlayer.setState({ estado: 'gerando', chave, agente: agent, erro: null });
    if (await temVozNaNuvem(agent) && usePlayer.getState().chave === chave) {
      nuvemFalando = true;
      try {
        await tocarNuvem('/api/vozes/falar', { agente: agent, texto: texto.slice(0, 6000) }, { volume: cfg.volume, aoTocar: () => { if (usePlayer.getState().chave === chave) usePlayer.setState({ estado: 'tocando' }); } });
        if (usePlayer.getState().chave === chave) { nuvemFalando = false; usePlayer.setState({ estado: 'parado', chave: null, agente: null }); }
        return null;
      } catch { if (usePlayer.getState().chave === chave) nuvemFalando = false; /* nada tocou: a voz de sempre assume */ }
    }
    if (usePlayer.getState().chave !== chave) return null; // a pessoa parou ou pediu outra fala enquanto isso
    usePlayer.setState({ estado: 'parado', chave: null, agente: null });
  }
  const motor = await motorDisponivel();
  if (!motor) {
    if (opts.auto) return null;
    return ehLocal()
      ? 'O serviço de voz não está ligado. Abra a pasta "voz" e rode iniciar-voz.bat (Windows) ou iniciar-voz.sh.'
      : 'Nenhum serviço de voz encontrado. Ligue o serviço de voz no servidor (VOZ_URL) ou abra o app dentro do Claude.';
  }
  if (motor.tipo === 'aparelho') {
    if (opts.auto) return null; // no celular ninguém fala sem a pessoa pedir
    return falarNoAparelho(agent, texto, chave, cfg.volume);
  }
  usePlayer.setState({ estado: 'gerando', chave, agente: agent, erro: null });
  liberarAudio(); // ainda dentro do toque da pessoa: libera o som do navegador

  if (motor.tipo === 'navegador') {
    navegadorFalando = true;
    try {
      await prepararVozesNavegador();
      if (usePlayer.getState().chave !== chave) return null;
      const r = await falarNavegador(agent, texto, {
        ritmo: ritmoDoAgente(agent), tom: tomDoAgente(agent), volume: cfg.volume,
        aoTocar: () => { if (usePlayer.getState().chave === chave) usePlayer.setState({ estado: 'tocando' }); },
      });
      void r;
      return null;
    } catch (e) {
      ultimoMotor = null;
      // sem as vozes do navegador: usa a do Claude, se houver, para não ficar mudo
      if (hostTts() && usePlayer.getState().chave === chave) {
        navegadorFalando = false;
        useVozInfo.setState({ motor: 'claude' });
        ultimoMotor = { motor: { tipo: 'claude' }, em: Date.now() };
        return falar(agent, texto, chave, opts);
      }
      return opts.auto ? null : `Não consegui gerar a voz: ${(e as Error).message}`;
    } finally {
      if (usePlayer.getState().chave === chave) { navegadorFalando = false; usePlayer.setState({ estado: 'parado', chave: null, agente: null }); }
    }
  }

  if (motor.tipo === 'claude') {
    const t = hostTts();
    claudeFalando = true;
    usePlayer.setState({ estado: 'tocando' });
    try {
      await t.speak(texto.slice(0, 2000), { voice: cfg.vozesClaude[agent] ?? CLAUDE_PADRAO[agent], rate: ritmoDoAgente(agent), language: 'pt-BR' });
      return null;
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'stopped' || code === 'no_gesture') return null;
      return code === 'not_granted' ? 'A leitura em voz alta está desligada para este app (Permissões).' : 'Não consegui falar agora.';
    } finally {
      if (usePlayer.getState().chave === chave) { claudeFalando = false; usePlayer.setState({ estado: 'parado', chave: null, agente: null }); }
    }
  }

  const voz = opts.voz ?? vozDoAgente(agent);
  // voz escolhida pela pessoa: tom natural; voz padrão do agente: tom do agente (mais grave para Hamilton e Harvey)
  const tom = opts.voz || vozConfig().vozes[agent] ? 1 : tomDoAgente(agent);
  const ritmo = Math.min(1.4, Math.max(0.6, ritmoDoAgente(agent) / tom));
  const ck = `${chave}|${voz}|${ritmo.toFixed(2)}|${texto.length}`;
  let url = cacheAudio.get(ck);
  if (!url) {
    controle = new AbortController();
    try {
      const r = await fetch(`${motor.servico.url}/falar`, {
        method: 'POST', signal: controle.signal,
        headers: { 'Content-Type': 'application/json', ...motor.servico.headers },
        body: JSON.stringify({ texto: texto.slice(0, 6000), voz, velocidade: ritmo }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({})) as { detail?: string; mensagem?: string };
        throw new Error(d.detail || d.mensagem || `O serviço de voz respondeu com erro ${r.status}.`);
      }
      url = URL.createObjectURL(await r.blob());
      cacheAudio.set(ck, url);
      if (cacheAudio.size > 40) { const [k, u] = cacheAudio.entries().next().value as [string, string]; URL.revokeObjectURL(u); cacheAudio.delete(k); }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      ultimoMotor = null;
      usePlayer.setState({ estado: 'parado', chave: null, agente: null, erro: (e as Error).message });
      return `Não consegui gerar a voz: ${(e as Error).message}`;
    } finally {
      controle = null;
    }
  }
  if (usePlayer.getState().chave !== chave) return null; // outra resposta começou enquanto gerava
  const a = new Audio(url);
  a.volume = cfg.volume;
  if (tom !== 1) { a.preservesPitch = false; a.playbackRate = tom; }
  audio = a;
  a.onended = () => { if (audio === a) { audio = null; usePlayer.setState({ estado: 'parado', chave: null, agente: null }); } };
  try {
    await a.play();
    usePlayer.setState({ estado: 'tocando' });
    return null;
  } catch {
    // o navegador só toca som depois de um toque na página
    usePlayer.setState({ estado: 'pausado' });
    return opts.auto ? null : 'Toque em ▶ para ouvir.';
  }
}

export const nomeMotor = (m: 'kokoro' | 'navegador' | 'claude' | 'aparelho' | null, onde: Servico['onde'] | null) =>
  m === 'kokoro' ? (onde === 'servidor' ? 'Kokoro pelo servidor' : onde === 'computador' ? 'Kokoro neste computador' : 'Kokoro (endereço personalizado)')
    : m === 'navegador' ? 'Vozes naturais neste aparelho' : m === 'claude' ? 'Voz do Claude' : m === 'aparelho' ? 'Voz do seu celular' : 'Nenhum serviço de voz ligado';
