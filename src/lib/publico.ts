// Para quem mandar: junta as pessoas das conversas em grupos ("não compraram", "sumiram"…) e escreve a mensagem de cada uma. Puro.
import type { AvisoJoe, CalendarEvent, Charge, Conversation } from '../store/types';
import { addDays, fromLocalISO, fromYMD, toYMD } from './dates.ts';
import { campo } from './rotinaJoe.ts';
import { normPhone, samePhone } from './telefone.ts';

export type GrupoId = 'naocomprou' | 'sumiu' | 'marcou' | 'comprou' | 'antigo';
export interface Pessoa { id: string; nome: string; phone: string; convId?: string; /** do que falaram */ assunto: string; /** dias desde a última fala dela */ dias: number; /** falou há menos de 24 horas: sai o texto livre */ aberta: boolean }
export const GRUPOS: { id: GrupoId; nome: string; sub: string; texto: string }[] = [
  { id: 'naocomprou', nome: 'Não compraram', sub: 'Perguntaram e não fecharam', texto: 'Oi, {nome}! Você perguntou sobre {assunto} aqui na {empresa}. Ficou alguma dúvida? Se quiser, já deixo tudo certo para você.' },
  { id: 'sumiu', nome: 'Pararam de responder', sub: 'A última mensagem foi sua', texto: 'Oi, {nome}! Ainda posso ajudar com {assunto}? Me diga o melhor horário e a gente resolve por aqui.' },
  { id: 'marcou', nome: 'Marcaram e não fecharam', sub: 'O horário passou e não virou venda', texto: 'Oi, {nome}! Como ficou a sua decisão sobre {assunto}? Posso tirar qualquer dúvida.' },
  { id: 'comprou', nome: 'Já compraram', sub: 'Para voltar a vender', texto: 'Oi, {nome}! Passando para saber se ficou tudo certo com {assunto}. Precisa de mais alguma coisa?' },
  { id: 'antigo', nome: 'Clientes de antes', sub: 'Compraram há mais de 60 dias', texto: 'Oi, {nome}! Faz um tempo que você não aparece na {empresa}. Quer que eu veja um horário para você?' },
];
export const grupoDe = (id: GrupoId) => GRUPOS.find((g) => g.id === id)!;
const DIA = 864e5, soNumero = (n: string) => /^[+\d\s()-]+$/.test(n.trim());

export function pessoasDoGrupo(id: GrupoId, conversas: Conversation[], events: CalendarEvent[], agora: Date): Pessoa[] {
  const l: Pessoa[] = [];
  for (const c of conversas) {
    if (c.channel === 'simulacao' || c.parouEm) continue;
    const msgs = c.messages.filter((m) => m.from !== 'sistema'), cli = [...msgs].reverse().find((m) => m.from === 'cliente'), ms = agora.getTime() - Date.parse(cli?.at ?? c.updatedAt), dias = Math.max(0, Math.floor(ms / DIA)), aberta = !!cli && ms < 23 * 3600_000;
    if (!c.phone && !(c.channel === 'instagram' && aberta)) continue;
    const fechou = c.stage === 'fechado', passou = c.stage === 'reuniao' && !events.some((e) => e.status === 'confirmado' && (e.conversationId === c.id || (!!e.phone && samePhone(e.phone, c.phone))) && fromLocalISO(e.start) > agora);
    const entra = id === 'naocomprou' ? !fechou && (c.stage !== 'reuniao' || passou) && ms > 3 * 3600_000 : id === 'sumiu' ? !fechou && c.stage !== 'reuniao' && msgs.at(-1)?.from === 'agente' && ms > 4 * 3600_000 : id === 'marcou' ? passou : id === 'comprou' ? fechou : fechou && dias >= 60;
    if (!entra || (c.phone && l.some((x) => samePhone(x.phone, c.phone)))) continue;
    l.push({ id: c.id, convId: c.id, nome: c.contactName, phone: c.phone, assunto: c.interest, dias, aberta });
  }
  return l.sort((a, b) => a.dias - b.dias);
}
export function preencherTexto(t: string, p: Pick<Pessoa, 'nome' | 'assunto'>, empresa: string): string {
  // sem assunto, a frase perde só essa parte
  if (!p.assunto.trim()) t = t.replace(/perguntou sobre \{assunto\}/g, 'falou com a gente').replace(/,? (?:sobre|com) \{assunto\}/g, '');
  const nome = soNumero(p.nome) ? '' : p.nome.trim().split(/\s+/)[0];
  return t.replace(/,?\s*\{nome\}/g, (x: string) => (nome ? x.replace('{nome}', nome) : '')).replace(/\{assunto\}/g, campo(p.assunto, 'o seu atendimento').replace(/^[A-ZÀ-Ú](?=[a-zà-ú])/, (x) => x.toLowerCase())).replace(/ aqui na \{empresa\}/g, empresa ? ` aqui na ${empresa}` : ' aqui').replace(/ na \{empresa\}/g, empresa ? ` na ${empresa}` : ' por aqui').replace(/\{empresa\}/g, empresa || 'a empresa').trim();
}
export const foneOk = (t: string) => /^55\d{10,11}$/.test(normPhone(t));
/** quem nunca conversou com a empresa por aqui recebe uma apresentação, não um "você perguntou" */
export const TEXTO_NOVO = 'Oi, {nome}! Aqui é da {empresa}. Lembrei de você e queria saber se posso ajudar com alguma coisa.';
/** "Ana 11 99999-0000" em cada linha, do jeito que a pessoa colar */
export function lerLista(t: string): Pessoa[] {
  const l: Pessoa[] = [];
  for (const linha of t.split(/[\n;]+/)) {
    const f = linha.match(/\+?\(?\d[\d\s().-]{8,}\d/)?.[0]; if (!f || !foneOk(f)) continue;
    const phone = normPhone(f), nome = linha.replace(f, ' ').replace(/[,|:()\t-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!l.some((x) => samePhone(x.phone, phone))) l.push({ id: `n${phone}`, nome: nome || 'Cliente', phone, assunto: '', dias: 0, aberta: false });
  }
  return l.slice(0, 60);
}

// ---------------- cobrança ----------------
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' '), dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export function textoDaCobranca(c: Pick<Charge, 'customer' | 'amount' | 'description' | 'due'>, empresa: string, pix: string, favorecido: string, hoje: string): string {
  const nome = soNumero(c.customer) ? '' : `, ${c.customer.trim().split(/\s+/)[0]}`, oque = c.description.trim() ? ` (${c.description.trim()})` : '', quando = c.due < hoje ? `venceu em ${dm(c.due)} e ainda não apareceu aqui` : c.due === hoje ? 'vence hoje' : `vence em ${dm(c.due)}`;
  return `Oi${nome}! ${empresa ? `Aqui é da ${empresa}. ` : ''}O pagamento de ${brl(c.amount)}${oque} ${quando}.${pix ? `\n\nPix: ${pix}${favorecido ? `\nEm nome de ${favorecido}` : ''}` : ''}\n\n${c.due < hoje ? 'Se já pagou, me avise. Se precisar de outra data, é só falar.' : 'Qualquer dúvida, é só responder.'}`;
}

// ---------------- números ----------------
export function numerosDoFollowUp(avisos: AvisoJoe[], conversas: Conversation[], agora: Date) {
  const desde = toYMD(addDays(fromYMD(toYMD(agora)), -30)), l = avisos.filter((a) => a.tipo === 'retorno' && (a.estado === 'enviado' || a.estado === 'feito') && a.em >= desde), gente = l.filter((a, i) => l.findIndex((b) => b.ref === a.ref) === i);
  const conv = (a: AvisoJoe) => conversas.find((c) => c.id === a.ref || (!!a.phone && samePhone(c.phone, a.phone)));
  const voltou = gente.filter((a) => { const c = conv(a), em = Math.min(...l.filter((b) => b.ref === a.ref).map((b) => Date.parse(b.em))); return c?.messages.some((m) => m.from === 'cliente' && Date.parse(m.at) > em); });
  return { mandadas: gente.length, responderam: voltou.length, compraram: voltou.filter((a) => conv(a)?.stage === 'fechado').length };
}
/** quantas notas 5 faltam para a média chegar na meta (o Google arredonda para uma casa) */
export function faltamParaMeta(nota: number, total: number): { meta: number; faltam: number } | null {
  if (!total || nota >= 4.95) return null;
  const meta = Math.min(5, Math.floor(nota * 10 + 1e-6) / 10 + 0.1), alvo = Math.round((meta - 0.05) * 100) / 100;
  return { meta: Math.round(meta * 10) / 10, faltam: Math.max(1, Math.ceil((alvo * total - nota * total) / (5 - alvo) - 1e-9)) };
}
