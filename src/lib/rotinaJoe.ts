// O que o Joe faz sozinho: lembrar e remarcar horários, voltar em quem sumiu e cobrar com educação.
// Puro: o servidor (de verdade) e o app (simulação) usam as mesmas regras.
import type { AvisoJoe, CalendarEvent, Charge, Company, Conversation, EsperaAgenda, RotinaJoe } from '../store/types';
import { addDays, fmtDate, fromLocalISO, fromYMD, toYMD } from './dates.ts';
import { checkBooking, freeSlots } from './schedule.ts';
import { samePhone } from './telefone.ts';

export const ROTINA_PADRAO: RotinaJoe = { vezes: 2, lembrar: true, cobrar: false, avisarAntes: true, pix: '', favorecido: '' };
export const lerRotina = (v: unknown): RotinaJoe => { const r = { ...ROTINA_PADRAO, ...(v && typeof v === 'object' ? v as Partial<RotinaJoe> : {}) }; return { ...r, vezes: r.vezes === 1 || r.vezes === 3 ? r.vezes : 2 }; };

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const primeiro = (n: string) => (/^\+?\d/.test(n.trim()) ? '' : n.trim().split(/\s+/)[0]);
const hora = (s: string) => s.slice(11, 16).replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
export const quandoTexto = (start: string) => `${fmtDate(start.slice(0, 10), { weekday: true })}, às ${hora(start)}`;
const diaMes = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

// ---------------- mensagens (as mesmas palavras do modelo aprovado pela Meta) ----------------
// Fora das 24 horas o WhatsApp só entrega modelo aprovado. O texto não pode começar nem terminar com um campo.
export type ModeloId = 'joe_lembrete_horario' | 'joe_vaga_abriu' | 'joe_vencimento' | 'joe_pagamento_aberto' | 'joe_retorno' | 'joe_avaliacao';
export interface Modelo { id: ModeloId; categoria: 'UTILITY' | 'MARKETING'; nome: string; texto: string; exemplo: string[] }
export const MODELOS: Modelo[] = [
  { id: 'joe_lembrete_horario', categoria: 'UTILITY', nome: 'Lembrete de horário', texto: 'Olá, {{1}}! Aqui é da {{2}}. Passando para lembrar do seu horário: {{3}}. Responda SIM para confirmar ou REMARCAR para escolher outro.', exemplo: ['Ana', 'Clínica Sorriso', 'quinta-feira, 12 de março, às 15h'] },
  { id: 'joe_vaga_abriu', categoria: 'UTILITY', nome: 'Abriu um horário', texto: 'Olá, {{1}}! Aqui é da {{2}}. Abriu o horário que você pediu: {{3}}. Responda SIM se quiser ficar com ele.', exemplo: ['Ana', 'Clínica Sorriso', 'quinta-feira, 12 de março, às 15h'] },
  { id: 'joe_vencimento', categoria: 'UTILITY', nome: 'Aviso de vencimento', texto: 'Olá, {{1}}! Aqui é da {{2}}. O pagamento de {{3}}, referente a {{4}}, vence em {{5}}. Para receber os dados do pagamento, é só responder por aqui.', exemplo: ['Ana', 'Clínica Sorriso', 'R$ 180,00', 'limpeza', '12/03'] },
  { id: 'joe_pagamento_aberto', categoria: 'UTILITY', nome: 'Pagamento em aberto', texto: 'Olá, {{1}}! Aqui é da {{2}}. Ainda não identificamos o pagamento de {{3}}, referente a {{4}}, com vencimento em {{5}}. Se já pagou, me avise por aqui. Se precisar de ajuda para pagar, é só responder.', exemplo: ['Ana', 'Clínica Sorriso', 'R$ 180,00', 'limpeza', '12/03'] },
  { id: 'joe_retorno', categoria: 'MARKETING', nome: 'Voltar a falar', texto: 'Olá, {{1}}! Aqui é da {{2}}. Conversamos sobre {{3}} e fiquei de falar com você de novo. Ainda posso ajudar? Se não quiser receber mensagens, responda PARAR.', exemplo: ['Ana', 'Clínica Sorriso', 'clareamento'] },
  { id: 'joe_avaliacao', categoria: 'MARKETING', nome: 'Pedir avaliação', texto: 'Olá, {{1}}! Aqui é da {{2}}. Obrigado por escolher a gente. Conte no Google como foi, leva 1 minuto: {{3}} Se não quiser receber mensagens, responda PARAR.', exemplo: ['Ana', 'Clínica Sorriso', 'https://g.page/r/exemplo/review'] },
];
/** a Meta recusa campo vazio, com quebra de linha ou com muitos espaços */
export const campo = (v: string, reserva: string, max = 60) => { const t = v.replace(/[\s{}]+/g, ' ').trim(); return (t || reserva).slice(0, max).trim(); };
export const preencher = (id: ModeloId, campos: string[]) => MODELOS.find((m) => m.id === id)!.texto.replace(/\{\{(\d)\}\}/g, (_, n: string) => campos[Number(n) - 1] ?? '');
export const camposDaCobranca = (c: Charge, empresa: string) => [campo(primeiro(c.customer), 'tudo bem'), campo(empresa, 'nossa empresa'), brl(c.amount), campo(c.description, 'nosso atendimento'), diaMes(c.due)];
export const camposDoHorario = (nome: string, empresa: string, start: string) => [campo(primeiro(nome), 'tudo bem'), campo(empresa, 'nossa empresa'), campo(quandoTexto(start), 'em breve', 80)];

// ---------------- quando falar ----------------
/** régua de cobrança: 1 dia antes, no dia, e com 3, 7 e 15 dias de atraso. Depois disso, é com o dono. */
export const REGUA = [-1, 0, 3, 7, 15];
const dias = (de: string, ate: string) => Math.round((fromYMD(ate).getTime() - fromYMD(de).getTime()) / 864e5);
export function etapaDaCobranca(c: Charge, hoje: string, r: RotinaJoe): number | null {
  if (c.status === 'paga' || c.pausada || c.dizPagou || !(c.amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(c.due)) return null;
  if (c.prometeu && hoje <= c.prometeu) return null; // combinou uma data: espera ela passar
  const atraso = dias(c.due, hoje), e = REGUA.filter((x) => x <= atraso && (r.avisarAntes || x >= 0)).at(-1);
  if (e === undefined) return null;
  if (c.prometeu) { const k = 100 + dias(c.due, c.prometeu); return (c.etapas ?? []).includes(k) ? null : k; } // passou da data combinada: um aviso
  if ((c.etapas ?? []).some((x) => x < 100 && x >= e)) return null;
  const ult = c.lembretes?.at(-1)?.slice(0, 10);
  return ult && dias(ult, hoje) < 1 ? null : e;
}
export const situacaoCobranca = (c: Charge, hoje: string) => c.status === 'paga' ? 'Pago' : c.dizPagou ? 'Disse que pagou: confira' : c.pausada ? 'Parado: fale com a pessoa' : c.prometeu && hoje <= c.prometeu ? `Prometeu para ${diaMes(c.prometeu)}` : c.due < hoje ? `Atrasado há ${dias(c.due, hoje)} ${dias(c.due, hoje) === 1 ? 'dia' : 'dias'}` : c.due === hoje ? 'Vence hoje' : `Vence em ${diaMes(c.due)}`;
/** lembrar do horário: na véspera (ou no mesmo dia, até 1 hora antes). Quem marcou agora há pouco não precisa. */
export function precisaLembrar(e: CalendarEvent, agora: Date): boolean {
  if (e.status !== 'confirmado' || e.lembradoEm || e.presenca) return false;
  const falta = fromLocalISO(e.start).getTime() - agora.getTime(), H = 3600_000;
  return falta > H && falta <= 26 * H && agora.getTime() - (Date.parse(e.createdAt) || 0) > 10 * H;
}
/** a primeira vaga que serve para quem está na lista de espera */
export function vagaPara(x: EsperaAgenda, company: Company, events: CalendarEvent[], agora: Date): string | null {
  const hoje = toYMD(agora), lista = x.data ? [x.data] : Array.from({ length: 10 }, (_, k) => toYMD(addDays(fromYMD(hoje), k)));
  for (const d of lista) {
    if (d < hoje) continue;
    const h = freeSlots(company, events, d, x.duracaoMin || 60, new Date(agora.getTime() + 90 * 60_000)).find((s) => x.periodo === 'qualquer' || (x.periodo === 'manha' ? s < '12:00' : s >= '12:00'));
    if (h) return `${d}T${h}`;
  }
  return null;
}
export const disseSim = (t: string) => /^(sim|s|ok|okay|blz|beleza|confirm\w*|confirmad\w*|pode ser|pode sim|com certeza|estarei (ai|la)|vou sim|combinado|fechado|certo|isso|claro)\b(?!.*\b(mas|remarc|outro|nao|cancel)\b)/.test(t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim());

// ---------------- o que o Joe sabe na conversa ----------------
export interface Mundo { company: Company; events: CalendarEvent[]; charges: Charge[]; espera: EsperaAgenda[]; conv: Conversation; rotina: RotinaJoe; agora: Date }
export const horariosDele = (m: Pick<Mundo, 'events' | 'conv' | 'agora'>) => m.events.filter((e) => e.status === 'confirmado' && fromLocalISO(e.start).getTime() > m.agora.getTime() - 30 * 60_000 && (e.conversationId === m.conv.id || (!!e.phone && samePhone(e.phone, m.conv.phone))));
export const cobrancasDele = (m: Pick<Mundo, 'charges' | 'conv'>) => m.charges.filter((c) => c.status !== 'paga' && !!c.phone && samePhone(c.phone, m.conv.phone));

export function contextoRotina(m: Mundo): string {
  const p: string[] = [], hoje = toYMD(m.agora), ev = horariosDele(m), co = m.rotina.cobrar ? cobrancasDele(m) : [];
  if (ev.length) p.push(`## Horários já marcados com este cliente (informação de apoio: só fale disto se a última mensagem tratar de horário)\n${ev.map((e) => `- ${e.start.slice(0, 10)} ${e.start.slice(11, 16)} · ${e.title}${e.presenca ? ' · presença confirmada' : ''}`).join('\n')}`);
  const af = m.conv.pergunta;
  if (af?.tipo === 'presenca') p.push(`## Você acabou de mandar um lembrete\nVocê perguntou se ele confirma o horário de ${quandoTexto(af.ref)}. Se ele disser que sim, use confirmar_presenca. Se não puder, ofereça outro horário e use remarcar_horario.`);
  if (af?.tipo === 'vaga') p.push(`## Você acabou de oferecer uma vaga\nO horário é ${quandoTexto(af.ref)} (${af.ref.slice(0, 10)} ${af.ref.slice(11, 16)}). Se ele aceitar, use ${ev.length ? 'remarcar_horario' : 'agendar_reuniao'}.`);
  if (co.length) p.push([`## Pagamento em aberto deste cliente`, ...co.map((c) => `- ${brl(c.amount)} · ${c.description || 'atendimento'} · venceu ou vence em ${diaMes(c.due)} (${situacaoCobranca(c, hoje)})`),
    m.rotina.pix ? `Chave Pix: ${m.rotina.pix}${m.rotina.favorecido ? ` (em nome de ${m.rotina.favorecido})` : ''}. Passe só quando ele quiser pagar.` : 'Não há chave Pix cadastrada: se ele quiser pagar, chame chamar_responsavel e diga que a equipe manda os dados.',
    '- Fale do pagamento só se ele responder sobre isso ou perguntar. Se veio por outro assunto, atenda o assunto.',
    '- Tom gentil e discreto, uma vez por conversa. Nunca ameace, nunca fale em SPC, protesto, justiça, juros ou multa, nunca constranja.',
    '- Disse que já pagou: agradeça, use anotar_pagamento com diz_que_pagou e diga que a equipe confere. Nunca confirme que o dinheiro caiu.',
    '- Disse quando paga: se for em até 15 dias, use anotar_pagamento com prometeu e a data. Mais que isso, parcelar ou desconto: chame chamar_responsavel.',
    '- Não reconhece a cobrança, ou não é a pessoa: peça desculpas, não dê detalhes, e use anotar_pagamento com contesta.'].join('\n'));
  if (m.rotina.pix && !co.length) p.push(`## Pix da empresa\n${m.rotina.pix}${m.rotina.favorecido ? ` (em nome de ${m.rotina.favorecido})` : ''}. Passe só se o cliente quiser pagar.`);
  return p.join('\n\n');
}

// ---------------- ferramentas do Joe ----------------
type Campo = { type: string; description: string; enum?: string[] };
const s = (description: string): Campo => ({ type: 'string', description });
const QUAL = s('Qual horário, no formato AAAA-MM-DD HH:MM, como está na lista de horários marcados. Vazio se ele só tem um');
export const FERRAMENTAS_ROTINA: { name: string; description: string; campos: Record<string, Campo> }[] = [
  { name: 'remarcar_horario', description: 'Troca um horário já marcado por outro. Use depois de consultar verificar_disponibilidade e de o cliente escolher o novo dia e hora.', campos: { qual: QUAL, data: s('Novo dia, AAAA-MM-DD'), hora: s('Nova hora, HH:MM (24h)') } },
  { name: 'cancelar_horario', description: 'Desmarca um horário. Só use quando o cliente disser com clareza que não vem e não quer outro dia. Antes, ofereça remarcar uma vez.', campos: { qual: QUAL, motivo: s('O motivo, se ele contou. Senão, vazio') } },
  { name: 'confirmar_presenca', description: 'Registra que o cliente confirmou que vem no horário marcado.', campos: { qual: QUAL } },
  { name: 'entrar_na_espera', description: 'Coloca o cliente na lista de espera quando não há vaga no dia ou período que ele quer. Se abrir uma vaga, ele é avisado sozinho. Pergunte antes se ele quer.', campos: { data: s('O dia que ele quer, AAAA-MM-DD. Vazio = o mais cedo possível'), periodo: { type: 'string', description: 'Período', enum: ['manha', 'tarde', 'qualquer'] }, assunto: s('Para que é o horário') } },
  { name: 'agendar_retorno', description: 'O cliente pediu para falar com ele outro dia ("me chama semana que vem", "depois do dia 10"). Você volta a falar com ele nessa data, sozinho.', campos: { data: s('AAAA-MM-DD'), motivo: s('Sobre o que é, em até 6 palavras. Ex.: orçamento do clareamento') } },
  { name: 'anotar_pagamento', description: 'Anota o que o cliente disse sobre um pagamento em aberto. Não confirma pagamento: quem confere é a equipe.', campos: { tipo: { type: 'string', description: 'O que ele disse', enum: ['diz_que_pagou', 'prometeu', 'contesta'] }, data: s('Só para prometeu: o dia combinado, AAAA-MM-DD. Senão, vazio') } },
];
export const ehDaRotina = (nome: string) => FERRAMENTAS_ROTINA.some((f) => f.name === nome);

export interface Feito { resultado: Record<string, unknown>; events?: CalendarEvent[]; charges?: Charge[]; espera?: EsperaAgenda[]; conv?: Partial<Conversation>; /** vira linha na atividade e aviso no celular do dono */ recado?: string; titulo?: string }
const YMD = /^\d{4}-\d{2}-\d{2}$/;
export function rodarRotina(nome: string, i: Record<string, unknown>, m: Mundo, novoId: () => string): Feito {
  const t = (k: string) => String(i[k] ?? '').trim(), hoje = toYMD(m.agora), quem = m.conv.contactName, em = m.agora.toISOString();
  const nao = (motivo: string, mais: Record<string, unknown> = {}): Feito => ({ resultado: { feito: false, motivo, ...mais } });
  const qual = (): CalendarEvent | Feito => {
    const l = horariosDele(m), q = t('qual').replace('T', ' '), a = q ? l.filter((e) => e.start.replace('T', ' ').startsWith(q.slice(0, 16))) : l;
    if (!l.length) return nao('Este cliente não tem horário marcado.');
    return a.length === 1 ? a[0] : nao('Ele tem mais de um horário. Pergunte qual.', { horarios: l.map((e) => `${e.start.slice(0, 10)} ${e.start.slice(11, 16)} · ${e.title}`) });
  };
  if (nome === 'remarcar_horario') {
    const e = qual(); if ('resultado' in e) return e;
    const outros = m.events.filter((x) => x.id !== e.id), c = checkBooking(m.company, outros, t('data'), t('hora'), e.durationMin, m.agora);
    if (!c.ok) return nao(c.reason, { alternativas: c.alternatives });
    const novo: CalendarEvent = { ...e, start: c.start, presenca: undefined, lembradoEm: undefined, createdAt: em };
    return { resultado: { feito: true, novo_horario: quandoTexto(c.start), endereco: m.company.address || null }, events: [...outros, novo].sort((a, b) => a.start.localeCompare(b.start)), conv: { pergunta: undefined, stage: 'reuniao' }, titulo: 'Horário remarcado', recado: `${quem} remarcou de ${quandoTexto(e.start)} para ${quandoTexto(c.start)}.` };
  }
  if (nome === 'cancelar_horario') {
    const e = qual(); if ('resultado' in e) return e;
    return { resultado: { feito: true, cancelado: quandoTexto(e.start) }, events: m.events.map((x) => (x.id === e.id ? { ...x, status: 'cancelado' as const, notes: [x.notes, t('motivo') && `Cancelou: ${t('motivo').slice(0, 120)}`].filter(Boolean).join(' · ') } : x)), conv: { pergunta: undefined, stage: 'qualificado' }, titulo: 'Horário cancelado', recado: `${quem} desmarcou ${quandoTexto(e.start)}.${t('motivo') ? ` Motivo: ${t('motivo').slice(0, 120)}.` : ''}` };
  }
  if (nome === 'confirmar_presenca') {
    const e = qual(); if ('resultado' in e) return e;
    return { resultado: { feito: true, horario: quandoTexto(e.start) }, events: m.events.map((x) => (x.id === e.id ? { ...x, presenca: 'confirmada' as const } : x)), conv: { pergunta: undefined }, recado: `${quem} confirmou presença: ${quandoTexto(e.start)}.` };
  }
  if (nome === 'entrar_na_espera') {
    const d = t('data'); if (d && (!YMD.test(d) || d < hoje)) return nao('Data inválida: use AAAA-MM-DD, de hoje em diante.');
    const p = t('periodo'), x: EsperaAgenda = { id: novoId(), convId: m.conv.id, nome: quem, phone: m.conv.phone, data: d, periodo: p === 'manha' || p === 'tarde' ? p : 'qualquer', assunto: t('assunto').slice(0, 80), duracaoMin: 60, criadoEm: em };
    const v = vagaPara(x, m.company, m.events, m.agora);
    if (v) return nao('Tem vaga: ofereça este horário em vez da espera.', { vaga: `${v.slice(0, 10)} ${v.slice(11)}` });
    return { resultado: { feito: true, aviso: 'Quando abrir uma vaga, ele é avisado por aqui.' }, espera: [x, ...m.espera.filter((y) => y.convId !== m.conv.id)].slice(0, 60), recado: `${quem} entrou na lista de espera${d ? ` do dia ${diaMes(d)}` : ''}.` };
  }
  if (nome === 'agendar_retorno') {
    const d = t('data'); if (!YMD.test(d) || d <= hoje || dias(hoje, d) > 180) return nao('Use uma data de amanhã até 6 meses, no formato AAAA-MM-DD.');
    return { resultado: { feito: true, data: fmtDate(d, { weekday: true }) }, conv: { retorno: { data: d, motivo: t('motivo').slice(0, 60) } }, recado: `${quem} pediu para falar em ${diaMes(d)}${t('motivo') ? `: ${t('motivo').slice(0, 60)}` : ''}. Já está anotado.` };
  }
  if (nome === 'anotar_pagamento') {
    const l = m.rotina.cobrar ? cobrancasDele(m) : [], tipo = t('tipo'), d = t('data'); if (!l.length) return nao('Não há pagamento em aberto deste cliente.');
    const troca = (p: Partial<Charge>) => m.charges.map((c) => (l.some((x) => x.id === c.id) ? { ...c, ...p } : c)), total = brl(l.reduce((a, c) => a + c.amount, 0));
    if (tipo === 'diz_que_pagou') return { resultado: { feito: true, aviso: 'A equipe vai conferir.' }, charges: troca({ dizPagou: em }), titulo: 'Confira um pagamento', recado: `${quem} disse que já pagou ${total}. Confira e toque em Recebi.` };
    if (tipo === 'contesta') return { resultado: { feito: true, aviso: 'A equipe vai ver isso. Peça desculpas pelo incômodo.' }, charges: troca({ pausada: true }), conv: { needsHuman: true }, titulo: 'Cobrança contestada', recado: `${quem} não reconhece a cobrança de ${total}. O Joe parou de cobrar: fale com a pessoa.` };
    if (!YMD.test(d) || d < hoje || dias(hoje, d) > 15) return nao('A data combinada precisa ser em até 15 dias. Para mais que isso, chame chamar_responsavel.');
    return { resultado: { feito: true, combinado: fmtDate(d, { weekday: true }) }, charges: troca({ prometeu: d }), recado: `${quem} prometeu pagar ${total} em ${diaMes(d)}.` };
  }
  return nao('Ferramenta desconhecida.');
}

/** avisos que ficaram esperando um toque do dono (sem WhatsApp ligado, ou sem o modelo aprovado) */
export const esperandoToque = (l: AvisoJoe[]) => l.filter((a) => a.estado === 'toque');
