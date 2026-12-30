import { Espera } from './components/Espera';
import { Suspense, lazy, useState } from 'react';
import { useApp } from './store/store';
import { planoCliente, temFerramenta, temNoPlano, type AgentId } from './agents/registry';
import { FERRAMENTAS } from './lib/ferramentas';
import { useHashRoute } from './components/router';
import { Shell } from './components/Shell';
import { ConfirmHost, Toasts } from './components/ui';
import { JanelaOuvido } from './components/JanelaOuvido';
import { VoicePlayer } from './components/VoicePlayer';
import { VoiceCenter } from './pages/VoiceCenter';
import { Home } from './pages/Home';
import { Team } from './pages/Team';
import { Approvals } from './pages/Approvals';
import { Onboarding } from './pages/Onboarding';
import { EntrarPainel } from './pages/EntrarPainel';
import { EntrarCliente } from './pages/EntrarCliente';
import { Preparando } from './pages/Preparando';
import { ESPACO } from './lib/espaco';
import { CreditosPage } from './pages/Creditos';
const Integrations = lazy(() => import('./pages/Integrations').then((m) => ({ default: m.Integrations })));
const Ensinar = lazy(() => import('./pages/Ensinar').then((m) => ({ default: m.Ensinar })));
const ProspeccaoPage = lazy(() => import('./pages/Prospeccao').then((m) => ({ default: m.ProspeccaoPage })));
const CobrarPage = lazy(() => import('./pages/ferramentas/Cobrar').then((m) => ({ default: m.CobrarPage })));
const GastosPage = lazy(() => import('./pages/ferramentas/Gastos').then((m) => ({ default: m.GastosPage })));
const FornecedoresPage = lazy(() => import('./pages/ferramentas/Fornecedores').then((m) => ({ default: m.FornecedoresPage })));
const AvaliacoesPage = lazy(() => import('./pages/ferramentas/Avaliacoes').then((m) => ({ default: m.AvaliacoesPage })));
const VitrinePage = lazy(() => import('./pages/ferramentas/Vitrine').then((m) => ({ default: m.VitrinePage })));
const AnunciosPage = lazy(() => import('./pages/ferramentas/Anuncios').then((m) => ({ default: m.AnunciosPage })));
const ResultadoPage = lazy(() => import('./pages/ferramentas/Resultado').then((m) => ({ default: m.ResultadoPage })));
const Manual = lazy(() => import('./pages/Manual').then((m) => ({ default: m.Manual })));
const Privacy = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.Privacy })));
const ClientesPage = lazy(() => import('./pages/Clientes').then((m) => ({ default: m.ClientesPage })));
const DonoPage = lazy(() => import('./pages/Dono').then((m) => ({ default: m.DonoPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const JoePage = lazy(() => import('./pages/agents/Joe').then((m) => ({ default: m.JoePage })));
const MacPage = lazy(() => import('./pages/agents/Mac').then((m) => ({ default: m.MacPage })));
const FinnPage = lazy(() => import('./pages/agents/Finn').then((m) => ({ default: m.FinnPage })));
const OpPage = lazy(() => import('./pages/agents/Op').then((m) => ({ default: m.OpPage })));
const HarveyPage = lazy(() => import('./pages/agents/Harvey').then((m) => ({ default: m.HarveyPage })));
const SherlockPage = lazy(() => import('./pages/agents/Sherlock').then((m) => ({ default: m.SherlockPage })));
const HamiltonPage = lazy(() => import('./pages/agents/Hamilton').then((m) => ({ default: m.HamiltonPage })));

function Page({ route }: { route: string }) {
  if (route.startsWith('/agente/')) {
    if (!temNoPlano(route.split('/')[2] as AgentId)) return <Home />; // o cliente só abre o que contratou
    switch (route.split('/')[2]) {
      case 'joe': return <JoePage />;
      case 'mac': return <MacPage />;
      case 'finn': return <FinnPage />;
      case 'op': return <OpPage />;
      case 'harvey': return <HarveyPage />;
      case 'sherlock': return <SherlockPage />;
      case 'hamilton': return <HamiltonPage />;
    }
  }
  const fe = FERRAMENTAS.find((f) => f.rota === route);
  if (fe) {
    if (!temFerramenta(fe.id)) return <Home />; // só abre o que a revenda ligou para este cliente
    switch (fe.id) {
      case 'prospeccao': return <ProspeccaoPage />;
      case 'cobrar': return <CobrarPage />;
      case 'gastos': return <GastosPage />;
      case 'fornecedores': return <FornecedoresPage />;
      case 'avaliacoes': return <AvaliacoesPage />;
      case 'vitrine': return <VitrinePage />;
      case 'anuncios': return <AnunciosPage />;
      case 'resultado': return <ResultadoPage />;
    }
  }
  switch (route) {
    case '/agentes': return <Team />;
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
  // espaço de cliente da revenda sem acesso neste aparelho: entra com usuário e senha
  if (ESPACO && !conectado) return (<><EntrarCliente /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  // entrou, mas o servidor ainda não disse o que foi contratado: não mostra nada do app antes disso
  if (ESPACO && !planoCliente()) return (<><Preparando /><Toasts /><ConfirmHost /></>);
  // painel da revenda aberto no endereço do próprio servidor: #/painel (pede a senha) ou #/painel/<chave> (entra direto)
  const painel = route.match(/^\/painel(?:\/([\w-]{24,128}))?$/);
  if (!ESPACO && painel && (!conectado || painel[1])) return (<><EntrarPainel key={painel[1] ?? 'senha'} chave={painel[1]} /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  if (!onboarded) return (<><Onboarding /><Toasts /><ConfirmHost /><JanelaOuvido /></>);
  return (
    <>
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
