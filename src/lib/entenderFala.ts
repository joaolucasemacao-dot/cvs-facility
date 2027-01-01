// Entende por regras o que o dono falou (sem IA): números falados, horários, preços, pagamento, endereço, jeito de falar, ordens.
// Puro, para testar. Com a IA ligada, isto serve de apoio; sem ela, é o que preenche a ficha.
import { rx } from './rx.ts';
import { fichaDaFala, type FichaId, type Objetivo, type Preco, type Tom } from './atendimento.ts';

export interface FalaEntendida {
  texto: string; nome: string; endereco: string; horario: { abre?: string; fecha?: string; dias?: number[] };
  ficha: Partial<Record<FichaId, string>>; faq: { pergunta: string; resposta: string }[];
  preco: Preco | ''; tom: Tom | ''; objetivo: Objetivo | ''; emojis: boolean | null; duracao: number;
}

// ---------------- números falados → algarismos ----------------
const U: Record<string, number> = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, três: 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 };
const D: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
const C: Record<string, number> = { cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, duzentas: 200, trezentas: 300, quatrocentas: 400, quinhentas: 500, seiscentas: 600, setecentas: 700, oitocentas: 800, novecentas: 900 };
const NUM = [...Object.keys(U), ...Object.keys(D), ...Object.keys(C), 'mil'].sort((a, b) => b.length - a.length).join('|');
const SEQ = rx(`(?<![\\p{L}\\d])(?:${NUM})(?:(?:\\s+e)?\\s+(?:${NUM}))*(?![\\p{L}])`, 'giu');
function valor(s: string): string {
  const p = s.toLowerCase().split(/\s+/);
  const out: number[] = [];
  let total = 0, atual = 0, ultimo = Infinity, aberto = false, ligado = false;
  const solta = () => { if (aberto) out.push(total + atual); total = 0; atual = 0; ultimo = Infinity; aberto = false; };
  for (const w of p) {
    if (w === 'e') { ligado = true; continue; }
    if (w === 'mil') { total += (atual || 1) * 1000; atual = 0; ultimo = 1000; aberto = true; ligado = false; continue; }
    const v = U[w] ?? D[w] ?? C[w], ordem = w in C ? 100 : w in D ? 10 : 1;
    // "vinte cinco" ou "nove sete" não formam um número só
    if (aberto && (ordem >= ultimo || (ordem === 1 && ultimo === 10 && v > 9) || (!ligado && ultimo !== 1000))) solta();
    atual += v; ultimo = ordem; aberto = true; ligado = false;
  }
  solta();
  return out.join(' e ');
}
export function algarismos(t: string): string {
  return t.replace(SEQ, (m, pos: number) => {
    // "um", "uma" sozinhos são artigo, menos antes de hora
    if (/^(um|uma)$/i.test(m) && !/^\s+(horas?|da tarde|da manh[aã])\b/i.test(t.slice(pos + m.length))) return m;
    return valor(m);
  });
}

// As expressões rodam no texto sem acento (mesmo comprimento), e o que é devolvido sai do texto original: assim o \b funciona com "manhã", "às", "até".
const liso = (s: string) => Array.from(s.normalize('NFC'), (c) => { const x = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return x.length === c.length ? x : c; }).join('');
type G = (string | undefined)[] & { index: number; fim: number };
function casar(re: RegExp, t: string): G[] {
  return [...liso(t).matchAll(new RegExp(re.source, 'gdu'))].map((m) => { const g = m.indices!.map((x) => (x ? t.slice(x[0], x[1]) : undefined)) as G; g.index = m.index; g.fim = m.index + m[0].length; return g; });
}
const um = (re: RegExp, t: string): G | undefined => casar(re, t)[0];
const tem = (re: RegExp, t: string) => re.test(liso(t));
function trocar(re: RegExp, t: string, f: (g: G) => string): string { let o = '', k = 0; for (const g of casar(re, t)) { o += t.slice(k, g.index) + f(g); k = g.fim; } return o + t.slice(k); }
const maiuscula = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** "9 da manhã até as 7 da noite" → "9h às 19h"; "meio-dia" → "12h"; "8 e meia" → "8:30" */
function horas(t: string): string {
  t = trocar(/\bmeio[- ]dia( e meia)?\b/, t, (g) => (g[1] ? '12:30' : '12h'));
  t = trocar(/\bmeia[- ]noite\b/, t, () => '24h');
  t = trocar(/\b(\d{1,2})(?:h| ?horas?)? e meia\b(?! hora)/, t, (g) => (/hora/i.test(g[0]!) ? `${g[1]}h30` : Number(g[1]) <= 23 ? `${g[1]}:30` : g[0]!));
  t = trocar(/\b(\d{1,2})(?:[:h](\d{2}))?(?:h| ?horas?)? da (manha|tarde|noite)\b/, t, (g) => { const n = Number(g[1]) + (/tarde|noite/i.test(g[3]!) && Number(g[1]) < 12 ? 12 : 0); return g[2] ? `${n}:${g[2]}` : `${n}h`; });
  return trocar(/\b(?:ate (?:as|a)|ate|ao|a|as) (?=\d{1,2}(?:h|:\d\d))/, t, (g) => (tem(/^a $/, g[0]!) ? g[0]! : 'às '));
}

// ---------------- frases (o ditado do celular vem sem ponto nenhum) ----------------
const COMECO = new RegExp(`[,;]?\\s+(?=(?:(?:e|ah|ai|mas|tambem|entao),?\\s+)*(?:${[
  '(?:a gente|nos|eu)(?: nao)? (?:atend|abr|aceit|fic|entreg|parcel|funcion|trabalh|faz|faco|cobr)\\w*', 'atendemos', 'abrimos', 'abro', 'atendo', 'funcionamos', 'ficamos', 'entregamos', 'parcelamos', 'aceit[aoe]\\w* (?:pix|cartao|dinheiro|todos)',
  '(?:ele |ela |o joe )?(?:nunca|jamais|tem que|nao pode)', 'quero que', '(?:se|quando) (?:o cliente|a cliente|alguem|a pessoa|pergunt\\w+|pedirem|reclam\\w+)', 'sempre que', 'toda vez', 'em toda (?:resposta|mensagem)',
  '(?:o|nosso|meu) (?:horario|endereco)', '(?:pode|podem|da pra|da para) (?:pagar|parcelar)', '(?:as )?formas? de pagamento', 'cada (?:corte|atendimento|sessao|consulta|aula)', '(?:demora|dura|leva) (?:mais ou menos|cerca|em media|uns|umas|\\d)', '(?:para|pra) (?:remarcar|cancelar|desmarcar)', 'a taxa de entrega', '(?:domingo|segunda)(?: e (?:domingo|segunda))? (?:fechado|nao)', 'fica na',
].join('|')})\\b)`);
export function pontuar(t: string): string {
  let x = t.normalize('NFC').replace(/\s+/g, ' ').trim();
  const pontos = (x.match(/[.!?](\s|$)/g) ?? []).length;
  if (x.split(' ').length / Math.max(1, pontos) > 28) {
    let o = '', k = 0;
    for (const g of casar(COMECO, x)) { const antes = x.slice(k, g.index); if (tem(/(?:^|\s)(?:e|ah|ai|mas|tambem|entao|ele|ela|joe|que|nao|a gente|nos|eu|se|quando)$/, antes) || antes.split(' ').length < 3) continue; o += `${antes}. `; k = g.fim; }
    x = o + x.slice(k);
  }
  // tira a muleta do começo ("Oi, então,", "ah, e") e põe maiúscula
  return x.split(/(?<=[.!?])\s+/).map((f) => maiuscula(f.replace(/^(?:(?:oi|ol[aá]|olha|bom|ent[aã]o|ah|a[ií]|e|tipo|n[eé]|assim|mas)[,.]?\s+)+(?=\S)/i, ''))).filter((f) => /[\p{L}\d]{2}/u.test(f)).join(' ');
}
const lista = (t: string) => t.split(/(?<=[.!?])\s+/).map((f) => f.trim()).filter(Boolean);

// ---------------- horário ----------------
const DIA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const UMDIA = `(?:${DIA.join('|')})s?(?:-feiras?)?`, VARIOS = `${UMDIA}(?:(?:\\s*,\\s*|\\s+e\\s+(?:de |no |na |aos? )?|\\s*,\\s*e\\s+)${UMDIA})*`;
const quais = (f: string) => [...liso(f).matchAll(new RegExp(`\\b(${DIA.join('|')})`, 'g'))].map((m) => DIA.indexOf(m[1]));
export function horarioDaFala(t: string): { abre?: string; fecha?: string; dias?: number[] } {
  const r: { abre?: string; fecha?: string; dias?: number[] } = {};
  const faixas = casar(/\b(?:das|de|abr\w+ as|a partir das)\s+(\d{1,2})(?:[:h](\d{2}))?(?:h| ?horas)?\s*(?:e fech\w+ )?(?:as|ate as|ate|a|ao)\s+(\d{1,2})(?:[:h](\d{2}))?(?:h| ?horas)?\b(?!\s*(?:reais|min|vezes|dias|anos|de))/, t);
  const hh = (n: number, m = 0) => (n >= 24 ? '23:59' : `${String(n).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  for (const g of faixas) {
    const a = Number(g[1]); let b = Number(g[3]);
    if (b <= a && b + 12 > a && b < 12) b += 12;
    if (a > 23 || b > 24) continue;
    const fim = b <= a ? '23:59' : hh(b, Number(g[4] ?? 0)); // passa da meia-noite: vai até o fim do dia
    if (!r.abre) { r.abre = hh(a, Number(g[2] ?? 0)); r.fecha = fim; } else if (fim > r.fecha! && hh(a) >= r.fecha!) r.fecha = fim; // manhã e tarde
  }
  const abre = new Set<number>(), fecha = new Set<number>();
  for (const cru of lista(t)) {
    let f = liso(cru);
    const tira = (re: RegExp) => { f = f.replace(re, (_, d: string) => { quais(d).forEach((x) => fecha.add(x)); return ' . '; }); };
    tira(new RegExp(`\\b(${VARIOS})\\s*(?:,\\s*)?(?:a gente |nos |eu )?(?:e folga|e fechad\\w*|fechad\\w*|fechamos|(?:nao |nem )(?:abr|atend|funcion|trabalh|tem)\\w*)`, 'g'));
    tira(new RegExp(`\\b(?:nao (?:abr|atend|funcion|trabalh)\\w*|menos|exceto|so nao|fechad\\w*|fechamos|folga)\\s+(?:de |no |na |nas |nos |aos? |as )?(${VARIOS})`, 'g'));
    if (!/\b(atend|abr|funcion|aberto|horario|trabalh|das \d|expediente)/.test(f)) continue;
    if (/\b(todos os dias|todo dia|de domingo a domingo|todo santo dia|a semana toda)\b/.test(f)) [0, 1, 2, 3, 4, 5, 6].forEach((x) => abre.add(x));
    f = f.replace(new RegExp(`\\b(${UMDIA})\\s+(?:a|ate|ate o)\\s+(${UMDIA})`, 'g'), (_, a: string, b: string) => { const [i, j] = [quais(a)[0], quais(b)[0]]; for (let k = i, n = 0; n < 7; n++, k = (k + 1) % 7) { abre.add(k); if (k === j) break; } return ' '; });
    for (const g of f.matchAll(new RegExp(`\\b${VARIOS}`, 'g'))) quais(g[0]).forEach((x) => abre.add(x));
  }
  if (!abre.size && fecha.size) [0, 1, 2, 3, 4, 5, 6].forEach((x) => abre.add(x));
  const dias = [...abre].filter((x) => !fecha.has(x)).sort((a, b) => a - b);
  if (dias.length) r.dias = dias;
  return r;
}

// ---------------- preços ----------------
const GASTO = /\b(aluguel|salarios?|ganha|recebe|conta|luz|internet|fornecedor|gast\w*|despesas?|pago|faturamento|faturo|taxa|frete|entrega|acima|abaixo|mais de|menos de|desconto|numero|sinal|multa)\b/;
/** "compro luvas", "a gente paga 100 de internet": gasto do dono (e não "quem compra 2 paga…") */
export const COMPRA = /^(?:(?:e|mas|tambem|ai|entao|todo mes|por mes|eu|nos|a gente(?! (?:compra|gasta|paga|assina)))\s+)*(?:compr(?:o|amos|a)|gast(?:o|amos|a)|pag(?:o|amos)|assin(?:o|amos)|a gente (?:compra|gasta|paga|assina))\b/;
const reais = (v: string) => { const n = Number(v.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); return `R$ ${n.toLocaleString('pt-BR', Number.isInteger(n) ? {} : { minimumFractionDigits: 2 })}`; };
const UNIDADE = 'litros?|ml|kg|quilos?|gramas?|g|pecas|pedacos|pessoas|fatias|sabores|unidades|metros|cm|min\\w*|horas?|h|x|vezes|%|por cento|anos?|dias|km|meses|sessoes|aulas';
const VERBO = '(?:custa|custam|e|esta|ta|fica|ficam|fica em|sai|saem|sai por|saem por|por|cobro|cobramos|vale|comeca em|comecam em|a partir de|em torno de|:|=)';
export function precosDaFala(t: string): string[] {
  const out: string[] = [];
  const poe = (item: string, prefixo: string, v: string) => {
    item = trocar(/^(?:(?:e|mais|entao|ai|o|a|os|as|um|uma|pelo|pela|no|na|do|da|tambem|cada|so|ja)\s+)+/, item.trim(), () => '').replace(/[\s,]+$/, '').trim();
    if (!/\p{L}{2}/u.test(item) || item.split(' ').length > 8 || tem(/^(isso|ele|ela|preco|valor|tudo|media de|hoje|aqui)$/, item) || tem(GASTO, item)) return;
    item = maiuscula(item);
    if (!out.some((x) => liso(x.split(':')[0]) === liso(item))) out.push(`${item}: ${prefixo}${reais(v)}`);
  };
  for (const f of lista(t)) {
    if (!tem(/r\$|\breais\b|\breal\b|\bcusta|\bsai por|\bcobr/, f)) continue;
    // o que a empresa COMPRA nunca é preço de venda
    if (tem(COMPRA, f)) continue;
    let inicio = 0, aoContrario = false; // "45 reais no corte e 30 na barba"
    for (const m of casar(rx(`(?:(?<!\\p{L})(${VERBO})\\s+)?(?:(a partir de|de)\\s+)?(r\\$\\s*)?(?<![\\d:])\\b(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{2})?|\\d+(?:,\\d{1,2})?)\\b(?!:)(?:\\s*(reais|real)\\b)?(?!\\s*(?:${UNIDADE})\\b)(?!h)`), f)) {
      if (!m[1] && !m[3] && !m[5] && !m[2] && !(aoContrario && tem(/^\s+(?:n|pel)[oa]s?\s/, f.slice(m.fim)))) { if (!tem(new RegExp(`^\\s*(?:${UNIDADE})\\b`), f.slice(m.fim))) inicio = m.fim; continue; }
      let antes = f.slice(inicio, m.index);
      // volta só até a última vírgula, "e o…", hora ou número solto
      const corte = casar(/[;:]|,\s|\d[\dh:]*\s+(?!(?:litros?|ml|kg|quilos?|gramas?|pecas|pedacos|pessoas|fatias|sabores|unidades|metros|cm|sessoes|aulas)\b)|\b(?:e|mais) (?=[oa]s? )/, antes).at(-1);
      if (corte) antes = antes.slice(corte.fim);
      const verbo = um(/\b(?:cobr\w+|vend\w+|faz\w*|faco|ofere\w+|precos? d[oae]s?|valor(?:es)? d[oae]s?|temos|tem) (?!.*\b(?:cobr\w+|vend\w+|faz\w*|faco|ofere\w+|temos) )/, antes);
      if (verbo) antes = antes.slice(verbo.fim);
      const artigo = casar(/(?:^|\s)[oa]s? /, antes).at(-1);
      if (artigo && !tem(/\b(com|e|sem|para|pra)$/, antes.slice(0, artigo.index))) antes = antes.slice(artigo.fim);
      const sobra = um(/\s(?:depende|que|mas|varia|vai|comeca|custa|sai|fica|esta|ta|e|por)\b.*$/, antes);
      if (sobra) antes = antes.slice(0, sobra.index);
      const aPartir = tem(/a partir|comeca/, `${m[1] ?? ''} ${m[2] ?? ''}`) ? 'a partir de ' : '';
      if (/\p{L}{2}/u.test(trocar(/\b(?:cobr\w+|[oa]s?|e)\b/, antes, () => ''))) poe(antes, aPartir, m[4]!);
      else { const depois = um(/^\s*(?:reais\s+)?(?:(?:pel|n|d)?[oa]s?)\s+([^,.;\d]{3,40}?)(?=\s+e\s+\d|[,.;]|\s+e\s|$)/, f.slice(m.fim)); if (depois) { poe(depois[1]!, aPartir, m[4]!); aoContrario = true; inicio = m.fim + depois.fim; continue; } }
      inicio = m.fim;
    }
  }
  return out;
}

// ---------------- tudo junto ----------------
export function entenderFala(cru: string): FalaEntendida {
  cru = cru.normalize('NFC');
  let t = trocar(/\b(segunda|terca|quarta|quinta|sexta)-feiras?\b/, cru, (g) => g[1]!);
  t = trocar(/\b(segunda|terca|quarta|quinta|sexta)\s*-\s*(?=(?:sexta|sabado|domingo)\b)/, t, (g) => `${g[1]} a `);
  const texto = pontuar(horas(algarismos(t)));
  const fr = lista(texto);
  const ficha = fichaDaFala(texto);
  const precos = precosDaFala(texto);
  if (precos.length) {
    const oque = fr.filter((f) => tem(/\b(vendemos|oferecemos|fazemos|trabalhamos com|faco|a gente (faz|vende|trabalha com))\b/, f) && !/\d/.test(f));
    ficha.servicos = [...precos, ...oque].join('\n');
  }
  let endereco = um(/\b((?:rua|avenida|av\.?|praca|alameda|travessa|estrada|rodovia|shopping|galeria)\s[^.!?;]{4,110})/, texto)?.[1] ?? '';
  const ate = um(/,?\s+(?:e )?(?:a gente|nos|eu|atend\w+|abr[eiao]\w*|o horario|aceita|das \d|de (?:segunda|terca|quarta)|todos os dias|a \w+ (?:custa|e \d))\b/, endereco);
  if (ate) endereco = endereco.slice(0, ate.index);
  endereco = maiuscula(trocar(/,?\s*numero\s+/, endereco, () => ', ').trim().replace(/[,\s]+$/, ''));
  if (!/\d|shopping|galeria|pra[cç]a/i.test(endereco) && endereco.split(' ').length > 9) endereco = '';
  let nome = um(/\b(?:se chama|chama-se|nome da (?:minha |nossa )?(?:empresa|loja|clinica|pizzaria|barbearia) e)\s+(?:[ao]\s+)?([^,.!?;]{2,60})/, cru)?.[1] ?? '';
  if (!nome) nome = cru.match(/(?:[Ss]omos|[Aa] gente é|[Aa]qui é|[Ss]ou d[ao])\s+(?:[ao]\s+)?((?:\p{Lu}[\p{L}'’&]*)(?:\s+(?:d[aeo]s?|e|&|\p{Lu}[\p{L}'’&]*))*)/u)?.[1] ?? '';
  const fimNome = um(/\s+(?:fica|e a|e o|e nos|a gente|nos|que|eu|em|na|no|la|aqui|somos|e)\b/, nome);
  if (fimNome) nome = nome.slice(0, fimNome.index);
  const faq = fr.map((f) => um(/^(?:se|quando)\s+(?:o cliente |a cliente |alguem |a pessoa |eles? |elas? )?pergunt\w+\s+(.{3,90}?),?\s+(?:(?:voce|ele|ela|o joe|e|pra|para|pode|deve|tem que)\s+)*(?:fal[ae]r?|dizer|diz|diga|responder?|responda|explic\w+)\s+(?:que\s+)?(.{3,300})$/, f)).filter((m) => !!m)
    .map((m) => ({ pergunta: `${maiuscula(m![1]!).replace(/^Se /, '').replace(/^./, (c) => c.toUpperCase()).replace(/[.?]*$/, '')}?`, resposta: maiuscula(m![2]!) }));
  const jeito = fr.filter((f) => tem(/\b(joe|atend\w*|fal[ae]\w*|respond\w*|jeito|tom|estilo|linguagem|mensage\w*|tem que ser|ele|ela)\b/, f)).join(' ');
  const tom: Tom | '' = tem(/descontraid|divertid|engracad|brincalh|zoeira|\bgiria|irreverent|humorad/, jeito) && !tem(/\b(sem|nada de|nao use) (muita )?giria/, jeito) ? 'divertido'
    : tem(/\b(profissional|formal|serio|elegante|sofisticad\w)\b/, jeito) ? 'profissional' : tem(/amigav|amigo|carinh|acolhed|simpatic|educad|atencios|gentil|informal/, jeito) ? 'amigo' : '';
  const emojis = tem(/\b(sem|nada de|nao (?:us\w+|coloc\w+|bot\w+|pode usar|pode ter|quero|mand\w*))(?: nenhum| muito| esses)? emojis?/, texto) ? false : tem(/emoji/, texto) ? true : null;
  const preco: Preco | '' = tem(/\b(?:nao|nunca) (?:pode |deve |e pra |e para )?(?:fal|diz|dig|pass|inform)\w* (?:o |os |nenhum |de )?(?:precos?|valor(?:es)?)\b(?! d[oae])|\bprecos? (?:e )?(?:so|somente|apenas) (?:na|pra|para)/, texto) ? 'reuniao'
    : tem(/(?:so|apenas) (?:uma |um )?(?:base|nocao|ideia|media) (?:de|do) (?:preco|valor)/, texto) ? 'ideia' : tem(/(?<!nao |nunca )\b(?:pode|deve|tem que|quero que|passem?) (?:\w+ )?(?:fal\w* |diz\w* |pass\w* |inform\w* )?(?:o |os |todos os )?(?:precos?|valor(?:es)?)\b/, texto) ? 'falar' : '';
  let duracao = 0;
  const m = um(/\b(?:dura\w*|demora\w*|leva\w*|cada (?:\w+ ){1,3}?(?:e|de|tem))\s+(?:mais ou menos |cerca de |em media |em torno de |uns |umas |quase |ate |por volta de |de )*(?:(\d{1,3})\s*min|(\d{1,2})[:h]30|(\d{1,2}|uma?)\s*horas?( e meia)?|(meia hora))/, texto);
  if (m) duracao = m[1] ? Number(m[1]) : m[5] ? 30 : m[2] ? Number(m[2]) * 60 + 30 : (Number(m[3]) || 1) * 60 + (m[4] ? 30 : 0);
  if (duracao < 10 || duracao > 480) duracao = 0;
  const objetivo: Objetivo | '' = tem(/\b(marcar|agendar|horario marcado|hora marcada|agendamento)\b/, texto) ? 'agendar' : tem(/\b(fechar (?:a |o )?(?:venda|pedido)|delivery|fazer o pedido|pedidos? pelo|entregamos|a gente entrega)\b/, texto) ? 'vender' : '';
  return { texto, nome: nome.trim(), endereco, horario: horarioDaFala(texto), ficha, faq, preco, tom, objetivo, emojis, duracao };
}
