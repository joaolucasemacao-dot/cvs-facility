// Conversa do dono com qualquer agente: "Joe, você conseguiu algum cliente hoje?"
// O agente responde olhando os dados reais da empresa (resumo abaixo) — com IA quando ligada, ou direto dos números.
import type { AgentId } from '../agents/registry';
import { AGENTS } from '../agents/registry';
import * as P from '../agents/prompts';
import { getApp } from '../store/store';
import type { AdvisorMessage } from '../store/types';
import { aiReady, ask } from '../lib/ai';
import { addDays, fmtDate, toYMD } from '../lib/dates';
import { money, nowISO, uid } from '../lib/util';
import { cashBalance, chargesSummary, monthTotals, ym } from './finn';
import { fiscalSummary, salesForPeriod } from './hamilton';

const MASTER: Record<AgentId, string> = {
  hamilton: P.HAMILTON_PROMPT, joe: P.JOE_PROMPT, mac: P.MAC_PROMPT, finn: P.FINN_PROMPT, op: P.OP_PROMPT, harvey: P.HARVEY_PROMPT, sherlock: P.SHERLOCK_PROMPT,
};

/** "1 reunião", "3 reuniões", "nenhuma reunião" */
const plural = (n: number, um: string, varios: string, nenhum = 'nenhum') => (n === 0 ? `${nenhum} ${um}` : `${n} ${n === 1 ? um : varios}`);
const hoje = () => toYMD(new Date());

/** Números reais da área do agente, em frases curtas. */
export function agentBrief(agent: AgentId): string[] {
  const s = getApp();
  const d = hoje();
  switch (agent) {
    case 'joe': {
      const novosHoje = s.conversations.filter((c) => c.messages.some((m) => m.from === 'cliente' && m.at.slice(0, 10) === d));
      const marcadasHoje = s.events.filter((e) => e.source === 'joe' && e.createdAt.slice(0, 10) === d && e.status !== 'cancelado');
      const proximas = s.events.filter((e) => e.source === 'joe' && e.status === 'confirmado' && e.start.slice(0, 10) >= d);
      const qualificados = s.conversations.filter((c) => c.stage === 'qualificado').length;
      const pedem = s.conversations.filter((c) => c.needsHuman).length;
      return [
        novosHoje.length
          ? `Sim! Hoje ${plural(novosHoje.length, 'cliente falou', 'clientes falaram')} comigo: ${novosHoje.slice(0, 3).map((c) => c.contactName).join(', ')}.`
          : 'Hoje ainda nenhum cliente novo falou comigo.',
        marcadasHoje.length ? `Marquei ${plural(marcadasHoje.length, 'reunião', 'reuniões', 'nenhuma')} hoje, e temos ${plural(proximas.length, 'reunião', 'reuniões', 'nenhuma')} minha na agenda.` : `Temos ${plural(proximas.length, 'reunião', 'reuniões', 'nenhuma')} marcada por mim na agenda.`,
        qualificados ? `Tenho ${plural(qualificados, 'cliente quente', 'clientes quentes')} para fechar.` : '',
        pedem ? `${plural(pedem, 'conversa precisa', 'conversas precisam')} de você.` : '',
      ].filter(Boolean);
    }
    case 'finn': {
      const m = monthTotals(ym(new Date()));
      const ch = chargesSummary();
      return [
        `Saldo em caixa hoje: ${money(cashBalance())}.`,
        `No mês: receitas de ${money(m.income)}, despesas de ${money(m.expense)} e lucro de ${money(m.profit)}.`,
        ch.overdueCount ? `Temos ${plural(ch.overdueCount, 'cobrança atrasada', 'cobranças atrasadas')}, somando ${money(ch.overdueValue)}.` : 'Nenhuma cobrança atrasada.',
      ];
    }
    case 'op': {
      const amanha = toYMD(addDays(new Date(), 1));
      const ev = (dia: string) => s.events.filter((e) => e.start.slice(0, 10) === dia && e.status === 'confirmado').sort((a, b) => a.start.localeCompare(b.start));
      const abertas = s.tasks.filter((t) => t.status !== 'done');
      const atrasadas = abertas.filter((t) => t.due && t.due < d);
      const h = ev(d);
      return [
        h.length ? `Hoje temos ${plural(h.length, 'compromisso', 'compromissos')}: ${h.map((e) => `${e.title} às ${e.start.slice(11, 16)}`).join('; ')}.` : 'Hoje a agenda está livre.',
        `Amanhã: ${plural(ev(amanha).length, 'compromisso', 'compromissos')}.`,
        `${plural(abertas.length, 'tarefa aberta', 'tarefas abertas')}${atrasadas.length ? `, ${plural(atrasadas.length, 'atrasada', 'atrasadas')}` : ''}.`,
      ];
    }
    case 'hamilton': {
      const f = fiscalSummary();
      return [
        `Neste mês emitimos ${plural(f.monthCount, 'nota', 'notas')}, somando ${money(f.monthValue)}.`,
        `${plural(salesForPeriod('todas').length, 'venda espera', 'vendas esperam')} nota e ${plural(f.awaiting, 'nota aguarda', 'notas aguardam')} sua aprovação.`,
        f.blocked || f.rejected ? `${plural(f.blocked + f.rejected, 'nota precisa', 'notas precisam')} de correção.` : 'Nenhuma nota com erro.',
      ];
    }
    case 'mac': {
      const ag = s.posts.filter((p) => p.status === 'agendado');
      return [
        `Tenho ${plural(s.posts.filter((p) => p.status === 'rascunho').length, 'post em rascunho', 'posts em rascunho')} e ${plural(ag.length, 'agendado', 'agendados')}.`,
        `${plural(s.posts.filter((p) => p.status === 'publicado').length, 'post já foi publicado', 'posts já foram publicados')}.`,
      ];
    }
    case 'harvey': {
      const lim = toYMD(addDays(new Date(), 30));
      const vencendo = s.documents.filter((x) => x.expiresAt && x.expiresAt >= d && x.expiresAt <= lim);
      return [
        `O cofre tem ${plural(s.documents.length, 'documento', 'documentos')}.`,
        vencendo.length ? `${plural(vencendo.length, 'vence', 'vencem')} nos próximos 30 dias: ${vencendo.slice(0, 3).map((x) => x.name).join(', ')}.` : 'Nenhum documento vence nos próximos 30 dias.',
      ];
    }
    case 'sherlock': {
      const abertas = s.jobs.filter((j) => j.status === 'aberta');
      return [
        `${plural(abertas.length, 'vaga aberta', 'vagas abertas')}${abertas.length ? `: ${abertas.slice(0, 3).map((j) => j.title).join(', ')}` : ''}.`,
        `${plural(s.candidates.length, 'candidato', 'candidatos')} no processo e ${plural(s.employees.filter((e) => e.active).length, 'pessoa', 'pessoas')} na equipe.`,
      ];
    }
  }
}

/** Resposta do agente à pergunta do dono (texto final — é exatamente o que será falado). */
export async function perguntarAoAgente(agent: AgentId, pergunta: string, historico: AdvisorMessage[]): Promise<string> {
  const fatos = agentBrief(agent);
  if (!aiReady()) {
    return `${fatos.join(' ')}${/\?/.test(pergunta) ? '' : ' Se quiser, me dê a instrução completa na minha página.'}`;
  }
  const extra = [
    `## Dados reais de agora (${fmtDate(new Date(), { weekday: true })})`,
    ...fatos.map((f) => `- ${f}`),
    '## Como responder',
    'O dono está conversando com você por voz. Responda em português do Brasil, em 1 a 4 frases curtas e naturais para serem ouvidas,',
    'sem listas, sem markdown e sem emojis. Use só os dados acima; se algo não estiver neles, diga que não tem essa informação ainda.',
  ].join('\n');
  const messages = [...historico.slice(-8).map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: pergunta }];
  while (messages.length && messages[0].role !== 'user') messages.shift();
  const r = await ask({ agent, master: MASTER[agent], extra, messages, effort: 'low' });
  return r.replace(/[*_#`]+/g, '').trim() || fatos.join(' ');
}

export function adicionarAoChat(agent: AgentId, role: AdvisorMessage['role'], text: string): AdvisorMessage {
  const m: AdvisorMessage = { id: uid('tc_'), role, text, at: nowISO() };
  const atual = getApp().teamChat[agent] ?? [];
  getApp().patch({ teamChat: { ...getApp().teamChat, [agent]: [...atual, m].slice(-40) } });
  return m;
}

export const nomeDoAgente = (a: AgentId) => AGENTS[a].name;

/** Pergunta (para conversar) ou ordem (para a página do agente executar)? */
export function ehPergunta(texto: string): boolean {
  const t = texto.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const semNome = t.replace(/^(joe|jesse|lex|milton|mac|finn|op|harvey|sherlock|hamilton)[,:\s]+/, '');
  return /\?\s*$/.test(t) || /^(quant[oa]s?|qual|quais|como|quando|onde|por ?que|o que|ja|voce|tem|temos|teve|conseguiu|conseguimos|existe|ha |me (diz|conta|fala)|resum)/.test(semNome);
}
