// O carrossel que vende: texto (com a IA quando houver, sempre conferido) + artes prontas em imagem.
import { rostoDa } from '../agents/registry';
import { comporArte, type Paleta } from '../jesse/compositor';
import { gerarImagem, geradorPronto, numerosInventados, paletaViva } from '../jesse/estudio';
import { ilustraDoPedido } from '../jesse/ilustras';
import { rotear, type FormatoId } from '../jesse/roteador';
import { aiReady, arr, obj, str, structured } from '../lib/ai';
import { montarCarrossel, type Carrossel, type DadosCarrossel } from '../lib/carrossel';
import type { Brand } from '../store/types';

export interface Pronto { imagens: Blob[]; urls: string[]; legenda: string; titulo: string; carrossel: Carrossel }

const PROMO = /gr[aá]tis|desconto|promo[cç]|garantid|melhor d[aeo]|n[ºo°]\s?1\b|100%/i;
/** a IA melhora as frases; se inventar número ou promessa, vale o texto pronto */
export async function textoDoCarrossel(d: DadosCarrossel): Promise<Carrossel> {
  const base = montarCarrossel(d);
  if (!aiReady()) return base;
  const fontes = JSON.stringify(d);
  try {
    const r = await structured<{ laminas: { titulo: string; apoio: string }[]; legenda: string }>({
      agent: rostoDa('anuncios'), ferramenta: 'anuncios', effort: 'low',
      schema: obj({ laminas: arr(obj({ titulo: str('Até 45 letras'), apoio: str('Até 80 letras') }), `Exatamente ${base.laminas.length} lâminas, na mesma ordem`), legenda: str('Até 5 linhas curtas, terminando com o convite para chamar no WhatsApp') }),
      master: 'Você escreve carrosséis de venda para pequenos negócios. Português simples, frases curtas, falando com "você". A primeira lâmina para o dedo de quem rola a tela: fala de um desejo ou problema do cliente. As do meio mostram o que a empresa vende. A última chama para o WhatsApp. Use SOMENTE os fatos dados: não invente preço, prazo, prêmio, número de clientes, desconto nem elogio à empresa.',
      content: `Dados da empresa: ${fontes}\nRascunho para melhorar: ${JSON.stringify(base.laminas.map((l) => ({ titulo: l.titulo, apoio: l.apoio })))}`,
    });
    const l = Array.isArray(r.laminas) ? r.laminas : [], texto = JSON.stringify(r);
    if (l.length !== base.laminas.length || l.some((x) => !x?.titulo?.trim() || x.titulo.length > 70 || (x.apoio ?? '').length > 130)) return base;
    if (numerosInventados(texto, `${fontes} ${base.legenda} 1 2 3`).length || (PROMO.test(texto) && !PROMO.test(fontes))) return base;
    return { ...base, laminas: base.laminas.map((b, i) => ({ ...b, titulo: l[i].titulo.trim(), apoio: (l[i].apoio ?? '').trim() || b.apoio })), legenda: r.legenda?.trim().slice(0, 900) || base.legenda };
  } catch { return base; }
}

export interface OpcoesArte { formato?: FormatoId; cores?: Paleta | null; handle?: string; logo?: Blob | null; fotos?: Blob[]; /** pedir uma foto nova para a capa (Muse ou Gemini) */ capaIA?: boolean; aoPasso?: (feitas: number, total: number) => void }
const LAYOUTS = ['vitrine', 'arco'] as const;

export async function pintarCarrossel(c: Carrossel, d: DadosCarrossel, o: OpcoesArte = {}): Promise<Blob[]> {
  const formato = o.formato ?? 'feed45';
  const rot = rotear({ pedido: c.assunto, segmentoEmpresa: d.segmento || d.faz || '', publicoMarca: '', formato, temFotos: false, temReferencia: false, temLogo: false });
  const seg = rot.segmento?.id ?? null;
  const cores = paletaViva({ cores: o.cores ?? undefined } as Brand, seg, '', 0);
  const invertida: Paleta = { fundo: cores.acento, texto: '#141414', acento: cores.fundo };
  let capa: Blob | null = o.fotos?.[0] ?? null;
  if (!capa && o.capaIA && geradorPronto()) {
    try { capa = await gerarImagem(`Fotografia publicitária realista para um negócio brasileiro: ${c.assunto.slice(0, 160)}. Luz natural bonita, cores vivas, um assunto principal no centro, fundo limpo. Sem nenhum texto, sem letras, sem logotipos, sem marcas.`, formato); } catch { capa = null; }
  }
  const out: Blob[] = [];
  for (const [i, l] of c.laminas.entries()) {
    const fim = i === c.laminas.length - 1, passos = i === c.laminas.length - 2;
    const foto = i === 0 ? capa : !fim && !passos ? o.fotos?.[i] ?? null : null;
    const ilustra = fim ? 'mobile-phone' : passos ? 'speech-balloon' : ilustraDoPedido(i ? `${l.titulo} ${c.assunto}` : c.assunto, seg, c.assunto);
    const { blob } = await comporArte({ formato, layout: fim || passos ? 'cartaz' : LAYOUTS[i % 2], fontes: 'humanista', paleta: i % 2 ? invertida : cores, titulo: l.titulo, apoio: l.apoio, chamada: l.chamada, selo: l.selo, handle: o.handle ?? '', look: 'clean', foco: { x: 0.5, y: 0.5 }, posicaoTexto: 'base', foto, logo: o.logo ?? null, marca: d.nome, ilustra });
    out.push(blob); o.aoPasso?.(i + 1, c.laminas.length);
    await new Promise((r) => setTimeout(r, 0)); // deixa a tela respirar entre uma arte e outra
  }
  return out;
}

/** faz tudo de uma vez: texto, artes e endereços para mostrar na tela */
export async function fazerCarrossel(d: DadosCarrossel, o: OpcoesArte = {}): Promise<Pronto> {
  const carrossel = await textoDoCarrossel(d);
  const imagens = await pintarCarrossel(carrossel, d, o);
  return { carrossel, imagens, urls: imagens.map((b) => URL.createObjectURL(b)), titulo: carrossel.laminas[0].titulo, legenda: `${carrossel.legenda}${carrossel.hashtags.length ? `\n\n${carrossel.hashtags.join(' ')}` : ''}` };
}
/** no celular abre o "Compartilhar" (Instagram, WhatsApp, Fotos); no computador baixa */
export async function levarImagens(p: Pronto, nome: string): Promise<'enviado' | 'baixado' | 'cancelado'> {
  const base = nome.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase().replace(/^-|-$/g, '') || 'carrossel';
  const files = p.imagens.map((b, i) => new File([b], `${base}-${i + 1}.jpg`, { type: b.type || 'image/jpeg' }));
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files }) && matchMedia('(pointer:coarse)').matches) {
    try { await nav.share({ files }); return 'enviado'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelado'; }
  }
  files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10_000); }, i * 250));
  return 'baixado';
}
export const emBase64 = (b: Blob) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] ?? ''); f.onerror = no; f.readAsDataURL(b); });
