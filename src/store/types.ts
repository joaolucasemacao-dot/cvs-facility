import type { Saldo } from '../lib/creditos';
import type { AgentId } from '../agents/registry';

export type ID = string;

export type TaxRegime = 'mei' | 'simples' | 'presumido' | 'real';

export interface Company {
  name: string;
  tradeName: string;
  segment: string;
  cnpj: string;
  inscricaoMunicipal: string;
  city: string;
  uf: string;
  ibgeCode: string;
  regime: TaxRegime;
  phone: string;
  email: string;
  owner: string;
  instagram: string;
  address: string;
  openHour: string; // "08:00"
  closeHour: string; // "18:00"
  workDays: number[]; // 0=domingo ... 6=sábado
  /** respiro entre um atendimento e outro, e a pausa do almoço (o Joe não marca nela) */
  intervaloMin?: number;
  pausaDe?: string;
  pausaAte?: string;
  /** até 3 fotos do negócio (chaves dos arquivos guardados) */
  fotos?: string[];
  /** a foto escolhida como capa do painel */
  capa?: string;
  /** como a empresa funciona, explicado pelo dono no áudio de boas-vindas (todos os agentes leem) */
  sobre?: string;
}

export interface Settings {
  anthropicKey: string;
  model: string;
  onboarded: boolean;
  /** escala de esforço de raciocínio usada nas tarefas mais difíceis */
  effort: 'low' | 'medium' | 'high';
  /** modelo do Joe no WhatsApp (vazio = o mesmo dos agentes). Sonnet custa metade. */
  modeloJoe?: string;
  /** quando o dono confirmou que revisou as instruções dos agentes (personalização por áudio) */
  aceiteInstrucoes?: string;
  /** vozes e áudio das respostas dos agentes */
  voz?: Partial<VozConfig>;
}

export interface VozConfig {
  /** respostas por voz ligadas */
  ativo: boolean;
  /** automático: fala assim que o agente responde; manual: só quando você toca em ouvir */
  modo: 'auto' | 'manual';
  /** mudo rápido (sem perder as escolhas) */
  mudo: boolean;
  /** 0 a 1 */
  volume: number;
  /** multiplica o ritmo de cada agente (0,8 a 1,25) */
  velocidade: number;
  /** voz do Kokoro escolhida para cada agente (id ou mistura de vozes reais) */
  vozes: Partial<Record<AgentId, string>>;
  /** voz do Claude para cada agente, quando o app está aberto dentro do claude.ai */
  vozesClaude: Partial<Record<AgentId, 'buttery' | 'airy' | 'glassy' | 'rounded'>>;
  /** vozes naturais rodando no próprio navegador (baixa ~110 MB uma vez); padrão: ligado */
  navegador?: boolean;
  /** endereço do serviço de voz (vazio = automático) */
  servico: string;
}

export interface TrainingItem {
  id: ID;
  createdAt: string;
  title: string;
  transcript: string;
  audioKey?: string;
  durationSec: number;
  active: boolean;
}

export interface Activity {
  id: ID;
  agent: AgentId | 'system';
  text: string;
  at: string;
  link?: string;
  /** "fechamento": o Joe fechou com um cliente (aparece no painel do cliente e conta nos fechados) */
  tipo?: 'fechamento';
  /** nome do cliente que fechou */
  nome?: string;
}

export type ApprovalType = 'hamilton.emit' | 'sherlock.message' | 'mac.publish' | 'joe.reply' | 'finn.charge';

export interface Approval {
  id: ID;
  agent: AgentId;
  type: ApprovalType;
  title: string;
  detail: string;
  payload: Record<string, unknown>;
  status: 'pendente' | 'aprovado' | 'recusado';
  createdAt: string;
  decidedAt?: string;
}

// ---------- Joe ----------
export interface ChatMessage {
  id: ID;
  from: 'cliente' | 'agente' | 'humano' | 'sistema';
  text: string;
  at: string;
  /** foto anexada (chave do arquivo): a que o cliente mandou ou a do produto que o Joe enviou */
  imagem?: string;
  /** qual produto do catálogo esta foto mostra (quando o Joe enviou) */
  produtoId?: string;
}

export type LeadStage = 'novo' | 'qualificado' | 'reuniao' | 'fechado' | 'perdido';

export interface Conversation {
  id: ID;
  contactName: string;
  phone: string;
  messages: ChatMessage[];
  stage: LeadStage;
  summary: string;
  interest: string;
  autopilot: boolean;
  unread: number;
  updatedAt: string;
  needsHuman: boolean;
  /** horário proposto aguardando o "sim" do cliente */
  pendingSlot?: { date: string; time: string };
  /** horários que o Joe ofereceu na última mensagem (YYYY-MM-DDTHH:MM) */
  offeredSlots?: string[];
  /** dias que já foram oferecidos nesta conversa: "outro dia" quer dizer fora destes */
  diasOferecidos?: string[];
  /** origem: simulação no app, WhatsApp real ou Direct do Instagram */
  channel: 'simulacao' | 'whatsapp' | 'instagram';
  /** Instagram: identificador da pessoa (IGSID) e @ dela */
  igsid?: string;
  igUser?: string;
  /** WhatsApp: código da pessoa na Meta (BSUID). Quem usa nome de usuário pode não mostrar o telefone. */
  waUser?: string;
  /** o cliente pediu para não receber mais mensagens (o Joe não puxa mais conversa) */
  parouEm?: string;
  /** quantas mensagens antigas desta conversa estão guardadas no servidor */
  antigas?: number;
  /** quando o Joe retomou a conversa de quem parou de responder (uma vez por silêncio) */
  retomadaEm?: string;
  /** quantas vezes o Joe já voltou nesta conversa desde a última fala do cliente */
  retomadas?: number;
  /** o cliente pediu para ser chamado neste dia */
  retorno?: { data: string; motivo: string };
  /** o que o Joe perguntou por conta própria e ainda espera resposta (ref = horário) */
  pergunta?: { tipo: 'presenca' | 'vaga'; ref: string };
}

// ---------- Catálogo (o Joe mostra e envia as fotos) ----------
export interface FotoProduto {
  key: string;
  /** o que a foto mostra (ex.: "vista de frente, cor azul") — o Joe usa para escolher a foto certa */
  legenda: string;
}

export interface Produto {
  id: ID;
  nome: string;
  /** preço em reais; vazio = "sob consulta" (o Joe nunca inventa) */
  preco?: number;
  descricao: string;
  /** outros nomes que o cliente pode usar (ex.: "kit clareamento, clareamento caseiro") */
  apelidos: string;
  fotos: FotoProduto[];
  ativo: boolean;
  createdAt: string;
}

/** Comentário do Instagram que o Joe leu (e como respondeu). */
export interface ComentarioIG {
  id: ID;
  commentId: string;
  mediaId: string;
  username: string;
  fromId: string;
  texto: string;
  at: string;
  status: 'respondido' | 'ignorado' | 'erro' | 'pendente';
  resposta?: string;
  /** mensagem enviada no Direct (resposta privada ao comentário) */
  privada?: string;
  erro?: string;
}

/** Onde o Joe atende sozinho. */
export interface CanaisJoe {
  whatsapp: boolean;
  instagramDm: boolean;
  comentarios: boolean;
  /** além de responder o comentário, chama a pessoa no Direct quando ela pergunta preço/compra */
  respostaPrivada: boolean;
  /** retomar, uma vez, quem parou de responder (dentro das 24 h do WhatsApp, em horário comercial) */
  retomar?: boolean;
}

// ---------- Lex ----------
export interface CalendarEvent {
  id: ID;
  title: string;
  start: string; // ISO local "YYYY-MM-DDTHH:mm"
  durationMin: number;
  contactName?: string;
  phone?: string;
  notes?: string;
  source: 'joe' | 'manual' | 'op';
  conversationId?: ID;
  status: 'confirmado' | 'cancelado' | 'concluido';
  createdAt: string;
  /** quando o Joe mandou o lembrete, e se a pessoa confirmou que vem */
  lembradoEm?: string;
  presenca?: 'confirmada';
}
/** quem quer um horário que ainda não tem: o Joe avisa quando abrir */
export interface EsperaAgenda { id: ID; convId: ID; nome: string; phone: string; /** vazio = o mais cedo possível */ data: string; periodo: 'manha' | 'tarde' | 'qualquer'; assunto: string; duracaoMin: number; criadoEm: string; avisadoEm?: string }
/** o que o Joe faz sozinho (retomar conversa liga e desliga em canaisJoe.retomar) */
export interface RotinaJoe { vezes: 1 | 2 | 3; lembrar: boolean; cobrar: boolean; avisarAntes: boolean; pix: string; favorecido: string }
/** mensagem que o Joe mandou por conta própria, ou deixou pronta para o dono mandar com um toque */
export interface AvisoJoe { id: ID; tipo: 'horario' | 'vaga' | 'cobranca' | 'retorno' | 'avaliacao'; nome: string; phone: string; texto: string; em: string; estado: 'enviando' | 'enviado' | 'toque' | 'feito' | 'falhou'; motivo?: string; ref: ID }

export interface Task {
  id: ID;
  title: string;
  due?: string; // YYYY-MM-DD
  status: 'todo' | 'doing' | 'done';
  priority: 'baixa' | 'media' | 'alta';
  owner?: string;
  agent?: AgentId;
  createdAt: string;
}

// ---------- Milton ----------
export type TxCategory =
  | 'Aluguel'
  | 'Folha de pagamento'
  | 'Impostos'
  | 'Fornecedores'
  | 'Marketing'
  | 'Software e assinaturas'
  | 'Água, luz e internet'
  | 'Equipamentos'
  | 'Transporte'
  | 'Pró-labore'
  | 'Serviços profissionais'
  | 'Taxas bancárias'
  | 'Outras despesas'
  | 'Vendas de serviços'
  | 'Vendas de produtos'
  | 'Outras receitas';

export interface Transaction {
  id: ID;
  type: 'receita' | 'despesa';
  description: string;
  category: TxCategory;
  amount: number;
  date: string; // YYYY-MM-DD (competência / vencimento)
  recurrence: 'unica' | 'mensal' | 'semanal' | 'anual';
  status: 'pago' | 'pendente';
  source: 'audio' | 'manual' | 'hamilton' | 'exemplo' | 'extrato';
  /** identificador do lançamento no extrato do banco (evita importar duas vezes) */
  importId?: string;
  createdAt: string;
}

export interface Charge {
  id: ID;
  customer: string;
  phone: string;
  description: string;
  amount: number;
  due: string;
  status: 'aberta' | 'paga' | 'atrasada';
  createdAt: string;
  /** dia em que o dono marcou como recebida */
  pagaEm?: string;
  /** quando cada lembrete foi mandado */
  lembretes?: string[];
  /** passos da régua que já saíram */
  etapas?: number[];
  /** dia em que a pessoa combinou de pagar */
  prometeu?: string;
  /** a pessoa disse que pagou: falta o dono conferir */
  dizPagou?: string;
  /** o Joe parou de cobrar (contestou, ou o dono pediu) */
  pausada?: boolean;
}

// ---------- Ferramentas ----------
/** dinheiro que a pessoa confirmou que deixou de gastar */
export interface Economia { id: ID; /** o achado de onde veio: se cobrar de novo, o app avisa */ chave?: string; titulo: string; valor: number; mensal: boolean; de: 'gastos' | 'fornecedores' /* antiga */; at: string }
export interface AjustesFerramentas {
  linkGoogle?: string;
  /** o código da empresa no Google: o Lex busca as avaliações com ele */
  /** a nota que a pessoa contou, para saber quantas faltam (sem a busca do Google ligada) */
  notaContada?: { nota: number; total: number };
  lugarGoogle?: string;
  /** avaliações do Google já respondidas (só uma marca, sem o texto) */
  respondidas?: string[];
  /** a quem já pedimos avaliação (conversa ou nome → quando) */
  pedidos?: Record<string, string>;
  /** o Joe pede a avaliação sozinho depois do horário marcado */
  joePede?: boolean;
  /** o site da empresa: o que está na tela, as versões de antes (para desfazer) e se está no ar */
  vitrine?: { ligada: boolean; frase?: string; site?: import('../lib/site').SiteSpec; antes?: import('../lib/site').SiteSpec[] };
  /** avaliações reais que a pessoa escolheu mostrar no site */
  dizem?: { nome: string; texto: string }[];
  /** gastos que o extrato mostrou e ainda não foram decididos */
  achados?: import('../lib/cacaGastos').Achado[];
  /** o último extrato lido */
  lido?: { gastos: number; meses: number; em: string; maiores?: { quem: string; valor: number }[] };
  /** avaliações lidas do print ou coladas, com a resposta pronta */
  avaliacoes?: import('../lib/avaliacoes').Avaliacao[];
  ignorados?: string[];
}

// ---------- Jesse ----------
export type PostLook = 'cinema' | 'editorial' | 'noir' | 'golden' | 'clean';

export interface Post {
  id: ID;
  createdAt: string;
  format: 'feed' | 'story';
  sourceKey: string; // foto original (IndexedDB)
  renderKey?: string; // arte final (IndexedDB)
  look: PostLook;
  headline: string;
  subline: string;
  caption: string;
  hashtags: string[];
  altText: string;
  scheduledFor?: string;
  /** rascunho → aprovado (arte aprovada) → agendado (publicação autorizada e enviada) → publicado (confirmado pelo Instagram) */
  status: 'rascunho' | 'aprovado' | 'agendado' | 'publicado';
  // ---- estúdio da Jesse (posts antigos não têm estes campos) ----
  /** o que o cliente pediu */
  pedido?: string;
  /** histórico de versões (a atual é a última, a aprovada fica marcada) */
  versoes?: VersaoPost[];
  versaoAprovada?: number;
  /** quando o cliente autorizou publicar (separado da aprovação da arte) */
  autorizadoEm?: string;
  erroPublicacao?: string;
  /** especialidades usadas (catálogo técnico) */
  skills?: string[];
  segmento?: string;
}

/** Plano de direção de arte de uma versão (o suficiente para redesenhar em qualquer formato). */
export interface PlanoArte {
  formato: string;
  layout: string;
  fontes: string;
  paleta: { fundo: string; texto: string; acento: string };
  titulo: string;
  apoio: string;
  chamada: string;
  selo: string;
  look: PostLook;
  foco: { x: number; y: number };
  posicaoTexto: 'base' | 'topo' | 'centro';
  /** foto usada (do cliente, do negócio ou gerada); vazio = peça tipográfica */
  fotoKey?: string;
  fotoOrigem?: 'cliente' | 'catalogo' | 'negocio' | 'gerada' | 'nenhuma';
  /** ilustração dos modelos de vitrine, quando não há foto */
  ilustra?: string;
  conceito: string;
  direcao: string;
  iluminacao?: string;
  enquadramento?: string;
  reforco?: number;
}

export interface RevisaoArte {
  /** notas de 0 a 10 */
  notas: Record<string, number>;
  media: number;
  graves: string[];
  avisos: string[];
  /** true só quando a IA olhou a imagem de verdade */
  inspecaoVisual: boolean;
  tentativas: number;
  aprovadaNaRevisao: boolean;
}

export interface VersaoPost {
  n: number;
  criadaEm: string;
  renderKey: string;
  plano: PlanoArte;
  revisao?: RevisaoArte;
  /** pedido de alteração que gerou esta versão */
  alteracao?: string;
}

export interface ReferenciaMarca {
  key: string;
  papel: 'logo' | 'referencia' | 'produto' | 'ambiente' | 'pessoa';
  analise: string;
  cores: string[];
  em: string;
}

export interface Brand {
  handle: string;
  tone: string;
  audience: string;
  avoid: string;
  defaultLook: PostLook;
  // ---- memória visual da empresa (Jesse) ----
  cores?: { fundo: string; texto: string; acento: string };
  fontes?: string;
  /** direção artística preferida (id da especialidade) */
  direcao?: string;
  logoKey?: string;
  /** a cor viva da logo, medida quando ela entra */
  corLogo?: string;
  /** cor do aplicativo: vazio = pelo ramo, 'logo' ou o id de um tema */
  corApp?: string;
  referencias?: ReferenciaMarca[];
  estiloFoto?: string;
  /** o que a Jesse aprendeu com as alterações pedidas */
  preferencias?: string[];
}

// ---------- Harvey ----------
export type DocCategory = 'Contratos' | 'Trabalhista' | 'Contratação' | 'Societário' | 'Fiscal' | 'Clientes' | 'Outros';

export interface LegalDoc {
  id: ID;
  name: string;
  category: DocCategory;
  fileKey: string;
  mime: string;
  size: number;
  uploadedAt: string;
  expiresAt?: string;
  analysis?: string;
  person?: string;
}

export interface AdvisorMessage {
  id: ID;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  /** o que o agente fez durante a conversa (tarefa criada, despesa lançada…), com desfazer */
  acoes?: { tipo: 'tarefa' | 'evento' | 'lancamento' | 'cobranca' | 'post' | 'vaga' | 'nota'; id: string; rotulo: string; desfeito?: boolean }[];
}

// ---------- Sherlock ----------
export interface Job {
  id: ID;
  title: string;
  description: string;
  requirements: string;
  salary: string;
  type: 'CLT' | 'PJ' | 'Estágio' | 'Temporário' | 'Freelancer';
  platforms: string[];
  status: 'rascunho' | 'aberta' | 'pausada' | 'encerrada';
  createdAt: string;
}

export type CandidateStage = 'novo' | 'triagem' | 'entrevista' | 'proposta' | 'contratado' | 'reprovado';

export interface Candidate {
  id: ID;
  jobId: ID;
  name: string;
  phone: string;
  email: string;
  source: string;
  stage: CandidateStage;
  score?: number;
  summary?: string;
  resume: string;
  createdAt: string;
}

export interface Employee {
  id: ID;
  name: string;
  role: string;
  phone: string;
  email: string;
  admission: string;
  contract: 'CLT' | 'PJ' | 'Estágio' | 'Temporário' | 'Freelancer';
  active: boolean;
  notes: string;
}

// ---------- Hamilton ----------
export interface FiscalCustomer {
  id: ID;
  name: string;
  document: string; // CPF ou CNPJ (somente dígitos)
  email: string;
  cep: string;
  street: string;
  number: string;
  district: string;
  city: string;
  uf: string;
  ibgeCode: string;
  createdAt: string;
  phone?: string;
  /** a pessoa não quis dar o CPF: a nota sai sem identificar o cliente (o padrão nacional aceita) */
  semDocumento?: boolean;
}

export interface FiscalService {
  id: ID;
  name: string;
  /** Código de tributação nacional (cTribNac) — 6 dígitos, ex.: 040101 */
  nationalCode: string;
  /** Item da lista da LC 116/2003, ex.: 4.01 */
  lc116Item: string;
  cnae: string;
  issRate: number; // %
  description: string;
  defaultValue: number;
  /** código da NBS (9 dígitos), de onde saem a CBS e o IBS */
  nbs?: string;
  /** o contador confirmou os códigos */
  conferido?: boolean;
}

export interface PendingSale {
  id: ID;
  customerId: ID;
  serviceId: ID;
  amount: number;
  date: string; // YYYY-MM-DD
  description: string;
  createdAt: string;
  invoiceId?: ID;
  /** de onde veio: c:<cobrança> ou b:<entrada do banco> (não deixa faturar duas vezes) */
  origem?: string;
}

export type InvoiceStatus = 'rascunho' | 'aguardando_aprovacao' | 'processando' | 'autorizada' | 'rejeitada' | 'cancelada';

export interface ValidationIssue {
  field: string;
  message: string;
  level: 'erro' | 'aviso';
}

export interface Invoice {
  /** o dono confirmou que não é duplicada (ex.: dois atendimentos iguais no mesmo dia) */
  allowDuplicate?: boolean;
  id: ID;
  /** chave de idempotência: impede emissão duplicada */
  ref: string;
  saleId?: ID;
  customerId: ID;
  serviceId: ID;
  amount: number;
  issRate: number;
  issValue: number;
  issWithheld: boolean;
  deductions: number;
  cbsValue: number;
  ibsValue: number;
  description: string;
  competence: string; // YYYY-MM-DD
  status: InvoiceStatus;
  environment: 'homologacao' | 'producao';
  number?: string;
  verificationCode?: string;
  accessKey?: string;
  authorizedAt?: string;
  rejectionReason?: string;
  cancelReason?: string;
  /** emitida no simulador do app: NÃO foi enviada à prefeitura, não tem valor fiscal */
  simulada?: boolean;
  /** documentos devolvidos pelo emissor (Focus NFe): PDF oficial, consulta no portal nacional e XML (baixado pelo servidor) */
  danfseUrl?: string;
  portalUrl?: string;
  temXml?: boolean;
  issues: ValidationIssue[];
  approvedByOwner: boolean;
  createdAt: string;
  history: { at: string; text: string }[];
}

export type HamiltonMode = 'manual' | 'supervisionado' | 'automatico';

export interface HamiltonConfig {
  mode: HamiltonMode;
  environment: 'homologacao' | 'producao';
  provider: 'simulador' | 'focusnfe' | 'nfeio' | 'plugnotas' | 'nacional';
  series: string;
  nextNumber: number;
  approvalsRequired: number;
  approvedCount: number;
  /** recebimentos que a pessoa disse que não precisam de nota (c:<cobrança> ou b:<banco>) */
  ignoradas?: string[];
  /** ME/EPP: % do preço que vai em imposto no Simples (sai escrito na nota, Lei da Transparência) */
  tributosSimples?: number;
  /** mandar a classificação da CBS e do IBS na nota */
  showReformTaxes: boolean;
  cbsRate: number;
  ibsRate: number;
}

// ---------- Integrações ----------
export type IntegrationId =
  | 'connector'
  | 'voz'
  | 'claude'
  | 'whatsapp'
  | 'instagram'
  | 'muse'
  | 'imagens'
  | 'calendar'
  | 'nfse'
  | 'jobs'
  | 'bank';

export interface IntegrationState {
  status: 'desconectado' | 'conectado' | 'configurado' | 'erro';
  fields: Record<string, string>;
  connectedAt?: string;
  lastError?: string;
  /** o que o servidor informou da última vez (recursos ligados, link da agenda) */
  info?: ConnectorInfo;
}

export interface ConnectorInfo {
  features: { ia: boolean; whatsapp: boolean; whatsappWebhook: boolean; instagram: boolean; instagramDm?: boolean; nfse: boolean; nfseAmbiente: 'homologacao' | 'producao'; agenda: boolean; audio?: boolean; voz?: boolean; imagem?: boolean; muse?: boolean; espiao?: boolean; mapa?: boolean };
  calendarUrl: string | null;
  checkedAt: string;
  /** espaço de cliente da revenda: agentes contratados */
  plano?: { agentes: string[]; ferramentas?: string[] | null; cliente: string; /** créditos do mês (ausente = sem limite) */ creditos?: Saldo } | null;
  /** quem está usando este aparelho no servidor (dono ou pessoa com acesso próprio) */
  eu?: { nome: string; papel: 'dono' | 'fiscal' | 'equipe' | 'consulta' } | null;
}
