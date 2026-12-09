// Vozes dos agentes (voz do Claude, quando o app está aberto dentro do claude.ai).
import { create } from 'zustand';
import type { AgentId } from '../agents/registry';
import { getApp } from '../store/store';
import { hostTts } from './host';

export type Voice = 'buttery' | 'airy' | 'glassy' | 'rounded';
export const VOICES: { id: Voice; label: string }[] = [
  { id: 'airy', label: 'Voz 1 — leve' },
  { id: 'buttery', label: 'Voz 2 — suave' },
  { id: 'glassy', label: 'Voz 3 — clara' },
  { id: 'rounded', label: 'Voz 4 — encorpada' },
];

/** Padrão: a Mac com a voz mais leve; os demais distribuídos nas outras. Você troca em Ajustes › Vozes. */
const DEFAULT: Record<AgentId, Voice> = {
  mac: 'airy', hamilton: 'rounded', joe: 'glassy', finn: 'buttery', op: 'glassy', harvey: 'rounded', sherlock: 'buttery',
};

export const voiceOf = (agent: AgentId): Voice => getApp().settings.voices?.[agent] ?? DEFAULT[agent];

/** Quem está falando agora (para o botão virar "parar"). */
export const useSpeaking = create<{ key: string | null }>(() => ({ key: null }));

/** O agente lê o texto em voz alta. Retorna uma mensagem de erro, ou null. */
export async function speakAs(agent: AgentId, text: string, key: string, voice?: Voice): Promise<string | null> {
  const t = hostTts();
  if (!t) return 'A voz funciona com o app aberto dentro do Claude, no Chrome do computador ou no app do Claude para computador.';
  if (useSpeaking.getState().key === key) { await t.stop().catch(() => undefined); useSpeaking.setState({ key: null }); return null; }
  useSpeaking.setState({ key });
  try {
    await t.speak(text.slice(0, 2000), { voice: voice ?? voiceOf(agent), language: 'pt-BR' });
    return null;
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'stopped') return null;
    if (code === 'not_granted') return 'A leitura em voz alta está desligada para este app (Permissões do artefato).';
    if (code === 'busy') return 'O microfone está em uso. Termine o ditado e tente de novo.';
    if (code === 'rate_limited') return 'Muita fala em pouco tempo. Aguarde um pouco.';
    return 'Não consegui falar agora. Tente de novo.';
  } finally {
    if (useSpeaking.getState().key === key) useSpeaking.setState({ key: null });
  }
}
