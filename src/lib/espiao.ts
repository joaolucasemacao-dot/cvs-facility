// Espião: transforma o que a Biblioteca de Anúncios da Meta entrega em "o que está dando certo", e lê um anúncio sem IA.
// Puro: servidor, app e testes usam o mesmo código. A Meta não mostra o gasto; os sinais são tempo no ar, alcance e número de versões.
export type Sinal = 'forte' | 'bom' | 'novo';
export interface AnuncioVisto {
  id: string; pagina: string; texto: string; titulo: string; inicio: string; dias: number;
  /** pessoas alcançadas na União Europeia (0 = a Meta não informou) */
  alcance: number; porDia: number; versoes: number; plataformas: string[]; link: string; nota: number; sinal: Sinal;
}
export interface Vistoria { nicho: string; termos: string[]; quando: string; lidos: number; anuncios: AnuncioVisto[]; exemplo?: boolean }
export type FormatoIdeia = 'foto' | 'video' | 'carrossel';
export interface Ideia { titulo: string; formato: FormatoIdeia; frase: string; legenda: string; cena: string }
export interface Analise { id: string; quando: string; de: string; gancho: string; oferta: string; porque: string[]; cuidado: string; ideias: Ideia[]; ia: boolean }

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

export interface LinhaMeta { id?: string; page_id?: string; page_name?: string; ad_creative_bodies?: string[]; ad_creative_link_titles?: string[]; ad_creative_link_descriptions?: string[]; ad_delivery_start_time?: string; ad_delivery_stop_time?: string; eu_total_reach?: number; publisher_platforms?: string[] }

/** o endereço público do anúncio. Nunca usamos o ad_snapshot_url da API, para não espalhar um endereço ligado à chave. */
export const linkDoAnuncio = (id: string) => `https://www.facebook.com/ads/library/?id=${encodeURIComponent(id)}`;
/** a biblioteca pública, já no ramo e nos anúncios do Brasil. `ha` = no ar há pelo menos tantos dias (quem paga há meses é porque vende) */
export function linkDaBiblioteca(nicho: string, ha = 0, agora = Date.now()): string {
  const q = new URLSearchParams({ active_status: 'active', ad_type: 'all', country: 'BR', q: limparNicho(nicho), search_type: 'keyword_unordered', media_type: 'all', 'sort_data[mode]': 'total_impressions', 'sort_data[direction]': 'desc' });
  if (ha) q.set('start_date[max]', new Date(agora - ha * 864e5).toISOString().slice(0, 10));
  return `https://www.facebook.com/ads/library/?${q}`;
}

export function pontuar(a: { dias: number; porDia: number; versoes: number }): { nota: number; sinal: Sinal } {
  const nota = Math.round(Math.min(a.dias / 90, 1) * 45 + Math.min(Math.log10(a.porDia + 1) / 4, 1) * 35 + Math.min((a.versoes - 1) / 5, 1) * 20);
  const sinal: Sinal = a.dias >= 30 && (a.porDia >= 300 || a.versoes >= 3) ? 'forte' : a.dias >= 14 && (a.porDia >= 60 || a.versoes >= 2 || a.dias >= 60) ? 'bom' : 'novo';
  return { nota, sinal };
}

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
    out.push({ id: maior.id!, pagina: maior.page_name!.slice(0, 80), texto: g.texto.slice(0, 1200), titulo: g.titulo.slice(0, 160), inicio: new Date(t).toISOString().slice(0, 10), dias, alcance, porDia, versoes: g.l.length,
      plataformas: [...new Set(g.l.flatMap((x) => x.publisher_platforms ?? []))].map((p) => p.toLowerCase()).filter((p) => /^(facebook|instagram|messenger|whatsapp|threads)$/.test(p)), link: linkDoAnuncio(maior.id!), ...pontuar({ dias, porDia, versoes: g.l.length }) });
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
  const p = [a.dias >= 30 && 'quase ninguém paga tanto tempo por um anúncio que não vende', a.versoes >= 3 && `a empresa já fez ${a.versoes} versões dele`, a.porDia >= 300 && `chega a ${gente(a.porDia)} pessoas por dia`].filter(Boolean) as string[];
  const t = p.slice(0, 2).join(' e '); return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : 'Continua no ar e alcançando gente.';
}

// ---------------- leitura de um anúncio sem IA ----------------
const SINAIS: [RegExp, string][] = [
  [/\?/, 'Começa ou conversa com uma pergunta: a pessoa responde na cabeça e continua lendo.'],
  [/gr[aá]tis|gratuit|sem custo|de borla|oferecemos|oferta de/i, 'Dá algo de graça: tira o medo do primeiro passo.'],
  [/(r\$|€|\$)\s?\d|\d+\s?(€|reais|euros)/i, 'Mostra o preço: quem chama já sabe quanto custa.'],
  [/\d+\s?%|desconto|promo[cç]/i, 'Tem um desconto claro, fácil de entender em um segundo.'],
  [/s[oó] hoje|[uú]ltim[ao]s?|vagas limitadas|at[eé] (dia|domingo|s[aá]bado|sexta|\d)|acaba|termina|por tempo limitado|corre/i, 'Tem prazo: dá motivo para agir agora, e não depois.'],
  [/\d[\d.]*\s?(mil )?(clientes|alunos|pacientes|fam[ií]lias|pessoas|anos de)|estrelas|avalia[cç]|testemunho|depoimento/i, 'Mostra prova: outras pessoas já confiaram.'],
  [/garantia|devolv|sem compromisso|sem fidelidade/i, 'Tira o risco com garantia ou sem compromisso.'],
  [/whats|mensagem|envie|clique|toque|agende|marque|reserve|saiba mais|compre|inscreva|fale con/i, 'Diz exatamente o que fazer em seguida.'],
];
const OFERTA = /[^.!?\n]*(?:(?:r\$|€)\s?\d|\d+\s?(?:%|€|reais|euros)|gr[aá]tis|gratuit|desconto|promo[cç]|sem custo|oferta)[^.!?\n]*[.!?]?/i;
export interface Empresa { nome: string; vende: string; cidade: string; sabe: string }
const semSimbolo = (s: string) => s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim();

/** só pelo texto, com regras: o suficiente para entender o anúncio. Com a inteligência ligada, a leitura é outra (services/espiao). */
export function lerAnuncio(texto: string, e: Empresa, de = 'Anúncio'): Omit<Analise, 'id' | 'quando'> {
  const t = texto.trim(), primeira = semSimbolo(t.split(/\n|(?<=[.!?])\s/).find((x) => semSimbolo(x).length > 5) ?? t).slice(0, 180);
  const porque = SINAIS.filter(([re]) => re.test(t)).map(([, d]) => d).slice(0, 4), oferta = semSimbolo(t.match(OFERTA)?.[0] ?? '').slice(0, 180);
  if (!porque.length) porque.push('Texto direto, sem oferta forte: aqui quem chama a atenção é a imagem ou o vídeo.');
  const v = e.vende || 'o que você vende', q = e.nome || 'a sua empresa', onde = e.cidade ? ` em ${e.cidade}` : '';
  return { de, gancho: primeira, oferta, porque, cuidado: 'Use a ideia, nunca o mesmo texto, a mesma imagem ou a marca deles.', ia: false, ideias: [
    { titulo: 'Pergunta que o cliente já faz', formato: 'foto', frase: `Procurando ${v}${onde}?`, legenda: `${q} atende você${onde}. Mande uma mensagem e tire a sua dúvida agora.`, cena: `Foto real do seu trabalho com ${v}, bem de perto e com luz de dia.` },
    { titulo: 'Como funciona em 3 passos', formato: 'carrossel', frase: 'É mais simples do que parece', legenda: `Veja como funciona com ${q}: 1) você chama, 2) a gente explica, 3) você decide.`, cena: 'Três imagens: a conversa, o serviço acontecendo e o resultado.' },
    { titulo: 'Bastidores de verdade', formato: 'video', frase: `Um dia com ${q}`, legenda: 'Quem vê como é feito confia mais. Quer saber mais? Chame no WhatsApp.', cena: 'Vídeo de 15 segundos no celular. Nos 3 primeiros, mostre o resultado; depois, como foi feito.' },
  ] };
}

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
const D = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
/** só para a demonstração: anúncios inventados, sempre marcados como exemplo */
export const exemploDeBusca = (nicho: string): Vistoria => ({ nicho, termos: termosDe(nicho), quando: new Date().toISOString(), lidos: 214, exemplo: true, anuncios: organizar([
  ...[52000, 41000, 30500, 18000, 9000].map((r, i) => ({ id: `90${i}`, page_id: '1', page_name: 'Empresa Exemplo A', ad_creative_bodies: ['Ainda está a adiar?\nA primeira avaliação é gratuita e sem compromisso. Mais de 2.000 clientes já confiaram. Marque pelo WhatsApp.'], ad_delivery_start_time: D(96 - i * 9), eu_total_reach: r, publisher_platforms: ['FACEBOOK', 'INSTAGRAM'] })),
  { id: '910', page_id: '2', page_name: 'Empresa Exemplo B', ad_creative_bodies: ['Veja a diferença em 30 segundos. Toque em saiba mais e escolha o seu horário.'], ad_delivery_start_time: D(33), eu_total_reach: 8200, publisher_platforms: ['INSTAGRAM'] },
  { id: '920', page_id: '3', page_name: 'Empresa Exemplo C', ad_creative_bodies: ['20% de desconto só até domingo. Últimas vagas.'], ad_delivery_start_time: D(4), eu_total_reach: 900, publisher_platforms: ['FACEBOOK'] },
]) });
