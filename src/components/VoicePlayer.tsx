import { Espera } from './Espera';
import { useState } from 'react';
import { ChevronDown, Pause, Play, Square, Volume1, Volume2, VolumeX, X } from 'lucide-react';
import { AGENTS } from '../agents/registry';
import { continuar, parar, pausar, setVoz, usePlayer, useVozConfig, useVozInfo } from '../lib/voz';
import { useVozNavegador } from '../lib/vozNavegador';
import { AgentAvatar } from './AgentAvatar';

/** Barra flutuante do áudio: quem fala, gerando/tocando, pausar, parar, volume e mudo. Pode ser minimizada ou fechada. */
export function VoicePlayer() {
  const st = usePlayer();
  const cfg = useVozConfig();
  const motor = useVozInfo((s) => s.motor);
  const nav = useVozNavegador();
  const [mini, setMini] = useState(false);
  if (st.estado === 'parado' || !st.agente) return null;
  const a = AGENTS[st.agente];
  const preparando = st.estado === 'gerando' && motor === 'navegador' && nav.estado === 'baixando';
  const status = preparando ? `Preparando as vozes ${Math.round(nav.progresso * 100)}%` : st.estado === 'gerando' ? 'Gerando a voz…' : st.estado === 'pausado' ? 'Pausado' : 'Falando';

  if (mini) {
    return (
      <button className="voice-player mini" style={{ ['--agent' as string]: a.color }} onClick={() => setMini(false)} aria-label={`${a.name}: ${status}. Abrir o player`} title={status}>
        <AgentAvatar id={a.id} size={34} />
        {st.estado === 'gerando' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <span className={`vp-wave ${st.estado === 'tocando' ? 'on' : ''}`} aria-hidden><i /><i /><i /></span>}
      </button>
    );
  }
  return (
    <div className="voice-player" role="region" aria-label="Áudio do agente" style={{ ['--agent' as string]: a.color }}>
      <AgentAvatar id={a.id} size={34} />
      <div className="vp-info">
        <b className="small">{a.name}</b>
        <span className="xsmall muted">{st.estado === 'gerando' && !preparando ? <Espera id="voz" segundos={5} texto="Preparando a voz" curto /> : status}</span>
        {preparando && <span className="vp-prog"><i style={{ width: `${Math.round(nav.progresso * 100)}%` }} /></span>}
      </div>
      {st.estado === 'gerando'
        ? preparando && <span className="spinner" style={{ width: 18, height: 18 }} />
        : <span className={`vp-wave ${st.estado === 'tocando' ? 'on' : ''}`} aria-hidden><i /><i /><i /><i /></span>}
      {st.estado === 'tocando' && <button className="icon-btn sm" onClick={pausar} aria-label="Pausar"><Pause size={16} /></button>}
      {st.estado === 'pausado' && <button className="icon-btn sm" onClick={continuar} aria-label="Continuar"><Play size={16} /></button>}
      <button className="icon-btn sm" onClick={parar} aria-label="Parar"><Square size={14} /></button>
      <label className="vp-vol" title="Volume">
        {cfg.volume < 0.4 ? <Volume1 size={16} /> : <Volume2 size={16} />}
        <input type="range" min={0} max={1} step={0.05} value={cfg.volume} onChange={(e) => setVoz({ volume: Number(e.target.value) })} aria-label="Volume" />
      </label>
      <button className="icon-btn sm plain" onClick={() => setVoz({ mudo: true })} aria-label="Silenciar respostas" title="Silenciar respostas por voz"><VolumeX size={16} /></button>
      <button className="icon-btn sm plain" onClick={() => setMini(true)} aria-label="Minimizar" title="Minimizar"><ChevronDown size={16} /></button>
      <button className="icon-btn sm plain" onClick={() => { parar(); setMini(false); }} aria-label="Fechar" title="Fechar (para o áudio)"><X size={16} /></button>
    </div>
  );
}
