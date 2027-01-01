// "Conte como é a empresa" → quanto cobrar dela. Puro, sem IA: funciona sempre. Com a IA ligada, services/quantoCobrar completa.
import { ACOES, calcular, usosDe, type Conta, type Motor, type Usos } from './calculadora.ts';
import { algarismos } from './entenderFala.ts';

export const AGENTES = ['joe', 'mac', 'espiao', 'sherlock', 'hamilton', 'finn', 'op', 'harvey'] as const;
export type Ag = (typeof AGENTES)[number];
/** o que a fala contou; o que não foi dito fica de fora */
export interface Entendido { nome?: string; leads?: number; agentes?: Ag[]; tirar?: Ag[]; /** "só o Joe": troca a lista em vez de somar */ so?: boolean; usos?: Usos; /** quanto a empresa disse que pode pagar */ pode?: number }
export interface Pedido { nome: string; leads: number | null; agentes: Ag[]; usos: Usos; pode: number | null }
export const VAZIO: Pedido = { nome: '', leads: null, agentes: ['joe'], usos: {}, pode: null };
/** média usada na conta: quantas respostas o Joe dá para cada pessoa que chama */
export const RESPOSTAS_POR_PESSOA = 6;
/** enquanto ninguém diz o movimento, a conta usa uma empresa pequena e a tela pergunta */
export const LEADS_PADRAO = 100;

const liso = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const NOMES: [Ag, string][] = [
  ['joe', 'joe|joey|joel|djou|djo|jou'], ['mac', 'jesse|jessie|jessi|jess|jessy|gesse|gessi|jessica'], ['espiao', 'espiao|espia'], ['sherlock', 'sherlock|sherloque|cherloque|xerloque|xerox?k'],
  ['hamilton', 'hamilton|amilton|ramilton'], ['finn', 'milton|nilton'], ['op', 'lex|alex|leks'], ['harvey', 'harvey|harvei|rarvei|harve|arvei'],
];
// o que a pessoa quer, sem saber o nome do agente
const FUNCOES: [Ag, RegExp][] = [
  ['joe', /\b(whats\w*|zap\w*|atend\w*|respond\w*|leads?)\b/],
  ['mac', /\b(instagram|insta|posts?|postage(?:m|ns)|artes?|carross?e(?:l|is)|marketing|redes? socia(?:l|is)|stories|reels|sites?|criativos?)\b/],
  ['espiao', /\b(concorrentes?|concorrencia|viraliz\w+|biblioteca de anuncios|espionar)\b/],
  ['sherlock', /\b(prospec\w*|prospectar|(?:ach|busc|procur|encontr|captar?)\w* (?:\d+ )?(?:novos )?clientes|curriculos?|vagas?|recrut\w*)\b/],
  ['hamilton', /\b(?:notas? (?:fisca(?:l|is)|por|no|ao)|\d+ notas|nfs?-?e|emitir notas?|emite notas?|imposto)\b/],
  ['finn', /\b(financeiro|fluxo de caixa|contas a pagar|controlar? (?:os |o )?(?:gastos?|dinheiro|financas)|financas)\b/],
  ['op', /\b(agenda|agendar|agendamentos?|marcar (?:horario|consulta|reuni\w+))\b/],
  ['harvey', /\b(contratos?|juridic\w+|advogad\w+ (?:da|para a) empresa)\b/],
];
const N = String.raw`(\d+(?:,\d+)?)`, ATE = String.raw`(?:(?:\s*(?:a|ou|ate|e|-)\s*|\s+)${N})?`;
const MEIO = String.raw`\s+(?:(?:novos|novas|mais ou menos|e pouc[oa]s?|e tant[oa]s?|de|tipo|ou mais|diferentes)\s+){0,2}`;
const PESSOAS = String.raw`(?:leads?|pessoas?|contatos?|conversas?|atendimentos?|chamadas?|interessad[oa]s?|orcamentos?|pacientes?|alun[oa]s?|hospedes?|clientes?|pedidos?|compradores?)`;
const CHEGA = String.raw`(?:receb\w+|cheg\w+|entr\w+|cham\w+|atend\w+|procur\w+|vem|vindo|aparec\w+|respond\w+|fal\w+ com|pega\w*|ger\w+|sao|uns|umas|da|dao|movimento)`;
/** palavra que só quer dizer gente chamando; "500 alunos" pode ser só quem já é cliente */
const CHAMADO = String.raw`(?:leads?|contatos?|conversas?|atendimentos?|chamadas?|interessad[oa]s?|orcamentos?)`;

/** números como as pessoas falam: "mil e quinhentos", "2 mil", "1.500", "uma dúzia", "um post" */
function arruma(cru: string): string {
  let t = liso(algarismos(cru.normalize('NFC').replace(/(\d)\.(?=\d{3}\b)/g, '$1').replace(/(\d+)(?:[.,](\d))?\s*mil\b(?:\s+e\s+(\d{3})\b)?/gi, (_, a: string, b?: string, c?: string) => String(Number(a) * 1000 + Number(b ?? 0) * 100 + Number(c ?? 0)))));
  t = t.replace(/\bmeia duzia( de)?\b/g, '6').replace(/\buma duzia( de)?\b/g, '12').replace(/\b(\d+) duzias( de)?\b/g, (_, n: string) => String(Number(n) * 12)).replace(/\b(?:uma|1) centena( de)?\b/g, '100');
  return t.replace(/\b(?:um|uma) (?=(?:posts?|arte|postagem|carrossel|video|roteiro|nota|contrato|vaga|site|foto|imagem|pessoa|lead|cliente|reel)\b)/g, '1 ').replace(/\s+/g, ' ').trim();
}
/** por dia, semana, quinzena ou ano → por mês. Olha logo depois do número e, se não achar, logo antes. */
function vezes(depois: string, antes: string): number | null {
  const le = (x: string) => /\b(?:por|ao|a cada|todo|todos os|cada|no) ?dias? ut(?:il|eis)\b/.test(x) ? 22 : /\b(?:por dia|ao dia|todo (?:santo )?dia|todos os dias|cada dia|a cada dia|diari\w+|no dia|num dia|dia sim)\b|\/ ?dia\b/.test(x) ? 30 : /\b(?:por semana|na semana|toda semana|cada semana|semana(?:l|is|lmente)|numa semana)\b|\/ ?semana\b/.test(x) ? 30 / 7 : /\b(?:por quinzena|quinzena(?:l|is|lmente)?|a cada 15 dias)\b/.test(x) ? 2 : /\b(?:por ano|no ano|ao ano|anua(?:l|is|lmente))\b/.test(x) ? 1 / 12 : /\b(?:por mes|no mes|ao mes|todo mes|cada mes|mensa(?:l|is|lmente)|num mes)\b|\/ ?mes\b/.test(x) ? 1 : 0;
  return le(depois) || le(antes) || null;
}
const SEPARA = /[.;!?]|,(?!\d)|\b(?:e (?=(?:faz|fazem|posta|postam|quer|querem|emite|emitem|precisa|manda|ele|ela|eles|tem|uns|umas|mais|cerca|\d))|mas|so que|tambem)\b/;
/** o trecho da mesma ideia, para o "por dia" de uma coisa não contar na outra */
function redor(t: string, i: number, f: number): [string, string] {
  const d = t.slice(f, f + 46).split(SEPARA)[0], a = t.slice(Math.max(0, i - 40), i).split(new RegExp(SEPARA.source)).pop() ?? '';
  return [d, /\d/.test(a) ? '' : a]; // já tem outro número antes: o "por semana" é dele
}
const num = (a: string, b?: string) => Math.max(Number(a.replace(',', '.')), b ? Number(b.replace(',', '.')) : 0);
interface Achado { n: number; i: number; /** disse "por dia", "por semana"... */ periodo: boolean }
function quantos(t: string, coisa: string, antes = ''): Achado[] {
  const r: Achado[] = [];
  for (const m of t.matchAll(new RegExp(`${antes}(?<![\\d,$])${N}${ATE}${MEIO}(?:${coisa})\\b`, 'g'))) { const [d, a] = redor(t, m.index, m.index + m[0].length); const v = vezes(d, a); r.push({ n: num(m[1], m[2]) * (v ?? 1), i: m.index, periodo: v !== null }); }
  return r;
}
const teto = (n: number, max = 100000) => Math.min(max, Math.max(0, Math.round(n)));
const CORRIGE = /\b(?:na verdade|quer dizer|ou melhor|alias|corrigindo|errei|digo)\b/;

/** pergunta = a tela acabou de perguntar quantas pessoas chamam, um número sozinho já responde. completa = já existe uma conta, "na verdade são 800" corrige */
export function entender(cru: string, modo: '' | 'pergunta' | 'completa' = ''): Entendido {
  const t = arruma(cru), r: Entendido = {};
  // ---- dinheiro que a empresa pode pagar
  const grana = [...t.matchAll(new RegExp(`\\b(?:pode pagar|podem pagar|paga(?:ria)?|pagar|quer gastar|gastar|investir|orcamento|verba|so tem|nao passa de|no maximo|cobrar|cobro|fechar (?:em|por))\\b[^.;\\d]{0,24}?(r\\$ ?)?${N}(?![\\d,])( ?(?:reais|conto|contos|pila|real))?(?! ?(?:dolar\\w*|%|por cento|mil\\w+|vezes|x\\b|${PESSOAS}|posts?|notas?|artes?))`, 'g'))].filter((m) => m[1] || m[3] || Number(m[2].replace(',', '.')) >= 50);
  const antes = t.match(/r?\$? ?(\d+)(?:,\d+)?(?: reais)?(?: por mes| no mes)?(?: (?:ele|ela|eles|a empresa|que))* (?:pode|podem|consegue) pagar\b/); if (!grana.length && antes && Number(antes[1]) >= 50) r.pode = Number(antes[1]);
  if (grana.length) { const g = num(grana[grana.length - 1][2]); if (g > 0 && g <= 100000) r.pode = g; }
  const semGrana = t.replace(/r\$ ?\d+(?:,\d+)?|\b\d+(?:,\d+)? ?(?:reais|contos?|pila|dolar(?:es)?)\b/g, ' # ');
  // ---- movimento: primeiro o que vem com um verbo de chegada, depois qualquer "300 leads"
  const busca = new RegExp(`\\b(?:ach\\w+|busc\\w+|procurar|encontrar|prospec\\w+|captar|capt\\w+|conseguir)\\s+(?:mais |uns |umas |ate )?${N}${ATE}${MEIO}(?:clientes?|empresas?|contatos?|leads?|pessoas?)\\b`, 'g');
  const buscas = [...semGrana.matchAll(busca)], semBusca = semGrana.replace(busca, (m) => ' '.repeat(m.length));
  const msgs = quantos(semBusca, 'mensage(?:m|ns)|msgs?');
  let pessoas = quantos(semBusca, CHAMADO); if (!pessoas.length) pessoas = quantos(semBusca, PESSOAS);
  const fortes = pessoas.filter((p) => p.periodo || new RegExp(`\\b${CHEGA}\\b[^.;]{0,40}$`).test(semBusca.slice(Math.max(0, p.i - 44), p.i + 1).replace(/\d$/, '')) || /^.{0,45}\b(?:cham|entr|cheg|procur|por dia|por mes|por semana)/.test(semBusca.slice(p.i, p.i + 60).split(SEPARA)[0]));
  const fracos = pessoas; if (fortes.length) pessoas = fortes;
  const escolhe = (x: Achado[]) => (CORRIGE.test(t) ? x[x.length - 1] : x[0]);
  const leads = pessoas.length ? escolhe(pessoas).n : msgs.length ? escolhe(msgs).n / RESPOSTAS_POR_PESSOA : undefined;
  if (leads !== undefined) r.leads = teto(Math.max(1, leads));
  if (CORRIGE.test(t)) { const d = t.slice(t.search(CORRIGE)), m = d.match(new RegExp(`^(?:na verdade|quer dizer|ou melhor|alias|corrigindo|errei|digo)[^\\d.;]{0,24}${N}${ATE}(?=\\s*(?:$|[.,;]|por|ao|no|toda|todo|na)\\b|\\s*$)`)); if (m && (fracos.length || modo)) { const f = d.indexOf(m[0]) + m[0].length; r.leads = teto(Math.max(1, num(m[1], m[2]) * (vezes(d.slice(f, f + 30), '') ?? 1))); } }
  if (r.leads === undefined) {
    const so = semBusca.match(new RegExp(`\\b(?:movimento|media|${CHEGA})\\b[^.;\\d]{0,18}${N}${ATE}\\s*(?:por|ao|/|todo|toda|no|na)\\s*(?:dia|mes|semana)\\b`)) ?? (modo === 'pergunta' ? semBusca.match(new RegExp(`^(?:\\D{0,24})${N}${ATE}`)) : null);
    if (so) { const f = so.index! + so[0].length; r.leads = teto(Math.max(1, num(so[1], so[2]) * (vezes(so[0].slice(-14) + semBusca.slice(f, f + 30), '') ?? 1))); }
  }
  if (r.leads === undefined) { const ger = t; if (/\b(?:movimento (?:baixo|fraco|pequeno)|poucas pessoas|pouco movimento|pouca gente|comecando agora|empresa pequena|bem pequen\w+)\b/.test(ger)) r.leads = 100; else if (/\b(?:movimento (?:alto|grande|forte)|muita gente|muito movimento|muitas pessoas|muitos clientes|empresa grande|lotad\w+)\b/.test(ger)) r.leads = 1000; else if (/\b(?:movimento (?:medio|normal)|empresa media)\b/.test(ger)) r.leads = 400; }
  // ---- o que ela vai usar por mês
  const usos: Usos = {}, poe = (id: string, coisa: string) => { const x = quantos(semGrana, coisa); if (x.length) usos[id] = teto(escolhe(x).n, 9999); };
  poe('arte', 'posts?|artes?|postage(?:m|ns)|publicac(?:ao|oes)|imagens?|stories|criativos?'); poe('carrossel', 'carross?e(?:l|is)'); poe('roteiro', 'videos?|roteiros?|reels?'); poe('nota', 'notas?(?: fisca(?:l|is))?|nfs?-?e');
  poe('contrato', 'contratos?'); poe('vaga', 'vagas?|curriculos?'); poe('agenda', 'agendamentos?|consultas?|reuni(?:ao|oes)|horarios?|marcac(?:ao|oes)|visitas?'); poe('site', 'sites?'); poe('dinheiro', 'lancamentos?|gastos?|despesas?');
  if (usos.arte === undefined && /\b(?:post\w*|arte|publica\w*)\b[^.;,]{0,18}\b(?:todo (?:santo )?dia|todos os dias|diari\w+|por dia)\b/.test(semGrana)) usos.arte = 30;
  if (buscas.length) { const m = buscas[buscas.length - 1], [d, a] = redor(semGrana, m.index, m.index + m[0].length); usos.busca = Math.max(1, Math.ceil((num(m[1], m[2]) * (vezes(d, a) ?? 1)) / 20)); }
  if (Object.keys(usos).length) r.usos = usos;
  // ---- agentes: pelo nome ou pelo que a pessoa quer
  const ag = new Set<Ag>(), fora = new Set<Ag>(), NAO = /\b(?:sem|nao quer\w*|nao precis\w*|nao vai (?:querer|usar)|tir(?:a|ar|e)|menos|exceto|nao usa\w*)\b[^.;,]{0,22}$/;
  const ve = (id: Ag, i: number) => { if (NAO.test(t.slice(Math.max(0, i - 40), i))) fora.add(id); else ag.add(id); };
  let porNome = false;
  for (const [id, re] of NOMES) for (const m of t.matchAll(new RegExp(`\\b(?:${re})\\b`, 'g'))) { ve(id, m.index); porNome = true; }
  const tudo = /\b(?:todos os agentes|todos eles|tudo que (?:a gente )?tem|plano completo|pacote completo|quer (?:tudo|todos)|os (?:8|oito) agentes)\b/.test(t);
  r.so = /\b(?:so|somente|apenas|unicamente)\b(?: (?:quer|vai querer|com|de|usar))?(?: (?:o|a|os|as))?\s+(?:joe|joey|jess\w*|gess\w*|espiao|sherlock|hamilton|amilton|milton|lex|harvey|whats\w*|atendimento)\b/.test(t) || undefined;
  if (tudo) AGENTES.forEach((a) => ag.add(a));
  else if (!(r.so && porNome)) for (const [id, re] of FUNCOES) { const m = t.match(re); if (m) ve(id, m.index!); }
  if (r.leads !== undefined && !r.so && !modo && !fora.has('joe')) ag.add('joe'); // gente chamando: quem responde é o Joe
  for (const a of fora) ag.delete(a);
  if (usos.arte || usos.carrossel || usos.roteiro || usos.site) if (!fora.has('mac') && !r.so) ag.add('mac');
  if (ag.size) r.agentes = AGENTES.filter((a) => ag.has(a)); if (fora.size) r.tirar = [...fora];
  // ---- nome: "a empresa se chama…", "é a Pizzaria do Zé"
  const nome = cru.normalize('NFC').match(/(?:se chama|chamad[ao]|o nome (?:dela|dele|da empresa)? ?é)\s+([\p{L}\d][\p{L}\d&'’ .-]{1,38}?)(?=\s*(?:[,.;!?]|$|\s(?:e|que|ela|ele|recebe|recebem|atende|tem|quer|com|fica)\s))/iu)?.[1]?.trim();
  if (nome) r.nome = nome.replace(/^(?:a|o|de)\s+/i, '').slice(0, 40);
  return r;
}
/** junta a fala nova com o que já se sabia: o que foi dito agora vale mais */
export function juntar(p: Pedido, e: Entendido): Pedido {
  const base = e.so && e.agentes?.length ? [] : p.leads === null && !p.nome && !Object.keys(p.usos).length && e.agentes?.length ? [] : p.agentes;
  const fica = AGENTES.filter((a) => (base.includes(a) || e.agentes?.includes(a)) && !e.tirar?.includes(a));
  return { nome: e.nome || p.nome, leads: e.leads ?? p.leads, agentes: fica.length ? fica : ['joe'], usos: { ...p.usos, ...e.usos }, pode: e.pode ?? p.pode };
}
export const entendeuAlgo = (e: Entendido) => e.leads !== undefined || !!e.agentes?.length || !!e.tirar?.length || !!e.usos || e.pode !== undefined;

/** a tabela da revenda, em reais por mês (ela muda na tela) */
export interface Tabela { agentes: Record<Ag, number>; /** pessoas por mês já dentro do preço */ inclui: number; /** cada 100 pessoas a mais */ cem: number }
export const TABELA: Tabela = { agentes: { joe: 397, mac: 200, espiao: 150, sherlock: 150, hamilton: 150, finn: 100, op: 50, harvey: 100 }, inclui: 300, cem: 20 };
/** preço de verdade termina em 7: 397, 447, 597 */
export const bonito = (v: number) => (v <= 0 ? 0 : Math.ceil((v + 3) / 50 - 1e-9) * 50 - 3);
/** o uso do mês inteiro: o que foi dito mais a média de uma empresa desse tamanho */
export function usosDoPedido(p: Pedido): Usos {
  const n = p.leads ?? LEADS_PADRAO, t = n <= 300 ? 0 : n <= 1000 ? 1 : 2, u = usosDe(t, p.agentes);
  if (p.agentes.includes('joe')) u.resposta = n * RESPOSTAS_POR_PESSOA;
  for (const a of ACOES) if (p.usos[a.id] !== undefined) u[a.id] = p.agentes.includes(a.quem as Ag) ? p.usos[a.id] : 0;
  return u;
}
export interface Sugestao { /** o preço para fechar */ fechar: number; pedir: number; minimo: number; partes: { id: Ag | 'pessoas' | 'custo'; valor: number }[]; conta: Conta; /** o que dá para dizer do valor que a empresa pode pagar */ pode: 'folgado' | 'aperta' | 'nao' | null }
/** minimo = sobra pelo menos dois terços do que entra */
export function sugerir(p: Pedido, c: { motor: Motor; empresas: number; fixoUS: number; cotacao: number; tabela: Tabela }): Sugestao {
  const n = p.leads ?? LEADS_PADRAO, conta = calcular({ usos: usosDoPedido(p), motor: c.motor, empresas: c.empresas, fixoUS: c.fixoUS, cotacao: c.cotacao, precoBRL: 0 });
  const partes: Sugestao['partes'] = p.agentes.map((id) => ({ id, valor: Math.max(0, c.tabela.agentes[id] || 0) })), mais = p.agentes.includes('joe') ? Math.ceil(Math.max(0, n - c.tabela.inclui) / 100) * Math.max(0, c.tabela.cem) : 0;
  if (mais) partes.push({ id: 'pessoas', valor: mais });
  const soma = partes.reduce((a, x) => a + x.valor, 0), chao = conta.totalBRL * 3;
  if (chao > soma) partes.push({ id: 'custo', valor: Math.ceil(chao - soma) });
  const fechar = bonito(Math.max(soma, chao)), minimo = Math.min(fechar, Math.max(bonito(chao), bonito(fechar * 0.75 - 25)));
  return { fechar, pedir: bonito(fechar * 1.25 - 1), minimo, partes, conta, pode: p.pode === null ? null : p.pode >= fechar ? 'folgado' : p.pode >= minimo ? 'aperta' : 'nao' };
}
