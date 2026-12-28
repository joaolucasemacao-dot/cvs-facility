// Catálogo das conexões: o que cada uma precisa, onde colar a chave e o manual "como conseguir".
import { n } from '../lib/nomes';
import type { AgentId } from '../agents/registry';
import type { IntegrationId } from '../store/types';
import { testKey } from '../lib/ai';
import { getApp } from '../store/store';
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
  /** nome da chave no servidor: o valor é enviado para o servidor e não fica guardado no aparelho */
  servidor?: string;
  /** caminho exato de onde copiar, ex.: "Console da Anthropic › API Keys › Create Key" */
  ondeAchar?: string;
}

export interface ManualStep {
  title: string;
  text: string;
  /** botão ou campo que a pessoa deve procurar na tela */
  ui?: string;
  url?: string;
}

/** O que a tela sabe agora (para dizer o que falta). */
export interface Situacao {
  /** os agentes já pensam (chave aqui, chave no servidor ou plano do Claude) */
  cerebro: boolean;
  /** rodando dentro do Claude (claude.ai) */
  emClaude: boolean;
  /** servidor conectado */
  servidor: boolean;
  features: ConnectorInfo['features'] | null;
  /** chaves que o servidor tem (nunca o valor dos segredos) */
  chaves: Record<string, { definida: boolean; origem: 'app' | 'servidor' | null; valor?: string; fim?: string }> | null;
  /** algum serviço de voz respondeu */
  voz: boolean;
}

export interface Requisito { label: string; ok: boolean }

export interface IntegrationDef {
  id: IntegrationId;
  name: string;
  short: string;
  agents: AgentId[];
  grupo: 'essencial' | 'agente' | 'extra';
  /** o que já funciona sem conectar */
  worksWithout: string;
  /** título do manual, ex.: "Como conseguir sua chave API" */
  manual: string;
  fields: IntegrationField[];
  steps: ManualStep[];
  /** lista do que precisa estar pronto (✓ / falta) */
  requisitos: (s: Situacao) => Requisito[];
  test?: (f: Record<string, string>) => Promise<{ ok: boolean; message: string; info?: ConnectorInfo }>;
  /** depende do servidor CVS Connector */
  needsConnector?: boolean;
  /** já funciona sem precisar de nada (só tem manual) */
  semChave?: boolean;
}

/** Testa um serviço que mora no servidor (o token fica lá, não no aparelho). */
async function serverTest(path: string, ok: (d: Record<string, unknown>) => string): Promise<{ ok: boolean; message: string }> {
  if (!connectorConf()) return { ok: false, message: 'Conecte primeiro o servidor (CVS Connector).' };
  try {
    const d = await cApi<Record<string, unknown>>(path);
    return { ok: true, message: ok(d) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** A chave está no servidor? (servidor antigo, sem a lista de chaves: deduz pelo que está ligado) */
const tem = (s: Situacao, k: string) => {
  if (s.chaves) return !!s.chaves[k]?.definida;
  const f = s.features;
  if (!f) return false;
  if (k.startsWith('WHATSAPP_')) return k === 'WHATSAPP_APP_SECRET' ? f.whatsappWebhook : f.whatsapp;
  if (k.startsWith('INSTAGRAM_')) return f.instagram;
  if (k === 'FOCUS_TOKEN') return f.nfse;
  if (k === 'GEMINI_API_KEY') return !!f.imagem && !f.muse;
  if (k === 'MUSE_API_KEY') return !!f.muse;
  if (k === 'NUANCE_API_KEY') return !!f.nuance;
  if (k === 'CARTESIA_API_KEY') return !!f.cartesia;
  if (k === 'ELEVENLABS_API_KEY') return !!f.elevenlabs;
  return false;
};
const servidorReq = (s: Situacao): Requisito => ({ label: 'Servidor da empresa (Passo 2)', ok: s.servidor });

export const INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'claude',
    name: 'Chave API do cérebro (Claude)',
    short: n('Uma chave só liga a inteligência dos 7 agentes: o Joe conversa, o Milton analisa, o Harvey revisa contratos…'),
    agents: ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock'],
    grupo: 'essencial',
    worksWithout: 'Sem a chave, os agentes funcionam em modo demonstração (respostas simples por regras). Dentro do Claude, eles já usam o seu plano do Claude — não precisa de chave.',
    manual: 'Como conseguir sua chave API',
    fields: [{ key: 'apiKey', ondeAchar: 'platform.claude.com › API Keys › Create Key › Copy', label: 'Cole aqui a sua chave API', placeholder: 'sk-ant-api03-…', secret: true, required: true, help: 'Começa com sk-ant-. Com o servidor conectado, ela vai para o servidor e vale em todos os aparelhos e no WhatsApp.' }],
    steps: [
      { title: 'Entre no Console da Anthropic', text: 'É o site oficial do Claude para empresas. Entre com o seu e-mail ou conta Google (pode ser a mesma do Claude). Atenção: o plano Pro do Claude é separado — a chave API é cobrada à parte, por uso.', ui: 'Entrar', url: 'https://platform.claude.com/' },
      { title: 'Coloque créditos', text: 'Abra Billing (Faturamento) e toque em Add credits. Comece com pouco (ex.: US$ 5): você só gasta quando os agentes trabalham, e pode ver o gasto ali mesmo.', ui: 'Add credits', url: 'https://platform.claude.com/settings/billing' },
      { title: 'Crie a chave', text: 'Abra API Keys e toque em Create Key. Dê o nome "CVS Facility" e toque em criar.', ui: 'Create Key', url: 'https://platform.claude.com/settings/keys' },
      { title: 'Copie a chave inteira', text: 'Ela começa com sk-ant- e só aparece UMA vez. Toque em Copy. Se perder, é só criar outra.', ui: 'Copy' },
      { title: 'Cole no campo acima e toque em Enviar e ativar', text: 'O app testa na hora. Deu certo, os 7 agentes saem do modo demonstração e passam a pensar de verdade.', ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [{ label: s.emClaude && !s.servidor ? 'Cérebro ligado (pelo seu plano do Claude)' : 'Chave API do cérebro', ok: s.cerebro }],
    test: async (f) => {
      const conf = connectorConf();
      if (f.apiKey) return testKey(f.apiKey);
      if (!conf) return { ok: false, message: 'Cole a chave API no campo.' };
      const st = await checkConnector(conf.url, conf.token);
      if (!st.ok) return st;
      return st.info?.features.ia ? { ok: true, message: 'O servidor tem a chave. Os 7 agentes estão com inteligência completa.', info: st.info } : { ok: false, message: 'Falta a chave API: cole no campo acima.' };
    },
  },
  {
    id: 'connector',
    name: 'Servidor da empresa (CVS Connector)',
    short: 'Fica ligado 24 h: sincroniza celular e computador e é por onde passam WhatsApp, Instagram, notas fiscais e agenda.',
    agents: ['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock'],
    grupo: 'essencial',
    worksWithout: 'Sem o servidor, o app funciona só neste aparelho: simulador de notas, links do WhatsApp e arquivos de agenda.',
    manual: 'Como criar o seu servidor',
    fields: [
      { key: 'url', ondeAchar: 'Render › seu serviço › endereço no topo (termina em .onrender.com)', label: 'Endereço do servidor', placeholder: 'https://cvs-sua-empresa.onrender.com', required: true },
      { key: 'token', ondeAchar: 'Render › seu serviço › Environment › CONNECTOR_TOKEN › ícone do olho', label: 'Senha do servidor (CONNECTOR_TOKEN)', secret: true, required: true, help: 'É a senha longa que o Render criou para você.' },
    ],
    steps: [
      { title: 'Crie a conta no Render', text: n('O Render é quem deixa o servidor ligado na internet. Entre com o GitHub ou e-mail. O servidor sempre ligado usa o plano Starter, que é pago (cobrança mensal do Render); sem ele, o Joe não responde no WhatsApp com o app fechado.'), ui: 'Get Started', url: 'https://render.com/' },
      { title: 'Crie o servidor com um clique', text: 'No Render: New › Blueprint › escolha o repositório da CVS Facility. O arquivo render.yaml já configura tudo sozinho (servidor, disco e fuso horário).', ui: 'New Blueprint', url: 'https://dashboard.render.com/' },
      { title: 'Copie a senha do servidor', text: 'Abra o serviço › Environment › CONNECTOR_TOKEN › toque no olho e copie. Cole no campo "Senha do servidor".', ui: 'CONNECTOR_TOKEN' },
      { title: 'Copie o endereço', text: 'Quando terminar (uns 3 minutos), copie o endereço do topo, terminado em .onrender.com. Cole no campo "Endereço do servidor".', ui: 'Copiar URL' },
      { title: 'Toque em Enviar e ativar', text: 'Pronto: os dados deste aparelho sobem para o servidor. A partir daí, todas as outras chaves (WhatsApp, Instagram, notas) você cola aqui no app mesmo.', ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [{ label: 'Endereço e senha do servidor', ok: s.servidor }],
    test: (f) => checkConnector(f.url || '', f.token || ''),
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Business',
    short: n('O Joe atende, tira dúvidas e marca reuniões pelo WhatsApp oficial, 24 h por dia, mesmo com o app fechado.'),
    agents: ['joe', 'sherlock'],
    grupo: 'agente',
    needsConnector: true,
    worksWithout: n('Sem conectar: simule conversas com o Joe e mande mensagens pelo seu WhatsApp com um toque.'),
    manual: 'Como conseguir as chaves do WhatsApp',
    fields: [
      { key: 'token', ondeAchar: 'business.facebook.com › Usuários do sistema › Gerar token', label: 'Token permanente', placeholder: 'EAAG…', secret: true, required: true, servidor: 'WHATSAPP_TOKEN', help: 'Passo 3 do manual.' },
      { key: 'phoneId', ondeAchar: 'developers.facebook.com › seu app › WhatsApp › Configuração da API › Identificador do número', label: 'ID do número de telefone', placeholder: 'ex.: 109876543210987', required: true, servidor: 'WHATSAPP_PHONE_NUMBER_ID', help: 'Só números. Passo 2 do manual (não é o número de telefone).' },
      { key: 'appSecret', ondeAchar: 'developers.facebook.com › seu app › Configurações › Básico › Chave secreta › Mostrar', label: 'Chave secreta do app', placeholder: 'ex.: 3f2a…', secret: true, required: true, servidor: 'WHATSAPP_APP_SECRET', help: 'Passo 4 do manual. Garante que as mensagens vieram mesmo da Meta.' },
    ],
    steps: [
      { title: n('Escolha o número do Joe'), text: 'O melhor é um número que não está no WhatsApp comum. Se usar o de hoje, a conta precisa ser apagada no aplicativo e as conversas se perdem.', ui: 'Número novo' },
      { title: 'Crie um app na Meta', text: 'Em developers.facebook.com, toque em Criar app e escolha "Conectar com clientes pelo WhatsApp".', ui: 'Criar app', url: 'https://developers.facebook.com/apps' },
      { title: 'Adicione o número e um cartão', text: 'Em Configuração da API, adicione o número e confirme por SMS. Cadastre um cartão na conta da Meta: as primeiras 1.000 respostas do mês são grátis, e sem cartão a Meta para de entregar depois delas.', ui: 'Configuração da API' },
      { title: 'Gere o token permanente', text: 'Em Usuários do sistema: crie um Administrador, dê controle total do app e da conta do WhatsApp, e gere o token com validade "Nunca", marcando whatsapp_business_messaging e whatsapp_business_management.', ui: 'Gerar token', url: 'https://business.facebook.com/settings/system-users' },
      { title: n('Copie a chave secreta e toque em Ligar o Joe'), text: 'No app da Meta: Configurações › Básico › Chave secreta › Mostrar. O servidor acha o número, ativa na API e liga o aviso de mensagens sozinho.', ui: n('Ligar o Joe') },
      { title: 'Publique o app', text: 'Cole os 3 links que aparecem na tela (privacidade, termos e exclusão de dados) e publique. Sem isso, as mensagens dos clientes não chegam.', ui: 'Publicar' },
      { title: 'Mande um "oi"', text: n('De outro celular, mande um "oi" para o número. As luzes da tela acendem quando a mensagem chega e quando o Joe responde.'), ui: 'oi' },
    ],
    requisitos: (s) => [
      servidorReq(s),
      { label: 'Token permanente', ok: tem(s, 'WHATSAPP_TOKEN') },
      { label: 'ID do número de telefone', ok: tem(s, 'WHATSAPP_PHONE_NUMBER_ID') },
      { label: 'Chave secreta do app', ok: tem(s, 'WHATSAPP_APP_SECRET') },
      { label: n('Chave API do cérebro (para o Joe responder sozinho)'), ok: !!s.features?.ia },
    ],
    test: () => serverTest('/api/whatsapp/test', (d) => `WhatsApp funcionando: ${String(d.nome ?? '')} ${String(d.numero ?? '')}`.trim()),
  },
  {
    id: 'instagram',
    name: 'Instagram',
    short: n('A Jesse publica posts e stories no horário, e o Joe responde o Direct e os comentários sozinho (até manda foto dos produtos).'),
    agents: ['mac', 'joe'],
    grupo: 'agente',
    needsConnector: true,
    worksWithout: n('Sem conectar: a Jesse cria as artes e as legendas e você publica com o botão Compartilhar; o Direct e os comentários você responde no Instagram.'),
    manual: 'Como conseguir as chaves do Instagram',
    fields: [
      { key: 'token', ondeAchar: 'developers.facebook.com › seu app › Instagram › Configuração da API com login do Instagram › Gerar token', label: 'Token de acesso do Instagram', placeholder: 'IGAA…', secret: true, required: true, servidor: 'INSTAGRAM_TOKEN', help: 'Passo 3 do manual. O token do login do Instagram começa com IG; o de Página do Facebook, com EAA. Os dois funcionam.' },
      { key: 'userId', ondeAchar: 'Mesma tela do token: aparece o ID ao lado da conta (ou Graph API Explorer › me?fields=user_id)', label: 'ID da conta do Instagram', placeholder: 'ex.: 178414…', required: true, servidor: 'INSTAGRAM_USER_ID', help: 'Só números. Passo 4 do manual.' },
      { key: 'appSecret', ondeAchar: 'developers.facebook.com › seu app › Instagram › Configuração da API com login do Instagram › Chave secreta do app do Instagram', label: n('Chave secreta do app do Instagram (para o Joe no Direct e comentários)'), placeholder: 'ex.: 9c1b…', secret: true, servidor: 'INSTAGRAM_APP_SECRET', help: 'Opcional: se ficar vazio, o servidor usa a chave secreta do WhatsApp (serve quando é o mesmo app da Meta, com login do Facebook).' },
    ],
    steps: [
      { title: 'Deixe a conta profissional', text: 'No Instagram: Configurações › Tipo de conta › Mudar para conta profissional (Empresa ou Criador).', ui: 'Conta profissional' },
      { title: 'Adicione o Instagram ao app da Meta', text: 'No mesmo app da Meta (o do WhatsApp): Adicionar produto › Instagram › "Configuração da API com login do Instagram". Peça as permissões instagram_business_basic, instagram_business_content_publish, instagram_business_manage_messages e instagram_business_manage_comments.', ui: 'API com login do Instagram', url: 'https://developers.facebook.com/apps' },
      { title: 'Gere o token', text: 'Nessa mesma tela, em "Gerar tokens de acesso", adicione a conta do Instagram da empresa e toque em Gerar token. Copie e cole no campo "Token de acesso" (começa com IG).', ui: 'Gerar token' },
      { title: 'Copie o ID da conta e a chave secreta', text: 'O ID (só números) aparece ao lado da conta na mesma tela: cole em "ID da conta". Logo acima está a "Chave secreta do app do Instagram": toque em Mostrar e cole no campo da chave secreta.', ui: 'Chave secreta do app do Instagram' },
      { title: 'Toque em Enviar e ativar', text: n('O app confere a conta na hora. A partir daí a Jesse já publica no horário.'), ui: 'Enviar e ativar' },
      { title: n('Ligue o Joe no Direct e nos comentários (webhook)'), text: 'Na mesma tela da Meta, em "Configurar webhooks": cole o "Endereço do webhook" e a "Palavra-senha" que aparecem abaixo (botões Copiar), toque em Verificar e salvar, e assine os campos messages e comments. Depois toque aqui em "Ligar avisos do Direct e comentários".', ui: 'Configurar webhooks › messages, comments' },
      { title: 'Teste', text: n('De outra conta, mande um Direct ou comente num post: o Joe responde sozinho. Regras da Meta: no Direct, ele só pode responder até 24 h depois da última mensagem do cliente; pelo comentário, ele pode chamar a pessoa no Direct uma vez (até 7 dias).'), ui: 'Direct' },
    ],
    requisitos: (s) => [
      servidorReq(s),
      { label: 'Token de acesso', ok: tem(s, 'INSTAGRAM_TOKEN') },
      { label: 'ID da conta', ok: tem(s, 'INSTAGRAM_USER_ID') },
      { label: n('Joe no Direct e comentários (chave secreta + webhook)'), ok: !!s.features?.instagramDm },
      { label: n('Chave API do cérebro (para o Joe responder sozinho)'), ok: !!s.features?.ia },
    ],
    test: () => serverTest('/api/instagram/test', (d) => `Instagram funcionando: @${String(d.usuario ?? '')}`),
  },
  {
    id: 'muse',
    name: n('Muse — imagens da Meta para a Jesse (recomendado)'),
    short: n('A Jesse cria imagens profissionais com o Muse, a inteligência de imagens da Meta. Usa as fotos dos seus produtos como referência. Cerca de US$ 0,01 por imagem.'),
    agents: ['mac'],
    grupo: 'extra',
    needsConnector: true,
    worksWithout: n('Sem conectar: a Jesse usa o gerador do Google (se tiver a chave), as suas fotos ou faz uma arte tipográfica nas cores da marca.'),
    manual: 'Como ligar o Muse',
    fields: [
      { key: 'key', ondeAchar: 'dev.meta.ai › entrar › API keys › Create API key', label: 'Chave da API do Muse (Meta Model API)', placeholder: 'LLM…', secret: true, required: true, servidor: 'MUSE_API_KEY', help: 'Fica guardada só no servidor, criptografada.' },
    ],
    steps: [
      { title: 'Entre no site de desenvolvedores da Meta', text: 'Abra dev.meta.ai e toque em Login. Entre com a mesma conta da Meta que você usa no Facebook/Instagram da empresa.', ui: 'Login', url: 'https://dev.meta.ai' },
      { title: 'Crie a chave da API', text: 'No painel, abra a parte de chaves (API keys) e crie uma chave nova. Copie a chave inteira: ela começa com LLM — copie também essa parte.', ui: 'Create API key' },
      { title: 'Ative a cobrança', text: 'O Muse é pago por imagem (cerca de US$ 0,01 cada, uns centavos de real). Cadastre um cartão na parte de cobrança (Billing) do painel. O custo aparece sozinho no Painel do dono.', ui: 'Billing' },
      { title: 'Cole a chave aqui e toque em Enviar e ativar', text: n('A chave vai para o servidor (nunca fica no celular). Pronto: quando você pedir uma arte, a Jesse cria a imagem com o Muse e escreve o texto por cima com a tipografia certa. Se o Muse cair, ela usa o Google (se você tiver ligado).'), ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Chave do Muse (Meta)', ok: tem(s, 'MUSE_API_KEY') }],
    test: async () => {
      const r = await serverTest('/api/status', (d) => ((d.features as ConnectorInfo['features'])?.muse ? n('Muse ligado: a Jesse cria as imagens com a Meta.') : ''));
      if (r.ok && !r.message) return { ok: false, message: 'Falta a chave do Muse no servidor.' };
      return r;
    },
  },
  {
    id: 'cartesia',
    name: 'Voz humana: Cartesia (opcional, paga)',
    short: 'Voz por streaming para os agentes e as personagens, em português do Brasil. Cobrada por letra falada, na sua conta de lá.',
    agents: [],
    grupo: 'extra',
    needsConnector: true,
    worksWithout: 'Sem conectar: os agentes continuam falando com as vozes gratuitas que já vêm no app.',
    manual: 'Como ligar a voz da Cartesia',
    fields: [
      { key: 'key', ondeAchar: 'play.cartesia.ai › API Keys › New', label: 'Chave da API da Cartesia', placeholder: 'Cole a chave inteira', secret: true, required: true, servidor: 'CARTESIA_API_KEY', help: 'Fica guardada só no servidor, criptografada. O navegador nunca recebe a chave.' },
    ],
    steps: [
      { title: 'Crie uma conta na Cartesia', text: 'Entre em cartesia.ai e crie a conta da empresa.', url: 'https://cartesia.ai' },
      { title: 'Crie a chave da API', text: 'No painel da Cartesia, abra API Keys, crie uma chave e copie inteira.' },
      { title: 'Cole a chave aqui e toque em Enviar e ativar', text: 'Depois abra Ajustes › Vozes e áudio › Laboratório vocal, ouça as vozes e escolha a de cada agente.', ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Chave da Cartesia', ok: tem(s, 'CARTESIA_API_KEY') }],
    test: async () => {
      const r = await serverTest('/api/vozes/catalogo/cartesia', (d) => `A Cartesia respondeu com ${(d as unknown as unknown[]).length} vozes. Agora escolha a de cada agente no Laboratório vocal.`);
      return r;
    },
  },
  {
    id: 'elevenlabs',
    name: 'Voz humana: ElevenLabs (opcional, paga)',
    short: 'Voz por streaming para os agentes e as personagens, em português do Brasil. Cobrada por letra falada, na sua conta de lá.',
    agents: [],
    grupo: 'extra',
    needsConnector: true,
    worksWithout: 'Sem conectar: os agentes continuam falando com as vozes gratuitas que já vêm no app.',
    manual: 'Como ligar a voz da ElevenLabs',
    fields: [
      { key: 'key', ondeAchar: 'elevenlabs.io › Developers › API Keys', label: 'Chave da API da ElevenLabs', placeholder: 'Cole a chave inteira', secret: true, required: true, servidor: 'ELEVENLABS_API_KEY', help: 'Fica guardada só no servidor, criptografada. O navegador nunca recebe a chave.' },
    ],
    steps: [
      { title: 'Crie uma conta na ElevenLabs', text: 'Entre em elevenlabs.io e crie a conta da empresa.', url: 'https://elevenlabs.io' },
      { title: 'Crie a chave da API', text: 'No painel da ElevenLabs, abra Developers › API Keys, crie uma chave com permissão de Text to Speech e Voices, e copie inteira.' },
      { title: 'Cole a chave aqui e toque em Enviar e ativar', text: 'Depois abra Ajustes › Vozes e áudio › Laboratório vocal, ouça as vozes e escolha a de cada agente.', ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Chave da ElevenLabs', ok: tem(s, 'ELEVENLABS_API_KEY') }],
    test: async () => {
      const r = await serverTest('/api/vozes/catalogo/elevenlabs', (d) => `A ElevenLabs respondeu com ${(d as unknown as unknown[]).length} vozes. Agora escolha a de cada agente no Laboratório vocal.`);
      return r;
    },
  },
  {
    id: 'nuance',
    name: 'Nuance Live (opcional, só em inglês)',
    short: 'Conversas em vídeo com as personagens Sam, Sonia e Mira, da Nuance Labs. Hoje elas só falam inglês. Custa US$ 0,10 por minuto, cobrado pela Nuance.',
    agents: [],
    grupo: 'extra',
    needsConnector: true,
    worksWithout: 'Sem conectar: as suas personagens conversam em português pelo motor da própria CVS, sem custo por minuto.',
    manual: 'Como ligar a Nuance',
    fields: [
      { key: 'key', ondeAchar: 'nuancelabs.ai › entrar › chaves de API › criar chave', label: 'Chave da API da Nuance', placeholder: 'Cole a chave inteira', secret: true, required: true, servidor: 'NUANCE_API_KEY', help: 'Fica guardada só no servidor, criptografada. O navegador recebe um passe que vale para uma conversa.' },
    ],
    steps: [
      { title: 'Crie uma conta na Nuance Labs', text: 'Entre em nuancelabs.ai e crie a conta da empresa.', url: 'https://nuancelabs.ai' },
      { title: 'Coloque créditos', text: 'A Nuance trabalha com créditos comprados antes, a partir de US$ 10. Eles valem 12 meses.' },
      { title: 'Crie a chave da API', text: 'No painel da Nuance, crie uma chave de API e copie inteira.' },
      { title: 'Cole a chave aqui e toque em Enviar e ativar', text: 'Depois abra Clone digital › Personagens, crie uma personagem e escolha o motor Nuance.', ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Chave da Nuance', ok: tem(s, 'NUANCE_API_KEY') }],
    test: async () => {
      const r = await serverTest('/api/status', (d) => ((d.features as ConnectorInfo['features'])?.nuance ? 'A chave está guardada. Ela só é conferida pela Nuance quando você abrir a primeira conversa.' : ''));
      if (r.ok && !r.message) return { ok: false, message: 'Falta a chave da Nuance no servidor.' };
      return r;
    },
  },
  {
    id: 'imagens',
    name: 'Gerador de imagens do Google (opcional, reserva)',
    short: n('Outra opção de gerador de imagens. Se você ligou o Muse, este fica de reserva: a Jesse só usa quando o Muse estiver fora do ar.'),
    agents: ['mac'],
    grupo: 'extra',
    needsConnector: true,
    worksWithout: n('Sem conectar: a Jesse usa as suas fotos, as fotos do negócio ou faz uma arte tipográfica nas cores da marca.'),
    manual: 'Como ligar o gerador de imagens',
    fields: [
      { key: 'key', ondeAchar: 'aistudio.google.com › Get API key › Create API key', label: 'Chave da API do Google (Gemini)', placeholder: 'AIza…', secret: true, required: true, servidor: 'GEMINI_API_KEY', help: 'Fica guardada só no servidor, criptografada.' },
    ],
    steps: [
      { title: 'Crie a chave no Google AI Studio', text: 'Entre com uma conta Google em aistudio.google.com, toque em "Get API key" e depois em "Create API key". Copie a chave (começa com AIza).', ui: 'Get API key', url: 'https://aistudio.google.com/apikey' },
      { title: 'Ative a cobrança', text: 'A geração de imagens é paga por imagem. No Google Cloud, ligue a cobrança do projeto da chave. Confira o preço por imagem na página de preços do Gemini e coloque esse valor no Painel do dono (Gasto por agente).', ui: 'Billing', url: 'https://ai.google.dev/gemini-api/docs/pricing' },
      { title: 'Cole a chave aqui e toque em Enviar e ativar', text: n('A chave vai para o servidor (nunca fica no celular). Pronto: quando você pedir uma arte sem foto, a Jesse cria a imagem e escreve por cima.'), ui: 'Enviar e ativar' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Chave do Google (Gemini)', ok: tem(s, 'GEMINI_API_KEY') }],
    test: async () => {
      const r = await serverTest('/api/status', (d) => ((d.features as ConnectorInfo['features'])?.imagem ? 'Gerador de imagens ligado no servidor.' : ''));
      if (r.ok && !r.message) return { ok: false, message: 'Falta a chave do Google no servidor.' };
      return r;
    },
  },
  {
    id: 'nfse',
    name: 'Emissor de notas fiscais',
    short: n('O Hamilton emite as NFS-e com valor fiscal pela Focus NFe (padrão nacional).'),
    agents: ['hamilton'],
    grupo: 'agente',
    needsConnector: true,
    worksWithout: n('Sem conectar: o Hamilton emite no simulador (sem valor fiscal) para você treinar.'),
    manual: 'Como conseguir a chave do emissor',
    fields: [
      { key: 'token', ondeAchar: 'Painel da Focus NFe › sua empresa › Tokens', label: 'Token da Focus NFe', placeholder: 'cole o token', secret: true, required: true, servidor: 'FOCUS_TOKEN', help: 'Comece pelo token de HOMOLOGAÇÃO (teste).' },
      { key: 'extras', label: 'Campos que a sua prefeitura exige (opcional, o contador informa)', placeholder: '{"regime_especial_tributacao": 0}', servidor: 'FOCUS_CAMPOS_EXTRAS', help: 'Formato JSON, numa linha só. Deixe vazio se o contador não pediu nada.' },
      { key: 'ambiente', label: 'Ambiente', required: true, servidor: 'FOCUS_AMBIENTE', options: [{ value: 'homologacao', label: 'Homologação (teste, sem valor fiscal)' }, { value: 'producao', label: 'Produção (nota de verdade)' }] },
    ],
    steps: [
      { title: 'Crie a conta na Focus NFe', text: 'Cadastre a empresa (CNPJ) e envie o certificado digital A1 (.pfx) pelo painel deles. O certificado fica com a Focus — nunca no celular.', ui: 'Cadastrar empresa', url: 'https://focusnfe.com.br/' },
      { title: 'Confirme os códigos com o contador', text: n('Para cada serviço: código de tributação nacional (6 dígitos), item da LC 116 e alíquota de ISS. Cadastre em Hamilton › Serviços.'), ui: 'Serviços' },
      { title: 'Copie o token de homologação', text: 'No painel da Focus, na sua empresa, copie o token de HOMOLOGAÇÃO. Cole no campo acima, escolha "Homologação" e toque em Enviar e ativar.', ui: 'Token homologação' },
      { title: 'Emita notas de teste', text: n('No Hamilton, emita algumas notas e confira cada uma no painel da Focus.'), ui: 'Homologação' },
      { title: 'Vire para produção', text: n('Tudo certo? Volte aqui, cole o token de PRODUÇÃO, escolha "Produção" e envie. No Hamilton, mude para Produção.'), ui: 'Produção' },
    ],
    requisitos: (s) => [
      servidorReq(s),
      { label: 'Token da Focus NFe', ok: tem(s, 'FOCUS_TOKEN') },
    ],
    // teste de verdade: o servidor consulta a Focus NFe com o token (o token nunca volta para o aparelho)
    test: async () => {
      if (!connectorConf()) return { ok: false, message: 'Conecte primeiro o servidor (CVS Connector).' };
      try {
        const d = await cApi<{ ok: boolean; mensagem: string }>('/api/nfse/testar');
        if (d.ok) getApp().setHamilton({ provider: 'focusnfe' });
        return { ok: d.ok, message: d.mensagem };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
      }
    },
  },
  {
    id: 'calendar',
    name: 'Agenda do celular (Google / iPhone)',
    short: n('As reuniões da Lex e do Joe aparecem sozinhas no calendário do seu celular.'),
    agents: ['op'],
    grupo: 'agente',
    needsConnector: true,
    worksWithout: n('Sem servidor: na Lex, toque em "Levar para o celular" para baixar os compromissos.'),
    manual: 'Como colocar a agenda no celular',
    fields: [],
    steps: [
      { title: 'Copie o link da agenda', text: n('Com o servidor conectado, abra a Lex › Agenda › "Assinar no celular" e copie o link.'), ui: 'Assinar no celular' },
      { title: 'Google Agenda', text: 'No computador, abra calendar.google.com › Outras agendas › + › Do URL, cole o link e adicione. Aparece em todos os celulares com a sua conta Google.', ui: 'Do URL', url: 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl' },
      { title: 'iPhone', text: 'Ajustes › Calendário › Contas › Adicionar Conta › Outra › Adicionar Calendário Assinado, e cole o link.', ui: 'Calendário Assinado' },
      { title: 'Pronto', text: 'O calendário atualiza sozinho (o Google pode levar algumas horas; o iPhone, alguns minutos), com lembrete 30 min antes.', ui: 'Atualiza sozinho' },
    ],
    requisitos: (s) => [servidorReq(s), { label: 'Endereço público do servidor', ok: !!s.features?.agenda }],
    test: () => serverTest('/api/status', (d) => (d.calendarUrl ? n('Link da agenda pronto. Copie na Lex › Agenda.') : 'O servidor ainda não sabe o próprio endereço (PUBLIC_URL).')),
  },
  {
    id: 'voz',
    name: 'Voz dos agentes',
    short: 'Os agentes falam as respostas com vozes naturais em português.',
    agents: ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton'],
    grupo: 'extra',
    worksWithout: 'Já funciona: no computador as vozes rodam no próprio aparelho (baixa cerca de 110 MB uma vez); no celular, usa a voz do celular. O serviço de voz no servidor é opcional, para aparelhos mais fracos.',
    manual: 'Vozes: como funcionam e o serviço opcional',
    fields: [
      { key: 'url', ondeAchar: 'huggingface.co › seu Space › … › Embed this Space › Direct URL', label: 'Endereço do serviço de voz', placeholder: 'https://seu-nome-cvs-voz.hf.space', servidor: 'VOZ_URL', required: true, help: 'Só para o app publicado. No computador, basta o iniciar-voz.bat.' },
      { key: 'token', label: 'Senha do serviço de voz (VOZ_TOKEN)', secret: true, servidor: 'VOZ_TOKEN' },
    ],
    steps: [
      { title: 'Normalmente você não precisa fazer nada', text: 'No computador, as vozes rodam no próprio aparelho: na primeira vez o app baixa cerca de 110 MB em segundo plano. No celular, ele usa a voz que o celular já tem, para não pesar. Acompanhe em Ajustes › Vozes e áudio.', ui: 'Vozes e áudio' },
      { title: 'Opcional, no computador: serviço local', text: 'Para gerar a voz mais rápido no computador, instale o Python 3.10+ (marque "Add python.exe to PATH") e dê dois cliques em iniciar-voz.bat, na pasta "voz" do projeto.', ui: 'iniciar-voz.bat', url: 'https://www.python.org/downloads/' },
      { title: 'No app publicado: crie o serviço de voz grátis', text: 'Crie um Space no Hugging Face (SDK Docker, CPU basic) com a pasta "voz" e uma senha em VOZ_TOKEN. Passo a passo em voz/README.md.', ui: 'New Space', url: 'https://huggingface.co/new-space' },
      { title: 'Cole o endereço e a senha acima', text: 'Toque em Enviar e ativar: o servidor passa a buscar a voz no seu Space.', ui: 'Enviar e ativar' },
      { title: 'Escolha as vozes', text: 'Em Ajustes › Vozes e áudio: ouça cada agente e troque voz, velocidade e volume.', ui: 'Vozes e áudio' },
    ],
    requisitos: (s) => [{ label: 'Vozes dos agentes', ok: s.emClaude || s.voz || !!s.features?.voz }],
    test: async () => {
      const { motorDisponivel, nomeMotor } = await import('../lib/voz');
      const m = await motorDisponivel(true);
      if (!m) return { ok: false, message: 'Nenhum serviço de voz respondeu. Confira o endereço e a senha.' };
      return { ok: true, message: `Voz funcionando: ${nomeMotor(m.tipo, m.tipo === 'kokoro' ? m.servico.onde : null)}.` };
    },
  },
  {
    id: 'bank',
    name: 'Extrato do banco',
    short: n('O Milton importa o extrato (OFX ou CSV) e organiza tudo nas categorias.'),
    agents: ['finn'],
    grupo: 'extra',
    semChave: true,
    worksWithout: n('Já funciona, sem chave: no Milton › Extrato, envie o arquivo que o seu banco gera.'),
    manual: 'Como trazer o extrato',
    fields: [],
    steps: [
      { title: 'Baixe o extrato no banco', text: 'No app ou site do banco, procure Extrato › Exportar. Prefira o formato OFX (Money); CSV também serve.', ui: 'Exportar OFX' },
      { title: n('Envie para o Milton'), text: n('No Milton › Extrato, toque em Importar extrato e escolha o arquivo. Ele mostra tudo para você conferir antes de salvar e ignora o que já foi importado.'), ui: 'Importar extrato' },
    ],
    requisitos: () => [],
  },
  {
    id: 'jobs',
    name: 'Plataformas de vagas',
    short: n('O Sherlock escreve a vaga pronta para cada plataforma.'),
    agents: ['sherlock'],
    grupo: 'extra',
    semChave: true,
    worksWithout: n('Já funciona, sem chave: o Sherlock escreve a vaga e você publica com Copiar. LinkedIn, Indeed, Catho e Gupy não liberam publicação automática para empresas pequenas.'),
    manual: 'Como publicar as vagas',
    fields: [],
    steps: [
      { title: 'Publique com um toque', text: n('No Sherlock › Vagas, toque em Copiar e cole na plataforma (LinkedIn Vagas, Indeed, InfoJobs, Catho). Quem chegar por WhatsApp ou e-mail você adiciona em Novo candidato.'), ui: 'Copiar vaga' },
    ],
    requisitos: () => [],
  },
];

export const integrationById = (id: IntegrationId) => INTEGRATIONS.find((i) => i.id === id)!;

/** O que cada agente precisa para trabalhar 100% (além do cérebro, que vale para todos). */
export const PRECISA: Record<AgentId, IntegrationId[]> = {
  hamilton: ['claude', 'nfse'],
  joe: ['claude', 'whatsapp'],
  mac: ['claude', 'instagram'],
  finn: ['claude'],
  op: ['claude', 'calendar'],
  harvey: ['claude'],
  sherlock: ['claude'],
};

/** Itens que ainda faltam numa conexão. */
export const faltando = (d: IntegrationDef, s: Situacao) => d.requisitos(s).filter((r) => !r.ok);

/** Abre a tela de conexões já na conexão pedida. */
let pedido: IntegrationId | null = null;
export function irParaConexao(id: IntegrationId) {
  pedido = id;
  if (window.location.hash === '#/integracoes') window.dispatchEvent(new Event('cvs-abrir-conexao'));
  else window.location.hash = '/integracoes';
}
export const pegarPedido = () => { const p = pedido; pedido = null; return p; };
