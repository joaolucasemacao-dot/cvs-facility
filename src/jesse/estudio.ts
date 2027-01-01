// Estúdio da Jesse — fluxo obrigatório:
// 1 recebe  2 analisa (fotos, referências, marca)  3 planeja (roteador de skills + direção de arte)
// 4 gera (foto do cliente, gerador de imagens configurado ou peça tipográfica)  5 compõe (tipografia por código)
// 6 revisa (técnica sempre; visual pela IA quando houver IA) e corrige  7 apresenta  8 aprovação  9 publicação só com autorização.
import { FOTO_REAL, ordemDaFoto, pedidoDeFoto, SEM_TEXTO } from './regrasFoto';
import { planoCliente } from '../agents/registry';
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { Brand, PlanoArte, Post, PostLook, RevisaoArte, VersaoPost } from '../store/types';
import { enxugar, pedePostEStory } from '../lib/limites';
import { MAC_PECA_PROMPT, MAC_PROMPT } from '../agents/prompts';
import { AGENTS } from '../agents/registry';
import { aiReady, arr, bool, enm, num, obj, str, structured } from '../lib/ai';
import { downscaleForAI, loadBitmap } from '../lib/postStudio';
import { getBlob, putBlob } from '../lib/blobs';
import { nowISO, uid } from '../lib/util';
import { addDays, toLocalISO } from '../lib/dates';
import { cApi, connectorFeatures } from '../services/connector';
import { cartao, porId } from './biblioteca';
import { produtoCitado } from '../services/catalogo';
import { textoPedido } from './texto';
import { seloDoPedido } from './regras';
import { VITRINES } from './vitrine';
import { ILUSTRAS, ilustraDoPedido } from './ilustras';
import { alteracaoDemo, copiaBasica, encurtar, fundoVisivel, legendaBasica, numerosInventados, tirarNumero } from './regras';
export { alteracaoDemo, encurtar, numerosInventados };
import { FORMATOS, SEGMENTOS, rotear, type FormatoId, type Roteamento } from './roteador';
import { LAYOUTS, PARES, comporArte, contraste, hexRgb, lumHex, type LayoutId, type Medidas, type ParId } from './compositor';

// ---------------- estilo por direção artística ----------------
export const ESTILOS: Record<string, { layouts: LayoutId[]; fontes: ParId; look: PostLook }> = {
  'minimal-luxury': { layouts: ['minimal', 'luxo', 'editorial'], fontes: 'luxo', look: 'clean' },
  'minimalist-design': { layouts: ['minimal', 'dividido', 'tipografico'], fontes: 'moderna', look: 'clean' },
  'luxury-design': { layouts: ['luxo', 'editorial', 'foto-cheia'], fontes: 'luxo', look: 'golden' },
  'swiss-design': { layouts: ['dividido', 'tipografico', 'minimal'], fontes: 'humanista', look: 'clean' },
  'editorial-design': { layouts: ['editorial', 'revista', 'dividido'], fontes: 'editorial', look: 'editorial' },
  'brutalist-design': { layouts: ['tipografico', 'impacto', 'dividido'], fontes: 'impacto', look: 'noir' },
  'retro-vintage': { layouts: ['foto-cheia', 'editorial', 'tipografico'], fontes: 'classica', look: 'golden' },
  'futuristic-design': { layouts: ['foto-cheia', 'tipografico', 'dividido'], fontes: 'moderna', look: 'cinema' },
  'cinematic-design': { layouts: ['foto-cheia', 'impacto', 'editorial'], fontes: 'editorial', look: 'cinema' },
  'organic-design': { layouts: ['dividido', 'minimal', 'editorial'], fontes: 'classica', look: 'golden' },
  'modern-corporate': { layouts: ['dividido', 'foto-cheia', 'tipografico'], fontes: 'moderna', look: 'clean' },
  'high-end-commercial': { layouts: ['foto-cheia', 'luxo', 'dividido'], fontes: 'classica', look: 'clean' },
  'art-deco': { layouts: ['luxo', 'tipografico', 'editorial'], fontes: 'luxo', look: 'golden' },
  'typography-led': { layouts: ['tipografico', 'minimal', 'dividido'], fontes: 'classica', look: 'clean' },
  'photographic-realism': { layouts: ['foto-cheia', 'dividido', 'editorial'], fontes: 'editorial', look: 'clean' },
  'creative-collage': { layouts: ['editorial', 'dividido', 'impacto'], fontes: 'impacto', look: 'editorial' },
  'visual-storytelling': { layouts: ['foto-cheia', 'editorial', 'dividido'], fontes: 'editorial', look: 'cinema' },
  'contemporary-graphic': { layouts: ['impacto', 'foto-cheia', 'tipografico'], fontes: 'impacto', look: 'cinema' },
};
const estiloDe = (id: string) => ESTILOS[id] ?? ESTILOS['minimalist-design'];

const PALETAS: Record<string, PlanoArte['paleta']> = {
  odonto: { fundo: '#F3F6F6', texto: '#0F3B3E', acento: '#2E8B8B' },
  saude: { fundo: '#F4F7FA', texto: '#14324A', acento: '#3A7CA5' },
  beleza: { fundo: '#F6EFEA', texto: '#3B2A26', acento: '#B07A63' },
  fitness: { fundo: '#111111', texto: '#FFFFFF', acento: '#E4FF3A' },
  restaurante: { fundo: '#F4ECE1', texto: '#2B1D14', acento: '#C4572A' },
  imobiliaria: { fundo: '#F2F0EC', texto: '#1F2A30', acento: '#B08D57' },
  arquitetura: { fundo: '#EEECE8', texto: '#222222', acento: '#8C7B6B' },
  barbearia: { fundo: '#151311', texto: '#F1E9DD', acento: '#C9A45C' },
  moda: { fundo: '#F1EEE9', texto: '#111111', acento: '#8A1C1C' },
  juridico: { fundo: '#F3F1EC', texto: '#1B2A41', acento: '#8C6D3F' },
  ecommerce: { fundo: '#FFFFFF', texto: '#141414', acento: '#FF5A36' },
  hotel: { fundo: '#F3EEE6', texto: '#2A2622', acento: '#9C7C4C' },
  pet: { fundo: '#FFF7EC', texto: '#2B2118', acento: '#E07A1F' },
  educacao: { fundo: '#F5F7FB', texto: '#1C2B4A', acento: '#E39A1E' },
  tecnologia: { fundo: '#0D1117', texto: '#F0F6FC', acento: '#4F8CFF' },
};
/** cores fortes dos modelos de vitrine: chamam atenção no feed e o texto continua fácil de ler */
const VIVAS: Record<string, PlanoArte['paleta']> = {
  odonto: { fundo: '#0B6E75', texto: '#FFFFFF', acento: '#FFD166' }, saude: { fundo: '#1259B5', texto: '#FFFFFF', acento: '#7CF5C4' }, beleza: { fundo: '#A8265F', texto: '#FFFFFF', acento: '#FFD3B0' },
  fitness: { fundo: '#121212', texto: '#FFFFFF', acento: '#D7FF2F' }, restaurante: { fundo: '#C8230F', texto: '#FFFFFF', acento: '#FFC72C' }, imobiliaria: { fundo: '#0F3D5E', texto: '#FFFFFF', acento: '#FFB627' },
  arquitetura: { fundo: '#2B3A42', texto: '#FFFFFF', acento: '#F0C060' }, barbearia: { fundo: '#1B2540', texto: '#FFFFFF', acento: '#F5A83C' }, moda: { fundo: '#C9184A', texto: '#FFFFFF', acento: '#FFD23F' },
  juridico: { fundo: '#1B2A41', texto: '#FFFFFF', acento: '#E0B95C' }, ecommerce: { fundo: '#5B2BE0', texto: '#FFFFFF', acento: '#FFE14D' }, hotel: { fundo: '#0E6480', texto: '#FFFFFF', acento: '#FFD27D' },
  pet: { fundo: '#BF4408', texto: '#FFFFFF', acento: '#FFE08A' }, educacao: { fundo: '#2746D8', texto: '#FFFFFF', acento: '#FFD43B' }, tecnologia: { fundo: '#2A1FA8', texto: '#FFFFFF', acento: '#4DE1C1' },
};
export function paletaViva(brand: Brand, segmento: string | null, pedido: string, variacao: number): PlanoArte['paleta'] {
  if (paletaOk(brand.cores)) return brand.cores;
  if (/natal/i.test(pedido)) return { fundo: variacao % 2 ? '#B3121D' : '#0F5132', texto: '#FFFFFF', acento: '#FFC93C' };
  if (/black ?friday/i.test(pedido)) return { fundo: '#0B0B0B', texto: '#FFFFFF', acento: '#FFD400' };
  const p = (segmento && VIVAS[segmento]) || { fundo: '#5A24B8', texto: '#FFFFFF', acento: '#FFD43B' };
  // a segunda peça inverte as cores: a cor alegre vira fundo
  return variacao % 3 === 2 && lumHex(p.acento) > 0.45 ? { fundo: p.acento, texto: '#141414', acento: p.fundo } : p;
}
const HEX = /^#[0-9a-f]{6}$/i;
export const paletaOk = (p: unknown): p is PlanoArte['paleta'] => !!p && typeof p === 'object' && ['fundo', 'texto', 'acento'].every((k) => HEX.test(String((p as Record<string, unknown>)[k])));

export function paletaDaMarca(brand: Brand, segmento: string | null): PlanoArte['paleta'] {
  if (paletaOk(brand.cores)) return brand.cores;
  return (segmento && PALETAS[segmento]) || { fundo: '#F5F2EC', texto: '#1A1A1A', acento: AGENTS.mac.color };
}

// ---------------- memória visual ----------------
export function memoriaMarca(): string {
  const { brand, company, posts } = getApp();
  const aprovados = posts.filter((p) => p.versoes?.length && p.versaoAprovada).slice(0, 4);
  const refs = (brand.referencias ?? []).slice(0, 5);
  return [
    `## Memória visual da marca (consulte antes de criar)`,
    `Empresa: ${company.tradeName || company.name || '(sem nome)'} — ${company.segment || 'segmento não informado'}${company.city ? `, ${company.city}` : ''}`,
    `Instagram: ${brand.handle || company.instagram || '(não informado)'} · Tom de voz: ${brand.tone} · Público: ${brand.audience || '(não informado)'}`,
    `Nunca mostrar ou dizer: ${brand.avoid || '(nada informado)'}`,
    paletaOk(brand.cores) ? `Cores oficiais: fundo ${brand.cores.fundo}, texto ${brand.cores.texto}, acento ${brand.cores.acento}` : 'Cores oficiais: não cadastradas (use uma paleta coerente com o segmento)',
    brand.fontes ? `Tipografia preferida: ${PARES[brand.fontes as ParId]?.nome ?? brand.fontes}` : '',
    brand.direcao ? `Estilo preferido: ${porId.get(brand.direcao)?.nome ?? brand.direcao}` : '',
    brand.estiloFoto ? `Estilo de foto: ${brand.estiloFoto}` : '',
    brand.logoKey ? 'Tem logotipo oficial (o app coloca o logo; não desenhe outro).' : '',
    brand.preferencias?.length ? `Preferências aprendidas com o cliente: ${brand.preferencias.join('; ')}` : '',
    refs.length ? `Referências salvas: ${refs.map((r) => `[${r.papel}] ${r.analise}`).join(' | ')}` : '',
    aprovados.length ? `Peças aprovadas recentes (mantenha a família, NÃO repita a mesma arte): ${aprovados.map((p) => { const v = p.versoes!.find((x) => x.n === p.versaoAprovada); return v ? `${v.plano.layout}/${v.plano.fontes} "${v.plano.titulo}"` : ''; }).filter(Boolean).join('; ')}` : '',
  ].filter(Boolean).join('\n');
}

// ---------------- cores dominantes (sem IA, medição real) ----------------
export async function coresDominantes(blob: Blob, n = 4): Promise<string[]> {
  const img = await loadBitmap(blob);
  const c = document.createElement('canvas');
  c.width = 48; c.height = 48;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, 48, 48);
  img.close?.();
  const d = ctx.getImageData(0, 0, 48, 48).data;
  const baldes = new Map<string, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const k = `${d[i] >> 5}-${d[i + 1] >> 5}-${d[i + 2] >> 5}`;
    const x = baldes.get(k) ?? { r: 0, g: 0, b: 0, n: 0 };
    x.r += d[i]; x.g += d[i + 1]; x.b += d[i + 2]; x.n++;
    baldes.set(k, x);
  }
  return [...baldes.values()].sort((a, b) => b.n - a.n).slice(0, n)
    .map((x) => `#${[x.r, x.g, x.b].map((v) => Math.round(v / x.n).toString(16).padStart(2, '0')).join('')}`);
}

const ASPECTO: Record<FormatoId, string> = {
  feed45: '4:5', feed11: '1:1', story: '9:16', carrossel: '4:5', tiktok: '9:16', youtube: '16:9', linkedin: '16:9', pinterest: '2:3', outdoor: '21:9', flyer: '3:4', revista: '3:4',
};

export const geradorPronto = () => !!connectorFeatures()?.imagem;

async function blobParaRef(b: Blob) { return { mime: 'image/jpeg', data: await downscaleForAI(b, 1024) }; }

/** Gera a imagem SEM TEXTO pelo provedor configurado no servidor. */
export async function gerarImagem(prompt: string, formato: FormatoId, refs: Blob[] = []): Promise<Blob> {
  const r = await cApi<{ mime: string; data: string }>('/api/imagem/gerar', {
    method: 'POST',
    body: JSON.stringify({ prompt, aspecto: ASPECTO[formato], referencias: await Promise.all(refs.slice(0, 3).map(blobParaRef)) }),
  });
  const bin = atob(r.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: r.mime || 'image/png' });
}

// ---------------- planejamento ----------------
const LAYOUT_IDS = LAYOUTS.map((l) => l.id);
const PAR_IDS = Object.keys(PARES);
const LOOKS: PostLook[] = ['cinema', 'editorial', 'golden', 'noir', 'clean'];

const SCHEMA_ANALISE = obj({
  papel: enm(['material', 'referencia', 'logo', 'produto', 'pessoa', 'ambiente']),
  descricao: str('O que há na imagem: objetos, pessoas, ambiente'),
  pessoas_identificaveis: bool(),
  cores_predominantes: arr(str('#RRGGBB')),
  iluminacao: str(), enquadramento: str(), textos_ou_logos: str('textos/logos visíveis, ou vazio'),
  estilo_fotografico: str(), uso_sugerido: str(),
  adequada: bool('false se ilegível, borrada, escura demais ou inadequada'), problema: str('se não for adequada, por quê; senão vazio'),
  foco_x: num('0 a 1, centro do assunto principal'), foco_y: num('0 a 1'),
});

const CAMPOS_PLANO = {
  resumo_cliente: str('Uma frase curta para o cliente: o que você vai criar (sem termos técnicos)'),
  conceito: str('A ideia central da peça'),
  layout: enm(LAYOUT_IDS),
  ilustracao: enm(ILUSTRAS),
  fontes: enm(PAR_IDS),
  paleta: obj({ fundo: str('#RRGGBB'), texto: str('#RRGGBB'), acento: str('#RRGGBB') }),
  look: enm(LOOKS),
  posicao_texto: enm(['base', 'topo', 'centro']),
  titulo: str('Título da arte, até 6 palavras, português correto, sem inventar números'),
  apoio: str('Linha de apoio, até 8 palavras (pode ser vazia)'),
  chamada: str('Chamada curta com verbo (ex.: Agende sua avaliação) ou vazio'),
  selo: str('Selo curtíssimo só se o cliente informou (ex.: "Até sexta") ou vazio'),
  iluminacao: str(), enquadramento: str(),
  legenda: str('Até 3 frases curtas, no máximo 300 caracteres'),
  hashtags: arr(str('3 a 5 no total')),
  alt_text: str(),
  story_texto: str('Até 6 palavras'),
  melhor_horario: str('HH:MM'),
  prompt_imagem: str('Prompt em INGLÊS para o gerador de imagens (40 a 70 palavras, um parágrafo), SEM TEXTO NA IMAGEM: assunto concreto do pedido, cenário real no Brasil, tipo de foto (comercial/editorial), lente e abertura, luz (direção e qualidade), paleta coerente com a marca, composição com UM assunto principal e espaço livre onde vai o texto, e realismo (pele, mãos, dentes naturais, sem aparência de 3D)'),
  usar_foto_do_negocio: bool('Só quando a primeira imagem for uma FOTO DO NEGÓCIO: true se ela combina com o pedido e com a marca; false se mostra outra coisa, outra marca, personagens/ilustração que não têm a ver'),
  imagem_que_falta: str('Se o pedido pede uma imagem específica que não temos (ex.: "foto do Joe na recepção da clínica"), descreva em poucas palavras; senão vazio'),
};
const SCHEMA_PLANO_FOTO = obj({ analise: SCHEMA_ANALISE, ...CAMPOS_PLANO });
const SCHEMA_PLANO = obj(CAMPOS_PLANO);

interface PlanoIA {
  analise?: { papel: string; descricao: string; pessoas_identificaveis: boolean; cores_predominantes: string[]; adequada: boolean; problema: string; foco_x: number; foco_y: number; estilo_fotografico?: string };
  resumo_cliente: string; conceito: string; layout: string; ilustracao?: string; fontes: string; paleta: PlanoArte['paleta']; look: string; posicao_texto: string;
  titulo: string; apoio: string; chamada: string; selo: string; iluminacao: string; enquadramento: string;
  legenda: string; hashtags: string[]; alt_text: string; story_texto: string; melhor_horario: string; prompt_imagem: string;
  usar_foto_do_negocio?: boolean; imagem_que_falta?: string;
}

export interface Textos { legenda: string; hashtags: string[]; alt: string; story: string; horario: string; resumo: string; promptImagem: string }

function extraDirecao(rot: Roteamento, formato: FormatoId): string {
  const est = estiloDe(rot.direcao.id);
  return [
    memoriaMarca(),
    `## Direção desta peça (Visual Skill Router)`,
    `Segmento: ${rot.segmento?.nome ?? 'geral'}${rot.segmento ? ` (tom visual: ${rot.segmento.tom})` : ''} · Objetivo: ${rot.objetivo} · Formato: ${FORMATOS[formato].nome} (${FORMATOS[formato].w}x${FORMATOS[formato].h}) · Público: ${rot.publico}`,
    `Direção artística: ${rot.direcao.nome}. Layouts que combinam: ${est.layouts.join(', ')}. Tipografia sugerida: ${est.fontes}.`,
    `Sem foto, prefira os layouts vitrine, cartaz e arco: fundo em cor forte, a "ilustracao" que melhor mostra o assunto e, em "selo", o preço ou desconto que o cliente informou (ex.: "R$ 120", "20% OFF"). Não repita o preço no título. Escolha paleta viva, com fundo saturado ou bem escuro e acento luminoso. Só vá para minimal, tipografico ou luxo se o cliente pedir algo discreto ou se a marca for assim.`,
    `Escreva como gente: título que mostra o benefício ou o produto, legenda específica deste pedido, sem frase genérica que serviria para qualquer empresa.`,
    `## Especialidades carregadas (siga estas regras)`,
    ...rot.skills.map(cartao),
    `## Regras inegociáveis`,
    `- Nunca invente preço, desconto, prazo, telefone, endereço, resultado ou estatística: só use o que o cliente escreveu ou o cadastro tem.`,
    `- Texto da arte em português correto, com acentos. O app desenha a tipografia; você só escreve o texto.`,
    `- A estética segue a marca e o objetivo; minimalismo só quando combina. Não repita a mesma composição das peças recentes.`,
    `- Foto real do cliente (produto, pessoa, logo) é preservada: nada de trocar por versão inventada.`,
  ].join('\n');
}

function planoDemo(rot: Roteamento, formato: FormatoId, pedido: string, variacao: number, temFoto: boolean): { plano: Omit<PlanoArte, 'fotoKey' | 'fotoOrigem'>; textos: Textos } {
  const { brand, company } = getApp();
  const est = estiloDe(rot.direcao.id);
  const layoutsComFoto = est.layouts.filter((l) => temFoto || !LAYOUTS.find((x) => x.id === l)?.precisaFoto);
  const doEstilo = layoutsComFoto.length ? layoutsComFoto : (['tipografico', 'minimal'] as LayoutId[]);
  // só fica discreto quando o dono pede; o normal é cor forte, ilustração e selo de preço
  const discreto = /minimal|luxo|luxuos|sofisticad|elegante|clean|discret|s[oó] texto|tipogr[aá]f|editorial|vintage|retr[oô]|suic|su[ií][cç]o|art.?d[eé]co/i.test(pedido);
  const temOferta = !!seloDoPedido(pedido);
  const lista: LayoutId[] = discreto ? doEstilo : !temFoto ? VITRINES : temOferta ? ['arco', 'vitrine', doEstilo[0]] : [doEstilo[0], 'arco', 'vitrine'];
  const layout: LayoutId = formato === 'revista' && temFoto ? 'revista' : lista[variacao % lista.length];
  const ehVitrine = VITRINES.includes(layout);
  const nome = company.tradeName || company.name || 'nossa equipe';
  const c = copiaBasica(pedido || '', rot.segmento?.id ?? null, rot.objetivo, nome, variacao);
  const dito = textoPedido(pedido), titulo = dito.frase || c.titulo;
  const recado = /\b(feliz|boas festas|obrigad)/i.test(c.titulo);
  const apoio = recado ? (/natal|ano novo|festas/i.test(c.titulo) ? 'Boas festas para você' : 'De coração, para você') : dito.frase ? '' : c.apoio;
  const chamada = rot.objetivo === 'institucional' || rot.objetivo === 'conteudo' ? '' : rot.segmento?.id === 'odonto' || rot.segmento?.id === 'saude' ? 'Agende sua avaliação' : /matr[ií]cul|aula|curso/i.test(pedido) ? 'Garanta a sua vaga' : rot.segmento?.id === 'restaurante' ? 'Peça o seu agora' : ['beleza', 'barbearia'].includes(rot.segmento?.id ?? '') ? 'Agende o seu horário' : temOferta ? 'Garanta o seu' : 'Fale com a gente';
  const tags = [rot.segmento?.nome, company.segment, company.city].filter(Boolean).map((t) => `#${String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')}`);
  return {
    plano: {
      formato, layout, fontes: (brand.fontes as ParId) || (ehVitrine ? (['impacto', 'moderna', 'humanista'] as ParId[])[VITRINES.indexOf(layout)] : est.fontes), paleta: ehVitrine ? paletaViva(brand, rot.segmento?.id ?? null, pedido, variacao) : paletaDaMarca(brand, rot.segmento?.id ?? null),
      ilustra: ilustraDoPedido(pedido, rot.segmento?.id ?? null, `${company.segment} ${nome}`),
      titulo, apoio, chamada: recado ? '' : chamada, selo: c.selo, look: temFoto ? est.look : brand.defaultLook, foco: { x: 0.5, y: 0.42 },
      posicaoTexto: layout === 'foto-cheia' || layout === 'impacto' || layout === 'luxo' || layout === 'revista' ? 'base' : 'centro',
      conceito: `${rot.direcao.nome} para ${rot.segmento?.nome ?? 'a marca'}: ${titulo}`, direcao: rot.direcao.id,
    },
    textos: {
legenda: dito.legenda || legendaBasica({ titulo, apoio, selo: c.selo, segmento: rot.segmento?.id ?? null, empresa: nome, endereco: company.address ?? '', variacao, objetivo: rot.objetivo, chamada }),
      hashtags: [...new Set(tags)].slice(0, 5), alt: `Arte da ${nome}: ${titulo}.`, story: titulo.split(' ').slice(0, 6).join(' '),
      horario: ['12:00', '18:30', '19:30'][variacao % 3], resumo: `Fiz a arte de "${titulo}"${c.selo ? ` com o selo ${c.selo}` : ''} para ${FORMATOS[formato].nome}.`, promptImagem: '',
    },
  };
}

/** cor de fundo com presença: nada de bege, cinza ou branco nos modelos de vitrine */
const viva = (p: PlanoArte['paleta']) => { const [r, g, b] = hexRgb(p.fundo); return (Math.max(r, g, b) - Math.min(r, g, b) > 70) && contraste(lumHex(p.fundo), lumHex(p.acento)) >= 2.5; };

function revisarPlanoIA(r: Partial<PlanoIA>, base: ReturnType<typeof planoDemo>, temFoto: boolean): { plano: Omit<PlanoArte, 'fotoKey' | 'fotoOrigem'>; textos: Textos } {
  const txt = (v: unknown, d: string, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : d);
  // campo que a IA esqueceu usa o do plano básico; vazio de propósito continua vazio
  const vazio = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.trim().slice(0, max) : d);
  let layout = LAYOUT_IDS.includes(r.layout as LayoutId) ? (r.layout as LayoutId) : base.plano.layout as LayoutId;
  if (!temFoto && LAYOUTS.find((l) => l.id === layout)?.precisaFoto) layout = base.plano.layout as LayoutId;
  // sem foto e sem pedido de algo discreto: sempre um modelo de vitrine (as opções ficam diferentes entre si)
  const soVitrine = !temFoto && VITRINES.includes(base.plano.layout as LayoutId);
  if (soVitrine) layout = base.plano.layout as LayoutId;
  if (base.plano.formato === 'revista' && temFoto) layout = 'revista';
  const fx = Number(r.analise?.foco_x), fy = Number(r.analise?.foco_y);
  return {
    plano: {
      ...base.plano,
      layout,
      ilustra: ILUSTRAS.includes(String(r.ilustracao)) ? String(r.ilustracao) : base.plano.ilustra,
      fontes: !soVitrine && PAR_IDS.includes(String(r.fontes)) ? String(r.fontes) : base.plano.fontes,
      paleta: paletaOk(getApp().brand.cores) ? getApp().brand.cores! : paletaOk(r.paleta) && (!VITRINES.includes(layout) || viva(r.paleta)) ? r.paleta : base.plano.paleta,
      look: LOOKS.includes(r.look as PostLook) ? (r.look as PostLook) : base.plano.look,
      posicaoTexto: (['base', 'topo', 'centro'] as const).includes(r.posicao_texto as 'base') ? (r.posicao_texto as 'base') : base.plano.posicaoTexto,
      titulo: txt(r.titulo, base.plano.titulo, 70), apoio: vazio(r.apoio, 70, base.plano.apoio), chamada: vazio(r.chamada, 40, base.plano.chamada), selo: base.plano.selo || vazio(r.selo, 24),
      foco: { x: Number.isFinite(fx) ? Math.min(1, Math.max(0, fx)) : 0.5, y: Number.isFinite(fy) ? Math.min(1, Math.max(0, fy)) : 0.42 },
      conceito: txt(r.conceito, base.plano.conceito, 200), iluminacao: vazio(r.iluminacao, 120), enquadramento: vazio(r.enquadramento, 120),
    },
    textos: {
      legenda: enxugar(txt(r.legenda, base.textos.legenda, 2200), 420),
      hashtags: Array.isArray(r.hashtags) && r.hashtags.length ? r.hashtags.filter((h) => typeof h === 'string').map((h) => (h.startsWith('#') ? h : `#${h}`)).slice(0, 5) : base.textos.hashtags,
      alt: txt(r.alt_text, base.textos.alt, 300), story: txt(r.story_texto, base.textos.story, 60),
      horario: typeof r.melhor_horario === 'string' && /^\d{2}:\d{2}$/.test(r.melhor_horario) ? r.melhor_horario : base.textos.horario,
      resumo: txt(r.resumo_cliente, base.textos.resumo, 240), promptImagem: vazio(r.prompt_imagem, 2000),
    },
  };
}

// ---------------- revisão ----------------
const CRITERIOS = ['realismo', 'composicao', 'iluminacao', 'tipografia', 'identidade', 'detalhamento', 'coerencia', 'profissional', 'comercial', 'tecnica'] as const;
export const NOMES_CRITERIOS: Record<string, string> = {
  realismo: 'Realismo', composicao: 'Composição', iluminacao: 'Iluminação', tipografia: 'Tipografia', identidade: 'Identidade visual',
  detalhamento: 'Detalhamento', coerencia: 'Coerência com o pedido', profissional: 'Aparência profissional', comercial: 'Qualidade comercial', tecnica: 'Qualidade técnica',
};
const SCHEMA_REVISAO = obj({
  notas: obj(Object.fromEntries(CRITERIOS.map((c) => [c, num('0 a 10')]))),
  graves: arr(str('erro grave: texto errado/cortado/ilegível, mão/rosto/dente deformado, objeto fundido, logo distorcido, informação inventada, marca errada')),
  defeitos: arr(str('problemas menores')),
  foto_nao_combina: bool('true se a FOTO usada não tem a ver com o pedido, mostra outra marca ou engana o cliente'),
  correcao_layout: enm(['', ...LAYOUT_IDS]),
  correcao_posicao: enm(['', 'base', 'topo', 'centro']),
  reforcar_legibilidade: bool(),
  titulo_novo: str('Título mais curto/correto se o atual tiver problema; vazio = manter'),
});

interface RevisaoIA { notas: Record<string, number>; graves: string[]; defeitos: string[]; foto_nao_combina?: boolean; correcao_layout: string; correcao_posicao: string; reforcar_legibilidade: boolean; titulo_novo: string }

function revisaoTecnica(m: Medidas, plano: PlanoArte, fontes: string, legenda: string): { graves: string[]; avisos: string[]; notas: Record<string, number> } {
  const graves: string[] = [];
  const avisos: string[] = [];
  if (m.contraste < 4.5) graves.push(`Texto com pouco contraste (${m.contraste}:1; o mínimo é 4,5:1).`);
  if (m.tituloCortado) graves.push('O título não coube inteiro na arte.');
  if (m.ampliacao > 2.6) graves.push(`A foto é pequena demais para este formato (precisou ampliar ${m.ampliacao}x).`);
  else if (m.ampliacao > 1.7) avisos.push(`A foto foi ampliada ${m.ampliacao}x; pode perder nitidez.`);
  if (m.menorFonte && m.menorFonte < 18) avisos.push('Há texto pequeno demais para ler no celular.');
  const inventados = numerosInventados([plano.titulo, plano.apoio, plano.chamada, plano.selo, legenda].join(' '), fontes);
  if (inventados.length) graves.push(`Número que o cliente não informou: ${inventados.join(', ')}.`);
  const tecnica = Math.max(0, 10 - graves.length * 3 - avisos.length);
  return { graves, avisos, notas: { tipografia: m.tituloCortado || m.contraste < 4.5 ? 4 : 9, tecnica } };
}

async function revisaoVisual(blob: Blob, plano: PlanoArte, pedido: string): Promise<RevisaoIA | null> {
  if (!aiReady()) return null;
  const content: BetaContentBlockParam[] = [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blob, 1024) } },
    { type: 'text', text: `Você é a revisora de qualidade da Jesse (Visual QA). Inspecione ESTA imagem final com olhar de diretora de arte exigente.\nPedido do cliente: ${pedido || '(sem recado)'}\nTexto que deveria estar na arte: título "${plano.titulo}", apoio "${plano.apoio}", chamada "${plano.chamada}", selo "${plano.selo}".\nDê notas de 0 a 10 em cada critério e liste erros graves (bloqueiam a entrega) e defeitos menores. Se houver correção simples (outro layout, mudar a posição do texto, reforçar a legibilidade, título mais curto), indique.` },
  ];
  return structured<RevisaoIA>({ agent: 'mac', master: MAC_PROMPT, extra: memoriaMarca(), content, schema: SCHEMA_REVISAO, effort: 'low' });
}

const MAX_TENTATIVAS = 3;

/** Compõe, revisa e corrige (até 3 desenhos). Nunca diz que olhou a imagem se a IA não olhou. */
export async function produzirVersao(plano0: PlanoArte, ctx: { pedido: string; legenda: string; visual: boolean; onStep?: (s: string) => void }): Promise<{ blob: Blob; plano: PlanoArte; revisao: RevisaoArte }> {
  const { brand, company } = getApp();
  const fontes = [ctx.pedido, company.phone, company.address, company.city, brand.handle, company.tradeName, company.name, brand.avoid].join(' ');
  const logo = brand.logoKey ? await getBlob(brand.logoKey) : null;
  let plano = { ...plano0 };
  let ultimo: { blob: Blob; revisao: RevisaoArte } | null = null;
  for (let t = 1; t <= MAX_TENTATIVAS; t++) {
    ctx.onStep?.(t === 1 ? 'Compondo a arte…' : `Corrigindo e refazendo (tentativa ${t} de ${MAX_TENTATIVAS})…`);
    const foto = plano.fotoKey ? await getBlob(plano.fotoKey) : null;
    const { blob, medidas } = await comporArte({
      formato: plano.formato as FormatoId, layout: plano.layout as LayoutId, fontes: plano.fontes as ParId, paleta: plano.paleta,
      titulo: plano.titulo, apoio: plano.apoio, chamada: plano.chamada, selo: plano.selo, handle: brand.handle || company.instagram || '',
      look: plano.look, foco: plano.foco, posicaoTexto: plano.posicaoTexto, foto, logo, marca: company.tradeName || company.name, reforco: plano.reforco, ilustra: plano.ilustra,
    });
    const tec = revisaoTecnica(medidas, plano, fontes, ctx.legenda);
    let ia: RevisaoIA | null = null;
    if (ctx.visual) {
      ctx.onStep?.('Revisando a imagem (qualidade, texto, realismo)…');
      try { ia = await revisaoVisual(blob, plano, ctx.pedido); } catch { ia = null; }
    }
    const notas: Record<string, number> = {};
    for (const c of CRITERIOS) {
      const v = Number(ia?.notas?.[c]);
      if (Number.isFinite(v)) notas[c] = Math.max(0, Math.min(10, Math.round(v * 10) / 10));
    }
    for (const [k, v] of Object.entries(tec.notas)) notas[k] = k in notas ? Math.min(notas[k], v) : v;
    const graves = [...tec.graves, ...(ia?.graves ?? []).filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim())];
    const avisos = [...tec.avisos, ...(ia?.defeitos ?? []).filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim())].slice(0, 8);
    const vals = Object.values(notas);
    const media = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
    const revisao: RevisaoArte = { notas, media, graves, avisos, inspecaoVisual: !!ia, tentativas: t, aprovadaNaRevisao: graves.length === 0 && (!ia || media >= 7) };
    ultimo = { blob, revisao };
    if (!graves.length || t === MAX_TENTATIVAS) break;
    // ---- corrige só o necessário ----
    const novo = { ...plano };
    if (medidas.contraste < 4.5 || ia?.reforcar_legibilidade) novo.reforco = (novo.reforco ?? 0) + 2;
    if (medidas.tituloCortado) novo.titulo = encurtar(novo.titulo);
    if (ia?.titulo_novo?.trim()) novo.titulo = ia.titulo_novo.trim().slice(0, 70);
    if (medidas.ampliacao > 2.6) novo.layout = 'minimal';
    // foto que não é do cliente e não combina com o pedido: sai a foto, a peça vira tipográfica
    if (ia?.foto_nao_combina && novo.fotoKey && novo.fotoOrigem !== 'cliente' && novo.fotoOrigem !== 'catalogo') { novo.fotoKey = undefined; novo.fotoOrigem = 'nenhuma'; novo.layout = 'tipografico'; }
    if (ia?.correcao_layout && LAYOUT_IDS.includes(ia.correcao_layout as LayoutId) && (foto || !LAYOUTS.find((l) => l.id === ia!.correcao_layout)?.precisaFoto)) novo.layout = ia.correcao_layout;
    if (ia?.correcao_posicao && ['base', 'topo', 'centro'].includes(ia.correcao_posicao)) novo.posicaoTexto = ia.correcao_posicao as PlanoArte['posicaoTexto'];
    const inventados = numerosInventados([novo.titulo, novo.apoio, novo.chamada, novo.selo].join(' '), fontes);
    for (const n of inventados) for (const k of ['titulo', 'apoio', 'chamada', 'selo'] as const) novo[k] = tirarNumero(novo[k], n);
    if (!novo.titulo.trim()) novo.titulo = plano0.conceito.split(':').pop()?.trim().slice(0, 40) || 'Feito com cuidado';
    if (JSON.stringify(novo) === JSON.stringify(plano)) break; // nada a corrigir automaticamente
    plano = novo;
  }
  return { blob: ultimo!.blob, plano, revisao: ultimo!.revisao };
}

// ---------------- pedido completo ----------------
export interface PedidoJesse {
  pedido: string;
  /** fotos do cliente para usar na peça */
  fotos: Blob[];
  /** imagens de inspiração (linguagem visual, sem copiar) */
  referencias?: Blob[];
  formato?: FormatoId;
  /** quantas peças sem foto (1 a 3) */
  qtd?: number;
  /** também criar a versão story (só quando a pessoa pede post E story) */
  comStory?: boolean;
}

export interface ResultadoJesse { posts: Post[]; resumo: string; avisos: string[]; roteamento: Roteamento; usouIA: boolean; usouGerador: boolean }

function futuroSlot(dias: number, hora: string): string {
  const [hh, mm] = hora.split(':').map(Number);
  const d = addDays(new Date(), dias);
  d.setHours(hh || 19, mm || 0, 0, 0);
  while (d.getTime() < Date.now() + 15 * 60_000) d.setDate(d.getDate() + 1);
  return toLocalISO(d).slice(0, 16);
}

export async function criarPecas(p0: PedidoJesse, onStep?: (s: string) => void): Promise<ResultadoJesse> {
  const { brand, company, addPosts, log } = getApp();
  const avisos: string[] = [];
  // sem foto anexada, mas o pedido cita um produto do catálogo do Joe: usa a foto REAL do produto
  let p = p0;
  const doCatalogo = new Set<number>();
  if (!p0.fotos.length) {
    const prod = produtoCitado(p0.pedido);
    if (prod?.fotos.length) {
      const blobs: Blob[] = [];
      for (const f of prod.fotos.slice(0, Math.min(3, Math.max(1, p0.qtd ?? 1)))) { const b = await getBlob(f.key); if (b) blobs.push(b); }
      if (blobs.length) {
        p = { ...p0, fotos: blobs };
        blobs.forEach((_, i) => doCatalogo.add(i));
        avisos.push(`Usei a foto real de "${prod.nome}" do catálogo.`);
      }
    }
  }
  const refs = p.referencias ?? [];
  const comStory = p.comStory ?? ((!p.formato || p.formato.startsWith('feed')) && pedePostEStory(p.pedido));
  onStep?.('Entendendo o pedido…');
  const rot = rotear({
    pedido: p.pedido, segmentoEmpresa: company.segment, publicoMarca: brand.audience, formato: p.formato ?? (comStory ? 'feed45' : undefined),
    temFotos: p.fotos.length > 0, temReferencia: refs.length > 0 || !!brand.referencias?.length, temLogo: !!brand.logoKey, direcaoMarca: brand.direcao,
  });
  const formato = rot.formato;
  const ia = aiReady();
  const usarGerador = !p.fotos.length && geradorPronto() && rot.direcao.id !== 'typography-led';
  // material: fotos do cliente > gerador > fotos do negócio > peça tipográfica
  const negocio = [company.capa, ...(company.fotos ?? [])].filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
  const qtd = p.fotos.length || Math.min(3, Math.max(1, p.qtd ?? 1));
  const posts: Post[] = [];
  let resumo = '';
  let usouGerador = false;
  const refsAnalise: BetaContentBlockParam[] = [];
  for (const r of refs.slice(0, 3)) refsAnalise.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(r, 768) } });
  if (!ia && refs.length) {
    const cores = await coresDominantes(refs[0]);
    avisos.push(`Sem a inteligência ligada, usei só as cores da referência (${cores.slice(0, 3).join(', ')}); a composição semelhante precisa da IA.`);
  }

  for (let i = 0; i < qtd; i++) {
    const foto = p.fotos[i];
    const temFoto = !!foto || usarGerador;
    onStep?.(qtd > 1 ? `Analisando e planejando a peça ${i + 1} de ${qtd}…` : foto ? 'Analisando a foto…' : 'Planejando a direção de arte…');
    let base = planoDemo(rot, formato, p.pedido, i, temFoto);
    if (!ia && refs.length && i === 0) {
      const cores = await coresDominantes(refs[0]);
      const acento = cores.find((c) => { const l = lumHex(c); return l > 0.08 && l < 0.7; });
      if (acento && !paletaOk(brand.cores)) base = { ...base, plano: { ...base.plano, paleta: { ...base.plano.paleta, acento } } };
    }
    let plano = base.plano;
    let textos = base.textos;
    let fotoKey: string | undefined;
    let fotoOrigem: PlanoArte['fotoOrigem'] = 'nenhuma';
    if (foto) { fotoKey = await putBlob(foto, 'ph_'); fotoOrigem = doCatalogo.has(i) ? 'catalogo' : 'cliente'; }
    // foto do negócio (Ajustes) só entra se a IA olhar e disser que combina com o pedido
    const keyNeg = !foto && !usarGerador && negocio.length ? negocio[i % negocio.length] : undefined;
    const fotoNeg = keyNeg && ia ? await getBlob(keyNeg) : undefined;
    let negocioAprovada = false;
    if (ia) {
      try {
        const content: BetaContentBlockParam[] = [];
        if (foto) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(foto, 1024) } });
        else if (fotoNeg) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(fotoNeg, 1024) } });
        content.push(...refsAnalise);
        content.push({ type: 'text', text: [
          `Pedido do cliente: ${p.pedido || '(sem recado: crie a partir da foto e da marca)'}`,
          foto ? `A PRIMEIRA imagem é o material do cliente (analise de verdade e preserve o que for real).` : usarGerador ? 'Não há foto: a imagem será criada pelo gerador a partir do seu prompt_imagem (sem texto).' : fotoNeg ? 'A PRIMEIRA imagem é uma FOTO DO NEGÓCIO que o dono salvou em Ajustes. Analise e decida em usar_foto_do_negocio se ela combina com ESTE pedido. Se não combinar (outra marca, ilustração, personagens, nada a ver), responda false e planeje uma peça tipográfica (layout tipografico, minimal ou luxo).' : 'Não há foto: a peça será tipográfica nas cores da marca (escolha layout tipografico, minimal ou luxo).',
          refs.length ? `As ${refs.length} imagem(ns) seguinte(s) são REFERÊNCIAS de inspiração: entenda a linguagem visual (luz, cor, composição) sem copiar.` : '',
          qtd > 1 ? `Peça ${i + 1} de ${qtd}: varie o ângulo e a composição entre as peças.` : '',
        ].filter(Boolean).join('\n') });
        const r = await structured<PlanoIA>({ agent: 'mac', master: MAC_PECA_PROMPT, extra: extraDirecao(rot, formato), content, schema: foto || fotoNeg ? SCHEMA_PLANO_FOTO : SCHEMA_PLANO, effort: 'medium' });
        negocioAprovada = !!fotoNeg && r.usar_foto_do_negocio === true;
        const rev = revisarPlanoIA(r, base, !!foto || usarGerador || negocioAprovada);
        if (fotoNeg && !negocioAprovada) avisos.push('A foto do negócio salva em Ajustes não combinava com este pedido, então fiz uma peça só com texto e as cores da marca.');
        if (r.imagem_que_falta?.trim() && !foto && i === 0 && /\b(foto|imagem|retrato)/i.test(p.pedido)) avisos.push(`Para mostrar ${r.imagem_que_falta.trim().replace(/[.]$/, '')}, preciso de uma foto: anexe em "Fotos para usar na arte"${geradorPronto() ? '' : ' (ou ligue o gerador de imagens em Conexões, no app instalado)'}.`);
        plano = rev.plano;
        textos = rev.textos;
        if (r.analise && r.analise.adequada === false) avisos.push(`Foto ${i + 1}: ${r.analise.problema || 'não ficou boa para publicar'} — usei mesmo assim; se puder, mande outra.`);
        if (r.analise?.pessoas_identificaveis) avisos.push(`Foto ${i + 1} tem pessoas identificáveis: confirme a autorização de uso de imagem antes de publicar.`);
      } catch (e) {
        avisos.push(`A inteligência não respondeu na peça ${i + 1} (${e instanceof Error ? e.message : String(e)}); usei a direção padrão.`);
      }
    }
    if (!fotoKey && usarGerador) {
      onStep?.('Gerando a imagem (sem texto)…');
      try {
        const prompt = textos.promptImagem || promptPadrao(rot, plano);
        const g = await gerarImagem(`${prompt}\n${FOTO_REAL}\n${SEM_TEXTO} Leave clean negative space for typography at the ${plano.posicaoTexto === 'topo' ? 'top' : plano.posicaoTexto === 'centro' ? 'center' : 'bottom'}.`, formato, refs);
        fotoKey = await putBlob(g, 'ph_');
        fotoOrigem = 'gerada';
        usouGerador = true;
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        // o cliente da revenda não resolve a conta do gerador: para ele basta saber que a arte saiu de outro jeito
        avisos.push(planoCliente() ? 'Desta vez montei a arte sem criar uma foto nova. Se quiser, mande uma foto sua.' : `O gerador de imagens falhou (${m}); usei outra base.`);
      }
    }
    if (!fotoKey && keyNeg && negocioAprovada) { fotoKey = keyNeg; fotoOrigem = 'negocio'; }
    if (!fotoKey && LAYOUTS.find((l) => l.id === plano.layout)?.precisaFoto) plano = { ...plano, layout: 'tipografico' };
    const planoCompleto: PlanoArte = { ...plano, fotoKey, fotoOrigem };
    const v = await produzirVersao(planoCompleto, { pedido: p.pedido, legenda: textos.legenda, visual: ia, onStep });
    if (!resumo) resumo = textos.resumo;
    const renderKey = await putBlob(v.blob, 'rd_');
    const ehStory = formato === 'story' || formato === 'tiktok';
    const post: Post = {
      id: uid('po_'), createdAt: nowISO(), format: ehStory ? 'story' : 'feed', sourceKey: fotoKey ?? '', renderKey, look: v.plano.look,
      headline: v.plano.titulo, subline: v.plano.apoio, caption: ehStory ? '' : textos.legenda, hashtags: ehStory ? [] : textos.hashtags,
      altText: textos.alt, scheduledFor: futuroSlot(ehStory ? 0 : i, ehStory ? '18:00' : textos.horario), status: 'rascunho',
      pedido: p.pedido, versoes: [{ n: 1, criadaEm: nowISO(), renderKey, plano: v.plano, revisao: v.revisao }],
      skills: rot.skills.map((s) => s.id), segmento: rot.segmento?.id,
    };
    posts.push(post);
    if (!ehStory && comStory) {
      onStep?.('Adaptando para o story (9:16)…');
      const planoStory: PlanoArte = { ...v.plano, formato: 'story', titulo: textos.story || v.plano.titulo, chamada: v.plano.chamada };
      const vs = await produzirVersao(planoStory, { pedido: p.pedido, legenda: '', visual: false });
      const rk = await putBlob(vs.blob, 'rd_');
      posts.push({
        ...post, id: uid('po_'), format: 'story', renderKey: rk, headline: vs.plano.titulo, caption: '', hashtags: [],
        scheduledFor: futuroSlot(i, '18:00'), versoes: [{ n: 1, criadaEm: nowISO(), renderKey: rk, plano: vs.plano, revisao: vs.revisao }],
      });
    }
  }
  addPosts(posts);
  log('mac', `Jesse criou ${posts.filter((x) => x.format === 'feed').length || posts.length} peça(s) (${rot.direcao.nome}${rot.segmento ? `, ${rot.segmento.nome}` : ''}).`, '#/agente/mac');
  return { posts, resumo, avisos, roteamento: rot, usouIA: ia, usouGerador };
}

function promptPadrao(rot: Roteamento, plano: Omit<PlanoArte, 'fotoKey' | 'fotoOrigem'>): string {
  const { company } = getApp();
  const seg = rot.segmento ? SEGMENTOS.find((s) => s.id === rot.segmento!.id) : undefined;
  const foto = seg ? porId.get(seg.foto) : undefined;
  const espaco = plano.posicaoTexto === 'topo' ? 'upper third' : plano.posicaoTexto === 'centro' ? 'center' : 'lower third';
  return [
    `High-end commercial advertising photograph for a real ${company.segment || 'local business'} in ${company.city || 'Brazil'}, Brazil.`,
    `Subject: ${plano.conceito || plano.titulo}. Show it concretely and believably, as a real photo taken on location, not an illustration.`,
    `Mood: ${rot.segmento?.tom ?? 'elegant, warm and natural'}. Art direction: ${rot.direcao.nome}.`,
    foto ? `Photography technique: ${foto.tecnicas.slice(0, 3).join('; ')}.` : 'Shot on a full-frame camera, 50mm lens at f/2.8, soft natural window light, gentle shadows, realistic textures, shallow depth of field.',
    `Composition: one clear hero subject, clean uncluttered background, generous empty negative space in the ${espaco} for headline text.`,
    `Color palette harmonizing with ${plano.paleta.fundo} and ${plano.paleta.acento}; true-to-life colors, natural white balance, no oversaturation, no HDR look.`,
    'Realistic skin with pores, natural hands with five fingers, natural teeth, correct anatomy; no plastic/CGI look, no distorted objects.',
  ].join(' ');
}

// ---------------- alterações, novas versões, formatos ----------------
const SCHEMA_ALTERACAO = obj({
  resposta: str('Uma frase curta para o cliente dizendo o que mudou'),
  titulo: str('novo título ou vazio = manter'), apoio: str('nova linha de apoio, "-" para remover, vazio = manter'),
  chamada: str('nova chamada, "-" para remover, vazio = manter'), selo: str('novo selo, "-" para remover, vazio = manter'),
  layout: enm(['', ...LAYOUT_IDS]), fontes: enm(['', ...PAR_IDS]), look: enm(['', ...LOOKS]), posicao_texto: enm(['', 'base', 'topo', 'centro']),
  cor_fundo: str('#RRGGBB ou vazio'), cor_texto: str('#RRGGBB ou vazio'), cor_acento: str('#RRGGBB ou vazio'),
  mudar_foto: str('Só se o cliente pediu para mudar a FOTO em si (fundo, cenário, objeto, luz, outra foto): descreva a mudança em uma frase. Senão, vazio'),
  mais_legivel: bool(), preferencia_aprendida: str('Preferência duradoura do cliente para próximas peças, ou vazio'),
});
interface AlteracaoIA { resposta: string; mudar_foto?: string; titulo: string; apoio: string; chamada: string; selo: string; layout: string; fontes: string; look: string; posicao_texto: string; cor_fundo: string; cor_texto: string; cor_acento: string; mais_legivel: boolean; preferencia_aprendida: string }

export function versaoAtual(p: Post): VersaoPost | undefined {
  return p.versoes?.length ? p.versoes[p.versoes.length - 1] : undefined;
}

/** Plano de um post antigo (antes do estúdio) para poder editar do mesmo jeito. */
export function planoDoPost(p: Post): PlanoArte {
  const v = versaoAtual(p);
  if (v) return v.plano;
  const { brand, company } = getApp();
  const seg = rotear({ pedido: p.headline, segmentoEmpresa: company.segment }).segmento?.id ?? null;
  return {
    formato: p.format === 'story' ? 'story' : 'feed45', layout: p.look === 'editorial' ? 'editorial' : 'foto-cheia', fontes: 'editorial',
    paleta: paletaDaMarca(brand, seg), titulo: p.headline, apoio: p.subline, chamada: '', selo: '', look: p.look, foco: { x: 0.5, y: 0.42 },
    posicaoTexto: 'base', fotoKey: p.sourceKey || undefined, fotoOrigem: p.sourceKey ? 'cliente' : 'nenhuma', conceito: p.headline, direcao: brand.direcao ?? 'photographic-realism',
  };
}

async function salvarVersao(p: Post, plano: PlanoArte, revisao: RevisaoArte, blob: Blob, alteracao?: string): Promise<Post> {
  const { updatePost } = getApp();
  const renderKey = await putBlob(blob, 'rd_');
  const versoes = [...(p.versoes ?? (p.renderKey ? [{ n: 1, criadaEm: p.createdAt, renderKey: p.renderKey, plano: planoDoPost(p) }] : []))];
  versoes.push({ n: (versoes[versoes.length - 1]?.n ?? 0) + 1, criadaEm: nowISO(), renderKey, plano, revisao, alteracao });
  const patch: Partial<Post> = {
    versoes, renderKey, headline: plano.titulo, subline: plano.apoio, look: plano.look,
    // versão nova precisa de nova aprovação; a aprovada continua guardada no histórico
    status: p.status === 'publicado' ? 'publicado' : p.status === 'agendado' ? 'agendado' : 'rascunho',
  };
  updatePost(p.id, patch);
  return { ...p, ...patch };
}

/** O cliente pediu um ajuste: muda só o necessário e cria uma nova versão. */
export async function alterarPost(p: Post, pedido: string, onStep?: (s: string) => void): Promise<{ post: Post; resposta: string }> {
  const atual = planoDoPost(p);
  let plano = atual;
  let resposta = '';
  let preferencia = '';
  let naFoto = pedidoDeFoto(pedido);
  if (aiReady()) {
    onStep?.('Entendendo o ajuste…');
    try {
      const v = versaoAtual(p);
      const blob = v ? await getBlob(v.renderKey) : p.renderKey ? await getBlob(p.renderKey) : undefined;
      const content: BetaContentBlockParam[] = [];
      if (blob) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blob, 768) } });
      content.push({ type: 'text', text: `Esta é a versão atual. Plano atual: ${JSON.stringify({ titulo: atual.titulo, apoio: atual.apoio, chamada: atual.chamada, selo: atual.selo, layout: atual.layout, fontes: atual.fontes, look: atual.look, posicao: atual.posicaoTexto, paleta: atual.paleta })}.\nO cliente pediu este ajuste: "${pedido}".\nMude SOMENTE o que ele pediu; mantenha todo o resto. Nunca invente números.` });
      const r = await structured<AlteracaoIA>({ agent: 'mac', master: MAC_PROMPT, extra: memoriaMarca(), content, schema: SCHEMA_ALTERACAO, effort: 'low' });
      const n = { ...atual, paleta: { ...atual.paleta } };
      const campo = (v: string, antigo: string) => (v === '-' ? '' : v?.trim() ? v.trim().slice(0, 70) : antigo);
      n.titulo = campo(r.titulo, n.titulo) || n.titulo;
      n.apoio = campo(r.apoio, n.apoio); n.chamada = campo(r.chamada, n.chamada); n.selo = campo(r.selo, n.selo);
      if (LAYOUT_IDS.includes(r.layout as LayoutId) && (n.fotoKey || !LAYOUTS.find((l) => l.id === r.layout)?.precisaFoto)) n.layout = r.layout;
      if (PAR_IDS.includes(r.fontes)) n.fontes = r.fontes;
      if (LOOKS.includes(r.look as PostLook)) n.look = r.look as PostLook;
      if (['base', 'topo', 'centro'].includes(r.posicao_texto)) n.posicaoTexto = r.posicao_texto as PlanoArte['posicaoTexto'];
      if (HEX.test(r.cor_fundo) && r.cor_fundo.toLowerCase() !== atual.paleta.fundo.toLowerCase()) { n.paleta.fundo = r.cor_fundo; Object.assign(n, fundoVisivel(n, true)); }
      if (HEX.test(r.cor_texto)) n.paleta.texto = r.cor_texto;
      if (HEX.test(r.cor_acento)) n.paleta.acento = r.cor_acento;
      if (r.mais_legivel) n.reforco = (n.reforco ?? 0) + 2;
      naFoto = r.mudar_foto?.trim() || '';
      plano = n;
      resposta = r.resposta?.trim() || 'Pronto, ajustei o que você pediu.';
      preferencia = r.preferencia_aprendida?.trim() ?? '';
    } catch {
      const d = alteracaoDemo(pedido, atual);
      plano = d.plano; resposta = d.resposta; preferencia = d.preferencia;
    }
  } else {
    const d = alteracaoDemo(pedido, atual);
    plano = d.plano; resposta = d.resposta; preferencia = d.preferencia;
  }
  // mudar a foto de verdade: o gerador edita a própria foto da arte (ou cria uma, se ainda não tinha)
  if (naFoto) {
    if (!geradorPronto()) resposta = `${/^Não entendi/.test(resposta) || !resposta ? '' : `${resposta} `}Para mudar a foto em si, falta ligar o gerador de imagens. Você também pode mandar outra foto.`;
    else {
      onStep?.('Mudando a foto…'); const foto = plano.fotoKey ? await getBlob(plano.fotoKey).catch(() => undefined) : undefined;
      try {
        const g = await gerarImagem(foto ? ordemDaFoto(naFoto) : `${naFoto.slice(0, 400)}. ${FOTO_REAL} ${SEM_TEXTO}`, plano.formato as FormatoId, foto ? [foto] : []);
        plano = { ...plano, fotoKey: await putBlob(g, 'ph_'), fotoOrigem: 'gerada', layout: foto ? plano.layout : 'foto-cheia' }; if (!resposta || /^Não entendi/.test(resposta)) resposta = 'Pronto, mudei a foto como você pediu.';
      } catch (e) { resposta = `Não consegui mudar a foto agora: ${planoCliente() ? 'tente de novo em instantes' : e instanceof Error ? e.message : String(e)}.`; }
    }
  }
  if (JSON.stringify(plano) === JSON.stringify(atual)) return { post: p, resposta }; // nada mudou: não cria versão repetida
  if (preferencia) aprenderPreferencia(preferencia);
  const v = await produzirVersao(plano, { pedido: `${p.pedido ?? ''} ${pedido}`, legenda: p.caption, visual: aiReady(), onStep });
  const post = await salvarVersao(p, v.plano, v.revisao, v.blob, pedido);
  if (!v.revisao.aprovadaNaRevisao && v.revisao.graves.length) resposta += ` Atenção: ${v.revisao.graves[0]}`;
  return { post, resposta };
}

export function aprenderPreferencia(texto: string) {
  const { brand, patch } = getApp();
  const atual = brand.preferencias ?? [];
  if (atual.some((x) => x.toLowerCase() === texto.toLowerCase())) return;
  patch({ brand: { ...brand, preferencias: [...atual, texto.slice(0, 120)].slice(-12) } });
}

/** Outra versão: mesma mensagem, outra composição. */
export async function outraVersao(p: Post, onStep?: (s: string) => void): Promise<Post> {
  const atual = planoDoPost(p);
  const est = estiloDe(atual.direcao);
  const usados = new Set((p.versoes ?? []).map((v) => v.plano.layout));
  const possiveis = [...(VITRINES.includes(atual.layout as LayoutId) ? VITRINES : est.layouts), ...LAYOUT_IDS].filter((l, i, a) => a.indexOf(l) === i && (atual.fotoKey || !LAYOUTS.find((x) => x.id === l)?.precisaFoto));
  const layout = possiveis.find((l) => !usados.has(l)) ?? possiveis[(possiveis.indexOf(atual.layout as LayoutId) + 1) % possiveis.length];
  const fontes = layout === 'luxo' ? 'luxo' : layout === 'impacto' ? 'impacto' : atual.fontes;
  const plano: PlanoArte = { ...atual, layout, fontes, posicaoTexto: layout === 'foto-cheia' || layout === 'impacto' ? (atual.posicaoTexto === 'base' ? 'topo' : 'base') : 'centro', reforco: 0 };
  const v = await produzirVersao(plano, { pedido: p.pedido ?? '', legenda: p.caption, visual: aiReady(), onStep });
  return salvarVersao(p, v.plano, v.revisao, v.blob, 'Outra versão');
}

/** Volta para uma versão anterior (cria uma cópia dela como versão atual). */
export async function usarVersao(p: Post, n: number): Promise<Post> {
  const v = p.versoes?.find((x) => x.n === n);
  if (!v) return p;
  const blob = await getBlob(v.renderKey);
  if (!blob) throw new Error('A imagem dessa versão não está neste aparelho.');
  return salvarVersao(p, v.plano, v.revisao ?? { notas: {}, media: 0, graves: [], avisos: [], inspecaoVisual: false, tentativas: 0, aprovadaNaRevisao: true }, blob, `Voltou para a versão ${n}`);
}

/** Aprovar a ARTE (não publica nada). */
export function aprovarArte(p: Post) {
  const v = versaoAtual(p);
  getApp().updatePost(p.id, { status: 'aprovado', versaoAprovada: v?.n ?? 1, renderKey: v?.renderKey ?? p.renderKey });
}

/** Redesenha a peça em outro formato (reenquadra pela área de interesse, sem esticar) e devolve o arquivo. */
export async function exportarFormato(p: Post, formato: FormatoId, tipo: 'image/jpeg' | 'image/png'): Promise<Blob> {
  const v = p.versaoAprovada ? p.versoes?.find((x) => x.n === p.versaoAprovada) : versaoAtual(p);
  const plano = v?.plano ?? planoDoPost(p);
  const { brand, company } = getApp();
  if (plano.formato === formato) {
    const original = v ? await getBlob(v.renderKey) : p.renderKey ? await getBlob(p.renderKey) : undefined;
    if (original && tipo === 'image/jpeg') return original;
  }
  const { blob } = await comporArte({
    formato, layout: plano.layout as LayoutId, fontes: plano.fontes as ParId, paleta: plano.paleta, titulo: plano.titulo, apoio: plano.apoio,
    chamada: plano.chamada, selo: plano.selo, handle: brand.handle || company.instagram || '', look: plano.look, foco: plano.foco,
    posicaoTexto: plano.posicaoTexto, foto: plano.fotoKey ? await getBlob(plano.fotoKey) : null, logo: brand.logoKey ? await getBlob(brand.logoKey) : null,
    marca: company.tradeName || company.name, reforco: plano.reforco, ilustra: plano.ilustra,
  }, tipo);
  return blob;
}

