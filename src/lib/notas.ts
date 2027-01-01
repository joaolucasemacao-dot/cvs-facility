// Hamilton: junta tudo que foi recebido e ainda não tem nota, de onde vier (vendas, cobranças do Joe, extrato do banco),
// sem repetir, e diz o que falta em cada um. Só contas: nada aqui emite nota.
import type { Charge, FiscalCustomer, FiscalService, Invoice, PendingSale, Transaction } from '../store/types';
import { limpaDocumento, isValidDocument } from './validators.ts';

const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const so = (s = '') => s.replace(/\D/g, '');
/** os 8 números finais: o mesmo telefone com ou sem 55, com ou sem o 9 */
const fim = (s = '') => so(s).slice(-8);

export type Origem = 'venda' | 'cobranca' | 'banco';
export type Falta = 'cliente' | 'documento' | 'servico' | 'valor';
export interface SemNota {
  id: string; origem: Origem; nome: string; fone: string; valor: number; dia: string; descricao: string;
  customerId?: string; serviceId?: string; documento: string; falta: Falta[];
  /** já vem marcada para emitir? entrada do banco só quando o nome é de um cliente conhecido */
  marcada: boolean;
}

/** "PIX RECEBIDO - MARIA ALVES COSTA 12345" → "Maria Alves Costa" */
export function nomeDoPix(texto: string): string {
  const t = liso(texto);
  if (!/\b(pix|ted|doc|transf|transferencia|deposito|recebid\w*|credito)\b/.test(t)) return '';
  const resto = t.replace(/\b(pix|ted|doc|transf\w*|transferencia|recebid\w*|recebimento|credito|deposito|enviad\w*|de|qr|code|qrcode|chave|cp|cpf|cnpj|banco|nu|pagamentos|pagamento|sa|ltda|me|em|conta|via|entre|contas|rem|remetente|inter|itau|bradesco|santander|caixa|brasil|c6|nubank)\b/g, ' ').replace(/\b[a-z]?\d\w*\b/g, ' ').replace(/\s+/g, ' ').trim();
  const p = resto.split(' ').filter((x) => x.length > 1);
  return p.length >= 2 ? p.slice(0, 6).map((x) => (/^(da|do|das|dos|e)$/.test(x) ? x : x[0].toUpperCase() + x.slice(1))).join(' ') : '';
}

export function acharCliente(clientes: FiscalCustomer[], nome: string, fone = '', documento = ''): FiscalCustomer | undefined {
  const d = limpaDocumento(documento), f = fim(fone), n = liso(nome);
  return (d && clientes.find((c) => limpaDocumento(c.document) === d)) || (f.length === 8 && clientes.find((c) => fim(c.phone) === f)) || (n.length > 2 && clientes.find((c) => liso(c.name) === n)) || undefined;
}

const dias = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 864e5;
const perto = (a: { valor: number; dia: string }, b: { valor: number; dia: string }, d = 3) => Math.abs(a.valor - b.valor) < 0.005 && dias(a.dia, b.dia) <= d;

export interface DadosNotas { sales: PendingSale[]; invoices: Invoice[]; charges: Charge[]; transactions: Transaction[]; customers: FiscalCustomer[]; services: FiscalService[]; ignoradas?: string[]; donos?: string[]; desde?: string }

export function semNota(d: DadosNotas): SemNota[] {
  const viva = (i?: Invoice) => !!i && !['rascunho', 'rejeitada', 'cancelada'].includes(i.status);
  const fora = new Set(d.ignoradas ?? []), unico = d.services.length === 1 ? d.services[0].id : undefined;
  const monta = (x: Omit<SemNota, 'falta' | 'documento' | 'marcada'> & { marcada?: boolean }): SemNota => {
    const c = d.customers.find((y) => y.id === x.customerId), documento = limpaDocumento(c?.document), falta: Falta[] = [];
    if (!x.nome.trim()) falta.push('cliente'); if (!isValidDocument(documento) && !c?.semDocumento) falta.push('documento');
    if (!x.serviceId || !d.services.some((s) => s.id === x.serviceId)) falta.push('servico'); if (!(x.valor > 0)) falta.push('valor');
    return { ...x, documento, falta, marcada: x.marcada ?? true };
  };
  const out: SemNota[] = [];
  for (const s of d.sales) {
    if (viva(d.invoices.find((i) => i.id === s.invoiceId)) || d.invoices.some((i) => i.saleId === s.id && viva(i))) continue;
    const c = d.customers.find((x) => x.id === s.customerId);
    out.push(monta({ id: `v:${s.id}`, origem: 'venda', nome: c?.name ?? '', fone: c?.phone ?? '', valor: s.amount, dia: s.date, descricao: s.description, customerId: c?.id, serviceId: s.serviceId }));
  }
  // o que já virou nota ou venda não aparece de novo por outro caminho
  const jaTem = [...out.map((o) => ({ valor: o.valor, dia: o.dia })), ...d.invoices.filter(viva).map((i) => ({ valor: i.amount, dia: i.competence }))];
  const usados = new Set<number>();
  const repetida = (x: { valor: number; dia: string }, janela: number) => { const k = jaTem.findIndex((j, n) => !usados.has(n) && perto(j, x, janela)); if (k >= 0) usados.add(k); return k >= 0; };
  const daCobranca = new Set([...d.sales.map((s) => s.origem), ...d.invoices.map((i) => i.saleId)].filter(Boolean) as string[]);
  for (const c of d.charges) {
    const id = `c:${c.id}`, dia = c.pagaEm ?? c.due; if (c.status !== 'paga' || fora.has(id) || daCobranca.has(id) || (d.desde && dia < d.desde)) continue;
    const cli = acharCliente(d.customers, c.customer, c.phone);
    const s = d.services.find((x) => liso(c.description).includes(liso(x.name)) || liso(x.name).includes(liso(c.description) || '\0'))?.id ?? unico;
    out.push(monta({ id, origem: 'cobranca', nome: c.customer, fone: c.phone, valor: c.amount, dia, descricao: c.description, customerId: cli?.id, serviceId: s })); jaTem.push({ valor: c.amount, dia });
  }
  const donos = (d.donos ?? []).map(liso).filter((x) => x.length > 4);
  for (const t of d.transactions) {
    const id = `b:${t.id}`; if (t.type !== 'receita' || t.status !== 'pago' || t.source === 'hamilton' || fora.has(id) || daCobranca.has(id) || (d.desde && t.date < d.desde)) continue;
    if (/\b(rendimento|rendeu|estorno|emprestimo|resgate|aplicacao|cashback|saldo|juros|antecipacao)\b/.test(liso(t.description))) continue;
    const nome = nomeDoPix(t.description); if (donos.some((x) => nome && (liso(nome).includes(x) || x.includes(liso(nome))))) continue;
    if (repetida({ valor: t.amount, dia: t.date }, 4)) continue;
    const cli = acharCliente(d.customers, nome);
    out.push(monta({ id, origem: 'banco', nome, fone: cli?.phone ?? '', valor: t.amount, dia: t.date, descricao: '', customerId: cli?.id, serviceId: unico, marcada: !!cli }));
  }
  return out.sort((a, b) => b.dia.localeCompare(a.dia));
}

export const resumoSemNota = (l: SemNota[]) => { const m = l.filter((x) => x.marcada), ok = m.filter((x) => !x.falta.length); return { prontas: ok.length, valor: ok.reduce((a, x) => a + x.valor, 0), falta: m.length - ok.length, total: l.length }; };
