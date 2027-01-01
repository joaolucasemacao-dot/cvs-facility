import { Espera } from '../components/Espera';
import { useState } from 'react';
import { Check, X, Inbox, ExternalLink } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { Empty, Modal, Tabs, toast, agentVars } from '../components/ui';
import type { DecisionResult } from '../services/approvals';
import { timeAgo } from '../lib/dates';
import type { Approval } from '../store/types';

/** baixado só quando a pessoa aprova ou recusa (o início do app não precisa disso para abrir) */
const decide = async (a: Approval, sim: boolean) => (await import('../services/approvals')).decide(a, sim);

export function ApprovalCard({ a, onDone }: { a: Approval; onDone?: (r: DecisionResult) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (ok: boolean) => {
    setBusy(true);
    try {
      const r = await decide(a, ok);
      if (r.links?.length) onDone?.(r);
      else toast.ok(r.message);
    } catch (e) {
      toast.err(e instanceof Error ? e.message : 'Erro ao processar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card tight row" style={{ ...agentVars(a.agent), gap: 14, alignItems: 'flex-start' }}>
      <AgentAvatar id={a.agent} size={42} />
      <div className="grow">
        <div className="row between wrap" style={{ gap: 6 }}>
          <b>{a.title}</b>
          <span className="xsmall muted">{AGENTS[a.agent].name} · {timeAgo(a.createdAt)}</span>
        </div>
        <p className="small text2" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{a.detail}</p>
        {a.status === 'pendente' ? (
          <div className="row mt12" style={{ gap: 8 }}>
            <button className="btn agent sm" disabled={busy} onClick={() => run(true)}>{busy ? <Espera id="aprovar" segundos={5} texto="Fazendo" curto /> : <><Check size={16} /> Aprovar</>}</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => run(false)}><X size={16} /> Recusar</button>
          </div>
        ) : (
          <span className={`chip mt8 ${a.status === 'aprovado' ? 'good' : 'bad'}`} style={{ marginTop: 8 }}>{a.status === 'aprovado' ? 'Aprovado' : 'Recusado'}</span>
        )}
      </div>
    </div>
  );
}

export function Approvals() {
  const approvals = useApp((s) => s.approvals);
  const [tab, setTab] = useState<'pendente' | 'historico'>('pendente');
  const [links, setLinks] = useState<DecisionResult | null>(null);
  const list = approvals.filter((a) => (tab === 'pendente' ? a.status === 'pendente' : a.status !== 'pendente'));
  return (
    <div className="page">
      <div className="topbar">
        <div><h1>Aprovações</h1><div className="sub">Tudo que os agentes querem fazer em seu nome passa por aqui primeiro.</div></div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'pendente', label: 'Pendentes', count: approvals.filter((a) => a.status === 'pendente').length }, { id: 'historico', label: 'Histórico' }]} />
      <div className="col mt16" style={{ gap: 12 }}>
        {!list.length && <div className="card"><Empty icon={<Inbox size={24} />} title={tab === 'pendente' ? 'Nada para aprovar' : 'Sem histórico ainda'} text="Quando um agente precisar da sua decisão, aparece aqui." /></div>}
        {list.map((a) => <ApprovalCard key={a.id} a={a} onDone={setLinks} />)}
      </div>
      <Modal open={!!links} onClose={() => setLinks(null)} title="Pronto para enviar">
        <p className="small text2">{links?.message}</p>
        <div className="col mt12">
          {links?.links?.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="btn ghost"><ExternalLink size={16} /> {l.label}</a>
          ))}
        </div>
      </Modal>
    </div>
  );
}
