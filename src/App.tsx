import { Espera } from './components/Espera';
import { Suspense, lazy, useState } from 'react';
import { useApp } from './store/store';
import { planoCliente, temFerramenta, temNoPlano, type AgentId } from './agents/registry';
import { FERRAMENTAS } from './lib/ferramentas';
import { useHashRoute } from './components/router';
import { Shell } from './components/Shell';
import { PintarApp } from './components/CoresDoApp';
import { ConfirmHost, Toasts } from './components/ui';
import { JanelaOuvido } from './components/JanelaOuvido';
import { VoicePlayer } from './components/VoicePlayer';
import { VoiceCenter } from './pages/VoiceCenter';
import { Home as InicioDoApp, HomeRevenda } from './pages/Home';
import { ehRevenda } from './services/connector';
import { Team } from './pages/Team';
import { Approvals } from './pages/Approvals';
import { Onboarding } from './pages/Onboarding';
import { EntrarPainel } from './pages/EntrarPainel';
import { EntrarCliente } from './pages/EntrarCliente';
import { Preparando } from './pages/Preparando';
import { Suspenso } from './pages/Suspenso';
import { ESPACO } from './lib/espaco';
import { CreditosPage } from './pages/Creditos';
const Integrations = lazy(() => import('./pages/Integrations').then((m) => ({ default: m.Integrations })));
const Ensinar = lazy(() => import('./pages/Ensinar').then((m) => ({ default: m.Ensinar })));
const ProspeccaoPage = lazy(() => import('./pages/Prospeccao').then((m) => ({ default: m.ProspeccaoPage })));
const GastosPage = lazy(() => import('./pages/ferramentas/Gastos').then((m) => ({ default: m.GastosPage })));
const AvaliacoesPage = lazy(() => import('./pages/ferramentas/Avaliacoes').then((m) => ({ default: m.AvaliacoesPage })));
const VitrinePage = lazy(() => import('./pages/ferramentas/Vitrine').then((m) => ({ default: m.VitrinePage })));
const SegurancaPage = lazy(() => import('./pages/ferramentas/Seguranca').then((m) => ({ default: m.SegurancaPage })));
const PedidosPage = lazy(() => import('./pages/clientes/Pedidos').then((m) => ({ default: m.PedidosPage })));
const CustosRevenda = lazy(() => import('./pages/clientes/Custos').then((m) => ({ default: m.CustosRevenda })));
const VideosPage = lazy(() => import('./pages/ferramentas/Videos').then((m) => ({ default: m.VideosPage })));
const ResultadoPage = lazy(() => import('./pages/ferramentas/Resultado').then((m) => ({ default: m.ResultadoPage })));
const Manual = lazy(() => import('./pages/Manual').then((m) => ({ default: m.Manual })));
const Privacy = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.Privacy })));
const ClientesPage = lazy(() => import('./pages/Clientes').then((m) => ({ default: m.ClientesPage })));
const AjustesRevenda = lazy(() => import('./pages/clientes/Ajustes').then((m) => ({ default: m.AjustesRevenda })));
const DonoPage = lazy(() => import('./pages/Dono').then((m) => ({ default: m.DonoPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const JoePage = lazy(() => import('./pages/agents/Joe').then((m) => ({ default: m.JoePage })));
const MacPage = lazy(() => import('./pages/agents/Mac').then((m) => ({ default: m.MacPage })));
const FinnPage = lazy(() => import('./pages/agents/Finn').then((m) => ({ default: m.FinnPage })));
const OpPage = lazy(() => import('./pages/agents/Op').then((m) => ({ default: m.OpPage })));
const HarveyPage = lazy(() => import('./pages/agents/Harvey').then((m) => ({ default: m.HarveyPage })));
const SherlockPage = lazy(() => import('./pages/agents/Sherlock').then((m) => ({ default: m.SherlockPage })));
const EspiaoPage = lazy(() => import('./pages/agents/Espiao').then((m) => ({ default: m.EspiaoPage })));
const MapaPage = lazy(() => import('./pages/Mapa').then((m) => ({ default: m.MapaPage })));
const HamiltonPage = lazy(() => import('./pages/agents/Hamilton').then((m) => ({ default: m.HamiltonPage })));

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
  const [voice, setVoice] = useState(false);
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
  if (!onboarded && !ehRevenda()) return (<><PintarApp /><Onboarding /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  return (
    <>
      <PintarApp />
      <Shell route={route} onVoice={() => setVoice(true)}>
        <Suspense fallback={<div className="page"><Espera id="abrir-tela" segundos={2} texto="Abrindo" /></div>}>
          <Page route={route} />
        </Suspense>
      </Shell>
      <VoiceCenter open={voice} onClose={() => setVoice(false)} />
      <VoicePlayer />
      <Toasts /><ConfirmHost /><JanelaOuvido />
    </>
  );
}
