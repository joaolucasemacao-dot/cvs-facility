// Identidade de voz de cada agente (dados puros: usados pelo app e pelo script que prepara as vozes do navegador).
// voz: mistura de vozes reais do Kokoro (as de português + timbres que dão o caráter); ritmo: velocidade; tom: 1 = natural,
// abaixo de 1 = mais grave (aplicado na reprodução). Medido: Hamilton ~106 Hz e Harvey ~110 Hz (graves), Lex e Jesse femininas.
import type { AgentId } from '../agents/registry';

export type ClaudeVoice = 'buttery' | 'airy' | 'glassy' | 'rounded';

export interface VozAgente { voz: string; ritmo: number; tom: number; perfil: string; claude: ClaudeVoice; genero: 'masculina' | 'feminina' }

export const VOZES_AGENTES: Record<AgentId, VozAgente> = {
  hamilton: { voz: 'pm_santa*0.5+am_onyx*0.5', ritmo: 0.96, tom: 0.94, perfil: 'masculina, grave e firme', claude: 'buttery', genero: 'masculina' },
  joe: { voz: 'pm_alex*0.8+am_puck*0.2', ritmo: 1.06, tom: 1, perfil: 'masculina, comercial e confiante', claude: 'glassy', genero: 'masculina' },
  mac: { voz: 'pf_dora*0.8+af_heart*0.2', ritmo: 1.08, tom: 1, perfil: 'feminina, comunicativa e energética', claude: 'airy', genero: 'feminina' },
  finn: { voz: 'pm_santa*0.75+bm_george*0.25', ritmo: 0.95, tom: 0.98, perfil: 'masculina, madura e calma', claude: 'buttery', genero: 'masculina' },
  op: { voz: 'pf_dora*0.75+af_nicole*0.25', ritmo: 0.98, tom: 1, perfil: 'feminina, objetiva e tranquila', claude: 'rounded', genero: 'feminina' },
  harvey: { voz: 'pm_alex*0.6+am_onyx*0.4', ritmo: 0.92, tom: 0.95, perfil: 'masculina, grave e elegante', claude: 'glassy', genero: 'masculina' },
  sherlock: { voz: 'pm_alex', ritmo: 1.03, tom: 1.02, perfil: 'masculina, leve e curiosa', claude: 'glassy', genero: 'masculina' },
  // a mesma mistura do Harvey, mais ágil: usa o arquivo de voz que já existe
  espiao: { voz: 'pm_alex*0.6+am_onyx*0.4', ritmo: 1, tom: 0.97, perfil: 'masculina, baixa e discreta', claude: 'rounded', genero: 'masculina' },
};

/** 'pm_alex*0.6+am_onyx*0.4' → [['pm_alex', 0.6], ['am_onyx', 0.4]] */
export function partesDaVoz(spec: string): [string, number][] {
  return spec.split('+').map((p) => {
    const [n, w] = p.trim().split('*');
    return [n.trim(), w === undefined ? 1 : Number(w)] as [string, number];
  });
}
