// Jesse: fotos do dia → posts e stories com tratamento de cinema e legendas originais.
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { Post, PostLook } from '../store/types';
import { MAC_PROMPT } from '../agents/prompts';
import { aiReady, arr, enm, obj, str, structured } from '../lib/ai';
import { downscaleForAI, renderPost } from '../lib/postStudio';
import { putBlob, getBlob } from '../lib/blobs';
import { nowISO, uid } from '../lib/util';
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

async function aiCreatives(blobs: Blob[], brief: string): Promise<Creative[]> {
  const { brand, company } = getApp();
  const content: BetaContentBlockParam[] = [];
  for (let i = 0; i < blobs.length; i++) {
    content.push({ type: 'text', text: `Foto ${i + 1}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blobs[i]) } });
  }
  content.push({
    type: 'text',
    text: `Crie o conteúdo de Instagram para cada uma das ${blobs.length} foto(s), na mesma ordem.${brief ? `\nRecado do dono para hoje: ${brief}` : ''}`,
  });
  const schema = obj({
    posts: arr(obj({
      look: enm(LOOK_IDS),
      headline: str(),
      subline: str(),
      caption: str(),
      hashtags: arr(str()),
      story_text: str(),
      alt_text: str(),
      best_time: str('HH:MM'),
    })),
  });
  const extra = `## Marca\nInstagram: ${brand.handle || company.instagram || '(não informado)'}\nTom de voz: ${brand.tone}\nPúblico: ${brand.audience || '(não informado)'}\nNunca mostrar/dizer: ${brand.avoid || '(nada informado)'}\nLook preferido: ${brand.defaultLook}`;
  const r = await structured<{ posts: Creative[] }>({ agent: 'mac', master: MAC_PROMPT, extra, content, schema, effort: 'high' });
  // nunca confia cegamente: campo faltando ou inválido usa o padrão daquele post
  const list = Array.isArray(r?.posts) ? r.posts : [];
  return blobs.map((_, i) => {
    const base = demoCreative(i);
    const c = (list[i] ?? {}) as Partial<Creative>;
    const txt = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim() : d);
    return {
      look: LOOK_IDS.includes(c.look as PostLook) ? (c.look as PostLook) : base.look,
      headline: txt(c.headline, base.headline).slice(0, 60),
      subline: txt(c.subline, base.subline).slice(0, 80),
      caption: txt(c.caption, base.caption).slice(0, 2000),
      hashtags: Array.isArray(c.hashtags) && c.hashtags.length ? c.hashtags.filter((h) => typeof h === 'string').slice(0, 30) : base.hashtags,
      story_text: txt(c.story_text, base.story_text).slice(0, 60),
      alt_text: txt(c.alt_text, base.alt_text),
      best_time: typeof c.best_time === 'string' && /^\d{2}:\d{2}$/.test(c.best_time) ? c.best_time : base.best_time,
    };
  });
}

/** Gera posts (feed) e stories para as fotos do dia. */
export async function createFromPhotos(files: File[], brief: string, onStep?: (s: string) => void): Promise<Post[]> {
  const { brand, company, addPosts, log } = getApp();
  onStep?.('Guardando as fotos…');
  const keys = await Promise.all(files.map((f) => putBlob(f, 'ph_')));
  onStep?.(aiReady() ? 'A Jesse está analisando as fotos…' : 'Montando as artes…');
  const creatives = aiReady() ? await aiCreatives(files, brief) : files.map((_, i) => demoCreative(i));
  const handle = brand.handle || company.instagram || '';
  const accent = AGENTS.mac.color;
  const posts: Post[] = [];
  const today = new Date();
  for (let i = 0; i < files.length; i++) {
    const c = creatives[i];
    onStep?.(`Tratando a foto ${i + 1} de ${files.length}…`);
    for (const format of ['feed', 'story'] as const) {
      const render = await renderPost(files[i], {
        format, look: c.look, headline: format === 'story' ? c.story_text || c.headline : c.headline, subline: c.subline, handle, accent,
      });
      const renderKey = await putBlob(render, 'rd_');
      // feed: um por dia a partir de hoje no melhor horário; stories: hoje, espalhados
      const day = format === 'feed' ? toYMD(addDays(today, i)) : toYMD(today);
      const time = format === 'feed' ? c.best_time || '19:00' : ['09:30', '12:30', '17:30', '20:00'][i % 4];
      posts.push({
        id: uid('po_'), createdAt: nowISO(), format, sourceKey: keys[i], renderKey, look: c.look,
        headline: format === 'story' ? c.story_text || c.headline : c.headline, subline: c.subline,
        caption: format === 'feed' ? c.caption : '', hashtags: format === 'feed' ? c.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)) : [],
        altText: c.alt_text, scheduledFor: futureSlot(day, /^\d{2}:\d{2}$/.test(time) ? time : '19:00', format), status: 'rascunho',
      });
    }
  }
  addPosts(posts);
  log('mac', `Jesse criou ${files.length} post(s) e ${files.length} story(s) com as fotos do dia.`, '#/agente/mac');
  return posts;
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  if (text) await navigator.clipboard?.writeText(text).catch(() => undefined);
  return 'downloaded';
}
