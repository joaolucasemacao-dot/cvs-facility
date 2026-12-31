import { planoCliente } from '../agents/registry';
import type { ReactNode } from 'react';
import { AGENTS, type AgentId } from '../agents/registry';
import { useAiOn } from '../lib/ai';
import { useApp } from '../store/store';
import { AgentAvatar } from './AgentAvatar';
import { AgentChatButton } from './AgentChat';

export function AgentHero({ id, children, stats }: { id: AgentId; children?: ReactNode; stats?: { label: string; value: ReactNode }[] }) {
  const a = AGENTS[id];
  const trained = useApp((s) => (s.training[id] ?? []).filter((t) => t.active).length);
  const aiOn = useAiOn();
  return (
    <section className={a.body ? 'hero com-figura' : 'hero'}>
      {a.body && <img className="hero-figura" src={a.body} alt="" aria-hidden />}
      <div className="row hero-topo" style={{ gap: 16, alignItems: 'flex-start', position: 'relative', zIndex: 1 }}>
        <span className="hero-avatar"><AgentAvatar id={id} size={64} light /></span>
        <div className="grow">
          <div className="role">{a.role} · {a.area}</div>
          <h1>{a.name}</h1>
          <p className="so-pc">{a.description}</p>
          <p className="so-cel">{a.tagline}</p>
          <div className="row wrap mt12" style={{ gap: 8 }}>
            {!planoCliente() && <span className="chip hero-chip">{aiOn ? '● Inteligência completa' : '○ Modo demonstração'}</span>}
            {!planoCliente() && <span className="chip hero-chip">{trained} {trained === 1 ? 'instrução gravada' : 'instruções gravadas'}</span>}
            {a.channels.map((c) => <span key={c} className="chip hero-chip">{c}</span>)}
          </div>
        </div>
      </div>
      {stats && (
        <div className={`row wrap mt16 hero-numeros${stats.length === 4 ? ' quatro' : stats.every((s) => /R\$/.test(String(s.value))) ? ' dinheiro' : ''}`} style={{ gap: 26, position: 'relative', zIndex: 1 }}>
          {stats.map((s) => (
            <div key={s.label}>
              <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.03em' }} className="num">{s.value}</div>
              <div className="xsmall" style={{ opacity: 0.8 }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}
      <div className="row wrap mt16 hero-botoes" style={{ gap: 10, position: 'relative', zIndex: 1 }}>{children}{!planoCliente() && <AgentChatButton agent={id} />}</div>
    </section>
  );
}
