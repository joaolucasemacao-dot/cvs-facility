import { FERRAMENTAS, type FerramentaId } from '../lib/ferramentas';
import { nomeDe, nomesAtuais, trocouGenero } from '../lib/nomes';
export type AgentId = 'joe' | 'mac' | 'finn' | 'op' | 'harvey' | 'sherlock' | 'hamilton' | 'espiao';

export interface AgentDef {
  id: AgentId;
  name: string;
  role: string;
  area: string;
  color: string;
  /** cor suave (fundo de chips, cartões) */
  soft: string;
  /** cor do cabeçalho e dos botões, quando não é a cor principal escurecida */
  tom?: string;
  /** cor do texto sobre a cor principal */
  onColor: string;
  tagline: string;
  description: string;
  channels: string[];
  /** Caminho da arte do personagem (ex.: '/agents/joe.png'). Enquanto for null, usamos o avatar com a inicial. */
  image: string | null;
  /** personagem de corpo inteiro (fundo transparente) para o cabeçalho do agente */
  body: string | null;
  /** Ideias do que gravar em áudio para treinar o agente */
  trainingHints: string[];
}

export const AGENTS: Record<AgentId, AgentDef> = {
  hamilton: {
    id: 'hamilton',
    get name() { return nomeDe(nomesAtuais(), 'hamilton').nome; },
    role: 'Agente Fiscal',
    area: 'Fiscal',
    color: '#E5383B',
    soft: '#FDECEC',
    onColor: '#FFFFFF',
    tagline: 'Emite e controla todas as suas notas fiscais.',
    description:
      'O carro-chefe da equipe. Valida cada dado antes de emitir, emite notas em lote com um único comando e aprende com as suas aprovações até poder trabalhar sozinho.',
    channels: ['Emissor de NFS-e / NF-e', 'Prefeitura / Sefaz'],
    get image() { return retrato('hamilton', ''); },
    get body() { return retrato('hamilton', '-corpo'); },
    trainingHints: [
      'Quais serviços você vende e o código de cada um',
      'Quais clientes recebem nota e quando (na hora, no fim do dia, no fim do mês)',
      'Regras de retenção (ISS retido, IR, PIS/COFINS) que o contador te passou',
      'O que escrever na descrição da nota',
    ],
  },
  joe: {
    id: 'joe',
    get name() { return nomeDe(nomesAtuais(), 'joe').nome; },
    role: 'Comercial',
    area: 'Vendas & Atendimento',
    color: '#16A34A',
    soft: '#E8F7EE',
    onColor: '#FFFFFF',
    tagline: 'Atende WhatsApp e Instagram, mostra os produtos e marca reuniões.',
    description:
      'Responde clientes no WhatsApp, no Direct e nos comentários do Instagram com o seu jeito de vender, envia as fotos dos produtos do catálogo, qualifica cada contato e marca os horários direto na agenda, sem conflito.',
    channels: ['WhatsApp Business', 'Instagram Direct', 'Comentários'],
    get image() { return retrato('joe', ''); },
    get body() { return retrato('joe', '-corpo'); },
    trainingHints: [
      'Como você cumprimenta um cliente novo',
      'Seus serviços, preços e condições de pagamento',
      'Respostas para as objeções mais comuns ("tá caro", "vou pensar")',
      'Seus horários de atendimento e quando marcar reuniões',
    ],
  },
  mac: {
    id: 'mac',
    get name() { return nomeDe(nomesAtuais(), 'mac').nome; },
    role: 'Marketing',
    area: 'Social Media',
    color: '#8B5CF6',
    soft: '#F1ECFE',
    onColor: '#FFFFFF',
    tagline: 'Transforma as fotos do dia em posts de cinema.',
    description:
      'Você manda as fotos do dia; a Jesse faz o tratamento cinematográfico, escreve as legendas, monta os stories e organiza o calendário do Instagram.',
    channels: ['Instagram', 'Galeria de fotos'],
    get image() { return retrato('mac', ''); },
    get body() { return retrato('mac', '-corpo'); },
    trainingHints: [
      'Como é o tom da sua marca (sério, acolhedor, divertido)',
      'Quem é o seu cliente ideal',
      'O que você NUNCA quer que apareça nos posts',
      'Datas, campanhas e serviços que quer destacar',
    ],
  },
  finn: {
    id: 'finn',
    get name() { return nomeDe(nomesAtuais(), 'finn').nome; },
    role: 'Financeiro',
    area: 'Finanças',
    color: '#D4A017',
    soft: '#FBF4DE',
    onColor: '#FFFFFF',
    tagline: 'Receitas, despesas, caixa, lucro e projeções.',
    description:
      'Você explica suas despesas por áudio; o Milton organiza tudo em categorias, controla o fluxo de caixa, as cobranças e projeta os próximos meses.',
    channels: ['Banco / Open Finance', 'Planilhas'],
    get image() { return retrato('finn', ''); },
    get body() { return retrato('finn', '-corpo'); },
    trainingHints: [
      'Cada despesa fixa: o que é, quanto custa e o dia que vence',
      'Suas fontes de receita',
      'Quanto você quer guardar de reserva',
      'Clientes que costumam atrasar pagamento',
    ],
  },
  op: {
    id: 'op',
    get name() { return nomeDe(nomesAtuais(), 'op').nome; },
    role: 'Operações',
    area: 'Agenda & Processos',
    color: '#F97316',
    soft: '#FEF0E6',
    onColor: '#FFFFFF',
    tagline: 'Agenda, tarefas, prazos e processos.',
    description:
      'Recebe as reuniões fechadas pelo Joe e coloca na agenda sem conflito de horário, organiza tarefas e prazos e mantém a empresa rodando.',
    channels: ['Agenda (Google / celular)', 'Joe → Lex'],
    get image() { return retrato('op', ''); },
    get body() { return retrato('op', '-corpo'); },
    trainingHints: [
      'Seu horário de funcionamento e intervalos',
      'Quanto tempo dura cada tipo de reunião ou atendimento',
      'Rotinas que se repetem toda semana',
      'Quem é responsável por cada tarefa',
    ],
  },
  harvey: {
    id: 'harvey',
    get name() { return nomeDe(nomesAtuais(), 'harvey').nome; },
    role: 'Jurídico',
    area: 'Contratos & Documentos',
    color: '#1E3A8A',
    soft: '#E7ECF7',
    onColor: '#FFFFFF',
    tagline: 'Contratos, documentos e dúvidas jurídicas.',
    description:
      'Analisa riscos, revisa e redige contratos, guarda seus documentos organizados e responde dúvidas com base na legislação brasileira.',
    channels: ['Cofre de documentos', 'Legislação (Planalto)'],
    get image() { return retrato('harvey', ''); },
    get body() { return retrato('harvey', '-corpo'); },
    trainingHints: [
      'Tipo de empresa e área de atuação',
      'Contratos que você mais usa',
      'Problemas jurídicos que já teve',
      'Seu advogado/contador de confiança (para encaminhar casos)',
    ],
  },
  sherlock: {
    id: 'sherlock',
    get name() { return nomeDe(nomesAtuais(), 'sherlock').nome; },
    role: 'Recursos Humanos',
    area: 'Pessoas',
    color: '#06B6D4',
    soft: '#E3F7FB',
    onColor: '#FFFFFF',
    tagline: 'Recruta, seleciona, treina e organiza a equipe.',
    description:
      'Publica vagas nas plataformas de emprego, faz a triagem dos candidatos, organiza a equipe e envia comunicados — sempre com a sua aprovação.',
    channels: ['Plataformas de vagas', 'WhatsApp'],
    get image() { return retrato('sherlock', ''); },
    get body() { return retrato('sherlock', '-corpo'); },
    trainingHints: [
      'O perfil de funcionário que dá certo na sua empresa',
      'Benefícios e salários de cada cargo',
      'Regras internas (horário, uniforme, atrasos)',
      'Como você gosta que a equipe seja cobrada',
    ],
  },
  espiao: {
    id: 'espiao',
    get name() { return nomeDe(nomesAtuais(), 'espiao').nome; },
    role: 'Investigador de anúncios',
    area: 'Tráfego pago',
    color: '#7A5236',
    soft: '#F4ECE4',
    tom: '#2B1D15',
    onColor: '#FFFFFF',
    tagline: 'Descobre os anúncios que mais dão certo no seu ramo.',
    description:
      'Procura na Biblioteca de Anúncios da Meta quem está anunciando no seu ramo, mostra o que está dando certo, analisa a imagem e o vídeo e entrega ideias prontas para a sua empresa.',
    channels: ['Facebook', 'Instagram'],
    get image() { return retrato('espiao', ''); },
    get body() { return retrato('espiao', '-corpo'); },
    trainingHints: [
      'O que você quer vender mais',
      'Quem é o seu cliente ideal',
      'Concorrentes que você admira',
      'O que nunca pode aparecer num anúncio seu',
    ],
  },
};

export const AGENT_ORDER: AgentId[] = ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'espiao'];

/** Plano do cliente da revenda (null = todos os agentes). */
let liberados: AgentId[] | null = null;
let ligadas: string[] | null = null;
export const definirPlano = (a: string[] | null | undefined, f?: string[] | null) => {
  ligadas = f ?? null;
  liberados = a?.length ? AGENT_ORDER.filter((id) => a.includes(id)) : null;
  if (liberados) {
    // cliente da revenda: o Joe atende só no WhatsApp
    Object.assign(AGENTS.joe, {
      tagline: 'Atende seus clientes no WhatsApp 24 horas e marca os horários.',
      description: 'Responde seus clientes no WhatsApp 24 horas, com o seu jeito de vender: tira dúvidas, manda as fotos dos produtos e marca os horários na agenda.',
      channels: ['WhatsApp'],
    });
  }
};
export const planoCliente = () => liberados;
/** no app do cliente: a revenda ligou esta ferramenta? (fora dele, sempre tem) */
export const temFerramenta = (f: FerramentaId) => !ligadas || ligadas.includes(f);
export const ferramentasLigadas = () => FERRAMENTAS.filter((f) => temFerramenta(f.id));
/** rostos fixos, mesmo fora do plano: Sherlock investiga (clientes e segurança), Milton corta gastos, Lex cuida das avaliações */
const ROSTO_FIXO: Partial<Record<FerramentaId, AgentId>> = { prospeccao: 'sherlock', gastos: 'finn', avaliacoes: 'op', seguranca: 'sherlock' };
/** quem apresenta a ferramenta na tela */
export const rostoDa = (f: FerramentaId): AgentId => ROSTO_FIXO[f] ?? agenteDoPlano(FERRAMENTAS.find((x) => x.id === f)!.agente);
/** quem assina o pedido à IA: sempre um agente que o cliente tem */
export const assinaDa = (f: FerramentaId): AgentId => agenteDoPlano(FERRAMENTAS.find((x) => x.id === f)!.agente);
/** Agente que assina um pedido à IA: o preferido, ou um que o cliente contratou (o servidor bloqueia os outros). */
export const agenteDoPlano = (pref: AgentId): AgentId => (!liberados || liberados.includes(pref) ? pref : liberados[0]);
export const agentList = () => (liberados ?? AGENT_ORDER).map((id) => AGENTS[id]);

/** artigo de cada agente ("o Joe", "a Jesse") */
export const artigo = (a: AgentId) => nomeDe(nomesAtuais(), a).genero;
/** "o Joe e a Jesse" */
export const nomesCom = (ids: AgentId[], comArtigo = true) => {
  const n = ids.map((a) => (comArtigo ? `${artigo(a)} ${AGENTS[a].name}` : AGENTS[a].name));
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
};
/** no app do cliente: tem este agente no plano? (fora dele, sempre tem) */
export const temNoPlano = (a: AgentId) => { const p = planoCliente(); return !p || p.includes(a); };

/** Retrato do agente. Se o dono trocou o gênero do nome, usa um rosto que combina e que não seja de outro agente do mesmo app; senão, o símbolo. */
function retrato(id: AgentId, parte: '' | '-corpo'): string | null {
  if (!trocouGenero(id)) return `./agents/${id}${parte}.webp`;
  const plano = planoCliente();
  const outro = ((artigo(id) === 'a' ? ['op', 'mac'] : ['joe', 'finn', 'harvey']) as AgentId[]).find((x) => plano && !plano.includes(x));
  return outro ? `./agents/${outro}${parte}.webp` : null;
}
