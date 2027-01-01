import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { Seguro } from './components/Rede';
import { entrarPeloConvite, refreshConnector } from './services/connector';
import { definirPlano } from './agents/registry';
import { useApp } from './store/store';
import { guardarSelo } from './lib/espaco';
import { startSync } from './services/sync';
import { initHost } from './lib/host';
import { prepararVozesSeNecessario } from './lib/voz';
import { protegerToqueDuplo } from './lib/toqueDuplo';
import '@fontsource/playfair-display/latin-500.css';
import '@fontsource/playfair-display/latin-700.css';
import '@fontsource/playfair-display/latin-500-italic.css';
import './styles.css';

protegerToqueDuplo();

// altura que a pessoa vê de verdade (muda com o teclado e com as barras do navegador)
const vv = window.visualViewport;
if (vv) {
  let ultimo = '', marcado = 0;
  const medir = () => {
    marcado = 0;
    const alto = `${Math.round(vv.height)}px`, topo = `${Math.max(0, Math.round(vv.offsetTop))}px`;
    if (ultimo === alto + topo) return; // rolar a tela dispara isto sem parar: só redesenha quando muda mesmo
    ultimo = alto + topo;
    const e = document.documentElement.style; e.setProperty('--alto', alto); e.setProperty('--topo-tela', topo);
  };
  const pedir = () => { marcado ||= requestAnimationFrame(medir); };
  medir(); vv.addEventListener('resize', pedir); vv.addEventListener('scroll', pedir);
}
guardarSelo(); // demonstração: o link do cliente traz o que o servidor precisa para lembrar dele
// funciona offline e instala como app; em ambientes que bloqueiam service worker, segue sem ele
// (dentro do Claude o app roda num quadro, onde não há modo offline: nem tenta)
const emQuadro = (() => { try { return window.self !== window.top; } catch { return true; } })();
try { if ('serviceWorker' in navigator && !emQuadro) registerSW({ immediate: true, onRegisterError: () => {} }); } catch { /* sem modo offline */ }
// o Hamilton confere notas paradas depois que a tela já abriu, para não disputar a internet com ela
let arrumou = false, paradas = new Set<string>();
const conferirNotas = async () => {
  try { const h = await import('./services/hamilton'); if (!arrumou) { arrumou = true; h.recoverInterrupted(paradas); } await h.reconcileProcessing(); } catch { /* sem internet: tenta na próxima volta */ }
};

function iniciar() {
  paradas = new Set(useApp.getState().invoices.filter((i) => i.status === 'processando').map((i) => i.id));
  entrarPeloConvite(); // link de instalação enviado pela revenda
  definirPlano(useApp.getState().integrations.connector?.info?.plano?.agentes); // só os agentes contratados aparecem
  const host = initHost(); // dentro do Claude: plano do Claude como cérebro, ditado e downloads
  // servidor da empresa: atualiza o que está ligado, liga a sincronização e confere notas pendentes
  const servidor = refreshConnector().finally(() => { startSync(); void conferirNotas(); });
  // vozes naturais, só no computador: começa a preparar em segundo plano (baixa só na primeira vez)
  void Promise.allSettled([host, servidor]).then(() => setTimeout(() => { void prepararVozesSeNecessario(); }, 2500));
  setInterval(() => { void conferirNotas(); }, 60_000);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Seguro onde="app" tudo><App /></Seguro>
    </StrictMode>,
  );
}
// com muitos dados guardados, a leitura leva um instante: nada começa antes dela (senão o vazio cobriria o cheio)
if (useApp.persist.hasHydrated()) iniciar(); else { const para = useApp.persist.onFinishHydration(() => { para(); iniciar(); }); }
