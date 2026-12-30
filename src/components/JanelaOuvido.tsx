// Depois que a pessoa termina de falar: mostra que o app está entendendo o áudio, com o andamento e a saída.
import { Ic } from './Ic';
import { useOuvido } from '../lib/ouvido';

export function JanelaOuvido() {
  const o = useOuvido();
  if (!o.esperando) return null;
  const baixando = o.estado === 'baixando';
  const pct = baixando ? o.pct : o.total ? Math.max(6, Math.round((o.feitos / o.total) * 100)) : 0;
  return (
    <div className="ouvido-fundo" role="dialog" aria-live="polite" aria-label="Entendendo o áudio">
      <div className="ouvido">
        <span className="ouvido-emoji" aria-hidden><Ic e="🎙️" s={34} /></span>
        <b>{baixando ? 'Preparando para entender a sua voz…' : 'Entendendo o que você falou…'}</b>
        <p>{baixando ? 'É só na primeira vez neste aparelho. Deixe esta tela aberta.' : 'Falta pouco. Deixe esta tela aberta.'}</p>
        <div className="wa-medidor"><span style={{ width: `${pct}%` }} /></div>
        <button className="btn ghost sm" onClick={() => useOuvido.setState({ esperando: false })}>Parar e seguir com o que deu para entender</button>
      </div>
    </div>
  );
}
