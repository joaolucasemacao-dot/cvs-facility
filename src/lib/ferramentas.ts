// As ferramentas que a revenda liga para cada cliente (além dos agentes). Lista única: painel, servidor e app usam esta.
// Puro. O nome do agente que apresenta cada uma é trocado no app por alguém que o cliente contratou.
export type FerramentaId = 'prospeccao' | 'gastos' | 'fornecedores' | 'anuncios' | 'avaliacoes' | 'cobrar' | 'vitrine' | 'resultado';

export interface Ferramenta { id: FerramentaId; nome: string; emoji: string; agente: 'sherlock' | 'finn' | 'harvey' | 'mac' | 'joe'; rota: string; faz: string; cor: string; /** nome que cabe no menu de baixo */ curto?: string }

export const FERRAMENTAS: Ferramenta[] = [
  { id: 'prospeccao', nome: 'Achar clientes', curto: 'Clientes', emoji: '🔎', agente: 'sherlock', rota: '/prospeccao', faz: 'Procura empresas e escreve para cada uma', cor: '#0e7f8c' },
  { id: 'cobrar', nome: 'Cobrar no Pix', curto: 'Cobrar', emoji: '💸', agente: 'finn', rota: '/cobrar', faz: 'Pix com valor certo e lembrete para quem atrasa', cor: '#0f8a5f' },
  { id: 'gastos', nome: 'Cortar gastos', curto: 'Gastos', emoji: '✂️', agente: 'finn', rota: '/gastos', faz: 'Lê o extrato e mostra o que dá para cortar', cor: '#b7860b' },
  { id: 'fornecedores', nome: 'Comprar mais barato', curto: 'Comprar', emoji: '🤝', agente: 'harvey', rota: '/fornecedores', faz: 'Pede desconto e compara preços por você', cor: '#1e3a8a' },
  { id: 'avaliacoes', nome: 'Avaliações no Google', curto: 'Avaliações', emoji: '⭐', agente: 'joe', rota: '/avaliacoes', faz: 'Pede e responde avaliações', cor: '#c2570c' },
  { id: 'vitrine', nome: 'Minha página', emoji: '🏪', agente: 'mac', rota: '/vitrine', faz: 'Seu site com produtos e botão de WhatsApp', cor: '#7c3aed' },
  { id: 'anuncios', nome: 'Anúncios', emoji: '📣', agente: 'mac', rota: '/anuncios', faz: 'Anúncio pronto para a sua região', cor: '#be185d' },
  { id: 'resultado', nome: 'Meu resultado', curto: 'Resultado', emoji: '🏆', agente: 'finn', rota: '/resultado', faz: 'Dinheiro economizado e horas poupadas', cor: '#166534' },
];
export const FERRAMENTA_IDS = FERRAMENTAS.map((f) => f.id);
/** cliente criado antes das ferramentas: continua com o que já tinha */
export const FERRAMENTAS_ANTES: FerramentaId[] = ['prospeccao'];
export const lerFerramentas = (v: unknown): FerramentaId[] => (Array.isArray(v) ? FERRAMENTA_IDS.filter((f) => v.includes(f)) : FERRAMENTAS_ANTES);
/** qual ferramenta uma rota do servidor usa (para bloquear o que não foi contratado) */
export function ferramentaDaRota(path: string, pedido = ''): FerramentaId | null {
  const m = path.match(/^\/api\/(prospeccao|anuncios|avaliacoes|vitrine|cobrar|fornecedores)(\/|$)/);
  if (m) return m[1] as FerramentaId;
  const f = pedido.replace(/^ferramenta:/, '');
  return pedido.startsWith('ferramenta:') && (FERRAMENTA_IDS as string[]).includes(f) ? (f as FerramentaId) : null;
}
