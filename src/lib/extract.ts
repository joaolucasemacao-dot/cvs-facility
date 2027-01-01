// Extração determinística (modo demonstração) de receitas e despesas faladas. Módulo puro — testável.
import { rx } from './rx.ts';
import type { Transaction, TxCategory } from '../store/types';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const EXPENSE_CATEGORIES: TxCategory[] = [
  'Aluguel', 'Folha de pagamento', 'Pró-labore', 'Impostos', 'Fornecedores', 'Marketing', 'Software e assinaturas',
  'Água, luz e internet', 'Equipamentos', 'Transporte', 'Serviços profissionais', 'Taxas bancárias', 'Outras despesas',
];
export const INCOME_CATEGORIES: TxCategory[] = ['Vendas de serviços', 'Vendas de produtos', 'Outras receitas'];

export interface ExtractedTx {
  tipo: 'receita' | 'despesa';
  descricao: string;
  categoria: TxCategory;
  valor: number;
  recorrencia: Transaction['recurrence'];
  dia_vencimento: number | null;
  precisa_confirmar: boolean;
  /** já foi pago/recebido (lançamentos únicos); a pagar/receber = false */
  ja_pago?: boolean;
}

// ----------------------------- extração -----------------------------
const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const CAT_KEYWORDS: [RegExp, TxCategory][] = [
  [/aluguel|condominio|iptu/, 'Aluguel'],
  [/salario|folha|funcionari|colaborador|recepcionista|vale[- ]?(transporte|refeicao|alimentacao)|beneficio|fgts|inss|13o|decimo terceiro|ferias/, 'Folha de pagamento'],
  [/pro[- ]?labore|retirada/, 'Pró-labore'],
  [/imposto|\bdas\b|simples nacional|\biss\b|darf|tributo|guia/, 'Impostos'],
  [/fornecedor|material|insumo|estoque|mercadoria|produto/, 'Fornecedores'],
  [/contador|contadora|contabil|advogad|consultor|servico de limpeza|faxina|diarista|seguranca/, 'Serviços profissionais'],
  [/marketing|anuncio|trafego|instagram|google ads|propaganda|panfleto/, 'Marketing'],
  [/sistema|software|assinatura|\bapp\b|aplicativo|plataforma|licenca|nuvem/, 'Software e assinaturas'],
  [/\bluz\b|energia|agua|internet|telefone|celular|\bgas\b/, 'Água, luz e internet'],
  [/equipamento|maquina|computador|notebook|cadeira|movel|moveis|manutencao/, 'Equipamentos'],
  [/gasolina|combustivel|uber|transporte|estacionamento|frete|motoboy/, 'Transporte'],
  [/tarifa|banco|maquininha|taxa|iof|anuidade|cesta de servicos|juros/, 'Taxas bancárias'],
];

// ---- números por extenso: "quatro mil e quinhentos" → 4500 ----
const UNID: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30,
  quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200,
  trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600,
  setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
};
const NUM_WORD = `(?:${Object.keys(UNID).join('|')}|mil|\\d+(?:[.,]\\d+)*)`;
const SEQ = new RegExp(`\\b${NUM_WORD}(?:\\s+(?:e\\s+)?${NUM_WORD})*\\b`, 'g');

/** Troca sequências de números falados por dígitos (mantém o resto do texto). */
export function numerosPorExtenso(texto: string): string {
  const base = strip(texto);
  // trabalha no texto sem acento, mas devolve o original fora dos números
  let out = '';
  let last = 0;
  for (const m of base.matchAll(SEQ)) {
    const words = m[0].split(/\s+/).filter((w) => w !== 'e');
    if (words.every((w) => /^\d/.test(w))) continue; // só dígitos: deixa como está
    if (words.length === 1 && (words[0] === 'um' || words[0] === 'uma')) continue; // "um computador"
    let total = 0, grupo = 0, ok = true;
    for (const w of words) {
      if (w === 'mil') { total += (grupo || 1) * 1000; grupo = 0; }
      else if (UNID[w] !== undefined) grupo += UNID[w];
      else if (/^\d/.test(w)) { const n = Number(w.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); if (Number.isFinite(n)) grupo += n; else ok = false; }
      else ok = false;
    }
    if (!ok) continue;
    total += grupo;
    out += texto.slice(last, m.index) + String(total);
    last = (m.index ?? 0) + m[0].length;
  }
  return out + texto.slice(last);
}

function parseAmount(raw: string): number {
  const t = strip(raw).replace(/r\$\s*/g, '');
  const m = t.match(/(\d+(?:[.,]\d+)*)\s*(mil)?(?:\s*e\s*(\d+))?/);
  if (!m) return 0;
  let n = m[1];
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
  else n = n.replace(',', '.');
  let v = Number(n) || 0;
  if (m[2]) v = v * 1000 + (m[3] ? Number(m[3]) : 0);
  return round2(v);
}

const VERBO = '(?:gastei|paguei|comprei|recebi|vendi|pago|pagamos|gasto|gastamos|tenho|temos|tem|vou|vamos|preciso|precisamos|devo|faturei|entrou|entraram|caiu|saiu|sai|custa|custou|a |o |os |as )';

export function demoExtract(text: string): ExtractedTx[] {
  const clauses = numerosPorExtenso(text)
    .split(rx(`(?<!\\d)[.;\\n]|[.;\\n](?!\\d)|,(?!\\d)|\\btambem\\b|(?<!\\bmil)\\s+e\\s+(?=(?:r\\$\\s*)?\\d|${VERBO})`, 'i'))
    .flatMap((s) => s.split(/(?<=\d(?:\s*mil)?(?:\s+(?:reais|real|contos?|pila))?)\s+e\s+(?=[a-zà-ú][^,;.]*\d)/i)) // "internet 99,90 e luz 210": são dois
    .map((s) => s.trim())
    .filter((s) => s.length > 3)
    // "Paguei 3.200 de aluguel, todo mês": o pedaço sem valor complementa o anterior
    .reduce<string[]>((acc, cl) => {
      if (!acc.length || /\d/.test(cl)) acc.push(cl);
      // só completa se for curtinho ou disser quando; outro assunto não entra no nome do gasto
      else if (cl.split(/\s+/).length <= 4 || (cl.split(/\s+/).length <= 9 && /todo m|todos os m|mensal|por m[eê]s|semana|por ano|venc|fixo|ontem|hoje|amanh/i.test(cl))) acc[acc.length - 1] += ` ${cl}`;
      return acc;
    }, []);
  const hoje = new Date().getDate();
  const out: ExtractedTx[] = [];
  for (const c of clauses) {
    const t = strip(c);
    // "12 cadeiras por 300 reais": o valor é o que tem cara de dinheiro, não o primeiro número
    const numeros = [...c.matchAll(/(r\$\s*)?\d+(?:[.,]\d+)*(?:\s*(mil)\b)?(?:\s*e\s*\d+)?(?:\s*(reais|real|contos?|pila)\b)?/gi)];
    const money = numeros.find((m) => /r\$|reais|real|mil|conto|pila/i.test(m[0])) ?? numeros.find((m) => /\b(por|deu|custou|foi|valor de|total de)\s*$/.test(t.slice(0, m.index))) ?? numeros.find((m) => Number(m[0].replace(/\D/g, '')) >= 10 && !/\bdia\s*$/.test(t.slice(0, m.index))) ?? numeros[0];
    if (!money || (!/r\$|reais|real|mil|conto|pila/i.test(money[0]) && Number(money[0].replace(/\D/g, '')) < 10)) continue;
    if (/^\s*dia\s+\d/.test(t.slice(Math.max(0, (money.index ?? 0) - 4)))) continue; // "dia 20" não é valor
    const valor = parseAmount(money[0]);
    if (!valor) continue;
    const isIncome = /receb|entrou|entraram|caiu na conta|fatur|vend|ganhei|ganho|cliente pag/.test(t);
    const cat: TxCategory = isIncome
      ? (/produto|mercadoria|revenda/.test(t) ? 'Vendas de produtos' : /rendimento|juros|reembolso|estorno/.test(t) ? 'Outras receitas' : 'Vendas de serviços')
      : CAT_KEYWORDS.find(([re]) => re.test(t))?.[1] ?? 'Outras despesas';
    const recorrencia: Transaction['recurrence'] = /todo mes|todos os meses|mensal|por mes|ao mes|fixo|mensalidade/.test(t)
      ? 'mensal' : /toda semana|semanal|por semana/.test(t) ? 'semanal' : /por ano|anual|ao ano/.test(t) ? 'anual' : 'unica';
    const dia = t.match(/dia\s+(\d{1,2})/);
    const futuro = /\bvou\b|\bvamos\b|vence|a pagar|a receber|tenho que|temos que|preciso|precisamos|\bdevo\b|falta|vai (cair|entrar|vencer)|amanha|semana que vem|mes que vem/.test(t);
    const passado = /paguei|gastei|comprei|recebi|vendi|faturei|entrou|entraram|caiu|saiu|custou|pagamos|gastamos|ontem|hoje|anteontem/.test(t);
    const pago = recorrencia !== 'unica' ? true : futuro ? false : passado ? true : !(dia && Number(dia[1]) > hoje);
    const desc = c
      .replace(money[0], ' ')
      .replace(/\b(eu|a gente|n[oó]s)\s+/gi, ' ')
      .replace(/\b(vou|vamos|tenho que|temos que|preciso|precisamos)\s+(pagar|receber|gastar)\b/gi, ' ')
      .replace(/(?<![\p{L}\d])(todo m[eê]s|todos os meses|por m[eê]s|ao m[eê]s|mensal|mensalmente|toda semana|por semana|semanal|por ano|ao ano|anual|dia\s+\d{1,2}|que vence|vence|ontem|hoje|anteontem|amanh[aã]|reais|real|conto|pila|paguei|gastei|comprei|recebi|vendi|faturei|entrou|caiu|custou|custa|gasto|pago|pagamos|gastamos|tenho|temos|tem|[eé]|s[aã]o|foi|tamb[eé]m|mais ou menos|uns|umas|cerca|fixo|r\$)(?![\p{L}\d])/giu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^((de|da|do|com|o|a|os|as|no|na|em|por|pra|para|e|um|uma)\s+)+/i, '')
      .replace(/(\s+(de|da|do|com|o|a|no|na|em|por|pra|para|e))+$/i, '')
      .replace(/[,.;:]+$/, '')
      .trim();
    out.push({
      tipo: isIncome ? 'receita' : 'despesa',
      descricao: desc ? desc.charAt(0).toUpperCase() + desc.slice(1, 60) : cat,
      categoria: cat,
      valor,
      recorrencia,
      dia_vencimento: dia ? Math.min(31, Number(dia[1])) : null,
      precisa_confirmar: !desc,
      ja_pago: pago,
    });
  }
  return out;
}


/** Categoria provável de um lançamento (usada também na importação de extrato). */
export function categorize(text: string, type: 'receita' | 'despesa'): TxCategory {
  const t = strip(text);
  if (type === 'receita') return /produto|mercadoria|revenda/.test(t) ? 'Vendas de produtos' : /rendimento|juros|reembolso|estorno|resgate/.test(t) ? 'Outras receitas' : 'Vendas de serviços';
  return CAT_KEYWORDS.find(([re]) => re.test(t))?.[1] ?? 'Outras despesas';
}
