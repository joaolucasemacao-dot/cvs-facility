// Extração determinística (modo demonstração) de receitas e despesas faladas. Módulo puro — testável.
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
}

// ----------------------------- extração -----------------------------
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const CAT_KEYWORDS: [RegExp, TxCategory][] = [
  [/aluguel|condominio|iptu/, 'Aluguel'],
  [/salario|folha|funcionari|colaborador|vale|beneficio|fgts|inss/, 'Folha de pagamento'],
  [/pro[- ]?labore|retirada/, 'Pró-labore'],
  [/imposto|das\b|simples|iss\b|darf|tributo|contador.*guia/, 'Impostos'],
  [/fornecedor|material|insumo|estoque|mercadoria|produto/, 'Fornecedores'],
  [/marketing|anuncio|trafego|instagram|google ads|propaganda|panfleto/, 'Marketing'],
  [/sistema|software|assinatura|app|aplicativo|plataforma|licenca|nuvem/, 'Software e assinaturas'],
  [/luz|energia|agua|internet|telefone|celular|gas\b/, 'Água, luz e internet'],
  [/equipamento|maquina|computador|cadeira|movel|manutencao/, 'Equipamentos'],
  [/gasolina|combustivel|uber|transporte|estacionamento|frete|motoboy/, 'Transporte'],
  [/contador|contabil|advogad|consultor|limpeza|seguranca/, 'Serviços profissionais'],
  [/tarifa|banco|maquininha|taxa|iof|anuidade|cesta de servicos|juros/, 'Taxas bancárias'],
];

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

export function demoExtract(text: string): ExtractedTx[] {
  const clauses = text
    .split(/(?<!\d)[.;\n]|[.;\n](?!\d)|,(?!\d)|\be (?:tambem |tem |pago |a |o )|\btambem\b|(?<!\bmil)\s+e\s+(?=(?:r\$\s*)?\d)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 3)
    // "Paguei 3.200 de aluguel, todo mês": o pedaço sem valor complementa o anterior
    .reduce<string[]>((acc, cl) => {
      if (acc.length && !/\d/.test(cl)) acc[acc.length - 1] += ` ${cl}`;
      else acc.push(cl);
      return acc;
    }, []);
  const out: ExtractedTx[] = [];
  for (const c of clauses) {
    const t = strip(c);
    const money = c.match(/(r\$\s*)?\d+(?:[.,]\d+)*\s*(mil)?(?:\s*e\s*\d+)?\s*(reais|conto)?/i);
    if (!money || (!/r\$|reais|mil|conto/i.test(money[0]) && Number(money[0].replace(/\D/g, '')) < 10)) continue;
    const valor = parseAmount(money[0]);
    if (!valor) continue;
    const isIncome = /receb|entra|fatur|vend|ganho|cliente paga/.test(t);
    const cat: TxCategory = isIncome
      ? (/produto|mercadoria|revenda/.test(t) ? 'Vendas de produtos' : /rendimento|juros|reembolso/.test(t) ? 'Outras receitas' : 'Vendas de serviços')
      : CAT_KEYWORDS.find(([re]) => re.test(t))?.[1] ?? 'Outras despesas';
    const recorrencia: Transaction['recurrence'] = /todo mes|mensal|por mes|fixo|mensalidade/.test(t)
      ? 'mensal' : /toda semana|semanal|por semana/.test(t) ? 'semanal' : /por ano|anual/.test(t) ? 'anual' : 'unica';
    const dia = t.match(/dia\s+(\d{1,2})/);
    const desc = c
      .replace(money[0], '')
      .replace(/\b(eu|a gente|nos|n[oó]s)\s+(pago|pagamos|gasto|gastamos|tenho|temos|recebo|recebemos)\b/gi, '')
      .replace(/\b(todo m[eê]s|todos os meses|por m[eê]s|mensal|mensalmente|toda semana|por semana|semanal|por ano|anual|dia\s+\d{1,2}|que vence|vence|ontem|hoje|anteontem|reais|real|conto|paguei|gastei|comprei|recebi|gasto|pago|tamb[eé]m|mais ou menos|uns|umas|cerca)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^((de|da|do|com|o|a|os|as|no|na|em|por|pra|para|e)\s+)+/i, '')
      .replace(/(\s+(de|da|do|com|o|a|no|na|em|por|pra|para|e))+$/i, '')
      .trim();
    out.push({
      tipo: isIncome ? 'receita' : 'despesa',
      descricao: desc ? desc.charAt(0).toUpperCase() + desc.slice(1, 60) : cat,
      categoria: cat,
      valor,
      recorrencia,
      dia_vencimento: dia ? Math.min(31, Number(dia[1])) : null,
      precisa_confirmar: !desc,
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
