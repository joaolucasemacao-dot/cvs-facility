import { Espera } from './components/Espera';
import { Suspense, useEffect, useState } from 'react';
import { Seguro, SemInternet, tela } from './components/Rede';
import { useApp } from './store/store';
import { planoCliente, temFerramenta, temNoPlano, type AgentId } from './agents/registry';
import { FERRAMENTAS } from './lib/ferramentas';
import { useHashRoute } from './components/router';
import { Shell } from './components/Shell';
import { PintarApp } from './components/CoresDoApp';
import { ConfirmHost, Toasts } from './components/ui';
import { JanelaOuvido } from './components/JanelaOuvido';
import { VoicePlayer } from './components/VoicePlayer';
import { Home as InicioDoApp, HomeRevenda } from './pages/Home';
import { ehRevenda } from './services/connector';
import { Team } from './pages/Team';
import { EntrarPainel } from './pages/EntrarPainel';
import { EntrarCliente } from './pages/EntrarCliente';
import { Preparando } from './pages/Preparando';
import { Suspenso } from './pages/Suspenso';
import { ESPACO } from './lib/espaco';
import { CreditosPage } from './pages/Creditos';
const pegarVoz = () => import('./pages/VoiceCenter');
const VoiceCenter = tela(pegarVoz, 'VoiceCenter');
const Approvals = tela(() => import('./pages/Approvals'), 'Approvals');
const Onboarding = tela(() => import('./pages/Onboarding'), 'Onboarding');
const Integrations = tela(() => import('./pages/Integrations'), 'Integrations');
const Ensinar = tela(() => import('./pages/Ensinar'), 'Ensinar');
const ProspeccaoPage = tela(() => import('./pages/Prospeccao'), 'ProspeccaoPage');
const GastosPage = tela(() => import('./pages/ferramentas/Gastos'), 'GastosPage');
const AvaliacoesPage = tela(() => import('./pages/ferramentas/Avaliacoes'), 'AvaliacoesPage');
const VitrinePage = tela(() => import('./pages/ferramentas/Vitrine'), 'VitrinePage');
const SegurancaPage = tela(() => import('./pages/ferramentas/Seguranca'), 'SegurancaPage');
const PedidosPage = tela(() => import('./pages/clientes/Pedidos'), 'PedidosPage');
const CustosRevenda = tela(() => import('./pages/clientes/Custos'), 'CustosRevenda');
const VideosPage = tela(() => import('./pages/ferramentas/Videos'), 'VideosPage');
const ResultadoPage = tela(() => import('./pages/ferramentas/Resultado'), 'ResultadoPage');
const Manual = tela(() => import('./pages/Manual'), 'Manual');
const Privacy = tela(() => import('./pages/Privacy'), 'Privacy');
const ClientesPage = tela(() => import('./pages/Clientes'), 'ClientesPage');
const AjustesRevenda = tela(() => import('./pages/clientes/Ajustes'), 'AjustesRevenda');
const DonoPage = tela(() => import('./pages/Dono'), 'DonoPage');
const SettingsPage = tela(() => import('./pages/Settings'), 'SettingsPage');
const JoePage = tela(() => import('./pages/agents/Joe'), 'JoePage');
const MacPage = tela(() => import('./pages/agents/Mac'), 'MacPage');
const FinnPage = tela(() => import('./pages/agents/Finn'), 'FinnPage');
const OpPage = tela(() => import('./pages/agents/Op'), 'OpPage');
const HarveyPage = tela(() => import('./pages/agents/Harvey'), 'HarveyPage');
const SherlockPage = tela(() => import('./pages/agents/Sherlock'), 'SherlockPage');
const EspiaoPage = tela(() => import('./pages/agents/Espiao'), 'EspiaoPage');
const MapaPage = tela(() => import('./pages/Mapa'), 'MapaPage');
const HamiltonPage = tela(() => import('./pages/agents/Hamilton'), 'HamiltonPage');

/** na revenda, o início é sempre o painel das empresas; no cliente, o app dele */
const Home = () => (ehRevenda() ? <ClientesPage /> : <InicioDoApp />);

function Page({ route }: { route: string }) {
  if (ehRevenda()) switch (route) {
    case '/': case '/painel': case '/clientes': return <ClientesPage />;
    case '/nova': return <ClientesPage nova />;
    case '/divulgar': return <ClientesPage aba="divulgar" />;
    case '/ligacoes': return <ClientesPage aba="ligacoes" />;
    case '/pedidos': return <PedidosPage />;
    case '/custos': return <CustosRevenda />;
    case '/ajustes': return <AjustesRevenda />;
    case '/ajustes-avancados': return <SettingsPage />;
    case '/meus-agentes': return <HomeRevenda />;
  }
  if (route.startsWith('/agente/')) {
    if (!temNoPlano(route.split('/')[2] as AgentId)) return <Home />; // o cliente só abre o que contratou
    switch (route.split('/')[2]) {
      case 'joe': return <JoePage />;
      case 'mac': return <MacPage />;
      case 'finn': return <FinnPage />;
      case 'op': return <OpPage />;
      case 'harvey': return <HarveyPage />;
      case 'sherlock': return <SherlockPage />;
      case 'espiao': return <EspiaoPage />;
      case 'hamilton': return <HamiltonPage />;
    }
  }
  const fe = FERRAMENTAS.find((f) => f.rota === route);
  if (fe) {
    if (!temFerramenta(fe.id)) return <Home />; // só abre o que a revenda ligou para este cliente
    switch (fe.id) {
      case 'prospeccao': return <ProspeccaoPage />;
      case 'gastos': return <GastosPage />;
      case 'avaliacoes': return <AvaliacoesPage />;
      case 'vitrine': return <VitrinePage />;
      case 'seguranca': return <SegurancaPage />;
      case 'videos': return <VideosPage />;
      case 'resultado': return <ResultadoPage />;
    }
  }
  switch (route) {
    case '/agentes': return <Team />;
    case '/mapa': return temNoPlano('joe') ? <MapaPage /> : <Home />;
    case '/aprovacoes': return <Approvals />;
    case '/creditos': return <CreditosPage />;
    case '/integracoes': return <Integrations />;
    case '/ensinar': return <Ensinar />;
    case '/manual': return <Manual />;
    case '/ajustes': return <SettingsPage />;
    case '/dono': return planoCliente() ? <Home /> : <DonoPage />;
    case '/painel':
    case '/clientes': return planoCliente() ? <Home /> : <ClientesPage />;
    case '/privacidade': return <Privacy />;
    default: return <Home />;
  }
}

export default function App() {
  const route = useHashRoute();
  const onboarded = useApp((s) => s.settings.onboarded);
  const [voice, setVoice] = useState(false), [abriuVoz, setAbriuVoz] = useState(false);
  // o microfone é baixado logo depois de o app abrir: quando a pessoa tocar, já está pronto
  useEffect(() => { const t = setTimeout(() => { void pegarVoz().catch(() => undefined); }, 2500); return () => clearTimeout(t); }, []);
  useApp((s) => s.integrations.connector?.info?.plano); // redesenha quando o plano chega
  const conectado = useApp((s) => s.integrations.connector?.status === 'conectado');
  const suspenso = useApp((s) => s.integrations.connector?.lastError === 'suspenso');
  // espaço de cliente da revenda sem acesso neste aparelho: entra com usuário e senha
  if (ESPACO && !conectado) return (<><EntrarCliente /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  if (ESPACO && suspenso) return (<><Suspenso /><Toasts /><ConfirmHost /></>);
  // entrou, mas o servidor ainda não disse o que foi contratado: não mostra nada do app antes disso
  if (ESPACO && !planoCliente()) return (<><Preparando /><Toasts /><ConfirmHost /></>);
  // painel da revenda aberto no endereço do próprio servidor: #/painel (pede a senha) ou #/painel/<chave> (entra direto)
  const painel = route.match(/^\/painel(?:\/([\w-]{24,128}))?$/);
  if (!ESPACO && painel && (!conectado || painel[1])) return (<><EntrarPainel key={painel[1] ?? 'senha'} chave={painel[1]} /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  if (!onboarded && !ehRevenda()) return (<><PintarApp /><Seguro onde="inicio"><Suspense fallback={<div className="page"><Espera id="abrir-tela" segundos={2} texto="Abrindo" /></div>}><Onboarding /></Suspense></Seguro><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  return (
    <>
      <PintarApp />
      <Shell route={route} onVoice={() => { setAbriuVoz(true); setVoice(true); }}>
        <SemInternet />
        <Seguro onde={route}><Suspense fallback={<div className="page"><Espera id="abrir-tela" segundos={2} texto="Abrindo" /></div>}>
          <Page route={route} />
        </Suspense></Seguro>
      </Shell>
      {abriuVoz && <Seguro onde={voice ? 'voz' : 'sem-voz'}><Suspense fallback={null}><VoiceCenter open={voice} onClose={() => setVoice(false)} /></Suspense></Seguro>}
      <VoicePlayer />
      <Toasts /><ConfirmHost /><JanelaOuvido />
    </>
  );
}
