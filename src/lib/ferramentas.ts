// As ferramentas que a revenda liga para cada cliente (além dos agentes). Lista única: painel, servidor e app usam esta.
// Puro. O nome do agente que apresenta cada uma é trocado no app por alguém que o cliente contratou.
export type FerramentaId = 'prospeccao' | 'gastos' | 'avaliacoes' | 'vitrine' | 'resultado' | 'seguranca' | 'videos';

export interface Ferramenta { id: FerramentaId; nome: string; emoji: string; agente: 'sherlock' | 'finn' | 'mac' | 'joe' | 'op'; rota: string; faz: string; cor: string; /** nome que cabe no menu de baixo */ curto?: string }

export const FERRAMENTAS: Ferramenta[] = [
  { id: 'prospeccao', nome: 'Achar clientes', curto: 'Clientes', emoji: '🔎', agente: 'sherlock', rota: '/prospeccao', faz: 'Procura empresas e escreve para cada uma', cor: '#0e7f8c' },
  { id: 'gastos', nome: 'Cortar gastos', curto: 'Gastos', emoji: '✂️', agente: 'finn', rota: '/gastos', faz: 'Lê o extrato e mostra o que dá para cortar', cor: '#b7860b' },
  { id: 'avaliacoes', nome: 'Avaliações no Google', curto: 'Avaliações', emoji: '⭐', agente: 'op', rota: '/avaliacoes', faz: 'Pede, lê o print e responde todas', cor: '#c2570c' },
  { id: 'vitrine', nome: 'Meu site', curto: 'Site', emoji: '🌐', agente: 'mac', rota: '/vitrine', faz: 'Um site pronto e bonito, com o seu endereço', cor: '#7c3aed' },
  { id: 'resultado', nome: 'Meu resultado', curto: 'Resultado', emoji: '🏆', agente: 'finn', rota: '/resultado', faz: 'Clientes, visitas, dinheiro e tempo do mês', cor: '#166534' },
  { id: 'seguranca', nome: 'Cibersegurança', curto: 'Segurança', emoji: '🛡️', agente: 'sherlock', rota: '/seguranca', faz: 'Confere se um site tem falhas e diz como arrumar', cor: '#1d4ed8' },
  { id: 'videos', nome: 'Meus vídeos', curto: 'Vídeos', emoji: '🎥', agente: 'mac', rota: '/videos', faz: 'Grava com roteiro na tela e manda para você aprovar', cor: '#9a3412' },
];
export const FERRAMENTA_IDS = FERRAMENTAS.map((f) => f.id);
/** posição de cada uma no selo dos links já entregues: nunca mude a ordem nem tire (as que saíram ficam só para não deslocar as outras) */
export const POSICAO_NO_SELO = ['prospeccao', 'cobrar', 'gastos', 'fornecedores', 'avaliacoes', 'vitrine', 'anuncios', 'resultado', 'seguranca', 'videos'] as const;
/** cliente criado antes das ferramentas: continua com o que já tinha */
export const FERRAMENTAS_ANTES: FerramentaId[] = ['prospeccao'];
export const lerFerramentas = (v: unknown): FerramentaId[] => (Array.isArray(v) ? FERRAMENTA_IDS.filter((f) => v.includes(f)) : FERRAMENTAS_ANTES);
/** qual ferramenta uma rota do servidor usa (para bloquear o que não foi contratado) */
export function ferramentaDaRota(path: string, pedido = ''): FerramentaId | null {
  if (/^\/api\/fotos(\/|$)/.test(path)) return 'vitrine';
  const m = path.match(/^\/api\/(prospeccao|avaliacoes|vitrine|seguranca|videos)(\/|$)/);
  if (m) return m[1] as FerramentaId;
  const f = pedido.replace(/^ferramenta:/, '');
  return pedido.startsWith('ferramenta:') && (FERRAMENTA_IDS as string[]).includes(f) ? (f as FerramentaId) : null;
}
