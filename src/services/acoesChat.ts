// O que cada agente consegue FAZER durante a conversa (não só responder): Lex marca e anota, Milton lança e cobra,
// Jesse cria posts, Sherlock abre vagas. Toda ação volta para o chat com um botão "Desfazer".
// Hamilton fica de fora de propósito (o dono vai definir as regras dele).
import type { AgentId } from '../agents/registry';
import { getApp } from '../store/store';
import type { Transaction, TxCategory } from '../store/types';
import { bool, enm, int, nullable, num, obj, str, type ToolHandler } from '../lib/ai';
import { addDays, toYMD } from '../lib/dates';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, demoExtract, toTransaction } from './finn';
import { tasksFromSpeech } from './op';
import { round2 } from '../lib/util';

export type TipoAcao = 'tarefa' | 'evento' | 'lancamento' | 'cobranca' | 'post' | 'vaga';
export interface AcaoChat { tipo: TipoAcao; id: string; rotulo: string; desfeito?: boolean }

const ids = <T extends { id: string }>(l: T[]) => new Set(l.map((x) => x.id));
const novos = <T extends { id: string }>(antes: Set<string>, depois: T[]) => depois.filter((x) => !antes.has(x.id));
const dataOk = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const horaOk = (s: unknown) => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);

/** Desfaz uma ação feita pelo agente no chat. */
export function desfazer(a: AcaoChat) {
  const s = getApp();
  if (a.tipo === 'tarefa') s.removeTask(a.id);
  if (a.tipo === 'evento') s.updateEvent(a.id, { status: 'cancelado' });
  if (a.tipo === 'lancamento') s.removeTransaction(a.id);
  if (a.tipo === 'cobranca') s.removeCharge(a.id);
  if (a.tipo === 'post') s.removePost(a.id);
  if (a.tipo === 'vaga') s.removeJob(a.id);
}

/** Ferramentas da IA para o agente (as ações já feitas são anotadas em `feitas`). */
export function ferramentasDo(agent: AgentId, feitas: AcaoChat[]): ToolHandler[] {
  const s = () => getApp();
  switch (agent) {
    case 'op': return [
      {
        def: { name: 'criar_tarefa', description: 'Anota uma tarefa na lista do dono. Use quando ele pedir para lembrar/anotar/fazer algo.', input_schema: obj({ titulo: str('verbo no infinitivo + objeto'), prazo: nullable(str('AAAA-MM-DD') as Record<string, unknown>), prioridade: enm(['baixa', 'media', 'alta']) }) as never },
        run: (i) => {
          const titulo = String(i.titulo ?? '').trim().slice(0, 200);
          if (!titulo) throw new Error('Título vazio.');
          const antes = ids(s().tasks);
          s().addTask({ title: titulo, due: dataOk(i.prazo) ? String(i.prazo) : undefined, priority: (['baixa', 'media', 'alta'].includes(String(i.prioridade)) ? i.prioridade : 'media') as 'media', status: 'todo', agent: 'op' });
          const t = novos(antes, s().tasks)[0];
          if (t) feitas.push({ tipo: 'tarefa', id: t.id, rotulo: `Tarefa: ${titulo}${t.due ? ` (até ${t.due.split('-').reverse().slice(0, 2).join('/')})` : ''}` });
          return { ok: true, tarefa: titulo };
        },
      },
      {
        def: { name: 'horarios_livres', description: 'Mostra os horários livres de um dia na agenda (use antes de marcar).', input_schema: obj({ data: str('AAAA-MM-DD'), duracao_min: int() }) as never },
        run: (i) => {
          if (!dataOk(i.data)) throw new Error('Data inválida (use AAAA-MM-DD).');
          return { livres: s().freeSlots(String(i.data), Number(i.duracao_min) || 60) };
        },
      },
      {
        def: { name: 'marcar_compromisso', description: 'Coloca um compromisso na agenda. Confira a data e a hora com o dono quando houver dúvida.', input_schema: obj({ titulo: str(), data: str('AAAA-MM-DD'), hora: str('HH:MM'), duracao_min: int(), com_quem: str('nome da pessoa ou vazio') }) as never },
        run: (i) => {
          if (!dataOk(i.data) || !horaOk(i.hora)) throw new Error('Data ou hora inválida.');
          const r = s().bookMeeting({ title: String(i.titulo ?? 'Compromisso').slice(0, 120), date: String(i.data), time: String(i.hora), durationMin: Math.min(480, Math.max(15, Number(i.duracao_min) || 60)), contactName: String(i.com_quem ?? '') || undefined, source: 'op' });
          if (!r.ok) return { ok: false, motivo: r.reason, alternativas: r.alternatives };
          feitas.push({ tipo: 'evento', id: r.event.id, rotulo: `Agenda: ${r.event.title} — ${String(i.data).split('-').reverse().slice(0, 2).join('/')} às ${String(i.hora)}` });
          return { ok: true };
        },
      },
    ];
    case 'finn': return [
      {
        def: { name: 'registrar_lancamento', description: 'Registra uma despesa ou receita que o dono contou.', input_schema: obj({ tipo: enm(['despesa', 'receita']), descricao: str(), categoria: enm([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]), valor: num('em reais'), recorrencia: enm(['unica', 'mensal', 'semanal', 'anual']), dia_vencimento: nullable(int() as Record<string, unknown>), ja_pago: bool() }) as never },
        run: (i) => {
          const valor = round2(Number(i.valor));
          if (!(valor > 0)) throw new Error('Valor inválido.');
          const tipo = i.tipo === 'receita' ? 'receita' : 'despesa';
          const cats = tipo === 'receita' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
          const categoria = (cats.includes(i.categoria as TxCategory) ? i.categoria : tipo === 'receita' ? 'Vendas de serviços' : 'Outras despesas') as TxCategory;
          const tx = toTransaction({ tipo, descricao: String(i.descricao ?? categoria).slice(0, 80), categoria, valor, recorrencia: (['unica', 'mensal', 'semanal', 'anual'].includes(String(i.recorrencia)) ? i.recorrencia : 'unica') as Transaction['recurrence'], dia_vencimento: Number(i.dia_vencimento) || null, precisa_confirmar: false, ja_pago: i.ja_pago !== false });
          const antes = ids(s().transactions);
          s().addTransactions([{ ...tx, source: 'audio' }]);
          const t = novos(antes, s().transactions)[0];
          if (t) feitas.push({ tipo: 'lancamento', id: t.id, rotulo: `${tipo === 'receita' ? 'Receita' : 'Despesa'}: ${t.description} — R$ ${valor.toFixed(2).replace('.', ',')}${t.recurrence !== 'unica' ? ` (${t.recurrence})` : t.status === 'pendente' ? ' (a pagar)' : ''}` });
          return { ok: true };
        },
      },
      {
        def: { name: 'criar_cobranca', description: 'Cria uma cobrança para um cliente que está devendo.', input_schema: obj({ cliente: str(), valor: num(), vencimento: str('AAAA-MM-DD'), telefone: str('WhatsApp ou vazio'), referente: str() }) as never },
        run: (i) => {
          const valor = round2(Number(i.valor));
          if (!(valor > 0) || !String(i.cliente ?? '').trim()) throw new Error('Cliente e valor são obrigatórios.');
          const antes = ids(s().charges);
          s().addCharge({ customer: String(i.cliente).trim(), phone: String(i.telefone ?? ''), description: String(i.referente ?? ''), amount: valor, due: dataOk(i.vencimento) ? String(i.vencimento) : toYMD(addDays(new Date(), 7)), status: 'aberta' });
          const c = novos(antes, s().charges)[0];
          if (c) feitas.push({ tipo: 'cobranca', id: c.id, rotulo: `Cobrança: ${c.customer} — R$ ${valor.toFixed(2).replace('.', ',')}` });
          return { ok: true };
        },
      },
    ];
    case 'mac': return [
      {
        def: { name: 'criar_posts', description: 'Cria posts e stories para o Instagram sobre um assunto (sem precisar de fotos novas: usa as fotos do negócio ou a arte da marca).', input_schema: obj({ assunto: str(), quantidade: int('1 a 3') }) as never },
        run: async (i) => {
          const { createFromBrief } = await import('./mac');
          const qtd = Math.min(3, Math.max(1, Number(i.quantidade) || 1));
          const r = await createFromBrief(String(i.assunto ?? ''), qtd);
          for (const p of r.posts.filter((x) => x.format === 'feed')) feitas.push({ tipo: 'post', id: p.id, rotulo: `Post: ${p.headline}` });
          return { ok: true, criados: qtd, aviso: 'Os posts ficam como rascunho na aba Feed para o dono revisar e aprovar.' };
        },
      },
    ];
    case 'sherlock': return [
      {
        def: { name: 'abrir_vaga', description: 'Cria uma vaga (como rascunho) para o dono revisar e publicar.', input_schema: obj({ titulo: str(), descricao: str(), requisitos: str(), salario: str('ou "a combinar"'), tipo: enm(['CLT', 'PJ', 'Estágio', 'Temporário', 'Freelancer']) }) as never },
        run: (i) => {
          const titulo = String(i.titulo ?? '').trim();
          if (!titulo) throw new Error('Título da vaga vazio.');
          const id = s().addJob({ title: titulo.slice(0, 80), description: String(i.descricao ?? ''), requirements: String(i.requisitos ?? ''), salary: String(i.salario ?? 'A combinar'), type: (['CLT', 'PJ', 'Estágio', 'Temporário', 'Freelancer'].includes(String(i.tipo)) ? i.tipo : 'CLT') as 'CLT', platforms: [], status: 'rascunho' });
          feitas.push({ tipo: 'vaga', id, rotulo: `Vaga (rascunho): ${titulo}` });
          return { ok: true };
        },
      },
    ];
    default: return [];
  }
}

/** Sem IA (modo demonstração): faz o pedido quando dá para entender sozinho. Devolve a frase da resposta, ou null. */
export async function acaoDemo(agent: AgentId, texto: string, feitas: AcaoChat[]): Promise<string | null> {
  const t = texto.replace(/^\s*(ei,?\s*)?(joe|jesse|lex|milton|harvey|sherlock|hamilton)[,:\s]+/i, '').trim();
  if (agent === 'finn') {
    const itens = demoExtract(t);
    if (!itens.length) return null;
    const tools = ferramentasDo('finn', feitas);
    for (const x of itens) tools[0].run({ tipo: x.tipo, descricao: x.descricao, categoria: x.categoria, valor: x.valor, recorrencia: x.recorrencia, dia_vencimento: x.dia_vencimento, ja_pago: x.ja_pago !== false });
    return itens.length === 1 ? 'Pronto, registrei no caixa.' : `Pronto, registrei ${itens.length} lançamentos.`;
  }
  if (agent === 'op') {
    if (!/\b(lembr|anot|preciso|tenho que|temos que|marca|agend|tarefa|nao esquecer|não esquecer)/i.test(t)) return null;
    const tarefas = await tasksFromSpeech(t);
    if (!tarefas.length) return null;
    const tool = ferramentasDo('op', feitas)[0];
    for (const x of tarefas) tool.run({ titulo: x.titulo, prazo: x.prazo, prioridade: x.prioridade });
    return tarefas.length === 1 ? 'Anotei na sua lista de tarefas.' : `Anotei ${tarefas.length} tarefas na sua lista.`;
  }
  if (agent === 'mac') {
    if (!/\b(post|posta|story|stories|instagram|publica|divulg|arte)/i.test(t)) return null;
    await ferramentasDo('mac', feitas)[0].run({ assunto: t, quantidade: 1 });
    return 'Criei um post com esse assunto. Ele está como rascunho na aba Feed para você revisar.';
  }
  return null;
}
