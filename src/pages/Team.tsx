import { ChevronRight, ScanFace } from 'lucide-react';
import { agentList, temClone } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { useApp } from '../store/store';

export function Team() {
  const training = useApp((s) => s.training);
  return (
    <div className="page">
      <div className="topbar"><div><h1>Sua equipe</h1><div className="sub">Toque em um agente para trabalhar com ele.</div></div></div>
      <div className="col" style={{ gap: 12 }}>
        {agentList().map((a) => (
          <a key={a.id} href={`#/agente/${a.id}`} className="card tight row" style={{ textDecoration: 'none', gap: 14, borderLeft: `5px solid ${a.color}` }}>
            <AgentAvatar id={a.id} size={52} />
            <div className="grow">
              <div className="row wrap" style={{ gap: '2px 8px' }}><b style={{ fontSize: 16 }}>{a.name}</b><span className="chip" style={{ background: a.soft, color: a.color, border: 0 }}>{a.role}</span></div>
              <div className="small text2 mt8" style={{ marginTop: 4 }}>{a.tagline}</div>
              <div className="xsmall muted" style={{ marginTop: 4 }}>{((n) => `${n} ${n === 1 ? 'instrução gravada' : 'instruções gravadas'}`)(training[a.id].filter((t) => t.active).length)}</div>
            </div>
            <ChevronRight size={20} color="var(--muted)" />
          </a>
        ))}
        {temClone() && (
          <a href="#/clone" className="card tight row" style={{ textDecoration: 'none', gap: 14, borderLeft: '5px solid var(--ink)' }}>
            <span aria-hidden style={{ width: 52, height: 52, flex: 'none', borderRadius: '50%', background: 'var(--ink)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ScanFace size={26} /></span>
            <div className="grow"><b style={{ fontSize: 16 }}>Digital Twin</b><div className="small text2" style={{ marginTop: 4 }}>O seu clone participa das reuniões por você.</div></div>
            <ChevronRight size={20} color="var(--muted)" />
          </a>
        )}
      </div>
    </div>
  );
}
