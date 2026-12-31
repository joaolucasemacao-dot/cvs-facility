// Achar clientes no Google Maps: tipos e a mensagem de apresentação. Puro.
import { ehCelular } from './telefone.ts';
import type { QuemEscreve } from './prospeccao.ts';
export interface Lugar { id: string; nome: string; endereco: string; telefone: string; /** celular: costuma ter WhatsApp */ zap: boolean; site: string; nota: number; avaliacoes: number; mapa: string; tipo: string; chamado?: boolean }
export interface BuscaMapa { quem: string; cidade: string; fonte: 'google' | 'aberto'; lugares: Lugar[]; proxima?: string }
export const linkDoMaps = (quem: string, cidade: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${quem} em ${cidade}`)}`;
/** quem dá para chamar no WhatsApp vem primeiro; depois quem tem telefone; dentro disso, os mais conhecidos */
export const ordenar = (l: Lugar[]) => [...l].sort((a, b) => Number(b.zap) - Number(a.zap) || Number(!!b.telefone) - Number(!!a.telefone) || b.avaliacoes - a.avaliacoes);
export const zapDe = (t: string) => ehCelular(t);
/** curta e honesta: quem é, o que faz e uma pergunta. {empresa} vira o nome de cada lugar */
export const mensagemPadraoMapa = (q: QuemEscreve) => `Olá, tudo bem? ${q.dono ? `Aqui é ${q.dono.split(' ')[0]}, da ${q.empresa}` : `Aqui é da ${q.empresa}`}${q.cidade ? `, de ${q.cidade}` : ''}. ${q.oferta ? `Trabalhamos com ${q.oferta}. ` : ''}Vi o contato de vocês ({empresa}) no mapa e acho que podemos ajudar. Posso te contar mais por aqui?`;
export const mensagemPara = (modelo: string, nome: string) => (/\{empresa\}/i.test(modelo) ? modelo.replace(/\{empresa\}/gi, () => nome) : modelo).trim();
