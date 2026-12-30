// A revenda desativou este app: nada funciona até ela religar. Confere sozinho e volta para onde estava.
import { useEffect, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { Logo } from '../components/ui';
import { Espera } from '../components/Espera';
import { refreshConnector } from '../services/connector';

export function Suspenso() {
  const [vendo, setVendo] = useState(false);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void refreshConnector().catch(() => undefined); }, 20_000); return () => clearInterval(t); }, []);
  return (
    <div className="onboard do-cliente">
      <div className="onboard-card" style={{ textAlign: 'center' }} role="status">
        <div className="row" style={{ justifyContent: 'center' }}><Logo altura={84} /></div>
        <p className="mt16" style={{ color: 'var(--muted)' }}><Lock size={30} aria-hidden /></p>
        <h1 className="onboard-title mt8">Acesso pausado</h1>
        <p className="text2 mt8">Fale com quem te vendeu o aplicativo. Os seus dados estão guardados e tudo volta assim que o acesso for religado.</p>
        <button className="btn primary grande mt16" disabled={vendo} onClick={() => { setVendo(true); void refreshConnector().catch(() => undefined).finally(() => setVendo(false)); }}>{vendo ? <Espera id="suspenso" segundos={2} texto="Conferindo" curto /> : <><RefreshCw size={17} /> Conferir agora</>}</button>
      </div>
    </div>
  );
}
