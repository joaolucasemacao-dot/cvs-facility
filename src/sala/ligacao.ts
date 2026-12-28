// O que a tela de conversa precisa de um motor, seja o da CVS (sala de vídeo) ou o da Nuance.
import type { Medidas, Sala } from './sala';
export type { Medidas };
export interface Ligacao extends Pick<Sala, 'sair' | 'microfone' | 'camera' | 'liberarSom' | 'calar' | 'microfones' | 'trocarMicrofone' | 'tratamento' | 'volume' | 'altura'> {
  medidas(): Promise<Partial<Medidas> | null>;
  interromper(): Promise<void>;
  escrever(texto: string): Promise<void>;
  derrubar?: Sala['derrubar'];
}
