// Negociar com fornecedor: os textos (honestos: sem inventar proposta de concorrente) e quem tem o melhor preço. Puro.
import type { Compra, Fornecedor } from '../store/types';
const v = (n: number) => `R$ ${n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const quem = (e: string) => (e ? ` Aqui é da ${e}.` : '');
export const pedidoDesconto = (item: string, preco: number, empresa: string) => `Oi! Tudo bem?${quem(empresa)}\nEstamos revendo os gastos do mês e queremos continuar com vocês em ${item}. Hoje pagamos ${v(preco)} por mês.\nQual é o melhor preço que vocês conseguem fazer? Se ajudar, podemos falar de pagamento à vista ou de um prazo maior.`;
export const pedidoPreco = (item: string, empresa: string) => `Oi! Tudo bem?${quem(empresa)}\nEstamos cotando ${item} para comprar todo mês. Pode me passar o preço, o prazo de entrega e as formas de pagamento?\nVamos fechar esta semana.`;
export const precoDe = (o: Fornecedor) => o.novo ?? o.preco;
export const melhorOferta = (c: Pick<Compra, 'opcoes'>): Fornecedor | undefined => c.opcoes.filter((o) => (precoDe(o) ?? 0) > 0).sort((a, b) => precoDe(a)! - precoDe(b)! || Number(!!b.atual) - Number(!!a.atual))[0];
