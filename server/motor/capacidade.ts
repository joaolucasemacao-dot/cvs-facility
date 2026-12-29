// Quantas reuniões cabem de verdade. Cada trabalhador mede a própria máquina ao ligar; aqui as medidas viram vagas e avisos.

export interface Medido {
  nucleos?: number; memoria_gb?: number; placa?: string | null;
  /** segundos de trabalho da máquina inteira para gerar um segundo de voz */
  voz_ritmo?: number;
  /** núcleos ocupados pelo rosto e pela transmissão de uma reunião */
  video_nucleos?: number;
  /** memória de cada reunião, em MB */
  sessao_mb?: number;
  /** como a conta foi feita, para mostrar no painel */
  limite?: string;
  /** reuniões que cabem com resposta rápida; acima disso (até `vagas`) a imagem continua fluida, mas a resposta demora mais */
  confortavel?: number;
  /** ainda não houve reunião suficiente para medir esta máquina */
  estimado?: boolean;
  carga?: number; memoria_livre_gb?: number;
  /** qual rosto este servidor usa: o gerado (precisa de placa de vídeo) ou o simples, com o motivo */
  rosto?: { tipo: 'gerado'; versao: string; ritmo: number; cabem: number } | { tipo: 'simples'; motivo: string };
}

export interface Capacidade {
  vagas: number; ativas: number; livres: number; fila: number; confortavel: number;
  situacao: 'sem_servidor' | 'folgado' | 'apertado' | 'cheio';
  mensagem: string;
  /** o rosto que as próximas conversas terão */
  rosto: { tipo: 'gerado' | 'simples' | null; texto: string };
  trabalhadores: { id: string; nome: string; vagas: number; usadas: number; saindo: boolean; medido: Medido }[];
}

export function calcular(ts: { id: string; nome: string; vagas: number; medido: Medido; saindo: boolean }[], ativas: { trabalhador: string }[], fila: number): Capacidade {
  const trabalhadores = ts.map((t) => ({ ...t, usadas: ativas.filter((a) => a.trabalhador === t.id).length }));
  const uteis = trabalhadores.filter((t) => !t.saindo);
  const vagas = uteis.reduce((a, t) => a + t.vagas, 0), usadas = uteis.reduce((a, t) => a + Math.min(t.vagas, t.usadas), 0), livres = vagas - usadas;
  const situacao = !vagas ? 'sem_servidor' : livres === 0 ? 'cheio' : livres / vagas <= 0.34 || fila > 0 ? 'apertado' : 'folgado';
  const mensagem = {
    sem_servidor: 'Nenhum servidor de reuniões está ligado: os clones não conseguem entrar em reuniões agora.',
    cheio: 'Todos os lugares estão ocupados. Ligue mais um servidor de reuniões para aceitar outras ao mesmo tempo.',
    apertado: 'Está quase cheio. É a hora de ligar mais um servidor de reuniões.',
    folgado: 'Há lugar sobrando.',
  }[situacao];
  const rostos = uteis.map((t) => t.medido.rosto).filter((x) => !!x), gerado = rostos.find((x) => x.tipo === 'gerado'), simples = rostos.find((x) => x.tipo === 'simples');
  const rosto = gerado && simples ? { tipo: 'gerado' as const, texto: 'Rosto gerado em tempo real em parte dos servidores; os outros usam o rosto simples.' }
    : gerado ? { tipo: 'gerado' as const, texto: 'Rosto gerado em tempo real: boca, olhos e corpo nascem juntos a cada quadro.' }
      : simples ? { tipo: 'simples' as const, texto: `Rosto simples: ${simples.motivo}.` } : { tipo: null, texto: 'Nenhum servidor informou o rosto.' };
  return { rosto, vagas, ativas: ativas.length, livres, fila, confortavel: uteis.reduce((a, t) => a + (t.medido.confortavel ?? t.vagas), 0), situacao, mensagem, trabalhadores };
}
