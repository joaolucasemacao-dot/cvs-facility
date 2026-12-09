import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Modal } from '../components/ui';
import { MicButton } from '../components/Voice';
import { AgentAvatar } from '../components/AgentAvatar';
import { AGENTS, agentList, type AgentId } from '../agents/registry';
import { routeCommand, setPendingCommand } from '../services/command';
import { go } from '../components/router';

/** "Falar com a equipe": um único botão de voz que entrega o pedido ao agente certo. */
export function VoiceCenter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState<AgentId | null>(null);

  const handle = (t: string) => {
    setText(t);
    setTarget(routeCommand(t));
  };
  const send = () => {
    if (!target || !text.trim()) return;
    setPendingCommand(target, text.trim());
    go(`/agente/${target}`);
    setText('');
    setTarget(null);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Falar com a equipe" agent={target}>
      <div className="col" style={{ alignItems: 'center', gap: 16, textAlign: 'center' }}>
        <p className="muted small">Diga o que precisa. Ex.: <i>"Hamilton, emite as notas de hoje"</i>, <i>"OP, amanhã tenho que ligar pro contador"</i>, <i>"Finn, paguei 450 de internet"</i>.</p>
        <MicButton onResult={(r) => r.transcript ? handle(r.transcript) : undefined} />
        <textarea className="textarea" value={text} onChange={(e) => handle(e.target.value)} placeholder="…ou escreva aqui" />
        <div style={{ width: '100%', textAlign: 'left' }}>
          <div className="small bold">Para quem?</div>
          <div className="row wrap mt8" style={{ gap: 8 }}>
            {agentList().map((a) => (
              <button key={a.id} className="chip" style={target === a.id ? { background: a.color, color: '#fff', borderColor: a.color } : undefined} onClick={() => setTarget(a.id)}>
                <span className="nav-dot" style={{ background: target === a.id ? '#fff' : a.color, width: 8, height: 8 }} />{a.name}
              </button>
            ))}
          </div>
        </div>
        <button className="btn agent lg block" disabled={!target || !text.trim()} onClick={send}>
          {target ? <><AgentAvatar id={target} size={28} light /> Enviar para {AGENTS[target].name}</> : 'Escolha o agente'} <ArrowRight size={18} />
        </button>
      </div>
    </Modal>
  );
}
