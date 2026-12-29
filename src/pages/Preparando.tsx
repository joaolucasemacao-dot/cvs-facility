// App do cliente logo depois de entrar: espera o servidor dizer quais agentes foram contratados.
// Sem isto, com internet lenta, a pessoa veria por um instante a apresentação com todos os agentes.
import { Espera } from '../components/Espera';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Logo } from '../components/ui';
import { refreshConnector } from '../services/connector';

export function Preparando() {
  const [demora, setDemora] = useState(false);
  useEffect(() => {
    let vivo = true, t: ReturnType<typeof setTimeout>;
    const tentar = () => { t = setTimeout(() => { void refreshConnector().catch(() => undefined).finally(() => { if (vivo) tentar(); }); }, 3000); };
    tentar();
    const d = setTimeout(() => setDemora(true), 60_000);
    return () => { vivo = false; clearTimeout(t); clearTimeout(d); };
  }, []);
  return (
    <div className="onboard do-cliente">
      <div className="onboard-card" style={{ textAlign: 'center' }} role="status">
        <div className="row" style={{ justifyContent: 'center' }}><Logo altura={96} /></div>
        <h1 className="onboard-title mt16">Preparando o seu app</h1>
        <p className="text2 mt8">{demora ? 'Está demorando mais que o normal. Confira a sua internet: assim que ela voltar, o app abre sozinho.' : 'Na primeira vez do dia pode demorar um pouquinho mais.'}</p>
        <div className="row mt16" style={{ justifyContent: 'center' }}>{demora ? <button className="btn primary" onClick={() => location.reload()}><RefreshCw size={16} /> Tentar de novo</button> : <Espera id="preparar" segundos={30} texto="Acordando o servidor" />}</div>
      </div>
    </div>
  );
}
