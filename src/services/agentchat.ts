// Conversa do dono com qualquer agente: "Joe, você conseguiu algum cliente hoje?"
// O agente responde olhando os dados reais da empresa (resumo abaixo) — com IA quando ligada, ou direto dos números.
import { n } from '../lib/nomes';
import type { AgentId } from '../agents/registry';
import { AGENTS } from '../agents/registry';
import * as P from '../agents/prompts';
import { getApp } from '../store/store';
import type { AdvisorMessage } from '../store/types';
import { aiReady, ask, runAgent } from '../lib/ai';
import { acaoDemo, ferramentasDo, type AcaoChat } from './acoesChat';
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
        s.produtos.length ? `No catálogo tenho ${plural(s.produtos.length, 'produto', 'produtos')}${s.produtos.some((p) => p.ativo && !p.fotos.length) ? `, ${plural(s.produtos.filter((p) => p.ativo && !p.fotos.length).length, 'ainda sem foto', 'ainda sem foto')}` : ''}.` : 'O catálogo ainda está vazio: cadastre os produtos com foto que eu mostro para os clientes.',
        s.comentarios.length ? `No Instagram, respondi ${plural(s.comentarios.filter((c) => c.status === 'respondido').length, 'comentário', 'comentários')}${s.comentarios.some((c) => c.status === 'pendente' || c.status === 'erro') ? `, e ${plural(s.comentarios.filter((c) => c.status === 'pendente' || c.status === 'erro').length, 'espera', 'esperam')} você` : ''}.` : '',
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
        s.hamilton.provider === 'simulador' ? `Emissor: SIMULADOR — nenhuma nota vai para a prefeitura até conectar o emissor em Conexões${f.simulated ? ` (${plural(f.simulated, 'simulação feita', 'simulações feitas')})` : ''}.` : `Emissor: Focus NFe, ambiente ${s.hamilton.environment === 'producao' ? 'PRODUÇÃO' : 'homologação (sem valor fiscal)'}.`,
      ];
    }
    case 'mac': {
      const ag = s.posts.filter((p) => p.status === 'agendado');
      const ultimo = s.posts.find((p) => p.format === 'feed') ?? s.posts[0];
      return [
        `Tenho ${plural(s.posts.filter((p) => p.status === 'rascunho').length, 'peça esperando aprovação', 'peças esperando aprovação')}, ${plural(s.posts.filter((p) => p.status === 'aprovado').length, 'aprovada', 'aprovadas')} e ${plural(ag.length, 'com publicação autorizada', 'com publicação autorizada')}.`,
        `${plural(s.posts.filter((p) => p.status === 'publicado').length, 'post já foi publicado', 'posts já foram publicados')}.`,
        ultimo ? `Peça mais recente: "${ultimo.headline}" (id ${ultimo.id}, ${ultimo.status}).` : 'Ainda não criei nenhuma peça.',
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

/** O que cada agente consegue fazer na conversa (para o próprio agente saber e para a tela explicar). */
export const PODE_FAZER: Partial<Record<AgentId, string>> = {
  op: 'anotar tarefas, ver horários livres e marcar compromissos na agenda',
  finn: 'registrar despesas e receitas e criar cobranças',
  mac: 'criar artes (posts, stories e outros formatos), ajustar uma peça, fazer outra versão, aprovar a arte e — só com autorização explícita — publicar no Instagram',
  sherlock: 'abrir vagas (como rascunho)',
  hamilton: 'consultar notas, explicar rejeições, ver pendências fiscais, preparar notas e — com a sua confirmação na tela — emitir',
};

/** Sem IA: responde SÓ o que foi perguntado, com os números do app; o que exige pensar, diz com franqueza que ainda não consegue. */
export function respostaSemIA(agent: AgentId, mensagem: string, fatos: string[], historico: AdvisorMessage[] = []): string {
  const t = mensagem.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const pode = PODE_FAZER[agent];
  const LIGAR = 'A inteligência ainda não foi ligada neste sistema, então por enquanto eu só consulto os números e faço o básico.';
  if (/^(oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem)[\s!,.?]*(tudo bem|tudo bom|jesse|joe)?[\s!.?]*$/.test(t.trim())) return `Oi! Tudo certo por aqui. ${fatos[0]}`;
  if (/(o que|q) (voce|vc|tu) (faz|sabe|consegue|pode)|como (voce|vc) (funciona|ajuda|pode)|me ajuda/.test(t)) return pode ? `Eu consigo ${pode}. É só pedir com as suas palavras.` : `${AGENTS[agent].description}`;
  if (/^(obrigad|valeu|show|beleza|ok|perfeito|legal|boa)\b/.test(t.trim())) return 'De nada! Quando precisar, é só chamar.';
  // cada fato só entra se tem a ver com a pergunta
  const TEMAS: [RegExp, RegExp][] = [
    [/client|falou|mensage|atend|conversa|lead/, /client|falou|conversa/i], [/reuni|marc|agend|compromiss|horario|hoje|amanha/, /reuni|compromiss|agenda|amanh/i], [/quente|fech|vend/, /quente|venda/i], [/produt|catalogo|foto/, /cat[aá]logo|produto/i],
    [/instagram|coment/, /Instagram/i], [/saldo|caixa|dinheiro|tenho/, /Saldo/i], [/lucro|receita|despesa|gast|ganh|fatur|mes/, /lucro|No m[eê]s|Neste m[eê]s/i], [/cobran|atras|dev(e|endo)|receber/, /cobran|atrasad/i], [/taref|fazer|pend/, /tarefa|espera|aguarda|aprova/i],
    [/nota|fiscal|imposto/, /nota/i], [/erro|rejeit|problema/, /erro|corre[cç]/i], [/post|arte|peca|public|ultim/, /post|pe[cç]a/i], [/document|contrato|venc/, /documento|venc/i], [/vaga|candidat|curriculo/, /vaga|candidat/i], [/equipe|funcionari/, /equipe/i],
  ];
  const quer = TEMAS.filter(([q]) => q.test(t)).map(([, f]) => f);
  const uteis = fatos.filter((f) => quer.some((q) => q.test(f)));
  const ultima = [...historico].reverse().find((m) => m.role === 'assistant')?.text ?? '';
  if (/resumo|como (esta|estao|foi|vai)|novidade|tudo\b/.test(t) && !uteis.length) return fatos.slice(0, 3).join(' ');
  if (uteis.length) { const r = uteis.slice(0, 2).join(' '); return r === ultima ? `É isso mesmo, nada mudou desde agora há pouco. ${LIGAR}` : r; }
  return `Essa eu ainda não consigo responder direito. ${LIGAR}${pode ? ` Posso ${pode}.` : ''}`;
}

/**
 * Conversa com o agente: ele responde olhando os dados reais e, quando o dono pede algo que ele sabe fazer, já faz
 * (e conta o que fez). A resposta é exatamente o que será falado.
 */
export async function conversar(agent: AgentId, mensagem: string, historico: AdvisorMessage[]): Promise<{ texto: string; acoes: AcaoChat[] }> {
  const fatos = agentBrief(agent);
  const acoes: AcaoChat[] = [];
  if (!aiReady()) {
    const feito = await acaoDemo(agent, mensagem, acoes);
    if (feito) return { texto: feito, acoes };
    return { texto: respostaSemIA(agent, mensagem, fatos, historico), acoes };
  }
  const tools = ferramentasDo(agent, acoes);
  const extra = [
    `## Dados reais de agora (${fmtDate(new Date(), { weekday: true })}, hoje é ${hoje()})`,
    ...fatos.map((f) => `- ${f}`),
    '## Como conversar',
    'Você está numa conversa com o dono da empresa (por voz ou texto). Converse como um funcionário de confiança: natural, próximo e objetivo.',
    'Responda em português do Brasil, em 1 a 4 frases curtas que soem bem ditas em voz alta: sem listas, sem markdown, sem emojis.',
    'Use só os dados acima e o que ele disser; se não tiver uma informação, diga que ainda não tem.',
    PODE_FAZER[agent]
      ? `Você pode ${PODE_FAZER[agent]} usando as ferramentas. Quando ele pedir, FAÇA (não peça permissão para o que é simples e reversível) e depois conte em uma frase o que fez. Se faltar um dado essencial (valor, data), pergunte antes.`
      : 'Se ele pedir algo que você não faz por aqui, explique em uma frase onde fazer no app (na sua página).',
    agent === 'hamilton' ? n('Regras do Hamilton: use SEMPRE as ferramentas para responder sobre notas (nunca de memória). Nunca diga que uma nota foi emitida ou autorizada sem o retorno da ferramenta emitir_nota com status autorizada; se vier simulacao_sem_valor_fiscal, diga claramente que foi só uma simulação. Nunca invente número, chave, CPF/CNPJ ou valor. Para emitir: primeiro preparar_nota, explique o resultado e só chame emitir_nota depois de o dono dizer que pode. Se faltar dado, pergunte só o que falta. Em dúvida tributária, recomende confirmar com o contador.') : '',
    agent === 'mac' ? n('Regras da Jesse: depois de criar ou ajustar, diga em uma frase o que criou e pergunte: "Gostou dessa versão? Posso encaminhar para publicação ou deseja algum ajuste?". Aprovar a arte e autorizar a publicação são coisas diferentes: só chame autorizar_publicacao quando o cliente disser claramente que pode publicar. Nunca diga que publicou: a confirmação vem do Instagram. Se faltar algo essencial (ex.: preço de uma promoção), pergunte só isso; senão, comece a trabalhar.') : '',
  ].filter(Boolean).join('\n');
  const messages = [...historico.slice(-10).map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: mensagem }];
  while (messages.length && messages[0].role !== 'user') messages.shift();
  // a conversa não pode ter duas falas seguidas do mesmo lado
  const limpas = messages.filter((m, i) => i === 0 || m.role !== messages[i - 1].role || m.role === 'user');
  const texto = tools.length
    ? (await runAgent({ agent, master: MASTER[agent], extra, messages: limpas, tools, effort: 'low', maxSteps: 6 })).text
    : await ask({ agent, master: MASTER[agent], extra, messages: limpas, effort: 'low' });
  const limpo = texto.replace(/[*_#`]+/g, '').trim();
  return { texto: limpo || (acoes.length ? 'Pronto, feito.' : fatos.join(' ')), acoes };
}

/** Compatibilidade: pergunta simples (sem ações). */
export async function perguntarAoAgente(agent: AgentId, pergunta: string, historico: AdvisorMessage[]): Promise<string> {
  return (await conversar(agent, pergunta, historico)).texto;
}

export function adicionarAoChat(agent: AgentId, role: AdvisorMessage['role'], text: string, acoes?: AcaoChat[]): AdvisorMessage {
  const m: AdvisorMessage = { id: uid('tc_'), role, text, at: nowISO(), ...(acoes?.length ? { acoes } : {}) };
  const atual = getApp().teamChat[agent] ?? [];
  getApp().patch({ teamChat: { ...getApp().teamChat, [agent]: [...atual, m].slice(-40) } });
  return m;
}

export const nomeDoAgente = (a: AgentId) => AGENTS[a].name;

/** Marca uma ação do chat como desfeita. */
export function marcarDesfeita(agent: AgentId, msgId: string, acaoId: string) {
  const chat = getApp().teamChat[agent] ?? [];
  getApp().patch({ teamChat: { ...getApp().teamChat, [agent]: chat.map((m) => (m.id !== msgId ? m : { ...m, acoes: m.acoes?.map((a) => (a.id === acaoId ? { ...a, desfeito: true } : a)) })) } });
}

/** Pergunta (para conversar) ou ordem (para a página do agente executar)? */
export function ehPergunta(texto: string): boolean {
  const t = texto.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const semNome = t.replace(/^(joe|jesse|lex|milton|mac|finn|op|harvey|sherlock|hamilton)[,:\s]+/, '');
  return /\?\s*$/.test(t) || /^(quant[oa]s?|qual|quais|como|quando|onde|por ?que|o que|ja|voce|tem|temos|teve|conseguiu|conseguimos|existe|ha |me (diz|conta|fala)|resum)/.test(semNome);
}
