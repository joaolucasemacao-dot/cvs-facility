import { Square, Volume2 } from 'lucide-react';
import type { AgentId } from '../agents/registry';
import { useHost } from '../lib/host';
import { speakAs, useSpeaking } from '../lib/voices';
import { toast } from './ui';

/** Botão "ouvir": o agente lê o texto com a voz dele. Só aparece dentro do Claude. */
export function SpeakButton({ agent, text, id }: { agent: AgentId; text: string; id: string }) {
  const can = useHost((h) => h.tts);
  const speaking = useSpeaking((s) => s.key === id);
  if (!can || !text.trim()) return null;
  return (
    <button type="button" className="icon-btn sm plain" style={{ width: 28, height: 28 }} aria-label={speaking ? 'Parar' : 'Ouvir'} title={speaking ? 'Parar' : 'Ouvir'}
      onClick={async () => { const err = await speakAs(agent, text, id); if (err) toast.err(err); }}>
      {speaking ? <Square size={13} /> : <Volume2 size={15} />}
    </button>
  );
}
