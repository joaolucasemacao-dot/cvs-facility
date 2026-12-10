// Visual Skill Router: lê o pedido + o segmento da empresa e escolhe só as especialidades necessárias.
import { BIBLIOTECA, porId, type Especialidade } from './biblioteca.ts';

export type FormatoId = 'feed45' | 'feed11' | 'story' | 'carrossel' | 'tiktok' | 'youtube' | 'linkedin' | 'pinterest' | 'outdoor' | 'flyer' | 'revista';

export const FORMATOS: Record<FormatoId, { nome: string; w: number; h: number; skill: string; plataforma: string }> = {
  feed45: { nome: 'Instagram Feed 4:5', w: 1080, h: 1350, skill: 'instagram-feed-design', plataforma: 'Instagram' },
  feed11: { nome: 'Instagram Feed 1:1', w: 1080, h: 1080, skill: 'instagram-feed-design', plataforma: 'Instagram' },
  story: { nome: 'Instagram Story 9:16', w: 1080, h: 1920, skill: 'instagram-story-design', plataforma: 'Instagram' },
  carrossel: { nome: 'Carrossel 4:5', w: 1080, h: 1350, skill: 'instagram-carousel-design', plataforma: 'Instagram' },
  tiktok: { nome: 'TikTok 9:16', w: 1080, h: 1920, skill: 'tiktok-cover', plataforma: 'TikTok' },
  youtube: { nome: 'Miniatura do YouTube', w: 1280, h: 720, skill: 'youtube-thumbnail', plataforma: 'YouTube' },
  linkedin: { nome: 'LinkedIn 1200x627', w: 1200, h: 627, skill: 'linkedin-creative', plataforma: 'LinkedIn' },
  pinterest: { nome: 'Pinterest 2:3', w: 1000, h: 1500, skill: 'pinterest-pin', plataforma: 'Pinterest' },
  outdoor: { nome: 'Outdoor 3:1 (prévia)', w: 1800, h: 600, skill: 'billboard-design', plataforma: 'Impressão' },
  flyer: { nome: 'Flyer A5 (prévia)', w: 1240, h: 1748, skill: 'flyer-design', plataforma: 'Impressão' },
  revista: { nome: 'Capa de revista', w: 1080, h: 1440, skill: 'magazine-cover', plataforma: 'Impressão' },
};

/** Grupos de segmento: especialidades do setor + direção e fotografia que costumam funcionar. */
export const SEGMENTOS: { id: string; nome: string; skills: string[]; direcao: string; foto: string; tom: string }[] = [
  { id: 'odonto', nome: 'Odontologia', skills: ['dental-branding', 'dental-advertising'], direcao: 'minimal-luxury', foto: 'healthcare-photography', tom: 'limpa, elegante, sofisticada e confiável' },
  { id: 'saude', nome: 'Saúde', skills: ['medical-branding', 'healthcare-advertising'], direcao: 'minimal-luxury', foto: 'healthcare-photography', tom: 'limpa, elegante e confiável' },
  { id: 'beleza', nome: 'Beleza e estética', skills: ['beauty-branding'], direcao: 'luxury-design', foto: 'beauty-photography', tom: 'delicada, desejável e sofisticada' },
  { id: 'fitness', nome: 'Academia e esportes', skills: ['fitness-advertising'], direcao: 'contemporary-graphic', foto: 'lifestyle-photography', tom: 'forte, dinâmica e impactante' },
  { id: 'restaurante', nome: 'Restaurante e alimentação', skills: ['restaurant-branding', 'food-styling'], direcao: 'photographic-realism', foto: 'food-photography', tom: 'apetitosa, natural e profissional' },
  { id: 'imobiliaria', nome: 'Imobiliária', skills: ['real-estate-advertising'], direcao: 'high-end-commercial', foto: 'real-estate-photography', tom: 'ampla, luminosa e confiável' },
  { id: 'arquitetura', nome: 'Arquitetura e interiores', skills: ['architecture-marketing'], direcao: 'minimalist-design', foto: 'architecture-photography', tom: 'calma, precisa e autoral' },
  { id: 'barbearia', nome: 'Barbearia', skills: ['barber-branding'], direcao: 'retro-vintage', foto: 'portrait-photography', tom: 'com atitude e tradição' },
  { id: 'moda', nome: 'Moda', skills: ['fashion-campaign'], direcao: 'editorial-design', foto: 'fashion-photography', tom: 'editorial, estilosa e autoral' },
  { id: 'juridico', nome: 'Advocacia e contabilidade', skills: ['legal-corporate-branding'], direcao: 'modern-corporate', foto: 'corporate-photography', tom: 'séria, clara e confiável' },
  { id: 'ecommerce', nome: 'Loja online', skills: ['ecommerce-advertising'], direcao: 'high-end-commercial', foto: 'product-photography', tom: 'clara e desejável' },
  { id: 'hotel', nome: 'Hotelaria e turismo', skills: ['hospitality-branding'], direcao: 'photographic-realism', foto: 'lifestyle-photography', tom: 'acolhedora e inspiradora' },
  { id: 'pet', nome: 'Pet', skills: ['pet-advertising'], direcao: 'contemporary-graphic', foto: 'lifestyle-photography', tom: 'carinhosa e alegre' },
  { id: 'educacao', nome: 'Educação', skills: ['educational-branding'], direcao: 'modern-corporate', foto: 'corporate-photography', tom: 'inspiradora e clara' },
  { id: 'tecnologia', nome: 'Tecnologia', skills: ['technology-advertising'], direcao: 'futuristic-design', foto: 'commercial-studio-photography', tom: 'inovadora e precisa' },
];

const SEG_DA_SKILL = new Map<string, string>();
for (const g of SEGMENTOS) for (const s of g.skills) SEG_DA_SKILL.set(s, g.id);

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A expressão aparece como palavra (ou frase) inteira no texto? */
function tem(texto: string, gatilho: string): boolean {
  if (!gatilho) return false;
  const g = gatilho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${g}([^a-z0-9]|$)`).test(texto);
}

function pontuar(s: Especialidade, texto: string): number {
  let p = 0;
  for (const g of s.gatilhos) if (tem(texto, g)) p += g.includes(' ') ? 4 : 3;
  return p;
}

export type Objetivo = 'publicidade' | 'promocao' | 'lancamento' | 'institucional' | 'conteudo' | 'branding';

export interface Roteamento {
  segmento: { id: string; nome: string; tom: string } | null;
  objetivo: Objetivo;
  formato: FormatoId;
  publico: string;
  direcao: Especialidade;
  skills: Especialidade[];
  /** por que cada especialidade entrou (para o catálogo técnico) */
  motivos: Record<string, string>;
}

export interface PedidoVisual {
  pedido: string;
  segmentoEmpresa?: string;
  publicoMarca?: string;
  formato?: FormatoId;
  temFotos?: boolean;
  temReferencia?: boolean;
  temLogo?: boolean;
  /** direção já preferida pela marca (memória) */
  direcaoMarca?: string;
}

export function detectarFormato(t: string): FormatoId | null {
  if (/(^|\W)(stories|story|storie)(\W|$)/.test(t)) return 'story';
  if (/carrossel|carousel|slides/.test(t)) return 'carrossel';
  if (/tiktok/.test(t)) return 'tiktok';
  if (/youtube|thumbnail|miniatura/.test(t)) return 'youtube';
  if (/linkedin/.test(t)) return 'linkedin';
  if (/pinterest|(^|\W)pin(\W|$)/.test(t)) return 'pinterest';
  if (/outdoor|billboard|empena|painel 3d/.test(t)) return 'outdoor';
  if (/flyer|panfleto|folheto/.test(t)) return 'flyer';
  if (/capa de revista|revista/.test(t)) return 'revista';
  if (/quadrad|1:1|1x1/.test(t)) return 'feed11';
  return null;
}

function detectarObjetivo(t: string): Objetivo {
  if (/promoc|desconto|oferta|black friday|liquidac|cupom|\d+ ?%|(^|\W)off(\W|$)/.test(t)) return 'promocao';
  if (/lancament|novidade|chegou|inaugura|estreia|novo produto/.test(t)) return 'lancamento';
  if (/logo|identidade|manual da marca|rebranding|branding/.test(t)) return 'branding';
  if (/comunicado|aviso|feriado|natal|ano novo|dia das maes|dia dos pais|aniversario|data comemorativa|institucional/.test(t)) return 'institucional';
  if (/dica|curiosidade|bastidor|conteudo|educativ|explica|como funciona/.test(t)) return 'conteudo';
  return 'publicidade';
}

const SKILL_DO_OBJETIVO: Record<Objetivo, string> = {
  publicidade: 'advertising-creative', promocao: 'promotional-design', lancamento: 'product-launch',
  institucional: 'corporate-campaign', conteudo: 'visual-storytelling', branding: 'brand-identity',
};

const MAX_SKILLS = 10;

export function rotear(p: PedidoVisual): Roteamento {
  const texto = norm(p.pedido);
  const empresa = norm(p.segmentoEmpresa ?? '');
  const motivos: Record<string, string> = {};
  const escolhidas: string[] = [];
  const add = (id: string | undefined, motivo: string) => {
    if (!id || !porId.has(id) || escolhidas.includes(id)) return;
    escolhidas.push(id);
    motivos[id] = motivo;
  };

  // 1. segmento: o pedido manda; sem pista no pedido, vale o cadastro da empresa
  const pontos = BIBLIOTECA.filter((s) => s.categoria === 'segmento').map((s) => ({ s, p: pontuar(s, texto) * 2 + pontuar(s, empresa) }));
  pontos.sort((a, b) => b.p - a.p);
  const melhor = pontos[0]?.p ? pontos[0].s : null;
  const grupo = melhor ? SEGMENTOS.find((g) => g.id === SEG_DA_SKILL.get(melhor.id)) : undefined;
  if (grupo) for (const id of grupo.skills) add(id, `Segmento: ${grupo.nome}`);
  else if (melhor) add(melhor.id, 'Segmento do pedido');

  // 2. objetivo, formato e fotografia
  const objetivo = detectarObjetivo(texto);
  add(SKILL_DO_OBJETIVO[objetivo], 'Objetivo do pedido');
  if (objetivo === 'promocao' || objetivo === 'publicidade') add('advertising-creative', 'Peça publicitária');
  const formato = p.formato ?? detectarFormato(texto) ?? 'feed45';
  add(FORMATOS[formato].skill, `Formato: ${FORMATOS[formato].nome}`);
  const fotos = BIBLIOTECA.filter((s) => s.categoria === 'fotografia').map((s) => ({ s, p: pontuar(s, texto) })).sort((a, b) => b.p - a.p);
  if (grupo) add(grupo.foto, 'Fotografia do segmento');
  else add(fotos[0]?.p ? fotos[0].s.id : 'lifestyle-photography', fotos[0]?.p ? 'Tipo de foto do pedido' : 'Fotografia natural');

  // 3. direção artística: pedido explícito > memória da marca > padrão do segmento
  const direcoes = BIBLIOTECA.filter((s) => s.categoria === 'direcao').map((s) => ({ s, p: pontuar(s, texto) })).sort((a, b) => b.p - a.p);
  const direcaoId = direcoes[0]?.p ? direcoes[0].s.id : p.direcaoMarca && porId.has(p.direcaoMarca) ? p.direcaoMarca : grupo?.direcao ?? 'minimalist-design';
  add(direcaoId, direcoes[0]?.p ? 'Estilo pedido' : p.direcaoMarca ? 'Estilo preferido da marca' : 'Estilo que combina com o segmento');

  // 4. base de qualidade
  add('typography-composition', 'Tipografia da arte');
  if (p.temFotos !== false) add('lighting-correction', 'Tratamento das fotos');
  add('photorealistic-rendering', 'Realismo (evitar cara de IA)');
  if (p.temReferencia) { add('moodboard', 'Cliente enviou referência'); add('reference-fidelity', 'Inspirar sem copiar'); }
  if (p.temLogo) add('brand-consistency', 'Logotipo e identidade da marca');

  // 5. outras especialidades citadas no pedido (ex.: "3D", "fundo transparente", "luxo")
  const resto = BIBLIOTECA.filter((s) => s.categoria !== 'segmento' && s.categoria !== 'revisao' && !escolhidas.includes(s.id))
    .map((s) => ({ s, p: pontuar(s, texto) })).filter((x) => x.p >= 3).sort((a, b) => b.p - a.p);
  for (const x of resto) { if (escolhidas.length >= MAX_SKILLS - 1) break; add(x.s.id, 'Citado no pedido'); }

  // 6. revisão sempre por último
  add('visual-qa', 'Revisão obrigatória');

  const publico = p.publicoMarca?.trim() || (grupo?.id === 'odonto' || grupo?.id === 'saude' ? 'potenciais pacientes' : 'potenciais clientes');
  return {
    segmento: grupo ? { id: grupo.id, nome: grupo.nome, tom: grupo.tom } : null,
    objetivo, formato, publico,
    direcao: porId.get(direcaoId)!,
    skills: escolhidas.map((id) => porId.get(id)!).slice(0, MAX_SKILLS + 1),
    motivos,
  };
}
