import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Modal } from '../components/ui';
import { MicButton } from '../components/Voice';
import { AgentAvatar } from '../components/AgentAvatar';
import { AGENTS, agentList, type AgentId } from '../agents/registry';
import { routeCommand, setPendingCommand } from '../services/command';
import { go } from '../components/router';
import { AgentChat } from '../components/AgentChat';
import { ehPergunta } from '../services/agentchat';

/** "Falar com a equipe": um único botão de voz que entrega o pedido ao agente certo. */
export function VoiceCenter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState<AgentId | null>(null);
  const [conversa, setConversa] = useState<{ agent: AgentId; texto: string } | null>(null);
  const pergunta = !!text.trim() && ehPergunta(text);

  const handle = (t: string) => {
    setText(t);
    setTarget(routeCommand(t));
  };
  const send = () => {
    if (!target || !text.trim()) return;
    if (pergunta) { setConversa({ agent: target, texto: text.trim() }); setText(''); return; } // pergunta: responde aqui, falando
    setPendingCommand(target, text.trim());
    go(`/agente/${target}`);
    setText('');
    setTarget(null);
    onClose();
  };

  return (
    <Modal open={open} onClose={() => { setConversa(null); onClose(); }} title={conversa ? `Conversa com ${AGENTS[conversa.agent].name}` : 'Falar com a equipe'} agent={conversa?.agent ?? target}>
      {conversa ? (
        <div className="col" style={{ gap: 10 }}>
          <AgentChat key={conversa.agent + conversa.texto} agent={conversa.agent} inicial={conversa.texto} />
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setConversa(null)}>← Falar com outro agente</button>
        </div>
      ) : (
      <div className="col" style={{ alignItems: 'center', gap: 16, textAlign: 'center' }}>
        <p className="muted small">Pergunte ou peça. Ex.: <i>"Joe, você conseguiu algum cliente hoje?"</i>, <i>"Hamilton, emite as notas de hoje"</i>, <i>"Lex, amanhã tenho que ligar pro contador"</i>, <i>"Milton, paguei 450 de internet"</i>.</p>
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
          {target ? <><AgentAvatar id={target} size={28} light /> {pergunta ? `Perguntar ao ${AGENTS[target].name}` : `Enviar para ${AGENTS[target].name}`}</> : 'Escolha o agente'} <ArrowRight size={18} />
        </button>
      </div>
      )}
    </Modal>
  );
}
