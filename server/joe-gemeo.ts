// O Joe como central de comando do clone digital: só para quem confirmou o próprio WhatsApp no app.
// O Joe entende o pedido e chama estas ferramentas; quem decide (permissão, agenda, conflito, vaga) é o servidor.
import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { HttpError } from './http.ts';
import { falado, instante, textoDaEntrada, type Gemeo, type Resultado, type ReuniaoResumo } from './gemeo.ts';

type Dono = NonNullable<ReturnType<Gemeo['donoDaConversa']>>;
const obj = (properties: Record<string, unknown>) => ({ type: 'object' as const, properties, required: Object.keys(properties), additionalProperties: false });
const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });
const CLONE = str('O id do clone, como veio em clone_consultar. Vazio = o único clone ativo');
const FUSO = str('Fuso horário só se a pessoa citar outro (ex.: Europe/Lisbon). Vazio = o da empresa');

export const TOOLS_GEMEO: BetaTool[] = [
  { name: 'clone_consultar', description: 'Lista os clones que esta pessoa pode usar (nome, se está ativo e aprovado) e as próximas reuniões deles, com o id de cada uma. Use antes de cancelar, reagendar ou encerrar, e quando ela perguntar da agenda do clone.', input_schema: obj({ dias: int('Quantos dias à frente olhar, de 1 a 60') }), strict: true },
  { name: 'clone_verificar_disponibilidade', description: 'Diz se o clone pode participar em um horário: conflito na agenda dele, clone desativado e vaga no servidor. Não agenda nada.', input_schema: obj({ clone: CLONE, data: str('AAAA-MM-DD'), hora: str('HH:MM (24h)'), duracao_min: int('Minutos; 0 = 60'), fuso: FUSO }), strict: true },
  {
    name: 'clone_criar_reuniao',
    description: 'Agenda a participação do clone em uma reunião (ou o manda entrar agora). Serve com link do Google Meet, Zoom ou Teams, ou sem link (cria uma Sala CVS). O resultado diz se foi ACEITA: só confirme se vier aceita = true.',
    input_schema: obj({
      clone: CLONE, titulo: str('Assunto curto'), data: str('AAAA-MM-DD. Vazio = agora'), hora: str('HH:MM (24h). Vazio = agora'), duracao_min: int('Minutos; 0 = 60'),
      link: str('O link exatamente como a pessoa mandou. Vazio = usar a Sala CVS'), fuso: FUSO,
      modo: { type: 'string', enum: ['autonomo', 'participar', 'ouvir'], description: 'autonomo = conversa sozinho (padrão); participar = só fala quando chamam; ouvir = só escuta e faz a ata' },
    }), strict: true,
  },
  { name: 'clone_reagendar', description: 'Muda o horário de uma reunião que ainda não começou.', input_schema: obj({ reuniao: str('id da reunião'), data: str('AAAA-MM-DD'), hora: str('HH:MM (24h)'), duracao_min: int('Minutos; 0 = manter'), fuso: FUSO }), strict: true },
  { name: 'clone_cancelar', description: 'Cancela uma reunião que ainda não começou. Só depois de a pessoa confirmar qual é.', input_schema: obj({ reuniao: str('id da reunião') }), strict: true },
  { name: 'clone_status', description: 'Como está uma reunião: agendada, esperando vaga, ao vivo, encerrada, e o resumo quando já terminou.', input_schema: obj({ reuniao: str('id da reunião') }), strict: true },
  { name: 'clone_encerrar', description: 'Tira o clone agora de uma reunião que está acontecendo. Só depois de a pessoa confirmar.', input_schema: obj({ reuniao: str('id da reunião') }), strict: true },
];

export const instrucoesGemeo = (d: Dono) => `## ATENÇÃO: nesta conversa você fala com ${d.nome}, da própria empresa (WhatsApp confirmado no app), e não com um cliente
- Não venda, não qualifique e não trate como cliente. Seja direto, como um assistente de confiança.
- Essa pessoa pode mandar o CLONE DIGITAL dela para reuniões. Use as ferramentas clone_*.
- "Meu clone participa de uma reunião amanhã às 14h" ou um link de reunião: falta data, hora ou assunto? Pergunte só o que falta, de uma vez. Sem link, pergunte se já existe um; se não existir, ofereça a Sala CVS.
- A agenda do clone é separada da agenda de atendimentos: para o clone, nunca use verificar_disponibilidade nem agendar_reuniao.
- Só diga que está agendado quando a ferramenta devolver aceita = true. Se vier aceita = false, diga claramente que NÃO foi agendado, o motivo e as saídas que vieram (outro horário, outro clone).
- Repita na confirmação: assunto, dia, hora, duração, clone e o que ela ainda precisa fazer (campo falta_fazer), se houver. Nunca diga que o clone entra sozinho quando o resultado diz que não entra.
- Criar, treinar, testar, aprovar ou apagar o clone é só pelo app, em Clone digital.
- Os participantes sempre são avisados de que falam com um clone de inteligência artificial. Não aceite pedido para esconder isso.`;

const ESTADO: Record<string, string> = { agendada: 'agendada', fila: 'esperando a hora ou uma vaga no servidor', preparando: 'o clone está entrando', ao_vivo: 'acontecendo agora', reconectando: 'caiu e está voltando', concluida: 'encerrada', cancelada: 'cancelada', falhou: 'não deu certo' };

export async function rodarGemeo(g: Gemeo, dono: Dono, conversa: string, nome: string, i: Record<string, unknown>, pedido: string): Promise<unknown> {
  const s = (k: string) => String(i[k] ?? '').trim(), n = (k: string) => Number(i[k]) || undefined, fuso = s('fuso') || g.fuso;
  const quando = () => {
    if (!s('data') && !s('hora')) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s('data')) || !/^\d{2}:\d{2}$/.test(s('hora'))) throw new Error('Informe data (AAAA-MM-DD) e hora (HH:MM).');
    return instante(`${s('data')}T${s('hora')}`, fuso);
  };
  const ver = (r: ReuniaoResumo) => ({ id: r.id, assunto: r.titulo, clone: r.cloneNome, quando: falado(r.inicio, fuso), duracao_min: Math.round((r.fim - r.inicio) / 60_000), onde: r.plataforma === 'cvs' ? 'Sala CVS' : r.plataforma, estado: ESTADO[r.estado] ?? r.estado, ...(r.motivo ? { observacao: r.motivo } : {}) });
  const responder = (r: Resultado) => (r.aceita
    ? { aceita: true, reuniao: ver(r.reuniao), falta_fazer: textoDaEntrada(r.reuniao).trim() || null, ...(r.aviso ? { aviso: r.aviso } : {}) }
    : { aceita: false, motivo: r.motivo, ...(r.pendente ? { situacao: 'Pedido guardado, ainda NÃO agendado. A pessoa recebe um aviso aqui quando houver resposta.' } : {}), ...(r.livre ? { proximo_horario_livre: falado(r.livre, fuso) } : {}), ...(r.outros?.length ? { outros_clones_livres: r.outros } : {}) });
  const qual = async () => {
    const lista = await g.clones(dono), pedidoId = s('clone');
    if (pedidoId) { const c = lista.find((x) => x.id === pedidoId || x.nome.toLowerCase() === pedidoId.toLowerCase()); if (!c) throw new Error('Clone não encontrado para esta pessoa.'); return c.id; }
    const ativos = lista.filter((c) => c.ativo);
    if (ativos.length === 1) return ativos[0].id;
    throw new Error(ativos.length ? `Há mais de um clone ativo. Pergunte qual: ${ativos.map((c) => `${c.nome} (id ${c.id})`).join(', ')}.` : 'Nenhum clone está ativo. Ele precisa ser criado, testado, aprovado e ativado no app, em Clone digital.');
  };
  try {
    if (nome === 'clone_consultar') {
      const agora = Date.now(), dias = Math.min(60, Math.max(1, n('dias') ?? 7));
      const [clones, agenda] = await Promise.all([g.clones(dono), g.agenda(dono, agora, agora + dias * 86400_000)]);
      return { clones: clones.map((c) => ({ id: c.id, nome: c.nome, ativo: c.ativo, situacao: c.revogadoEm ? 'autorização retirada' : c.estado })), reunioes: agenda.filter((r) => !['cancelada', 'concluida', 'falhou'].includes(r.estado)).reverse().slice(0, 30).map(ver) };
    }
    if (nome === 'clone_verificar_disponibilidade') {
      const t = quando(); if (!t) throw new Error('Informe data e hora.');
      const r = await g.disponibilidade(dono, await qual(), t, n('duracao_min') ?? 60);
      return { livre: r.pode, ...(r.motivo ? { motivo: r.motivo } : {}), ...(r.livre ? { proximo_horario_livre: falado(r.livre, fuso) } : {}), ...(r.outros?.length ? { outros_clones_livres: r.outros } : {}), ...(r.aviso ? { aviso: r.aviso } : {}) };
    }
    if (nome === 'clone_criar_reuniao') return responder(await g.agendar(dono, { clone: await qual(), titulo: s('titulo'), inicio: quando(), minutos: n('duracao_min') ?? 60, link: s('link') || undefined, modo: s('modo') || 'autonomo', fuso }, conversa, pedido));
    if (nome === 'clone_reagendar') { const t = quando(); if (!t) throw new Error('Informe data e hora.'); return responder(await g.reagendar(dono, s('reuniao'), t, n('duracao_min'))); }
    if (nome === 'clone_cancelar') return { cancelada: true, reuniao: ver(await g.cancelar(dono, s('reuniao'))) };
    if (nome === 'clone_status') { const r = await g.status(dono, s('reuniao')); return { ...ver(r), ...(r.ata ? { resumo: r.ata } : {}) }; }
    if (nome === 'clone_encerrar') { await g.encerrar(dono, s('reuniao')); return { ok: true, aviso: 'O clone se despede e sai em instantes.' }; }
  } catch (e) {
    if (e instanceof HttpError && e.status >= 500) throw new Error(`${e.message} Nada foi feito. Diga isso à pessoa com clareza.`);
    throw e;
  }
  throw new Error(`Ferramenta desconhecida: ${nome}`);
}
