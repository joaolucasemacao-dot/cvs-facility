// Prepara o texto dos agentes para ser falado em português do Brasil (mesmas regras do serviço de voz em Python):
// R$ 1.234,56 → "mil duzentos e trinta e quatro reais e cinquenta e seis centavos"; 10/12 → "dez de dezembro"; 14h30 → "catorze e trinta".
// Módulo puro (navegador, worker e testes).

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const UNI = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CEM = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function ate999(n: number): string {
  if (n < 20) return UNI[n];
  if (n < 100) return DEZ[Math.floor(n / 10)] + (n % 10 ? ` e ${UNI[n % 10]}` : '');
  if (n === 100) return 'cem';
  return CEM[Math.floor(n / 100)] + (n % 100 ? ` e ${ate999(n % 100)}` : '');
}

/** Número inteiro por extenso (até trilhões). */
export function inteiroPorExtenso(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n < 1000) return ate999(n);
  const grupos: number[] = [];
  let x = n;
  while (x > 0) { grupos.push(x % 1000); x = Math.floor(x / 1000); }
  const nomes: [string, string][] = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões'], ['trilhão', 'trilhões']];
  const partes: string[] = [];
  for (let g = grupos.length - 1; g >= 0; g--) {
    const v = grupos[g];
    if (!v) continue;
    if (g === 0) partes.push(ate999(v));
    else if (g === 1) partes.push(v === 1 ? 'mil' : `${ate999(v)} mil`);
    else partes.push(`${ate999(v)} ${v === 1 ? nomes[g][0] : nomes[g][1]}`);
  }
  // "e" antes do último grupo quando ele é menor que 100 ou é centena redonda: "dois mil e quinhentos", "mil e vinte"
  const ultimo = grupos[0];
  if (partes.length > 1 && ultimo && (ultimo < 100 || ultimo % 100 === 0)) {
    const fim = partes.pop()!;
    return `${partes.join(' ')} e ${fim}`;
  }
  return partes.join(' ');
}

export function numeroPorExtenso(n: number): string {
  if (Number.isInteger(n)) return inteiroPorExtenso(n);
  const [i, d] = n.toFixed(2).replace(/0+$/, '').split('.');
  const dec = d.replace(/^0+/, '');
  return `${inteiroPorExtenso(Number(i))} vírgula ${d.startsWith('0') ? 'zero ' : ''}${inteiroPorExtenso(Number(dec))}`;
}

export function reaisPorExtenso(v: number): string {
  const reais = Math.floor(v + 1e-9);
  const cent = Math.round((v - reais) * 100);
  const r = reais ? `${inteiroPorExtenso(reais)}${reais % 1_000_000 === 0 && reais >= 1_000_000 ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}` : '';
  const c = cent ? `${inteiroPorExtenso(cent)} ${cent === 1 ? 'centavo' : 'centavos'}` : '';
  return [r, c].filter(Boolean).join(' e ') || 'zero reais';
}

const ORD = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono'];
const ORD_DEZ = ['', 'décimo', 'vigésimo', 'trigésimo', 'quadragésimo', 'quinquagésimo', 'sexagésimo', 'septuagésimo', 'octogésimo', 'nonagésimo'];
function ordinal(n: number): string {
  if (n < 10) return ORD[n];
  if (n < 100) return ORD_DEZ[Math.floor(n / 10)] + (n % 10 ? ` ${ORD[n % 10]}` : '');
  return inteiroPorExtenso(n);
}

/** Como os nomes dos agentes e siglas devem soar (o mesmo do serviço de voz). */
export const PRONUNCIA: Record<string, string> = {
  Joe: 'Djôu', Jesse: 'Djéssi', Milton: 'Míltom', Lex: 'Léks', Harvey: 'Rárvei', Sherlock: 'Xérloque', Hamilton: 'Rémilton',
  CVS: 'cê vê ésse', WhatsApp: 'uótzap', Whatsapp: 'uótzap', Instagram: 'instagrã', 'NFS-e': 'nota fiscal de serviço', 'NF-e': 'nota fiscal',
  CNPJ: 'cê ene pê jota', CPF: 'cê pê éfe', PIX: 'pix', Pix: 'pix', LGPD: 'lei geral de proteção de dados', CLT: 'cê éle tê', OAB: 'ó a bê',
  ISS: 'i ésse ésse', MEI: 'mei', 'e-mail': 'imeiu', online: 'onlaine',
};

const ABREV: [RegExp, string][] = [
  [/\bSr\./g, 'senhor'], [/\bSra\./g, 'senhora'], [/\bDr\./g, 'doutor'], [/\bDra\./g, 'doutora'], [/\bn[º°]/gi, 'número'],
  [/\betc\./g, 'etcétera'], [/\b[Ee]x\.:/g, 'por exemplo:'], [/\bart\./g, 'artigo'], [/\bArt\./g, 'Artigo'],
];

const FEMININO_PALAVRAS = new Set(`nota notas venda vendas reunião reuniões pessoa pessoas hora horas semana semanas consulta consultas vaga vagas
cobrança cobranças mensagem mensagens empresa empresas conta contas parcela parcelas vez vezes clínica clínicas avaliação avaliações tarefa tarefas
despesa despesas receita receitas foto fotos unidade unidades sessão sessões proposta propostas fatura faturas entrevista entrevistas
candidata candidatas funcionária funcionárias vendedora vendedoras postagem postagens publicação publicações noite noites tarde tardes
manhã manhãs etapa etapas oportunidade oportunidades cliente_ mil_`.split(/\s+/));
const FEM_EXC = new Set(['dia', 'dias', 'mapa', 'problema', 'problemas', 'sistema', 'programa', 'tema', 'clima', 'para']);
const fem = (p: string) => p.replace(/\bum\b/g, 'uma').replace(/\bdois\b/g, 'duas').replace(/entos\b/g, 'entas');

const numeroBr = (s: string): number => {
  s = s.trim();
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''));
  return Number(s);
};

export function limpar(texto: string): string {
  let t = texto.replace(/```[\s\S]*?```/g, ' ');
  t = t.replace(/https?:\/\/\S+/g, 'o link');
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  t = t.replace(/[*_#`>|]+/g, ' ');
  t = t.replace(/^\s*[-•·]\s+/gm, '');
  t = t.split('\n').map((l) => (!l.trim() || /[.!?…:;,]$/.test(l.trimEnd()) ? l : `${l.trimEnd()}.`)).join('\n');
  t = t.replace(/^\s*(\d+)[.)]\s+/gm, '$1. ');
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '');
  return t.replace(/[ \t]+/g, ' ').trim();
}

/** `soletrar`: escreve nomes e siglas como devem soar. É para o Kokoro; os serviços na nuvem já sabem ler "WhatsApp". */
export function normalizarFala(texto: string, soletrar = true): string {
  let t = limpar(texto);
  for (const [re, v] of ABREV) t = t.replace(re, v);
  t = t.replace(/R\$\s?(\d[\d.]*(?:,\d{1,2})?)\s?(mil|milhões|milhão)\b/g, (_, n: string, u: string) => `${numeroPorExtenso(numeroBr(n))} ${u}${u !== 'mil' ? ' de' : ''} reais`);
  t = t.replace(/R\$\s?(\d[\d.]*(?:,\d{1,2})?)/g, (_, n: string) => reaisPorExtenso(numeroBr(n)));
  t = t.replace(/(\d[\d.]*(?:,\d+)?)\s?%/g, (_, n: string) => `${numeroPorExtenso(numeroBr(n))} por cento`);
  t = t.replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (m, d: string, mes: string, ano?: string) => {
    const dd = Number(d), mm = Number(mes);
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return m;
    const dia = dd === 1 ? 'primeiro' : inteiroPorExtenso(dd);
    if (ano) return `${dia} de ${MESES[mm - 1]} de ${inteiroPorExtenso(Number(ano) + (ano.length === 2 ? 2000 : 0))}`;
    return `${dia} de ${MESES[mm - 1]}`;
  });
  const hora = (m: string, hs: string, ms?: string) => {
    const h = Number(hs), mi = Number(ms ?? 0);
    if (h > 23 || mi > 59) return m;
    if (h === 12 && !mi) return 'meio-dia';
    const base = h === 1 ? 'uma' : h === 2 ? 'duas' : inteiroPorExtenso(h);
    return mi ? `${base} e ${inteiroPorExtenso(mi)}` : `${base} ${h === 1 ? 'hora' : 'horas'}`;
  };
  t = t.replace(/\b(\d{1,2})[h:](\d{2})\b/g, (m, h: string, mi: string) => hora(m, h, mi));
  t = t.replace(/\b(\d{1,2})h\b/g, (m, h: string) => hora(m, h));
  t = t.replace(/\b(\d+)[ºo°](?=\s|$|[,.;!?])/g, (_, n: string) => ordinal(Number(n)));
  t = t.replace(/\b(\d+)ª/g, (_, n: string) => ordinal(Number(n)).replace(/o\b/g, 'a'));
  const fonte = t;
  t = t.replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b|\b\d+,\d+\b|\b\d+\b/g, (m: string, off: number) => {
    const palavras = numeroPorExtenso(numeroBr(m));
    const depois = (fonte.slice(off + m.length, off + m.length + 25).trimStart().split(' ')[0] ?? '').toLowerCase().replace(/[.,;:!?]/g, '');
    const antes = fonte.slice(Math.max(0, off - 8), off).toLowerCase();
    if (antes.includes('número')) return palavras;
    const ehFem = FEMININO_PALAVRAS.has(depois) || (!FEM_EXC.has(depois) && /^\p{L}*(ões|ção|ções|são|sões|gem|gens|dade|dades)$/u.test(depois));
    return ehFem ? fem(palavras) : palavras;
  });
  if (soletrar) for (const [k, v] of Object.entries(PRONUNCIA)) {
    t = t.replace(new RegExp(`(?<![\\p{L}\\d-])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d-])`, 'gu'), v);
  }
  t = t.replace(/\s+([,.!?;:])/g, '$1');
  return t.replace(/\s+/g, ' ').trim();
}

/** Divide em trechos que terminam em fim de frase (ou vírgula), sem cortar palavras. */
export function dividirFala(texto: string, limite = 220): string[] {
  const frases = texto.split(/(?<=[.!?…])\s+|\n+/);
  const partes: string[] = [];
  let atual = '';
  for (let f of frases.map((x) => x.trim())) {
    if (!f) continue;
    while (f.length > limite) {
      let corte = Math.max(f.lastIndexOf(', ', limite), f.lastIndexOf('; ', limite));
      if (corte < limite / 3) corte = f.lastIndexOf(' ', limite);
      if (corte <= 0) corte = limite;
      if (atual) { partes.push(atual); atual = ''; }
      partes.push(f.slice(0, corte + 1).trim());
      f = f.slice(corte + 1).trim();
    }
    if (atual && atual.length + f.length + 1 > limite) { partes.push(atual); atual = f; } else atual = `${atual} ${f}`.trim();
  }
  if (atual) partes.push(atual);
  return partes;
}
