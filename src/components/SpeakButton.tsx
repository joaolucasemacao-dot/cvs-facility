import { Pause, Play, Square, Volume2 } from 'lucide-react';
import type { AgentId } from '../agents/registry';
import { continuar, falar, parar, pausar, usePlayer, useVozConfig } from '../lib/voz';
import { toast } from './ui';

/** Ouvir a resposta: ▶ gera e toca; enquanto toca vira ⏸ e ■. */
export function SpeakButton({ agent, text, id }: { agent: AgentId; text: string; id: string }) {
  const cfg = useVozConfig();
  const atual = usePlayer((s) => (s.chave === id ? s.estado : null));
  if (!cfg.ativo || !text.trim()) return null;
  const btn = { className: 'icon-btn sm plain', style: { width: 28, height: 28 } } as const;
  if (atual === 'gerando') return <span className="row" style={{ gap: 4 }}><span className="spinner" style={{ width: 13, height: 13 }} aria-label="Gerando voz" /><button type="button" {...btn} aria-label="Cancelar" onClick={parar}><Square size={12} /></button></span>;
  if (atual === 'tocando' || atual === 'pausado') {
    return (
      <span className="row" style={{ gap: 2 }}>
        {atual === 'tocando'
          ? <button type="button" {...btn} aria-label="Pausar" onClick={pausar}><Pause size={14} /></button>
          : <button type="button" {...btn} aria-label="Continuar" onClick={continuar}><Play size={14} /></button>}
        <button type="button" {...btn} aria-label="Parar" onClick={parar}><Square size={12} /></button>
      </span>
    );
  }
  return (
    <button type="button" {...btn} aria-label="Ouvir" title="Ouvir"
      onClick={async () => { const err = await falar(agent, text, id); if (err) toast.err(err); }}>
      <Volume2 size={15} />
    </button>
  );
}
