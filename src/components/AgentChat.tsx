import { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Send } from 'lucide-react';
import { AGENTS, type AgentId } from '../agents/registry';
import { useApp } from '../store/store';
import { adicionarAoChat, perguntarAoAgente } from '../services/agentchat';
import { falar } from '../lib/voz';
import { friendlyError } from '../lib/ai';
import { cls } from '../lib/util';
import { MicButton } from './Voice';
import { SpeakButton } from './SpeakButton';
import { Modal, toast } from './ui';

/** Conversa do dono com o agente: a resposta aparece em texto e já sai falada (automático de fábrica). */
export function AgentChat({ agent, inicial }: { agent: AgentId; inicial?: string }) {
  const a = AGENTS[agent];
  const chat = useApp((s) => s.teamChat[agent]) ?? [];
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const enviado = useRef(false);

  const perguntar = async (texto = q) => {
    const t = texto.trim();
    if (!t || busy) return;
    setQ('');
    const historico = useApp.getState().teamChat[agent] ?? [];
    adicionarAoChat(agent, 'user', t);
    setBusy(true);
    try {
      const resposta = await perguntarAoAgente(agent, t, historico);
      const m = adicionarAoChat(agent, 'assistant', resposta);
      // a mesma resposta, exatamente, vira áudio (sem travar a conversa)
      void falar(agent, resposta, m.id, { auto: true }).then((err) => err && toast.err(err));
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (inicial && !enviado.current) { enviado.current = true; void perguntar(inicial); } }, [inicial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest' }); }, [chat.length, busy]);

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="chat plain" style={{ minHeight: 160, maxHeight: '48vh', overflowY: 'auto' }}>
        {!chat.length && !busy && <div className="bubble sys">Pergunte qualquer coisa sobre a área do {a.name}. Ex.: "{a.name}, como estamos hoje?"</div>}
        {chat.map((m) => (
          <div key={m.id} className={cls('bubble', m.role === 'user' ? 'out' : 'in')} style={{ maxWidth: '88%' }}>
            {m.text}
            {m.role === 'assistant' && <div className="row end" style={{ marginTop: 4 }}><SpeakButton agent={agent} text={m.text} id={m.id} /></div>}
          </div>
        ))}
        {busy && <div className="bubble in" style={{ opacity: 0.75 }}><span className="spinner" style={{ width: 12, height: 12 }} /> {a.name} está pensando…</div>}
        <div ref={fim} />
      </div>
      <div className="composer" style={{ marginTop: 0 }}>
        <MicButton size="sm" onResult={(r) => r.transcript && perguntar(r.transcript)} />
        <textarea className="textarea grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Pergunte ao ${a.name}…`}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void perguntar(); } }} />
        <button className="icon-btn agent" style={{ width: 46, height: 46 }} onClick={() => void perguntar()} disabled={busy} aria-label="Enviar"><Send size={18} /></button>
      </div>
    </div>
  );
}

/** Botão do topo de cada agente: abre a conversa. */
export function AgentChatButton({ agent }: { agent: AgentId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn glass" onClick={() => setOpen(true)}><MessagesSquare size={18} /> Perguntar ao {AGENTS[agent].name}</button>
      <Modal open={open} onClose={() => setOpen(false)} agent={agent} title={`Conversa com ${AGENTS[agent].name}`} wide>
        <AgentChat agent={agent} />
      </Modal>
    </>
  );
}
