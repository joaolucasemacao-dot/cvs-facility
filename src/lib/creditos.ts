// Créditos de IA (app e servidor usam a mesma conta). 1 crédito = US$ 0,001: perto de 1 resposta do Joe.
// A revenda diz quanto quer pagar por mês em dólar; o cliente recebe um pouco menos (a folga protege quem paga a conta).
export const CREDITO_US = 0.001;
export const MARGEM_PADRAO = 20;
export const creditosDe = (us: number) => Math.round(us / CREDITO_US);
/** o que o cliente recebe: o valor pago menos a folga, arredondado para baixo de 100 em 100 */
export function creditosDoCliente(custoUS: number, margem = MARGEM_PADRAO): number {
  const c = creditosDe(Math.max(0, custoUS) * (1 - Math.min(90, Math.max(0, margem)) / 100));
  return c >= 1000 ? Math.floor(c / 100) * 100 : c;
}
/** quanto cada coisa gasta, em média (medido no uso; serve só para dar noção) */
export const GASTO_MEDIO = { resposta: 1, arte: 13, busca: 60, mensagem: 1 } as const;
export const numero = (n: number) => Math.round(n).toLocaleString('pt-BR');
export interface Saldo { total: number; usados: number; restam: number; renova: string; pedido: string | null; extra: number }
/** 'ok' até 80%, 'pouco' de 80% até acabar, 'acabou' no fim */
export const nivelDe = (s: Pick<Saldo, 'total' | 'usados'>): 'ok' | 'pouco' | 'acabou' => (s.usados >= s.total ? 'acabou' : s.usados >= s.total * 0.8 ? 'pouco' : 'ok');
