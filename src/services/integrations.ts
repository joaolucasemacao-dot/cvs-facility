// Catálogo de integrações + passo a passo (manual lateral) de cada uma.
import type { AgentId } from '../agents/registry';
import type { IntegrationId } from '../store/types';
import { testKey } from '../lib/ai';
import { cApi, checkConnector, connectorConf } from './connector';
import type { ConnectorInfo } from '../store/types';

export interface IntegrationField {
  key: string;
  label: string;
  placeholder?: string;
  secret?: boolean;
  required?: boolean;
  help?: string;
  options?: { value: string; label: string }[];
}

export interface ManualStep {
  title: string;
  text: string;
  /** rótulo do botão/tela destacado na ilustração */
  ui?: string;
  url?: string;
}

export interface IntegrationDef {
  id: IntegrationId;
  name: string;
  short: string;
  agents: AgentId[];
  essential?: boolean;
  phase: 1 | 2;
  /** o que já funciona sem conectar */
  worksWithout: string;
  fields: IntegrationField[];
  steps: ManualStep[];
  test?: (f: Record<string, string>) => Promise<{ ok: boolean; message: string; info?: ConnectorInfo }>;
  /** depende do servidor CVS Connector */
  needsConnector?: boolean;
}

/** Testa um serviço que mora no servidor (o token fica lá, não no aparelho). */
async function serverTest(path: string, ok: (d: Record<string, unknown>) => string): Promise<{ ok: boolean; message: string }> {
  if (!connectorConf()) return { ok: false, message: 'Conecte primeiro o CVS Connector (primeiro card desta tela).' };
  try {
    const d = await cApi<Record<string, unknown>>(path);
    return { ok: true, message: ok(d) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

const RENDER = 'https://dashboard.render.com/';

export const INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'connector',
    name: 'CVS Connector (servidor)',
    short: 'O servidor da sua empresa: sincroniza celular e notebook e liga WhatsApp, Instagram, notas e agenda 24 h por dia.',
    agents: ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock'],
    essential: true,
    phase: 1,
    worksWithout: 'Sem o servidor, o app funciona neste aparelho (simulação, homologação, links do WhatsApp e arquivos de agenda).',
    fields: [
      { key: 'url', label: 'Endereço do servidor', placeholder: 'https://cvs-sua-empresa.onrender.com', required: true },
      { key: 'token', label: 'Token do servidor (CONNECTOR_TOKEN)', secret: true, required: true, help: 'É a senha que você definiu ao criar o servidor.' },
    ],
    steps: [
      { title: 'Crie a conta no Render', text: 'O Render hospeda o servidor. Entre com o GitHub ou e-mail. O plano Starter (com disco) mantém o servidor sempre ligado — necessário para o Joe responder a qualquer hora.', ui: 'Get Started', url: 'https://render.com/' },
      { title: 'Crie o servidor a partir do código', text: 'Clique em New › Blueprint e escolha o repositório da CVS Facility. O arquivo render.yaml já configura tudo (servidor, disco e fuso horário).', ui: 'New Blueprint', url: RENDER },
      { title: 'Pegue a senha do servidor', text: 'O Render cria sozinho uma senha longa na variável CONNECTOR_TOKEN. Abra o serviço › Environment › CONNECTOR_TOKEN › ícone do olho, e copie.', ui: 'CONNECTOR_TOKEN' },
      { title: 'Copie o endereço', text: 'Quando o deploy terminar (uns 3 minutos), copie o endereço que aparece no topo, terminado em .onrender.com. Ele também abre o app pronto para instalar no celular.', ui: 'Copiar URL' },
      { title: 'Conecte aqui', text: 'Cole o endereço e o token e toque em Testar e conectar. Os dados deste aparelho sobem para o servidor e passam a sincronizar com os outros aparelhos.', ui: 'Testar e conectar' },
    ],
    test: (f) => checkConnector(f.url || '', f.token || ''),
  },
  {
    id: 'claude',
    name: 'Cérebro dos agentes (Claude)',
    short: 'A inteligência que faz os 7 agentes pensarem, conversarem e analisarem.',
    agents: ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock'],
    phase: 1,
    worksWithout: 'Sem ela os agentes funcionam em modo demonstração. Com o servidor, prefira colocar a chave lá (ANTHROPIC_API_KEY): fica mais segura e o Joe usa no WhatsApp.',
    fields: [{ key: 'apiKey', label: 'Chave da API (opcional se a chave estiver no servidor)', placeholder: 'sk-ant-…', secret: true, help: 'Se preencher, fica guardada só neste aparelho.' }],
    steps: [
      { title: 'Crie sua conta na Anthropic', text: 'Acesse o Console da Anthropic e entre com seu e-mail ou conta Google.', ui: 'Sign up', url: 'https://platform.claude.com/' },
      { title: 'Adicione créditos', text: 'Em Billing (Faturamento), adicione créditos com cartão. O uso de uma empresa pequena costuma ser baixo.', ui: 'Add credits' },
      { title: 'Crie a chave', text: 'Abra API Keys e clique em Create Key. Dê o nome "CVS Facility" e copie (começa com sk-ant-).', ui: 'Create Key' },
      { title: 'Recomendado: coloque no servidor', text: 'No Render, em Environment, crie ANTHROPIC_API_KEY com a chave. Assim todos os aparelhos e o Joe do WhatsApp usam a mesma chave, sem ela ficar no celular. Depois toque em Testar abaixo (deixando o campo vazio).', ui: 'ANTHROPIC_API_KEY' },
      { title: 'Ou cole aqui', text: 'Sem servidor, cole a chave no campo abaixo e toque em Testar e conectar.', ui: 'Copy' },
    ],
    test: async (f) => {
      if (f.apiKey) return testKey(f.apiKey);
      if (!connectorConf()) return { ok: false, message: 'Cole a chave, ou conecte o CVS Connector com a chave no servidor.' };
      const st = await checkConnector(connectorConf()!.url, connectorConf()!.token);
      if (!st.ok) return st;
      return st.info?.features.ia ? { ok: true, message: 'Usando a chave do servidor. Os agentes estão com inteligência completa.' } : { ok: false, message: 'O servidor ainda não tem ANTHROPIC_API_KEY.' };
    },
  },
  {
    id: 'voz',
    name: 'Voz dos agentes (Kokoro)',
    short: 'Os agentes falam as respostas com vozes naturais em português, sem custo por áudio.',
    agents: ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton'],
    phase: 1,
    worksWithout: 'Dentro do Claude, os agentes já falam com a voz do Claude. Fora dele, ligue o serviço de voz Kokoro.',
    fields: [],
    steps: [
      { title: 'No computador: instale o Python', text: 'Baixe o Python 3.10 ou mais novo em python.org e, na instalação, marque "Add python.exe to PATH".', ui: 'Add to PATH', url: 'https://www.python.org/downloads/' },
      { title: 'Dê dois cliques em iniciar-voz.bat', text: 'Fica na pasta "voz" do projeto. Na primeira vez ele baixa o modelo (cerca de 120 MB). Deixe a janela aberta enquanto usa o app no computador.', ui: 'iniciar-voz.bat' },
      { title: 'No app publicado: hospede a voz', text: 'Crie um Space grátis no Hugging Face (SDK Docker, CPU basic) com a pasta "voz" e o secret VOZ_TOKEN. Passo a passo em voz/README.md.', ui: 'New Space', url: 'https://huggingface.co/new-space' },
      { title: 'Ligue no servidor', text: 'No Render › Environment do CVS Connector: VOZ_URL com o endereço do Space e VOZ_TOKEN com a mesma senha. O app passa a usar a voz pelo servidor.', ui: 'VOZ_URL' },
      { title: 'Escolha as vozes', text: 'Em Ajustes › Vozes e áudio: ouça cada agente, troque a voz, a velocidade e o volume. A voz vem ligada e automática; o botão de alto-falante silencia.', ui: 'Vozes e áudio' },
    ],
    test: async () => {
      const { motorDisponivel, nomeMotor } = await import('../lib/voz');
      const m = await motorDisponivel(true);
      if (!m) return { ok: false, message: 'Nenhum serviço de voz encontrado. No computador, rode iniciar-voz.bat; no app publicado, configure VOZ_URL no servidor.' };
      return { ok: true, message: `Voz funcionando: ${nomeMotor(m.tipo, m.tipo === 'kokoro' ? m.servico.onde : null)}.` };
    },
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Business',
    short: 'O Joe atende e agenda pelo WhatsApp oficial, 24 h por dia, mesmo com o app fechado.',
    agents: ['joe', 'sherlock'],
    phase: 1,
    needsConnector: true,
    worksWithout: 'Sem conectar: simule conversas com o Joe e envie mensagens pelo seu WhatsApp com um toque (wa.me).',
    fields: [],
    steps: [
      { title: 'Crie um app na Meta', text: 'Em developers.facebook.com, entre com o Facebook da empresa, clique em Criar app e escolha o tipo Empresa.', ui: 'Criar app', url: 'https://developers.facebook.com/apps' },
      { title: 'Adicione o WhatsApp e o número', text: 'Em Adicionar produtos › WhatsApp › Configurar. Em Configuração da API, adicione e verifique o número do Joe (ele não pode estar em uso no WhatsApp comum).', ui: 'Adicionar número' },
      { title: 'Gere o token permanente', text: 'Gerenciador de Negócios › Usuários do sistema › Adicionar (Admin) › Gerar token com whatsapp_business_messaging e whatsapp_business_management.', ui: 'Gerar token', url: 'https://business.facebook.com/settings/system-users' },
      { title: 'Coloque no servidor', text: 'No Render › Environment: WHATSAPP_TOKEN (o token), WHATSAPP_PHONE_NUMBER_ID (ID do número), WHATSAPP_APP_SECRET (Configurações do app › Básico › Chave secreta) e WHATSAPP_VERIFY_TOKEN (uma palavra-senha que você inventa).', ui: 'Environment' },
      { title: 'Ligue o webhook', text: 'No app da Meta: WhatsApp › Configuração › Webhook › Editar. URL de retorno: {endereço do servidor}/webhooks/whatsapp. Token de verificação: o mesmo WHATSAPP_VERIFY_TOKEN. Depois assine o campo "messages".', ui: 'Webhook › messages' },
      { title: 'Teste', text: 'Toque em Testar abaixo e mande um "oi" de outro celular para o número do Joe. Fora da janela de 24 h após a última mensagem do cliente, a Meta só permite mensagens de modelo aprovadas.', ui: 'Testar' },
    ],
    test: () => serverTest('/api/whatsapp/test', (d) => `WhatsApp conectado: ${String(d.nome ?? '')} ${String(d.numero ?? '')}`.trim()),
  },
  {
    id: 'instagram',
    name: 'Instagram',
    short: 'A Jesse publica posts e stories sozinha no horário marcado.',
    agents: ['mac'],
    phase: 1,
    needsConnector: true,
    worksWithout: 'Sem conectar: a Jesse cria as artes e legendas e você publica com o botão Compartilhar.',
    fields: [],
    steps: [
      { title: 'Conta profissional', text: 'No Instagram: Configurações › Tipo de conta › Mudar para conta profissional, e ligue à Página do Facebook da empresa.', ui: 'Conta profissional' },
      { title: 'Permissões no app da Meta', text: 'No mesmo app do WhatsApp, adicione o produto Instagram com as permissões instagram_basic e instagram_content_publish.', ui: 'Adicionar produto', url: 'https://developers.facebook.com/apps' },
      { title: 'Token e ID da conta', text: 'No Graph API Explorer, gere um token de longa duração com essas permissões e consulte "{id-da-página}?fields=instagram_business_account" para obter o ID.', ui: 'Generate Token', url: 'https://developers.facebook.com/tools/explorer/' },
      { title: 'Coloque no servidor', text: 'No Render › Environment: INSTAGRAM_TOKEN e INSTAGRAM_USER_ID. (No Render o endereço público já é detectado; em outra hospedagem, preencha PUBLIC_URL.)', ui: 'Environment' },
      { title: 'Teste', text: 'Toque em Testar. Depois, na Jesse, aprove um post com data e hora: ele sai sozinho no horário.', ui: 'Testar' },
    ],
    test: () => serverTest('/api/instagram/test', (d) => `Instagram conectado: @${String(d.usuario ?? '')}`),
  },
  {
    id: 'nfse',
    name: 'Emissor de notas fiscais',
    short: 'O Hamilton transmite as NFS-e com valor fiscal pela Focus NFe (padrão nacional).',
    agents: ['hamilton'],
    phase: 1,
    needsConnector: true,
    worksWithout: 'Sem conectar: o Hamilton emite no simulador (sem valor fiscal) para você treinar e ganhar confiança.',
    fields: [],
    steps: [
      { title: 'Conta na Focus NFe', text: 'Crie a conta na Focus NFe, cadastre a empresa (CNPJ) e envie o certificado digital A1 (.pfx) pelo painel deles. O certificado fica com eles — nunca no celular.', ui: 'Cadastrar empresa', url: 'https://focusnfe.com.br/' },
      { title: 'Confirme os códigos com o contador', text: 'Para cada serviço: código de tributação nacional (6 dígitos), item da LC 116 e alíquota de ISS. Cadastre em Hamilton › Serviços.', ui: 'Serviços' },
      { title: 'Token de homologação no servidor', text: 'No Render › Environment: FOCUS_TOKEN (token de homologação) e FOCUS_AMBIENTE=homologacao. Se o município pedir campos extras, o contador informa e vão em FOCUS_CAMPOS_EXTRAS.', ui: 'FOCUS_TOKEN' },
      { title: 'Teste em homologação', text: 'No Hamilton, mantenha Homologação e emita notas de teste. Confira cada uma no painel da Focus.', ui: 'Homologação' },
      { title: 'Produção', text: 'Com tudo certo: troque FOCUS_TOKEN pelo de produção e FOCUS_AMBIENTE=producao no servidor, e mude o Hamilton para Produção. Depois de ganhar confiança, use o modo Automático.', ui: 'Produção' },
    ],
    test: async () => {
      const r = await serverTest('/api/status', (d) => {
        const f = (d.features ?? {}) as ConnectorInfo['features'];
        return f.nfse ? `Emissor pronto (ambiente: ${f.nfseAmbiente === 'producao' ? 'PRODUÇÃO' : 'homologação'}).` : '';
      });
      if (r.ok && !r.message) return { ok: false, message: 'O servidor ainda não tem FOCUS_TOKEN.' };
      return r;
    },
  },
  {
    id: 'calendar',
    name: 'Agenda do celular (Google / iPhone)',
    short: 'As reuniões do Lex e do Joe aparecem sozinhas no calendário do seu celular.',
    agents: ['op'],
    phase: 1,
    needsConnector: true,
    worksWithout: 'Sem servidor: no Lex, toque em "Levar para o celular" para baixar os compromissos.',
    fields: [],
    steps: [
      { title: 'Copie o link da agenda', text: 'Com o servidor conectado, abra o Lex › Agenda › "Assinar no celular" e copie o link.', ui: 'Assinar no celular' },
      { title: 'Google Agenda', text: 'No computador, abra calendar.google.com › Outras agendas › + › Do URL, cole o link e adicione. Aparece em todos os celulares com a sua conta Google.', ui: 'Do URL', url: 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl' },
      { title: 'iPhone', text: 'Ajustes › Calendário › Contas › Adicionar Conta › Outra › Adicionar Calendário Assinado, e cole o link.', ui: 'Calendário Assinado' },
      { title: 'Pronto', text: 'O calendário atualiza sozinho (o Google pode levar algumas horas; o iPhone, alguns minutos). Lembrete 30 min antes de cada reunião.', ui: 'Atualiza sozinho' },
    ],
    test: () => serverTest('/api/status', (d) => (d.calendarUrl ? 'Link da agenda pronto. Copie no Lex › Agenda.' : 'Defina PUBLIC_URL no servidor para gerar o link.')),
  },
  {
    id: 'bank',
    name: 'Extrato do banco',
    short: 'O Milton importa o extrato (OFX ou CSV) e organiza tudo nas categorias.',
    agents: ['finn'],
    phase: 1,
    worksWithout: 'Já funciona: no Milton › Extrato, envie o arquivo que o seu banco gera.',
    fields: [],
    steps: [
      { title: 'Baixe o extrato no banco', text: 'No internet banking ou app do banco, procure Extrato › Exportar. Prefira o formato OFX (Money); CSV também serve.', ui: 'Exportar OFX' },
      { title: 'Envie para o Milton', text: 'No Milton › Extrato, toque em Importar extrato e escolha o arquivo. O Milton mostra tudo para você conferir antes de salvar e ignora o que já foi importado.', ui: 'Importar extrato' },
      { title: 'Open Finance (futuro)', text: 'A leitura automática pelo Open Finance exige contrato com um agregador autorizado (Pluggy, Belvo). Quando quiser, ligamos no servidor.', ui: 'Open Finance' },
    ],
  },
  {
    id: 'jobs',
    name: 'Plataformas de vagas',
    short: 'O Sherlock escreve a vaga pronta para cada plataforma.',
    agents: ['sherlock'],
    phase: 2,
    worksWithout: 'Já funciona: o Sherlock escreve a vaga e você publica com Copiar/Compartilhar. LinkedIn, Indeed, Catho e Gupy não liberam publicação automática para empresas pequenas sem contrato de parceria.',
    fields: [],
    steps: [
      { title: 'Publique com um toque', text: 'No Sherlock › Vagas, toque em Copiar texto e cole na plataforma (LinkedIn Vagas, Indeed, InfoJobs, Catho). Os candidatos que chegarem por WhatsApp ou e-mail você adiciona com Novo candidato.', ui: 'Copiar vaga' },
      { title: 'Gupy / Sólides', text: 'Se a empresa já assina Gupy ou Sólides, peça ao suporte a chave de API: a integração direta é ligada no servidor.', ui: 'Chave de API' },
    ],
  },
];

export const integrationById = (id: IntegrationId) => INTEGRATIONS.find((i) => i.id === id)!;
