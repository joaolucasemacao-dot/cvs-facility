// Jesse: fotos do dia → posts e stories com tratamento de cinema e legendas originais.
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { Post, PostLook } from '../store/types';
import { MAC_PROMPT } from '../agents/prompts';
import { aiReady, arr, enm, obj, str, structured } from '../lib/ai';
import { downscaleForAI, renderPost } from '../lib/postStudio';
import { putBlob, getBlob } from '../lib/blobs';
import { downloadBlob, nowISO, uid } from '../lib/util';
import { addDays, toYMD, toLocalISO } from '../lib/dates';

/** Nunca agenda no passado: horário já passou → story vai para daqui a pouco; feed vai para o dia seguinte. */
function futureSlot(day: string, time: string, format: 'feed' | 'story'): string {
  const now = new Date();
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  let at = new Date(y, m - 1, d, hh, mm);
  if (at.getTime() > now.getTime() + 15 * 60_000) return toLocalISO(at).slice(0, 16);
  if (format === 'story') {
    at = new Date(now.getTime() + 30 * 60_000);
    at.setMinutes(at.getMinutes() < 30 ? 30 : 60, 0, 0);
    if (at.getDate() === now.getDate() && at.getHours() < 22) return toLocalISO(at).slice(0, 16);
    at = new Date(y, m - 1, d, hh, mm);
  }
  while (at.getTime() <= now.getTime() + 15 * 60_000) at = addDays(at, 1);
  return toLocalISO(at).slice(0, 16);
}
import { AGENTS } from '../agents/registry';

export interface Creative {
  look: PostLook;
  headline: string;
  subline: string;
  caption: string;
  hashtags: string[];
  story_text: string;
  alt_text: string;
  best_time: string;
}

const LOOK_IDS: PostLook[] = ['cinema', 'editorial', 'golden', 'noir', 'clean'];

// ---------- modo demonstração: banco de ideias curado (sem clichês) ----------
const DEMO_HEADLINES = [
  ['Bastidores de hoje', 'O que ninguém vê'],
  ['Feito com calma', 'Cada detalhe conta'],
  ['Hoje foi assim', 'Um dia na nossa rotina'],
  ['Cuidado de perto', 'Atenção que se sente'],
  ['Antes de tudo, escuta', 'É assim que começamos'],
  ['Mãos que sabem', 'Técnica e precisão'],
];

function slug(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function demoCreative(i: number): Creative {
  const { company, brand } = getApp();
  const seg = company.segment || 'nosso trabalho';
  const city = company.city || '';
  const [headline, subline] = DEMO_HEADLINES[i % DEMO_HEADLINES.length];
  const look = i === 0 ? brand.defaultLook : LOOK_IDS[(i + 1) % LOOK_IDS.length];
  const tags = [slug(seg), city && slug(city), city && `${slug(seg)}${slug(city)}`, 'bastidores', 'rotina', 'cuidado', 'atendimento', 'equipe']
    .filter(Boolean)
    .map((t) => `#${t}`);
  return {
    look,
    headline,
    subline,
    caption: `Tem coisa que só quem está aqui dentro vê. 👀\n\nHoje registramos um pedacinho da nossa rotina: o cuidado em cada etapa, o tempo que cada pessoa merece e a atenção aos detalhes que fazem a diferença no resultado.\n\nQuer viver essa experiência? Chama a gente no direct ou pelo link da bio.`,
    hashtags: tags,
    story_text: 'Spoiler do nosso dia ✨',
    alt_text: `Foto do dia a dia da ${company.tradeName || company.name || 'empresa'}.`,
    best_time: ['12:00', '18:30', '19:30'][i % 3],
  };
}

const SCHEMA_POST = obj({
  look: enm(LOOK_IDS),
  headline: str('Título curto da arte, até 40 caracteres'),
  subline: str('Linha de apoio, até 60 caracteres'),
  caption: str('Legenda completa do feed: gancho, história e chamada'),
  hashtags: arr(str()),
  story_text: str('Texto curto do story, até 40 caracteres'),
  alt_text: str(),
  best_time: str('HH:MM'),
});

/** Confere a resposta da IA campo a campo: o que vier faltando ou inválido usa o padrão. */
function revisar(c: Partial<Creative> | undefined, i: number): Creative {
  const base = demoCreative(i);
  const x = (c ?? {}) as Partial<Creative>;
  const txt = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim() : d);
  return {
    look: LOOK_IDS.includes(x.look as PostLook) ? (x.look as PostLook) : base.look,
    headline: txt(x.headline, base.headline).slice(0, 60),
    subline: txt(x.subline, base.subline).slice(0, 80),
    caption: txt(x.caption, base.caption).slice(0, 2000),
    hashtags: Array.isArray(x.hashtags) && x.hashtags.length ? x.hashtags.filter((h) => typeof h === 'string').slice(0, 30) : base.hashtags,
    story_text: txt(x.story_text, base.story_text).slice(0, 60),
    alt_text: txt(x.alt_text, base.alt_text),
    best_time: typeof x.best_time === 'string' && /^\d{2}:\d{2}$/.test(x.best_time) ? x.best_time : base.best_time,
  };
}

function extraMarca() {
  const { brand, company } = getApp();
  return `## Marca\nEmpresa: ${company.tradeName || company.name || '(sem nome)'} — ${company.segment || 'segmento não informado'}${company.city ? `, ${company.city}` : ''}\nInstagram: ${brand.handle || company.instagram || '(não informado)'}\nTom de voz: ${brand.tone}\nPúblico: ${brand.audience || '(não informado)'}\nNunca mostrar/dizer: ${brand.avoid || '(nada informado)'}\nLook preferido: ${brand.defaultLook}`;
}

/**
 * Uma chamada por foto (mais leve e mais confiável: uma foto grande ou um limite de imagens não derruba o lote).
 * Se a IA falhar numa foto, aquele post sai com o texto padrão e avisamos quantas falharam.
 */
async function aiCreatives(blobs: Blob[], brief: string, onStep?: (s: string) => void): Promise<{ criativos: Creative[]; falhas: number; erro?: string }> {
  const criativos: Creative[] = [];
  let falhas = 0;
  let erro: string | undefined;
  for (let i = 0; i < blobs.length; i++) {
    onStep?.(blobs.length > 1 ? `A Jesse está analisando a foto ${i + 1} de ${blobs.length}…` : 'A Jesse está analisando a foto…');
    try {
      const content: BetaContentBlockParam[] = [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blobs[i], 1024) } },
        { type: 'text', text: `Crie o conteúdo de Instagram para esta foto (post ${i + 1} de ${blobs.length}; varie o ângulo e o título entre os posts).${brief ? `\nRecado do dono para hoje: ${brief}` : ''}` },
      ];
      const r = await structured<Creative>({ agent: 'mac', master: MAC_PROMPT, extra: extraMarca(), content, schema: SCHEMA_POST, effort: 'medium' });
      criativos.push(revisar(r, i));
    } catch (e) {
      falhas++;
      erro = e instanceof Error ? e.message : String(e);
      criativos.push(demoCreative(i));
    }
  }
  return { criativos, falhas, erro };
}

/** Sem foto: a Jesse escreve a partir do recado (promoção, data especial, aviso). */
async function aiCreativesTexto(qtd: number, brief: string): Promise<Creative[]> {
  const schema = obj({ posts: arr(SCHEMA_POST) });
  const r = await structured<{ posts: Partial<Creative>[] }>({
    agent: 'mac', master: MAC_PROMPT, extra: extraMarca(), schema, effort: 'medium',
    content: `Crie ${qtd} post(s) de Instagram sobre este assunto, cada um com um ângulo diferente. As artes usam fotos do próprio negócio (ou um fundo da marca), então o texto não deve descrever a imagem.\nAssunto/recado do dono: ${brief}`,
  });
  const lista = Array.isArray(r?.posts) ? r.posts : [];
  return Array.from({ length: qtd }, (_, i) => revisar(lista[i], i));
}

/** Fundo da marca para posts sem foto (degradê na cor da Jesse com brilho suave). */
export async function fundoDaMarca(i: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1350;
  const ctx = c.getContext('2d')!;
  const pares = [['#2b1055', '#7597de'], ['#3a0ca3', '#f72585'], ['#0b132b', '#5bc0be'], ['#1d1a39', '#e8bcb9'], ['#22223b', '#c9ada7']];
  const [a, b] = pares[i % pares.length];
  const g = ctx.createLinearGradient(0, 0, c.width, c.height);
  g.addColorStop(0, a); g.addColorStop(1, b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
  const r = ctx.createRadialGradient(c.width * 0.7, c.height * 0.3, 40, c.width * 0.7, c.height * 0.3, c.width * 0.8);
  r.addColorStop(0, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = r; ctx.fillRect(0, 0, c.width, c.height);
  return new Promise((ok, erro) => c.toBlob((bl) => (bl ? ok(bl) : erro(new Error('Não consegui montar o fundo.'))), 'image/jpeg', 0.92));
}

/** Monta as artes (feed 4:5 e story 9:16) e salva os posts como rascunho. */
async function montarPosts(fontes: Blob[], chaves: string[], creatives: Creative[], onStep?: (s: string) => void): Promise<Post[]> {
  const { brand, company } = getApp();
  const handle = brand.handle || company.instagram || '';
  const accent = AGENTS.mac.color;
  const posts: Post[] = [];
  const today = new Date();
  for (let i = 0; i < fontes.length; i++) {
    const c = creatives[i];
    onStep?.(`Tratando a foto ${i + 1} de ${fontes.length}…`);
    for (const format of ['feed', 'story'] as const) {
      const render = await renderPost(fontes[i], {
        format, look: c.look, headline: format === 'story' ? c.story_text || c.headline : c.headline, subline: c.subline, handle, accent,
      });
      const renderKey = await putBlob(render, 'rd_');
      // feed: um por dia a partir de hoje no melhor horário; stories: hoje, espalhados
      const day = format === 'feed' ? toYMD(addDays(today, i)) : toYMD(today);
      const time = format === 'feed' ? c.best_time || '19:00' : ['09:30', '12:30', '17:30', '20:00'][i % 4];
      posts.push({
        id: uid('po_'), createdAt: nowISO(), format, sourceKey: chaves[i], renderKey, look: c.look,
        headline: format === 'story' ? c.story_text || c.headline : c.headline, subline: c.subline,
        caption: format === 'feed' ? c.caption : '', hashtags: format === 'feed' ? c.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)) : [],
        altText: c.alt_text, scheduledFor: futureSlot(day, /^\d{2}:\d{2}$/.test(time) ? time : '19:00', format), status: 'rascunho',
      });
    }
  }
  return posts;
}

export interface ResultadoCriacao { posts: Post[]; falhas: number; erro?: string }

/** Gera posts (feed) e stories para as fotos do dia. */
export async function createFromPhotos(files: File[], brief: string, onStep?: (s: string) => void): Promise<ResultadoCriacao> {
  const { addPosts, log } = getApp();
  onStep?.('Guardando as fotos…');
  const keys = await Promise.all(files.map((f) => putBlob(f, 'ph_')));
  let r: { criativos: Creative[]; falhas: number; erro?: string } = { criativos: files.map((_, i) => demoCreative(i)), falhas: 0 };
  if (aiReady()) r = await aiCreatives(files, brief, onStep);
  else onStep?.('Montando as artes…');
  const posts = await montarPosts(files, keys, r.criativos, onStep);
  addPosts(posts);
  log('mac', `Jesse criou ${files.length} post(s) e ${files.length} story(s) com as fotos do dia.`, '#/agente/mac');
  return { posts, falhas: r.falhas, erro: r.erro };
}

/** "Promoção de clareamento até sexta com 20% de desconto" → título "Promoção de clareamento", apoio "ATÉ SEXTA COM 20% DE DESCONTO". */
export function dividirRecado(recado: string): { titulo: string; apoio: string; frase: string } {
  const t = recado.trim().replace(/^(ei,?\s*)?jesse[,:\s]+/i, '').replace(/^(cria|crie|faz|faça|faca|monta|posta)\s+(um|uns|o|os)?\s*(post|posts|story|stories)\s+(da|do|de|sobre|com)?\s*/i, '').trim();
  const frase = t ? t.charAt(0).toUpperCase() + t.slice(1).replace(/[.!]*$/, '.') : '';
  const corte = t.search(/\s(até|com|para|pra|no|na|nesta|neste|a partir|de \d|por apenas|por r\$|-|—|:)\s/i);
  let titulo = corte > 8 ? t.slice(0, corte) : t;
  if (titulo.length > 38) { titulo = titulo.slice(0, 38); titulo = titulo.slice(0, titulo.lastIndexOf(' ') > 10 ? titulo.lastIndexOf(' ') : 38); }
  const resto = t.slice(titulo.length).trim();
  let apoio = resto.length > 60 ? resto.slice(0, 60).slice(0, resto.slice(0, 60).lastIndexOf(' ')) : resto;
  if (!apoio) apoio = 'Fale com a gente';
  return { titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), apoio, frase };
}

/** Sem fotos novas: usa as fotos do negócio (Ajustes) ou um fundo da marca, e escreve a partir do recado. */
export async function createFromBrief(brief: string, qtd: number, onStep?: (s: string) => void): Promise<ResultadoCriacao> {
  const { company, addPosts, log } = getApp();
  onStep?.('Separando as fotos do negócio…');
  const chavesNegocio = [company.capa, ...(company.fotos ?? [])].filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
  const fontes: Blob[] = [];
  const chaves: string[] = [];
  for (let i = 0; i < qtd; i++) {
    const k = chavesNegocio[i % Math.max(1, chavesNegocio.length)];
    const b = k ? await getBlob(k) : undefined;
    if (b && k) { fontes.push(b); chaves.push(k); continue; }
    const f = await fundoDaMarca(i);
    fontes.push(f);
    chaves.push(await putBlob(f, 'ph_'));
  }
  let criativos = fontes.map((_, i) => demoCreative(i));
  let falhas = 0;
  let erro: string | undefined;
  if (aiReady()) {
    onStep?.('A Jesse está escrevendo os posts…');
    try { criativos = await aiCreativesTexto(qtd, brief); } catch (e) { falhas = qtd; erro = e instanceof Error ? e.message : String(e); }
  } else if (brief.trim()) {
    // modo demonstração: o recado vira título + linha de apoio + legenda (sem cortar palavra no meio)
    const d = dividirRecado(brief);
    criativos = criativos.map((c, i) => ({
      ...c,
      headline: i === 0 ? d.titulo : c.headline,
      subline: i === 0 ? d.apoio : c.subline,
      caption: `${d.frase}\n\nQuer aproveitar? Chama a gente no direct ou pelo WhatsApp do link da bio. 💬`,
    }));
  }
  const posts = await montarPosts(fontes, chaves, criativos, onStep);
  addPosts(posts);
  log('mac', `Jesse criou ${qtd} post(s) a partir do recado: "${brief.slice(0, 60)}".`, '#/agente/mac');
  return { posts, falhas, erro };
}

/** Re-renderiza a arte depois de uma edição (look, título, subtítulo). */
export async function rerender(post: Post): Promise<string | undefined> {
  const src = await getBlob(post.sourceKey);
  if (!src) return undefined;
  const { brand, company } = getApp();
  const blob = await renderPost(src, {
    format: post.format, look: post.look, headline: post.headline, subline: post.subline,
    handle: brand.handle || company.instagram || '', accent: AGENTS.mac.color,
  });
  return putBlob(blob, 'rd_');
}

export function fullCaption(p: Post) {
  return [p.caption.trim(), p.hashtags.join(' ')].filter(Boolean).join('\n\n');
}

/** Compartilha a arte (no celular abre direto o Instagram, WhatsApp etc.). */
export async function sharePost(p: Post): Promise<'shared' | 'downloaded' | 'error'> {
  const blob = p.renderKey ? await getBlob(p.renderKey) : undefined;
  if (!blob) return 'error';
  const file = new File([blob], `cvs-${p.format}-${p.id}.jpg`, { type: 'image/jpeg' });
  const text = fullCaption(p);
  try {
    if (navigator.canShare?.({ files: [file] })) {
      if (text) await navigator.clipboard?.writeText(text).catch(() => undefined);
      await navigator.share({ files: [file], text });
      return 'shared';
    }
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return 'error';
  }
  // sem "compartilhar" (computador, ou dentro do Claude): baixa a arte (dentro do Claude, o próprio Claude salva) e copia a legenda
  downloadBlob(blob, file.name);
  if (text) await navigator.clipboard?.writeText(text).catch(() => undefined);
  return 'downloaded';
}
