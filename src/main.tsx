import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { recoverInterrupted, reconcileProcessing } from './services/hamilton';
import { refreshConnector } from './services/connector';
import { startSync } from './services/sync';
import './styles.css';

// funciona offline e instala como app; em ambientes que bloqueiam service worker, segue sem ele
try { if ('serviceWorker' in navigator) registerSW({ immediate: true, onRegisterError: () => {} }); } catch { /* sem modo offline */ }
recoverInterrupted();
// servidor da empresa: atualiza o que está ligado, liga a sincronização e confere notas pendentes
void refreshConnector().finally(() => { startSync(); void reconcileProcessing(); });
setInterval(() => { void reconcileProcessing(); }, 60_000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
