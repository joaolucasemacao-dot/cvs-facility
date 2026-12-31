// Personalização dos agentes por áudio: a IA faz as perguntas certas para o tipo de negócio
// e transforma as respostas faladas nas instruções ("o cérebro") de cada agente.
import { n as nm } from '../lib/nomes';
import { getApp } from '../store/store';
import { AGENTS , agenteDoPlano } from '../agents/registry';
import { aiReady, arr, int, obj, str, structured } from '../lib/ai';
import { ORDEM, PERGUNTAS_PADRAO, respondida, validarPerguntas, type AgentePersonalizavel, type Pergunta } from '../lib/personalizar';

const MASTER = `Você é a responsável pela implantação da CVS Facility. Cada agente da equipe precisa ficar 100% contextualizado sobre a empresa para não errar com os clientes.
Agentes: Joe (vendas e WhatsApp — o mais importante), Jesse (Instagram e artes), Milton (finanças), Lex (agenda e operação), Harvey (jurídico, perguntas simples), Sherlock (RH).
Hamilton (notas fiscais): guarde só o que o dono disser. Nunca escreva alíquota, código de serviço ou regra de imposto que ele não falou.`;

const PAPEL: Record<AgentePersonalizavel, string> = {
  joe: 'atende clientes no WhatsApp, passa preços, tira dúvidas e marca horários',
  mac: 'cuida do Instagram e cria as artes',
  finn: 'cuida do caixa, contas e cobranças',
  op: 'cuida da agenda, horários e tarefas',
  harvey: 'cuida de contratos e documentos (perguntas simples)',
  sherlock: 'cuida da equipe e das contratações',
  espiao: 'descobre os anúncios que dão certo no ramo e dá ideias',
  hamilton: 'emite as notas fiscais (o imposto vem do cadastro, nunca daqui)',
};

/** Perguntas feitas sob medida para o negócio (com IA); sem IA, as perguntas padrão. */
export async function perguntasPara(): Promise<Record<AgentePersonalizavel, Pergunta[]>> {
  const base = { ...PERGUNTAS_PADRAO };
  const { company } = getApp();
  if (!aiReady() || !(company.sobre || company.segment)) return base;
  const item = obj({ texto: str('Pergunta curta e direta, como numa conversa'), palavras: arr(str('palavra-chave em minúsculas que aparece na resposta falada')) });
  const schema = obj(Object.fromEntries(ORDEM.map((a) => [a, arr(item)])));
  try {
    const r = await structured<Record<string, unknown>>({
      agent: agenteDoPlano('op'), master: MASTER, schema, effort: 'low',
      content: nm(`Empresa: ${company.tradeName || company.name || '(sem nome)'} — ${company.segment || ''}\nComo funciona (explicado pelo dono): ${company.sobre || '(não explicado)'}\n\nPara cada agente, escreva as perguntas que o dono deve responder em áudio para o agente trabalhar sem errar NESTE tipo de negócio. Joe: 7 a 9 perguntas (preços, desconto, pagamento, jeito de falar, dúvidas frequentes, o que nunca dizer, quando chamar um responsável, agendamento, e o que for específico deste negócio). Harvey: 3 perguntas simples. Os demais: 4 perguntas. Para cada pergunta, dê 3 a 6 palavras-chave que aparecem numa resposta falada.`),
    });
    for (const a of ORDEM) base[a] = validarPerguntas(r[a], PERGUNTAS_PADRAO[a]);
    // as perguntas essenciais do Joe nunca saem (desconto, preços, quando chamar alguém)
    for (const essencial of PERGUNTAS_PADRAO.joe.slice(0, 3).concat(PERGUNTAS_PADRAO.joe[6])) {
      if (!base.joe.some((x) => x.palavras.some((w) => essencial.palavras.includes(w)))) base.joe.push(essencial);
    }
  } catch { /* fica com as padrão */ }
  return base;
}

export interface ResultadoAgente { instrucoes: string; faltando: number[]; usouIA: boolean }

/** Resposta falada → instruções do agente + quais perguntas ficaram sem resposta. */
export async function processarRespostas(agente: AgentePersonalizavel, perguntas: Pergunta[], transcricao: string): Promise<ResultadoAgente> {
  const porPalavra = perguntas.map((pg, i) => (respondida(pg, transcricao) ? -1 : i)).filter((i) => i >= 0);
  if (!aiReady()) return { instrucoes: `O que o dono explicou: ${transcricao.trim()}`, faltando: porPalavra, usouIA: false };
  const { company } = getApp();
  try {
    const r = await structured<{ instrucoes: string; perguntas_sem_resposta: number[] }>({
      agent: agente, master: MASTER, effort: 'low',
      schema: obj({ instrucoes: str('Instruções claras para o agente, na segunda pessoa ("Você deve…"), fiéis ao que o dono disse, sem inventar nada'), perguntas_sem_resposta: arr(int('número da pergunta (começa em 1)')) }),
      content: `Empresa: ${company.tradeName || company.name || ''} — ${company.segment || ''}. ${company.sobre || ''}\nAgente: ${AGENTS[agente].name}, que ${PAPEL[agente]}.\nPerguntas feitas ao dono:\n${perguntas.map((pg, i) => `${i + 1}. ${pg.texto}`).join('\n')}\n\nResposta falada do dono (transcrição, pode ter erros de reconhecimento):\n"""${transcricao.trim()}"""\n\nEscreva as instruções do agente e diga quais perguntas o dono NÃO respondeu.`,
    });
    const faltando = (Array.isArray(r.perguntas_sem_resposta) ? r.perguntas_sem_resposta : []).map((n) => Number(n) - 1).filter((i) => i >= 0 && i < perguntas.length);
    return { instrucoes: (r.instrucoes || transcricao).trim().slice(0, 4000), faltando: [...new Set(faltando)].sort((a, b) => a - b), usouIA: true };
  } catch {
    return { instrucoes: `O que o dono explicou: ${transcricao.trim()}`, faltando: porPalavra, usouIA: false };
  }
}

export function salvarPersonalizacao(agente: AgentePersonalizavel, instrucoes: string, naoSeAplica: string[], segundos: number) {
  const s = getApp();
  const extra = naoSeAplica.length ? `\n\nNão se aplica a esta empresa (o dono confirmou): ${naoSeAplica.join('; ')}.` : '';
  s.addTraining(agente, { title: 'Personalização por áudio', transcript: `${instrucoes.trim()}${extra}`, durationSec: segundos, active: true });
  s.log(agente, `${AGENTS[agente].name} foi personalizado pelo áudio do dono.`);
}

export function registrarAceite() {
  getApp().setSettings({ aceiteInstrucoes: new Date().toISOString() });
}
