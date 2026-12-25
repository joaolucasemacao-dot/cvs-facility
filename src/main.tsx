import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { recoverInterrupted, reconcileProcessing } from './services/hamilton';
import { entrarPeloConvite, refreshConnector } from './services/connector';
import { definirPlano } from './agents/registry';
import { useApp } from './store/store';
import { guardarSelo } from './lib/espaco';
import { startSync } from './services/sync';
import { initHost } from './lib/host';
import { prepararVozesSeNecessario } from './lib/voz';
import './styles.css';

// altura que a pessoa vê de verdade (muda com o teclado e com as barras do navegador)
const vv = window.visualViewport;
if (vv) {
  const medir = () => { const e = document.documentElement.style; e.setProperty('--alto', `${Math.round(vv.height)}px`); e.setProperty('--topo-tela', `${Math.max(0, Math.round(vv.offsetTop))}px`); };
  medir(); vv.addEventListener('resize', medir); vv.addEventListener('scroll', medir);
}
guardarSelo(); // demonstração: o link do cliente traz o que o servidor precisa para lembrar dele
// funciona offline e instala como app; em ambientes que bloqueiam service worker, segue sem ele
// (dentro do Claude o app roda num quadro, onde não há modo offline: nem tenta)
const emQuadro = (() => { try { return window.self !== window.top; } catch { return true; } })();
try { if ('serviceWorker' in navigator && !emQuadro) registerSW({ immediate: true, onRegisterError: () => {} }); } catch { /* sem modo offline */ }
entrarPeloConvite(); // link de instalação enviado pela revenda
definirPlano(useApp.getState().integrations.connector?.info?.plano?.agentes); // só os agentes contratados aparecem
recoverInterrupted();
const host = initHost(); // dentro do Claude: plano do Claude como cérebro, ditado e downloads
// servidor da empresa: atualiza o que está ligado, liga a sincronização e confere notas pendentes
const servidor = refreshConnector().finally(() => { startSync(); void reconcileProcessing(); });
// vozes no próprio aparelho: começa a preparar em segundo plano (baixa só na primeira vez)
void Promise.allSettled([host, servidor]).then(() => setTimeout(() => { void prepararVozesSeNecessario(); }, 2500));
setInterval(() => { void reconcileProcessing(); }, 60_000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
