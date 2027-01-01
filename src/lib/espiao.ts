// Espião: transforma o que a Biblioteca de Anúncios da Meta entrega em "o que está dando certo", e lê um anúncio sem IA.
// Puro: servidor, app e testes usam o mesmo código. No Brasil a Meta não mostra gasto nem alcance; os sinais são a posição entre os mais vistos,
// o tempo no ar e o número de versões.
import type { Campeao } from './campeao.ts';

export type Sinal = 'forte' | 'bom' | 'novo';
export interface AnuncioVisto {
  id: string; pagina: string; texto: string; titulo: string; inicio: string; dias: number;
  /** pessoas alcançadas na União Europeia (0 = a Meta não informou) */
  alcance: number; porDia: number; versoes: number; plataformas: string[]; link: string; nota: number; sinal: Sinal;
  /** lugar entre os mais vistos da busca, a partir de 1 (só na busca do Brasil) */
  lugar?: number; midia?: FormatoIdeia; foto?: boolean;
}
export interface Vistoria { nicho: string; termos: string[]; quando: string; lidos: number; anuncios: AnuncioVisto[]; exemplo?: boolean; fonte?: 'brasil' | 'europa' }
export type FormatoIdeia = 'foto' | 'video' | 'carrossel';
export interface Ideia { titulo: string; formato: FormatoIdeia; frase: string; legenda: string; cena: string }
export interface Analise { id: string; quando: string; de: string; gancho: string; oferta: string; porque: string[]; cuidado: string; ideias: Ideia[]; ia: boolean; achado?: Achado }
/** o que ele descobriu sozinho: de onde veio e o que recomenda */
export interface Achado { pedido: string; termos: string[]; lidos: number; frase: string; base: AnuncioVisto[]; exemplo?: boolean; fonte?: 'brasil' | 'europa'; arte?: string; /** o que mais viralizou, por que, e o roteiro para gravar o seu */ campeao?: Campeao }

const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const limparNicho = (v: unknown) => String(v ?? '').replace(/[^\p{L}\p{N}\s&'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
export const NOME_SINAL: Record<Sinal, string> = { forte: 'Dando muito certo', bom: 'Crescendo', novo: 'Em teste' };
export const FORMATO: Record<FormatoIdeia, string> = { foto: 'Foto', video: 'Vídeo', carrossel: 'Carrossel' };

/** ramos comuns → como os anunciantes escrevem (Brasil e Portugal). Sem IA, a busca usa isto. */
const RAMOS: [RegExp, string[]][] = [
  [/dent|odonto/, ['dentista', 'implante dentário', 'clínica dentária']], [/estetic|harmoniz|botox|depil/, ['estética', 'depilação laser', 'clínica estética']],
  [/salao|cabel|barbe|manicure|unha/, ['cabeleireiro', 'barbearia', 'unhas']], [/academia|crossfit|personal|pilates|fitness/, ['ginásio', 'personal trainer', 'pilates']],
  [/pizz/, ['pizza', 'pizzaria']], [/hamburg|lanch/, ['hambúrguer', 'burger']], [/restaurant|comida|marmit|delivery/, ['restaurante', 'refeições', 'comida caseira']], [/confeit|bolo|doce/, ['bolos', 'pastelaria', 'doces']],
  [/imob|corretor|imove/, ['apartamento', 'imobiliária', 'casa à venda']], [/moda|roupa|vestid|boutique/, ['vestido', 'moda feminina', 'roupa']], [/joia|semijoia|brinco/, ['joias', 'brincos', 'prata 925']],
  [/advog|juridic/, ['advogado', 'direitos do trabalhador']], [/contab|contador/, ['contabilidade', 'contabilista', 'abrir empresa']], [/pet|veterin|banho e tosa/, ['cão', 'veterinário', 'ração']],
  [/curso|ingles|escola|aula/, ['curso online', 'aulas de inglês', 'inscrições abertas']], [/oficina|mecanic|autope|carro/, ['oficina', 'carro usado', 'revisão automóvel']], [/movei|marcenar|decor/, ['móveis', 'cozinha por medida', 'decoração']],
  [/solar|energia/, ['painéis solares', 'energia solar']], [/viagem|turismo|pacote/, ['viagem', 'pacote de férias']], [/psicolog|terapia/, ['psicólogo', 'terapia']], [/nutri|emagrec/, ['emagrecer', 'nutricionista']],
  [/otica|oculos/, ['óculos', 'ótica']], [/limpeza|faxina/, ['limpeza', 'empregada doméstica']], [/festa|evento|buffet|casament/, ['casamento', 'festa de aniversário', 'catering']], [/marketing|agencia|site/, ['marketing digital', 'criação de sites', 'mais clientes']],
  [/cosmetic|perfum|maquiag/, ['perfume', 'maquilhagem', 'cosméticos']], [/suplement/, ['suplementos', 'creatina', 'proteína']], [/construt|reforma|obra|pedreir/, ['remodelação', 'obras', 'construção']],
];
/** até 3 buscas: a palavra da pessoa e o jeito como os anúncios do ramo falam */
export function termosDe(nicho: string, extras: string[] = []): string[] {
  const n = limparNicho(nicho), r = RAMOS.find(([re]) => re.test(liso(n)))?.[1] ?? [];
  const l: string[] = [];
  for (const t of [n, ...(extras.length ? extras : r)].map(limparNicho)) if (t.length > 1 && !l.some((x) => liso(x) === liso(t))) l.push(t);
  return l.slice(0, 3);
}

/** como os anúncios falam no Brasil, quando é diferente da lista de cima */
const NO_BRASIL: [RegExp, string[]][] = [
  [/clareament/, ['clareamento dental', 'dentista']], [/implante/, ['implante dentário', 'dentista']], [/dent|odonto|ortodon|aparelho/, ['dentista', 'clareamento dental']], [/harmoniz|botox/, ['harmonização facial', 'botox']], [/estetic|depil|laser/, ['clínica de estética', 'depilação a laser']],
  [/barbe/, ['barbearia', 'corte masculino']], [/salao|cabel|manicure|unha/, ['salão de beleza', 'cabelo']], [/academia|crossfit|personal|pilates|fitness/, ['academia', 'personal trainer']], [/confeit|bolo|doce/, ['bolos', 'confeitaria']], [/hamburg|lanch/, ['hambúrguer', 'lanchonete']],
  [/restaurant|comida|marmit|delivery/, ['restaurante', 'marmita']], [/advog|juridic/, ['advogado', 'direitos trabalhistas']], [/contab|contador/, ['contabilidade', 'abrir empresa']], [/pet|veterin|banho e tosa/, ['pet shop', 'veterinário']], [/oficina|mecanic|autope/, ['oficina mecânica', 'revisão do carro']],
  [/movei|marcenar/, ['móveis planejados', 'marcenaria']], [/decor/, ['decoração']], [/solar/, ['energia solar']], [/psicolog|terapia/, ['psicólogo', 'terapia']], [/limpeza|faxina/, ['limpeza', 'diarista']], [/festa|evento|buffet|casament/, ['buffet', 'festa infantil']],
  [/cosmetic|maquiag/, ['maquiagem', 'cosméticos']], [/construt|reforma|obra|pedreir/, ['reforma', 'construção']],
];
const ENCHE = new RegExp(`(^|[^\\p{L}])(?:${['espi[ãa]o', 'bom dia', 'boa tarde', 'boa noite', 'd[eo]s|das', 'e coisas? assim', 'essas coisas', 'esse tipo de coisa', 'e tal', 'tal e tal', 'ou mais coisas?', 'mais coisas?', 'sei l[áa]', 'etc', 'enfim', 'tipo assim', 'por exemplo', 'meio que', 'n[ée]', 'a[íi]', 'ent[ãa]o', 'tipo', 'tal', 'ah', 'hum', 'olha', 'bom', 'beleza', 'oi', 'ol[áa]', 'por favor',
  '(?:eu )?(?:quero|queria|preciso|gostaria de?|procur[ae]r?|pesquis[ae]r?|ach[ae]r?|v[êe]r?|mostr[ae]r?)', '(?:os )?an[úu]ncios?(?: (?:de|do|da|para|sobre))?', '(?:eu )?(?:tenho|sou|trabalho com|vendo|fa[çc]o|ofere[çc]o)', '(?:as? |os? )?(?:minhas?|meus?|nossas?|nossos?)', '(?:d[eoa]s? )?(?:meus? |nossos? )?(?:ramo|concorrentes?|concorr[êe]ncia)', 'para mim', 'pra mim', 'coisas? de', 'uma?s?', 'os|as|o|a'].join('|')})(?=$|[^\\p{L}])`, 'giu');
const GENERICO = /^(clinica|loja|empresa|negocio|servicos?|produtos?|consultorio|escritorio|estudio|vendas?|clientes?|marca)$/;
export const limparPedido = (v: unknown) => String(v ?? '').replace(/[^\p{L}\p{N}\s&',.;:!?/()%$-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
/** do jeito que a pessoa falou para 1 a 3 buscas curtas. Com a inteligência ligada, quem resume é ela (services/espiao). */
export function resumirPedido(pedido: string, ramo = ''): string[] {
  const partes = limparPedido(pedido).split(/[,.;:!?/()\n]+|\s+(?:e|ou|tamb[ée]m|mais)\s+/iu).map((p) => { let t = p, a = ''; while (a !== t) { a = t; t = t.replace(ENCHE, '$1 ').replace(/\s+/g, ' ').trim(); } return t.replace(/^(?:de|do|da|dos|das|para|pra|com|em|no|na|que|sobre)\s+/i, '').replace(/\s+(?:de|do|da|para|pra|com|em|que)$/i, '').trim(); }).filter((p) => p.length > 2 && !/^\d+$/.test(p));
  const dental = /dent|odonto/.test(liso(`${pedido} ${ramo}`));
  const curtas = partes.map((p) => p.split(' ').slice(0, 4).join(' ')).map((p) => (!dental ? p : /^clareamento$/i.test(p) ? 'clareamento dental' : /^implantes?$/i.test(p) ? 'implante dentário' : /^aparelhos?$/i.test(p) ? 'aparelho ortodôntico' : p)), certas = curtas.filter((p) => !GENERICO.test(liso(p)));
  const tudo = liso(`${pedido} ${ramo}`), doRamo = NO_BRASIL.find(([re]) => re.test(liso(pedido)))?.[1] ?? NO_BRASIL.find(([re]) => re.test(tudo))?.[1] ?? RAMOS.find(([re]) => re.test(tudo))?.[1] ?? [];
  // "clínica odontológica" é o lugar, não o que ela vende: a palavra do ramo vem antes
  const lugar = certas.length === 1 && doRamo.length > 0 && /^(clinica|consultorio|loja|escritorio|empresa|salao)\b/.test(liso(certas[0]));
  const l: string[] = [];
  for (const t of [...(lugar ? doRamo.slice(0, 2) : []), ...certas, ...doRamo, ...(certas.length || doRamo.length ? [] : curtas)]) if (!l.some((x) => liso(x) === liso(t))) l.push(limparNicho(t));
  return l.slice(0, 3);
}

export interface LinhaMeta { foto?: string; midia?: FormatoIdeia; lugar?: number; copias?: number; id?: string; page_id?: string; page_name?: string; ad_creative_bodies?: string[]; ad_creative_link_titles?: string[]; ad_creative_link_descriptions?: string[]; ad_delivery_start_time?: string; ad_delivery_stop_time?: string; eu_total_reach?: number; publisher_platforms?: string[] }

/** o endereço público do anúncio. Nunca usamos o ad_snapshot_url da API, para não espalhar um endereço ligado à chave. */
export const linkDoAnuncio = (id: string) => `https://www.facebook.com/ads/library/?id=${encodeURIComponent(id)}`;
type Solto = Record<string, unknown>;
const obj1 = (v: unknown): Solto => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Solto) : {}), lista1 = (v: unknown): Solto[] => (Array.isArray(v) ? v.map(obj1) : []);
const txt = (v: unknown): string => (typeof v === 'string' ? v : typeof obj1(v).text === 'string' ? String(obj1(v).text) : '');
/** uma linha da busca do Brasil no mesmo formato da API da Meta. Campo faltando não derruba nada. */
export function doBrasil(x: unknown, lugar: number): LinhaMeta {
  const a = obj1(x), s = obj1(a.snapshot), cards = lista1(s.cards), c = cards[0] ?? {}, img = lista1(s.images)[0] ?? {}, vid = lista1(s.videos)[0] ?? {}, fmt = String(s.display_format ?? '').toUpperCase(), n = Number(a.start_date);
  const url = [img.resized_image_url, img.original_image_url, vid.video_preview_image_url, c.resized_image_url, c.video_preview_image_url, c.original_image_url].find((u) => typeof u === 'string' && u.startsWith('https://')) as string | undefined;
  const video = fmt === 'VIDEO' || Object.keys(vid).length > 0 || !!(c.video_hd_url || c.video_sd_url || c.video_preview_image_url), corpo = txt(s.body);
  return { id: a.ad_archive_id ? String(a.ad_archive_id) : undefined, page_id: a.page_id ? String(a.page_id) : undefined, page_name: txt(a.page_name) || txt(s.page_name) || undefined,
    ad_creative_bodies: [corpo, ...cards.map((k) => txt(k.body))].filter(Boolean), ad_creative_link_titles: [txt(s.title), txt(c.title)].filter((t) => t && !t.includes('{{')), ad_creative_link_descriptions: [txt(s.link_description), txt(c.link_description)].filter(Boolean),
    ad_delivery_start_time: n > 1e9 && n < 1e11 ? new Date(n * 1000).toISOString() : typeof a.start_date_string === 'string' ? a.start_date_string : undefined,
    publisher_platforms: Array.isArray(a.publisher_platform) ? a.publisher_platform.map(String) : [], foto: url, midia: video ? 'video' : fmt === 'CAROUSEL' && cards.length > 1 ? 'carrossel' : 'foto', lugar, copias: Math.max(1, Math.min(99, Number(a.collation_count) || 1)) };
}

/** no Brasil não há alcance: vale o lugar entre os mais vistos. Um anúncio novo já entre os primeiros é um que está crescendo. */
function pontuarBrasil(a: { dias: number; versoes: number; lugar: number }): { nota: number; sinal: Sinal } {
  const nota = Math.round(Math.max(0, 1 - (a.lugar - 1) / 40) * 45 + Math.min(a.dias / 90, 1) * 30 + Math.min((a.versoes - 1) / 4, 1) * 25);
  const sinal: Sinal = a.dias >= 21 && (a.lugar <= 10 || a.versoes >= 3) ? 'forte' : a.dias >= 60 || (a.dias >= 5 && (a.lugar <= 15 || a.versoes >= 2)) ? 'bom' : 'novo';
  return { nota, sinal };
}
export function pontuar(a: { dias: number; porDia: number; versoes: number }): { nota: number; sinal: Sinal } {
  const nota = Math.round(Math.min(a.dias / 90, 1) * 45 + Math.min(Math.log10(a.porDia + 1) / 4, 1) * 35 + Math.min((a.versoes - 1) / 5, 1) * 20);
  const sinal: Sinal = a.dias >= 30 && (a.porDia >= 300 || a.versoes >= 3) ? 'forte' : a.dias >= 14 && (a.porDia >= 60 || a.versoes >= 2 || a.dias >= 60) ? 'bom' : 'novo';
  return { nota, sinal };
}

const redes = (l: LinhaMeta[]) => [...new Set(l.flatMap((x) => x.publisher_platforms ?? []))].map((p) => p.toLowerCase()).filter((p) => /^(facebook|instagram|messenger|whatsapp|threads)$/.test(p));
/** junta as versões do mesmo anúncio, tira repetidos e põe na frente o que parece dar mais certo (no máximo 2 por empresa) */
export function organizar(linhas: LinhaMeta[], agora = Date.now(), maximo = 20): AnuncioVisto[] {
  const vistos = new Set<string>(), grupos = new Map<string, { l: LinhaMeta[]; texto: string; titulo: string }>();
  for (const x of linhas) {
    if (!x.id || vistos.has(x.id)) continue;
    vistos.add(x.id);
    const semCodigo = (s = '') => s.replace(/\{\{[^}]*\}\}/g, '').replace(/[ \t]+/g, ' ').trim();
    const texto = semCodigo(x.ad_creative_bodies?.find((b) => semCodigo(b).length > 5)), titulo = semCodigo(x.ad_creative_link_titles?.[0]) || semCodigo(x.ad_creative_link_descriptions?.[0]);
    if ((texto.length < 12 && titulo.length < 12) || !x.page_name) continue;
    const k = `${x.page_id ?? x.page_name}|${liso(texto || titulo).slice(0, 70)}`, g = grupos.get(k);
    if (g) g.l.push(x); else grupos.set(k, { l: [x], texto, titulo });
  }
  const out: AnuncioVisto[] = [];
  for (const g of grupos.values()) {
    // o mais antigo do grupo conta o tempo; o de maior alcance é o que abre
    const com = g.l.map((x) => ({ x, t: Date.parse(x.ad_delivery_start_time ?? '') })).filter((x) => Number.isFinite(x.t) && x.t <= agora + 864e5);
    if (!com.length) continue;
    const t = Math.min(...com.map((x) => x.t)), dias = Math.max(1, Math.round((agora - t) / 864e5)), alcance = g.l.reduce((s, x) => s + (Number(x.eu_total_reach) || 0), 0), porDia = Math.round(alcance / dias);
    const maior = g.l.reduce((a, b) => ((Number(b.eu_total_reach) || 0) > (Number(a.eu_total_reach) || 0) ? b : a));
    const lugar = Math.min(...g.l.map((x) => x.lugar ?? Infinity)), br = Number.isFinite(lugar), versoes = br ? g.l.reduce((s, x) => s + (x.copias ?? 1), 0) : g.l.length, deFoto = g.l.find((x) => x.foto) ?? maior;
    if (br) { out.push({ id: deFoto.id!, pagina: maior.page_name!.slice(0, 80), texto: g.texto.slice(0, 1200), titulo: g.titulo.slice(0, 160), inicio: new Date(t).toISOString().slice(0, 10), dias, alcance: 0, porDia: 0, versoes, lugar, midia: deFoto.midia, ...(deFoto.foto ? { foto: true } : {}), plataformas: redes(g.l), link: linkDoAnuncio(deFoto.id!), ...pontuarBrasil({ dias, versoes, lugar }) }); continue; }
    out.push({ id: maior.id!, pagina: maior.page_name!.slice(0, 80), texto: g.texto.slice(0, 1200), titulo: g.titulo.slice(0, 160), inicio: new Date(t).toISOString().slice(0, 10), dias, alcance, porDia, versoes: g.l.length,
      plataformas: redes(g.l), link: linkDoAnuncio(maior.id!), ...pontuar({ dias, porDia, versoes: g.l.length }) });
  }
  out.sort((a, b) => b.nota - a.nota || b.alcance - a.alcance);
  const por = new Map<string, number>();
  return out.filter((a) => { const n = (por.get(a.pagina) ?? 0) + 1; por.set(a.pagina, n); return n <= 2; }).slice(0, maximo);
}

export const gente = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',').replace(',0', '')} mi` : n >= 1e4 ? `${Math.round(n / 1000)} mil` : n.toLocaleString('pt-BR'));
export const tempoNoAr = (d: number) => (d < 45 ? `${d} ${d === 1 ? 'dia' : 'dias'}` : d < 365 ? `${Math.round(d / 30)} meses` : d < 548 ? '1 ano' : `${Math.round(d / 365)} anos`);
/** por que o Espião acha que está dando certo, em uma frase */
export function motivo(a: AnuncioVisto): string {
  if (a.sinal === 'novo') return 'Ainda é cedo: pode ser só um teste.';
  const p = [!!a.lugar && a.lugar <= 10 && `está entre os ${a.lugar <= 5 ? 5 : 10} mais vistos desta busca`, a.dias >= 30 && 'quase ninguém paga tanto tempo por um anúncio que não vende', a.versoes >= 3 && `a empresa já fez ${a.versoes} versões dele`, a.porDia >= 300 && `chega a ${gente(a.porDia)} pessoas por dia`].filter(Boolean) as string[];
  const t = p.slice(0, 2).join(' e '); return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : 'Continua no ar e alcançando gente.';
}

// ---------------- leitura de um anúncio sem IA ----------------
const SINAIS: [RegExp, string, string][] = [
  [/\?/, 'Começa ou conversa com uma pergunta: a pessoa responde na cabeça e continua lendo.', 'uma pergunta no começo'],
  [/gr[aá]tis|gratuit|sem custo|de borla|oferecemos|oferta de/i, 'Dá algo de graça: tira o medo do primeiro passo.', 'algo de graça para começar'],
  [/(r\$|€|\$)\s?\d|\d+\s?(€|reais|euros)/i, 'Mostra o preço: quem chama já sabe quanto custa.', 'o preço à mostra'],
  [/\d+\s?%|desconto|promo[cç]/i, 'Tem um desconto claro, fácil de entender em um segundo.', 'um desconto claro'],
  [/s[oó] hoje|[uú]ltim[ao]s?|vagas limitadas|at[eé] (dia|domingo|s[aá]bado|sexta|\d)|acaba|termina|por tempo limitado|corre/i, 'Tem prazo: dá motivo para agir agora, e não depois.', 'um prazo para decidir'],
  [/\d[\d.]*\s?(mil )?(clientes|alunos|pacientes|fam[ií]lias|pessoas|anos de)|estrelas|avalia[cç]|testemunho|depoimento/i, 'Mostra prova: outras pessoas já confiaram.', 'a prova de quem já comprou'],
  [/garantia|devolv|sem compromisso|sem fidelidade/i, 'Tira o risco com garantia ou sem compromisso.', 'uma garantia'],
  [/whats|mensagem|envie|clique|toque|agende|marque|reserve|saiba mais|compre|inscreva|fale con/i, 'Diz exatamente o que fazer em seguida.', 'um pedido claro no fim'],
];
const OFERTA = /[^.!?\n]*(?:(?:r\$|€)\s?\d|\d+\s?(?:%|€|reais|euros)|gr[aá]tis|gratuit|desconto|promo[cç]|sem custo|oferta)[^.!?\n]*[.!?]?/i;
export interface Empresa { nome: string; vende: string; cidade: string; sabe: string }
const semSimbolo = (s: string) => s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim();

/** só pelo texto, com regras: o suficiente para entender o anúncio. Com a inteligência ligada, a leitura é outra (services/espiao). */
export function lerAnuncio(texto: string, e: Empresa, de = 'Anúncio'): Omit<Analise, 'id' | 'quando'> {
  const t = texto.trim(), primeira = semSimbolo(t.split(/\n|(?<=[.!?])\s/).find((x) => semSimbolo(x).length > 5) ?? t).slice(0, 180);
  const porque = SINAIS.filter(([re]) => re.test(t)).map(([, d]) => d).slice(0, 4), oferta = semSimbolo(t.match(OFERTA)?.[0] ?? '').slice(0, 180);
  if (!porque.length) porque.push('Texto direto, sem oferta forte: aqui quem chama a atenção é a imagem ou o vídeo.');
  const v = e.vende ? (/^\p{Lu}\p{Ll}/u.test(e.vende) ? e.vende[0].toLowerCase() + e.vende.slice(1) : e.vende) : 'o que você vende', q = e.nome || 'a sua empresa', onde = e.cidade ? ` em ${e.cidade}` : '';
  return { de, gancho: primeira, oferta, porque, cuidado: 'Use a ideia, nunca o mesmo texto, a mesma imagem ou a marca deles.', ia: false, ideias: [
    { titulo: 'Pergunta que o cliente já faz', formato: 'foto', frase: `Procurando ${v}${onde}?`, legenda: `${q} atende você${onde}. Mande uma mensagem e tire a sua dúvida agora.`, cena: 'Foto real do seu trabalho, bem de perto e com luz de dia.' },
    { titulo: 'Como funciona em 3 passos', formato: 'carrossel', frase: 'É mais simples do que parece', legenda: `Veja como funciona com ${q}: 1) você chama, 2) a gente explica, 3) você decide.`, cena: 'Três imagens: a conversa, o serviço acontecendo e o resultado.' },
    { titulo: 'Bastidores de verdade', formato: 'video', frase: `Um dia com ${q}`, legenda: 'Quem vê como é feito confia mais. Quer saber mais? Chame no WhatsApp.', cena: 'Vídeo de 15 segundos no celular. Nos 3 primeiros, mostre o resultado; depois, como foi feito.' },
  ] };
}

const NEGOCIOS: [RegExp, string][] = [[/clinic|odonto|dentist|estetica/, 'a sua clínica'], [/pizzaria/, 'a sua pizzaria'], [/hamburg|lanch/, 'a sua lanchonete'], [/restaurant/, 'o seu restaurante'], [/confeit|doceria/, 'a sua confeitaria'], [/barbear/, 'a sua barbearia'], [/salao/, 'o seu salão'], [/academia/, 'a sua academia'], [/imobili/, 'a sua imobiliária'], [/oficina|mecanic/, 'a sua oficina'], [/pet ?shop/, 'o seu pet shop'], [/escola|curso/, 'a sua escola'], [/advog|contab|escritorio/, 'o seu escritório'], [/loja|boutique|moda/, 'a sua loja']];
export const seuNegocio = (ramo: string) => NEGOCIOS.find(([re]) => re.test(liso(ramo)))?.[1] ?? 'a sua empresa';
export const juntar = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);
/** a recomendação feita só com contas: o que os anúncios mais fortes têm em comum. Com a inteligência ligada, quem recomenda é ela. */
export function recomendar(v: Vistoria, e: Empresa, pedido: string): Omit<Analise, 'id' | 'quando'> {
  const bons = v.anuncios.filter((a) => a.sinal !== 'novo'), l = (bons.length >= 3 ? bons : v.anuncios).slice(0, 8), n = l.length;
  const conta = SINAIS.map(([re, d, nome]) => ({ d, nome, q: l.filter((a) => re.test(`${a.texto} ${a.titulo}`)).length })).filter((x) => x.q > 0 && (n < 3 || x.q >= Math.max(2, n * 0.3))).sort((a, b) => Number(a.nome === 'um pedido claro no fim') - Number(b.nome === 'um pedido claro no fim') || b.q - a.q).slice(0, 3);
  const midias = (['video', 'foto', 'carrossel'] as const).map((m) => ({ m, q: l.filter((a) => a.midia === m).length })).sort((a, b) => b.q - a.q), midia = midias[0].q ? midias[0].m : 'foto';
  const usa = conta.slice(0, 2).map((x) => x.nome), base = lerAnuncio([l[0]?.titulo, l[0]?.texto].filter(Boolean).join('\n') || 'Anúncio', { ...e, vende: v.termos[0] ?? e.vende }, 'O que está funcionando');
  const quem = n === 1 ? 'O anúncio mais forte' : `Dos ${n} mais fortes,`;
  return { ...base, de: v.termos[0] ?? pedido, oferta: '', gancho: base.gancho, porque: [...(midias[0].q ? [n === 1 ? `${quem} é ${FORMATO[midia].toLowerCase()}.` : `${quem} ${midias[0].q} ${midias[0].q === 1 ? `é ${FORMATO[midia].toLowerCase()}` : `são ${midia === 'carrossel' ? 'carrosséis' : `${FORMATO[midia].toLowerCase()}s`}`}.`] : []), ...conta.map((x) => (n === 1 ? x.d : `${x.d.replace(/\.$/, '')} (${x.q} de ${n}).`))].slice(0, 4),
    ideias: [...base.ideias].sort((a, b) => Number(b.formato === midia) - Number(a.formato === midia)),
    achado: { pedido, termos: v.termos, lidos: v.lidos, frase: `${midia === 'video' ? 'Um vídeo curto' : midia === 'carrossel' ? 'Um carrossel' : 'Uma foto'}${usa.length ? ` com ${juntar(usa)}` : ' simples e direta'}.`, base: l.slice(0, 3), ...(v.exemplo ? { exemplo: true } : {}), ...(v.fonte ? { fonte: v.fonte } : {}) } };
}
/** a ideia que a Jesse desenha sozinha: a primeira que é imagem */
export const ideiaDaArte = (l: Ideia[]): Ideia | undefined => l.find((i) => i.formato === 'foto') ?? l.find((i) => i.formato === 'carrossel');

/** número (preço, %, prazo em dinheiro) que a empresa nunca disse não entra na ideia: a frase sai */
export function semNumeroInventado(t: string, sabe: string): string {
  const conhece = new Set((sabe.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]0{1,2}$/, '').replace(/[.,]$/, '')));
  const bate = (f: string) => [...f.matchAll(/(?:r\$|€|us\$)\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:%|reais|euros|por cento)/gi)].every((m) => conhece.has((m[1] ?? m[2]).replace(/[.,]0{1,2}$/, '').replace(/[.,]$/, '')));
  return t.split(/(?<=[.!?\n])\s*/).filter(bate).join(' ').trim();
}
export const pedidoParaArte = (i: Ideia) => `${i.formato === 'carrossel' ? 'Crie um carrossel' : 'Crie uma arte'} para anúncio com a frase "${i.frase}". Cena: ${i.cena} Legenda: ${i.legenda}`.slice(0, 900);
export const ideiaEmTexto = (i: Ideia) => `${i.titulo} (${FORMATO[i.formato]})\nFrase: ${i.frase}\nLegenda: ${i.legenda}\n${i.formato === 'video' ? 'Como gravar' : 'Imagem'}: ${i.cena}`;

/** em que segundos olhar o vídeo: os 3 primeiros decidem, por isso têm mais quadros */
export function momentos(dur: number, n = 8): number[] {
  const d = Math.max(0.2, Math.min(dur, 90)), l = [0.1, 1, 2, 3].filter((x) => x < d - 0.1);
  if (!l.length) l.push(Math.min(0.1, d / 2));
  const resto = n - l.length, ini = l[l.length - 1];
  for (let i = 1; i <= resto && d - ini > 0.6; i++) l.push(Math.round((ini + ((d - 0.2 - ini) * i) / resto) * 10) / 10);
  return [...new Set(l)];
}
/** só para a demonstração: anúncios inventados, sempre marcados como exemplo */
export const exemploDeBusca = (nicho: string, termos: string[] = resumirPedido(nicho)): Vistoria => {
  const D = (n: number) => Math.round((Date.now() - n * 864e5) / 1000), t = termos[0] || limparNicho(nicho), ad = (id: string, p: string, dias: number, texto: string, fmt: string, copias = 1) => ({ ad_archive_id: id, page_id: p, page_name: `Empresa Exemplo ${p}`, start_date: D(dias), collation_count: copias, publisher_platform: ['FACEBOOK', 'INSTAGRAM'], snapshot: { display_format: fmt, body: { text: texto } } });
  return { nicho: limparNicho(nicho), termos: termos.length ? termos : [t], quando: new Date().toISOString(), lidos: 87, exemplo: true, fonte: 'brasil', anuncios: organizar([
    ad('901', 'A', 96, `Pensando em ${t}?\nA primeira avaliação é grátis e sem compromisso. Mais de 2.000 clientes já confiaram. Chame no WhatsApp.`, 'VIDEO', 5),
    ad('902', 'B', 41, `Você sabia que ${t} pode ser mais simples do que parece?\nVeja como funciona em 30 segundos. Toque em saiba mais e escolha o seu horário.`, 'VIDEO', 3),
    ad('903', 'C', 27, 'Atendimento com hora marcada e tudo explicado antes. Avaliação grátis esta semana. Chame no WhatsApp.', 'IMAGE', 2),
    ad('904', 'D', 4, '20% de desconto só até domingo. Últimas vagas.', 'IMAGE'),
  ].map((x, n) => doBrasil(x, n + 1))) };
};
