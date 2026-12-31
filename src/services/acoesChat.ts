// O que cada agente consegue FAZER durante a conversa (não só responder): Lex marca e anota, Milton lança e cobra,
// Jesse cria posts, Sherlock abre vagas. Toda ação volta para o chat com um botão "Desfazer".
import { n as nm } from '../lib/nomes';
import type { AgentId } from '../agents/registry';
import { getApp } from '../store/store';
import type { Transaction, TxCategory } from '../store/types';
import { bool, enm, int, nullable, num, obj, str, type ToolHandler } from '../lib/ai';
import { addDays, toYMD } from '../lib/dates';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, demoExtract, toTransaction } from './finn';
import { tasksFromSpeech } from './op';
import { plural, round2 } from '../lib/util';
import { pedeSoPrompt, promptBasico, quantasPediu } from '../lib/limites';

export type TipoAcao = 'tarefa' | 'evento' | 'lancamento' | 'cobranca' | 'post' | 'vaga' | 'nota';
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
  // nota: só some se ainda for rascunho (nota enviada ao emissor não se desfaz por aqui — cancelamento é na tela do Hamilton)
  if (a.tipo === 'nota') { const n = s.invoices.find((i) => i.id === a.id); if (n && (n.status === 'rascunho' || n.status === 'rejeitada')) s.removeInvoice(a.id); }
}

/** Ferramentas da IA para o agente (as ações já feitas são anotadas em `feitas`). */
export function ferramentasDo(agent: AgentId, feitas: AcaoChat[], maxPecas = 1): ToolHandler[] {
  let pecasNestePedido = 0;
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
    case 'mac': {
      const achar = (id: unknown) => { const l = s().posts; return (typeof id === 'string' && l.find((p) => p.id === id)) || l.find((p) => p.format === 'feed') || l[0]; };
      const formatos = ['feed45', 'feed11', 'story', 'carrossel', 'tiktok', 'youtube', 'linkedin', 'pinterest', 'outdoor', 'flyer', 'revista'];
      return [
        {
          def: { name: 'criar_pecas', description: 'Cria artes (com análise, direção de arte e revisão). Usa as fotos do negócio, o gerador de imagens ou uma peça tipográfica. Ficam esperando a aprovação do cliente.', input_schema: obj({ pedido: str('o pedido com as palavras do cliente: assunto, preço e prazo que ele deu. Não acrescente estilo, regra nem restrição'), quantidade: int('1. Só use 2 ou 3 se o cliente disser a quantidade'), formato: enm(['auto', ...formatos]) }) as never },
          run: async (i) => {
            const { criarPecas, versaoAtual } = await import('../jesse/estudio');
            // o app garante o limite: a quantidade que o cliente pediu, e nada além disso
            if (pecasNestePedido >= maxPecas) return { ok: false, motivo: 'Já criei o que foi pedido. Conte o resultado e pare por aqui.' };
            const qtd = Math.min(maxPecas - pecasNestePedido, Math.max(1, Number(i.quantidade) || 1));
            pecasNestePedido += qtd;
            const r = await criarPecas({ pedido: String(i.pedido ?? ''), fotos: [], qtd, formato: formatos.includes(String(i.formato)) ? (i.formato as never) : undefined });
            for (const p of r.posts.filter((x) => x.format === 'feed' || r.posts.every((y) => y.format === 'story'))) feitas.push({ tipo: 'post', id: p.id, rotulo: `Arte: ${p.headline}` });
            const v = r.posts[0] ? versaoAtual(r.posts[0]) : undefined;
            return { ok: true, ids: r.posts.map((p) => p.id), resumo: r.resumo, escrito_na_arte: v ? [v.plano.titulo, v.plano.apoio, v.plano.selo].filter(Boolean) : [], revisao: v?.revisao ? { passou: !v.revisao.graves.length, graves: v.revisao.graves, inspecao_visual: v.revisao.inspecaoVisual } : null, avisos: r.avisos, situacao: 'esperando aprovação do cliente (nada foi publicado)' };
          },
        },
        {
          def: { name: 'ajustar_peca', description: 'Aplica um ajuste pedido pelo cliente numa peça (muda só o necessário e cria uma nova versão).', input_schema: obj({ post_id: str('id da peça; vazio = a mais recente'), ajuste: str() }) as never },
          run: async (i) => {
            const p = achar(i.post_id);
            if (!p) throw new Error('Ainda não há nenhuma peça para ajustar.');
            const { alterarPost } = await import('../jesse/estudio');
            const r = await alterarPost(p, String(i.ajuste ?? ''));
            feitas.push({ tipo: 'post', id: p.id, rotulo: `Nova versão: ${r.post.headline}` });
            return { ok: true, resposta: r.resposta, versao: r.post.versoes?.length ?? 1 };
          },
        },
        {
          def: { name: 'outra_versao', description: 'Gera outra composição para a mesma peça, mantendo a mensagem.', input_schema: obj({ post_id: str('id da peça; vazio = a mais recente') }) as never },
          run: async (i) => {
            const p = achar(i.post_id);
            if (!p) throw new Error('Ainda não há nenhuma peça.');
            const { outraVersao } = await import('../jesse/estudio');
            const n = await outraVersao(p);
            feitas.push({ tipo: 'post', id: p.id, rotulo: `Outra versão: ${n.headline}` });
            return { ok: true, versao: n.versoes?.length ?? 1 };
          },
        },
        {
          def: { name: 'aprovar_arte', description: 'Marca a arte como aprovada (só quando o cliente disser que aprovou). NÃO publica.', input_schema: obj({ post_id: str('id da peça; vazio = a mais recente') }) as never },
          run: async (i) => {
            const p = achar(i.post_id);
            if (!p) throw new Error('Não achei a peça.');
            const { aprovarArte } = await import('../jesse/estudio');
            aprovarArte(p);
            return { ok: true, situacao: 'arte aprovada; publicação ainda NÃO autorizada' };
          },
        },
        {
          def: { name: 'autorizar_publicacao', description: 'Publica no Instagram uma peça JÁ APROVADA, somente depois de o cliente autorizar explicitamente a publicação. O app ainda mostra uma confirmação na tela.', input_schema: obj({ post_id: str('id da peça; vazio = a mais recente'), frase_do_cliente: str('a frase em que o cliente autorizou') }) as never },
          run: async (i) => {
            const p = achar(i.post_id);
            if (!p) throw new Error('Não achei a peça.');
            if (p.status !== 'aprovado') return { ok: false, motivo: 'A arte ainda não foi aprovada. Peça a aprovação antes.' };
            const { instagramReady, scheduleOnInstagram } = await import('./instagram');
            if (!instagramReady()) return { ok: false, motivo: nm('O Instagram não está conectado. O cliente pode baixar o arquivo final na página da Jesse (Salvar imagem) e publicar, ou conectar o Instagram em Conexões.') };
            const { confirmDialog } = await import('../components/ui');
            const ok = await confirmDialog(nm(`Autoriza a Jesse a publicar "${p.headline}" no Instagram${p.scheduledFor ? ` em ${p.scheduledFor.slice(8, 10)}/${p.scheduledFor.slice(5, 7)} às ${p.scheduledFor.slice(11, 16)}` : ' agora'}?`));
            if (!ok) return { ok: false, motivo: 'O cliente não confirmou na tela. Nada foi publicado.' };
            const r = await scheduleOnInstagram(p);
            if (!r.ok) { s().updatePost(p.id, { erroPublicacao: r.message }); return { ok: false, motivo: r.message }; }
            s().updatePost(p.id, { status: 'agendado', autorizadoEm: new Date().toISOString(), erroPublicacao: undefined });
            return { ok: true, situacao: `${r.message} A confirmação final vem do Instagram.` };
          },
        },
      ];
    }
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
    case 'hamilton': {
      // Hamilton conversa e age pelas ferramentas reais do motor fiscal. Emitir sempre pede confirmação na tela.
      const H = () => import('./hamilton');
      const linha = (i: import('../store/types').Invoice) => {
        const c = s().customers.find((x) => x.id === i.customerId);
        return { id: i.id, numero: i.number ?? null, cliente: c?.name ?? '', valor: i.amount, competencia: i.competence, status: i.simulada ? 'simulacao (nao foi a prefeitura)' : i.status, motivo: i.rejectionReason ?? null, erros: i.issues.filter((x) => x.level === 'erro').map((x) => x.message), pdf: !!i.danfseUrl, xml: !!i.temXml };
      };
      const acharNota = (ref: unknown) => { const t = String(ref ?? '').trim().toLowerCase(); return s().invoices.find((i) => i.id === t || (i.number ?? '').toLowerCase() === t || (i.number ?? '').toLowerCase() === `sim-${t}`); };
      return [
        {
          def: { name: 'consultar_notas', description: 'Lista notas fiscais reais do app, com filtros. Use para "notas deste mês", "alguma rejeitada?", "notas do cliente X".', input_schema: obj({ periodo: enm(['hoje', 'mes', 'mes_passado', 'ano', 'todas']), status: enm(['todas', 'autorizada', 'rejeitada', 'processando', 'aguardando_aprovacao', 'rascunho', 'cancelada', 'para_corrigir']), cliente: str('nome ou parte do nome; vazio = todos'), numero: str('número da nota; vazio = qualquer') }) as never },
          run: async (i) => {
            const { hasErrors } = await H();
            const hoje = toYMD(new Date());
            const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); const mp = toYMD(d).slice(0, 7);
            const per = String(i.periodo); const st = String(i.status); const cli = String(i.cliente ?? '').toLowerCase().trim(); const num = String(i.numero ?? '').trim();
            const lista = s().invoices.filter((n) => {
              if (per === 'hoje' && n.competence !== hoje) return false;
              if (per === 'mes' && !n.competence.startsWith(hoje.slice(0, 7))) return false;
              if (per === 'mes_passado' && !n.competence.startsWith(mp)) return false;
              if (per === 'ano' && !n.competence.startsWith(hoje.slice(0, 4))) return false;
              if (st === 'para_corrigir' && !(n.status === 'rejeitada' || (n.status === 'rascunho' && hasErrors(n.issues)))) return false;
              if (st !== 'todas' && st !== 'para_corrigir' && n.status !== st) return false;
              if (cli && !(s().customers.find((c) => c.id === n.customerId)?.name ?? '').toLowerCase().includes(cli)) return false;
              if (num && !(n.number ?? '').includes(num)) return false;
              return true;
            });
            const reais = lista.filter((n) => n.status === 'autorizada' && !n.simulada);
            return { total: lista.length, valor_autorizado: reais.reduce((a, n) => a + n.amount, 0), notas: lista.slice(0, 25).map(linha), obs: lista.length > 25 ? 'Mostrando 25; o resto está na aba Notas.' : undefined };
          },
        },
        {
          def: { name: 'explicar_nota', description: 'Mostra a situação de UMA nota e explica em linguagem simples o erro/rejeição e o que corrigir.', input_schema: obj({ nota: str('número da nota ou id') }) as never },
          run: async (i) => {
            const n = acharNota(i.nota);
            if (!n) return { ok: false, motivo: 'Não achei essa nota. Peça o número certo ou use consultar_notas.' };
            const { explicarErro, validateInvoice } = await H();
            const erros = (n.status === 'rascunho' || n.status === 'rejeitada' ? validateInvoice(n) : n.issues).filter((x) => x.level === 'erro').map((x) => x.message);
            return { ...linha(n), erros, explicacao: n.rejectionReason ? explicarErro(n.rejectionReason) : erros.length ? 'A nota tem dados para corrigir antes de ser enviada (veja erros).' : null, historico: n.history.slice(-5).map((h) => h.text) };
          },
        },
        {
          def: { name: 'pendencias_fiscais', description: 'O que precisa de atenção: vendas sem nota, notas aguardando aprovação, rejeitadas, presas em transmissão.', input_schema: obj({}) as never },
          run: async () => {
            const { fiscalSummary, salesForPeriod, reconcileProcessing } = await H();
            await reconcileProcessing().catch(() => undefined);
            const f = fiscalSummary();
            return { vendas_sem_nota: salesForPeriod('todas').length, aguardando_sua_aprovacao: f.awaiting, para_corrigir: f.blocked + f.rejected, transmitindo: f.processing, emissor: s().hamilton.provider === 'simulador' ? 'SIMULADOR (nada vai para a prefeitura; conecte em Conexões)' : `Focus NFe (${s().hamilton.environment})` };
          },
        },
        {
          def: { name: 'preparar_nota', description: 'Prepara (NÃO emite) uma nota para um cliente e serviço já cadastrados. Devolve o que falta corrigir. Nunca invente CPF/CNPJ ou valor.', input_schema: obj({ cliente: str('nome do cliente cadastrado'), servico: str('nome do serviço cadastrado'), valor: num('valor em reais'), descricao: str('descrição do serviço prestado (mínimo 10 caracteres)') }) as never },
          run: async (i) => {
            const { buildInvoice, findCustomerByName } = await H();
            const c = findCustomerByName(String(i.cliente ?? ''));
            if (!c) return { ok: false, falta: `Cliente "${String(i.cliente)}" não está cadastrado. Peça ao dono os dados (nome, CPF/CNPJ, e-mail) ou para cadastrar na aba Clientes.` };
            const nome = String(i.servico ?? '').toLowerCase();
            const sv = s().services.find((x) => x.name.toLowerCase() === nome) ?? s().services.find((x) => nome && x.name.toLowerCase().includes(nome)) ?? (s().services.length === 1 ? s().services[0] : undefined);
            if (!sv) return { ok: false, falta: `Qual serviço? Cadastrados: ${s().services.map((x) => x.name).join(', ') || 'nenhum (cadastre na aba Serviços)'}.` };
            const valor = Number(i.valor);
            if (!(valor > 0)) return { ok: false, falta: 'Qual o valor da nota?' };
            const inv = buildInvoice({ customerId: c.id, serviceId: sv.id, amount: valor, description: String(i.descricao ?? '') || sv.description || sv.name, competence: toYMD(new Date()) });
            s().upsertInvoice(inv);
            const erros = inv.issues.filter((x) => x.level === 'erro').map((x) => x.message);
            feitas.push({ tipo: 'nota', id: inv.id, rotulo: `Nota preparada: ${c.name} — R$ ${valor.toFixed(2).replace('.', ',')}` });
            return { ok: true, id: inv.id, cliente: c.name, servico: sv.name, valor, erros, avisos: inv.issues.filter((x) => x.level === 'aviso').map((x) => x.message), proximo_passo: erros.length ? 'Explique os erros ao dono; a nota não pode ser emitida assim.' : 'Pergunte se pode emitir. Só chame emitir_nota depois do sim.' };
          },
        },
        {
          def: { name: 'emitir_nota', description: 'Envia ao emissor uma nota JÁ preparada e sem erros, depois que o dono disse claramente que pode emitir. O app ainda pede confirmação na tela. O resultado é o retorno REAL do emissor.', input_schema: obj({ id: str('id da nota preparada') }) as never },
          run: async (i) => {
            const n = s().invoices.find((x) => x.id === String(i.id)) ?? acharNota(i.id);
            if (!n) return { ok: false, motivo: 'Nota não encontrada.' };
            const { emitInvoice, validateInvoice, hasErrors } = await H();
            const { podeEmitirNotas, getPapelNome } = await import('./connector');
            if (!podeEmitirNotas()) return { ok: false, motivo: `O acesso de ${getPapelNome()} não permite emitir notas. Peça ao dono ou a quem cuida do fiscal.` };
            if (hasErrors(validateInvoice(n))) return { ok: false, motivo: 'A nota tem erros e não pode ser emitida. Use explicar_nota.' };
            const c = s().customers.find((x) => x.id === n.customerId);
            const sim = s().hamilton.provider === 'simulador';
            const { confirmDialog } = await import('../components/ui');
            const ok = await confirmDialog(`${sim ? 'SIMULAÇÃO (o emissor não está conectado; nada vai para a prefeitura). ' : ''}Emitir a nota de R$ ${n.amount.toFixed(2).replace('.', ',')} para ${c?.name ?? 'o cliente'}${!sim && n.environment === 'producao' ? ' com valor fiscal' : ''}?`, { okLabel: sim ? 'Simular' : 'Emitir' });
            if (!ok) return { ok: false, motivo: 'O dono não confirmou na tela. Nada foi emitido.' };
            const r = await emitInvoice(n.id, { ownerApproved: true });
            if (!r) return { ok: false, motivo: 'Nota não encontrada.' };
            if (r.status === 'autorizada') feitas.push({ tipo: 'nota', id: r.id, rotulo: r.simulada ? `Simulação nº ${r.number} (sem valor fiscal)` : `NFS-e nº ${r.number} autorizada` });
            return { status: r.simulada ? 'simulacao_sem_valor_fiscal' : r.status, numero: r.number ?? null, motivo: r.rejectionReason ?? null, observacao: r.status === 'processando' ? nm('A prefeitura ainda está processando. Não emita de novo; o Hamilton confere sozinho.') : r.simulada ? 'Foi só uma simulação: diga isso claramente ao dono.' : undefined };
          },
        },
      ];
    }
    default: return [];
  }
}

/** Sem IA (modo demonstração): faz o pedido quando dá para entender sozinho. Devolve a frase da resposta, ou null. */
export async function acaoDemo(agent: AgentId, texto: string, feitas: AcaoChat[]): Promise<string | null> {
  const t = texto.replace(/^\s*(ei,?\s*)?(joe|jesse|lex|milton|harvey|sherlock|hamilton|espi[aã]o)[,:\s]+/i, '').trim();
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
  if (agent === 'hamilton') {
    const tools = ferramentasDo('hamilton', feitas);
    const norm = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/rejeit|erro|recusad|corrigir|problema/.test(norm)) {
      const r = await tools[0].run({ periodo: 'todas', status: 'para_corrigir', cliente: '', numero: '' }) as { total: number; notas: { numero: string | null; cliente: string; motivo: string | null; erros: string[] }[] };
      if (!r.total) return 'Nenhuma nota rejeitada ou com erro. Tudo em ordem.';
      return `${r.total === 1 ? 'Uma nota precisa' : `${r.total} notas precisam`} de correção. ${r.notas.slice(0, 3).map((n) => `${n.cliente}: ${n.motivo ?? n.erros[0] ?? 'dados a corrigir'}`).join('. ')}. Abra a aba Notas para ver o que fazer.`;
    }
    if (/nota|notas|emitid|faturad/.test(norm) && /mes|hoje|ano|quant|quais|lista|encontr|mostra/.test(norm)) {
      const periodo = /hoje/.test(norm) ? 'hoje' : /ano/.test(norm) ? 'ano' : /passad/.test(norm) ? 'mes_passado' : 'mes';
      const r = await tools[0].run({ periodo, status: 'autorizada', cliente: '', numero: '' }) as { total: number; valor_autorizado: number };
      const sim = getApp().hamilton.provider === 'simulador';
      return `${r.total ? `${r.total} nota${r.total > 1 ? 's' : ''} ${periodo === 'hoje' ? 'hoje' : periodo === 'ano' ? 'neste ano' : periodo === 'mes_passado' ? 'no mês passado' : 'neste mês'}, somando R$ ${r.valor_autorizado.toFixed(2).replace('.', ',')}.` : 'Nenhuma nota autorizada nesse período.'}${sim ? ' O emissor ainda não está conectado: nada foi enviado à prefeitura.' : ''}`;
    }
    if (/pendenc|pendent|falta|atencao/.test(norm)) {
      const r = await tools[2].run({}) as { vendas_sem_nota: number; aguardando_sua_aprovacao: number; para_corrigir: number; transmitindo: number };
      const p = [[r.vendas_sem_nota, 'venda(s) sem nota'], [r.aguardando_sua_aprovacao, 'nota(s) para você aprovar'], [r.para_corrigir, 'nota(s) para corrigir'], [r.transmitindo, 'nota(s) em envio']].filter(([q]) => q).map(([q, x]) => plural(`${q} ${x}`));
      return p.length ? `Tem ${p.join(', ').replace(/, ([^,]*)$/, ' e $1')}.` : 'Nenhuma pendência. Tudo em ordem.';
    }
    return null;
  }
  if (agent === 'mac') {
    if (pedeSoPrompt(t)) return promptBasico(t, getApp().company.segment) || 'Prompt de quê? Me diga o que deve aparecer na imagem.';
    if (/\b(legendas?|hashtags?|ideias?)\b/i.test(t) && !/\b(cri[ae]|fa[zç]a?|fazer)\s+(um|uma|o|a|\d|dois|duas|tr[eê]s)\s+(posts?|artes?|imagem|imagens|stor\w+|banner|flyer)\b/i.test(t)) return 'Texto novo eu só escrevo com a inteligência ligada. Mas posso criar a arte do post.';
    const quantas = quantasPediu(t);
    const tools = ferramentasDo('mac', feitas, quantas);
    const tem = getApp().posts.length > 0;
    if (tem && /\b(outra vers[aã]o|outra op[cç][aã]o|outro jeito)/i.test(t)) { await tools[2].run({ post_id: '' }); return 'Fiz outra versão. Gostou ou quer ajustar?'; }
    if (tem && /\b(aprov|gostei|ficou [oó]tim|pode ser essa)/i.test(t) && !/\b(publi|posta)/i.test(t)) { await tools[3].run({ post_id: '' }); return 'Arte aprovada. Quando quiser publicar, é só me autorizar.'; }
    if (tem && /\b(muda|troca|tira|coloca|deixa|aumenta|diminui|ajusta|mais claro|mais escuro|fundo|t[ií]tulo)/i.test(t) && !/\b(cria|crie|faz|faça|novo post|nova arte)/i.test(t)) {
      const r = await tools[1].run({ post_id: '', ajuste: t }) as { resposta: string };
      return `${r.resposta} Gostou ou quer ajustar?`;
    }
    if (!/\b(post|posta|story|stories|instagram|divulg|arte|imagem|imagens|anuncio|anúncio|banner|flyer|capa|thumbnail|miniatura|campanha)/i.test(t)) return null;
    await tools[0].run({ pedido: t, quantidade: quantas, formato: 'auto' });
    return quantas > 1 ? `Criei ${quantas} artes. Qual você prefere?` : 'Criei a arte. Gostou ou quer ajustar?';
  }
  return null;
}
