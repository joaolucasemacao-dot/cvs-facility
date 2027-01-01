// Calculadora da revenda: quantos créditos cada coisa gasta, quanto isso custa de verdade e quanto cobrar. Puro.
// Os tamanhos (tokens) são a média medida nas instruções do próprio aplicativo; o preço vem da tabela oficial (lib/precos).
import { CREDITO_US, creditosDoCliente, MARGEM_PADRAO } from './creditos.ts';
import { custoUS } from './precos.ts';

export type Motor = 'haiku' | 'sonnet' | 'opus';
export const MOTORES: Record<Motor, { nome: string; modelo: string; /** o Haiku conta o mesmo texto com mais tokens */ k: number }> = { haiku: { nome: 'Econômico', modelo: 'claude-haiku-5-5', k: 1.3 }, sonnet: { nome: 'Equilíbrio', modelo: 'claude-sonnet-5-5', k: 1 }, opus: { nome: 'Máximo', modelo: 'claude-opus-5-5', k: 1 } };
export interface Acao { id: string; nome: string; quem: string; um: string; entrada: number; saida: number; /** imagens do Muse e buscas na internet: US$ 0,01 cada */ extras: number; /** por mês, nos três tamanhos de empresa */ usos: [number, number, number] }
export const ACOES: Acao[] = [
  { id: 'resposta', nome: 'Resposta no WhatsApp', quem: 'joe', um: 'resposta', entrada: 6500, saida: 200, extras: 0, usos: [600, 2500, 8000] },
  { id: 'site', nome: 'Site criado ou refeito', quem: 'mac', um: 'site', entrada: 12000, saida: 3600, extras: 0, usos: [1, 2, 4] },
  { id: 'arte', nome: 'Arte com imagem nova', quem: 'mac', um: 'arte', entrada: 12000, saida: 1800, extras: 1, usos: [12, 30, 60] },
  { id: 'carrossel', nome: 'Carrossel de 5 imagens', quem: 'mac', um: 'carrossel', entrada: 15000, saida: 2600, extras: 5, usos: [2, 6, 12] },
  { id: 'busca', nome: 'Busca de 20 clientes', quem: 'sherlock', um: 'busca', entrada: 42000, saida: 6000, extras: 5, usos: [4, 10, 24] },
  { id: 'anuncios', nome: 'Pesquisa do Espião', quem: 'espiao', um: 'pesquisa', entrada: 14000, saida: 2400, extras: 0, usos: [4, 8, 20] },
  { id: 'roteiro', nome: 'Roteiro de vídeo', quem: 'mac', um: 'roteiro', entrada: 1800, saida: 420, extras: 0, usos: [4, 8, 16] },
  { id: 'nota', nome: 'Nota fiscal', quem: 'hamilton', um: 'nota', entrada: 4200, saida: 250, extras: 0, usos: [20, 80, 300] },
  { id: 'dinheiro', nome: 'Lançamento por áudio', quem: 'finn', um: 'áudio', entrada: 4000, saida: 260, extras: 0, usos: [20, 60, 150] },
  { id: 'agenda', nome: 'Pedido de agenda', quem: 'op', um: 'pedido', entrada: 3900, saida: 220, extras: 0, usos: [20, 60, 150] },
  { id: 'contrato', nome: 'Contrato ou consulta', quem: 'harvey', um: 'contrato', entrada: 6000, saida: 1600, extras: 0, usos: [2, 6, 20] },
  { id: 'vaga', nome: 'Vaga ou currículo', quem: 'sherlock', um: 'vaga', entrada: 5000, saida: 600, extras: 0, usos: [2, 10, 40] },
];
export const TAMANHOS = ['Pequena', 'Média', 'Grande'] as const;
export const custoDaAcao = (a: Acao, m: Motor): number => { const x = MOTORES[m]; return custoUS({ modelo: x.modelo, entrada: a.entrada * x.k, saida: a.saida * x.k, cache_lido: 0, cache_criado: 0 }) + a.extras * 0.01; };
/** nunca diz "0 crédito" para algo que custa */
export const creditosDaAcao = (a: Acao, m: Motor): number => Math.max(1, Math.round(custoDaAcao(a, m) / CREDITO_US));
export type Usos = Record<string, number>;
export const usosDe = (t: 0 | 1 | 2, agentes?: string[]): Usos => Object.fromEntries(ACOES.map((a) => [a.id, !agentes || agentes.includes(a.quem) ? a.usos[t] : 0]));
export interface Conta { /** de uma empresa, por mês */ us: number; creditos: number; /** o plano em dólar que dá conta disso com a folga */ plano: number; fixoUS: number; totalUS: number; totalBRL: number; lucroBRL: number; margem: number; minimoBRL: number }
/** tudo de uma vez: o que gasta, o que você paga e o que sobra */
export function calcular(p: { usos: Usos; motor: Motor; empresas: number; fixoUS: number; cotacao: number; precoBRL: number; folga?: number }): Conta {
  const us = ACOES.reduce((t, a) => t + Math.max(0, p.usos[a.id] || 0) * custoDaAcao(a, p.motor), 0), creditos = Math.ceil(us / CREDITO_US), folga = p.folga ?? MARGEM_PADRAO, n = Math.max(1, Math.round(p.empresas) || 1);
  let plano = Math.ceil(us / (1 - Math.min(90, folga) / 100)); while (creditos && creditosDoCliente(plano, folga) < creditos) plano++;
  const fixo = Math.max(0, p.fixoUS) / n, totalUS = us + fixo, totalBRL = totalUS * p.cotacao, lucro = p.precoBRL - totalBRL;
  return { us, creditos, plano, fixoUS: fixo, totalUS, totalBRL, lucroBRL: lucro, margem: p.precoBRL > 0 ? lucro / p.precoBRL : 0, minimoBRL: Math.ceil((totalBRL * 3) / 10) * 10 };
}
