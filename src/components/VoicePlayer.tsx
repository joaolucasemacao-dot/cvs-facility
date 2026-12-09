import { Pause, Play, Square, Volume1, Volume2, VolumeX } from 'lucide-react';
import { AGENTS } from '../agents/registry';
import { continuar, parar, pausar, setVoz, usePlayer, useVozConfig } from '../lib/voz';
import { AgentAvatar } from './AgentAvatar';

/** Barra flutuante do áudio: quem fala, gerando/tocando, pausar, parar, volume e mudo. */
export function VoicePlayer() {
  const st = usePlayer();
  const cfg = useVozConfig();
  if (st.estado === 'parado' || !st.agente) return null;
  const a = AGENTS[st.agente];
  return (
    <div className="voice-player" role="region" aria-label="Áudio do agente" style={{ ['--agent' as string]: a.color }}>
      <AgentAvatar id={a.id} size={34} />
      <div className="vp-info">
        <b className="small">{a.name}</b>
        <span className="xsmall muted">{st.estado === 'gerando' ? 'Gerando a voz…' : st.estado === 'pausado' ? 'Pausado' : 'Falando'}</span>
      </div>
      {st.estado === 'gerando'
        ? <span className="spinner" style={{ width: 18, height: 18 }} />
        : <span className={`vp-wave ${st.estado === 'tocando' ? 'on' : ''}`} aria-hidden><i /><i /><i /><i /></span>}
      {st.estado === 'tocando' && <button className="icon-btn sm" onClick={pausar} aria-label="Pausar"><Pause size={16} /></button>}
      {st.estado === 'pausado' && <button className="icon-btn sm" onClick={continuar} aria-label="Continuar"><Play size={16} /></button>}
      <button className="icon-btn sm" onClick={parar} aria-label="Parar"><Square size={14} /></button>
      <label className="vp-vol" title="Volume">
        {cfg.volume < 0.4 ? <Volume1 size={16} /> : <Volume2 size={16} />}
        <input type="range" min={0} max={1} step={0.05} value={cfg.volume} onChange={(e) => setVoz({ volume: Number(e.target.value) })} aria-label="Volume" />
      </label>
      <button className="icon-btn sm plain" onClick={() => setVoz({ mudo: true })} aria-label="Silenciar respostas" title="Silenciar respostas por voz"><VolumeX size={16} /></button>
    </div>
  );
}
