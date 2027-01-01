import { copiarTexto } from '../../lib/copiar';
import { Radar } from '../../components/Radar';
import { Espera } from '../../components/Espera';
import { n as nm } from '../../lib/nomes';
import { useShallow } from 'zustand/react/shallow';
import { useEffect, useState } from 'react';
import { Plus, Sparkles, Trash2, Users, Briefcase, Send, UserPlus, ScanSearch, Copy, Share2, MessageCircle, Link2 } from 'lucide-react';
import { useApp } from '../../store/store';
import type { Candidate, CandidateStage, Employee, Job } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, MicButton } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Person, Tabs, toast, confirmDialog } from '../../components/ui';
import { draftTeamMessage, JOB_PLATFORMS, screenCandidate, writeJob } from '../../services/sherlock';
import { takePendingCommand } from '../../services/command';
import { friendlyError } from '../../lib/ai';
import { cls, waLink, plural } from '../../lib/util';
import { fmtDate, toYMD } from '../../lib/dates';
import { formatPhoneBR, isValidPhoneBR } from '../../lib/validators';

const STAGES: { id: CandidateStage; label: string }[] = [
  { id: 'novo', label: 'Novos' }, { id: 'triagem', label: 'Triagem' }, { id: 'entrevista', label: 'Entrevista' },
  { id: 'proposta', label: 'Proposta' }, { id: 'contratado', label: 'Contratados' }, { id: 'reprovado', label: 'Reprovados' },
];

function JobModal({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Job }) {
  const { addJob, updateJob, log } = useApp.getState();
  const blank = { title: '', description: '', requirements: '', salary: '', type: 'CLT' as Job['type'], platforms: [] as string[], status: 'aberta' as Job['status'] };
  const [f, setF] = useState(blank);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF(initial ? { ...initial } : blank); setNotes(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const write = async () => {
    if (!f.title.trim()) return toast.err('Informe o cargo primeiro.');
    setBusy(true);
    try { const r = await writeJob(f.title, notes); setF({ ...f, description: r.description, requirements: r.requirements }); } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  const save = () => {
    if (initial) updateJob(initial.id, f);
    else { addJob(f); log('sherlock', nm(`Sherlock abriu a vaga "${f.title}".`)); }
    toast.ok('Vaga salva.');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide agent="sherlock" title={initial ? 'Editar vaga' : 'Nova vaga'}
      footer={<>{(!f.title.trim() || !f.description.trim()) && <span className="xsmall muted grow">Falta: {!f.title.trim() ? 'o cargo' : nm('a descrição — toque em Escrever e o Sherlock faz')}</span>}<button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!f.title.trim() || !f.description.trim()} onClick={save}>Salvar vaga</button></>}>
      <div className="grid g2">
        <Field label="Cargo"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ex.: Recepcionista" /></Field>
        <Field label="Regime"><select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Job['type'] })}>{['CLT', 'PJ', 'Estágio', 'Temporário', 'Freelancer'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Salário e benefícios" className="span2"><input className="input" value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value })} placeholder="Ex.: R$ 2.200 + VT + VR" /></Field>
        <div className="span2 card flat tight" style={{ background: 'var(--agent-soft)', border: 0 }}>
          <div className="small bold">{nm("Deixe o Sherlock escrever a vaga")}</div>
          <div className="row mt8"><input className="input grow" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="O que a pessoa vai fazer? (fale ou escreva)" /><MicButton size="sm" onResult={(r) => r.transcript && setNotes(r.transcript)} /><button className="btn agent" onClick={write} disabled={busy}>{busy ? <Espera id="vaga" segundos={12} texto="Escrevendo" curto /> : <><Sparkles size={16} /> Escrever</>}</button></div>
        </div>
        <Field label="Descrição" className="span2"><textarea className="textarea" style={{ minHeight: 150 }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Requisitos" className="span2"><textarea className="textarea" value={f.requirements} onChange={(e) => setF({ ...f, requirements: e.target.value })} /></Field>
        <div className="span2">
          <div className="small bold">Onde divulgar</div>
          <div className="row wrap mt8" style={{ gap: 6 }}>
            {JOB_PLATFORMS.map((p) => <button key={p.id} className={cls('chip', f.platforms.includes(p.id) && 'agent')} onClick={() => setF({ ...f, platforms: f.platforms.includes(p.id) ? f.platforms.filter((x) => x !== p.id) : [...f.platforms, p.id] })}>{p.name}</button>)}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function CandidateModal({ open, onClose, jobId }: { open: boolean; onClose: () => void; jobId: string }) {
  const addCandidate = useApp((s) => s.addCandidate);
  const [f, setF] = useState({ name: '', phone: '', email: '', source: 'Indicação', resume: '' });
  const ok = f.name.trim() && f.resume.trim().length > 20;
  return (
    <Modal open={open} onClose={onClose} agent="sherlock" title="Adicionar candidato"
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!ok} onClick={() => { addCandidate({ ...f, jobId, stage: 'novo' }); setF({ name: '', phone: '', email: '', source: 'Indicação', resume: '' }); toast.ok('Candidato adicionado.'); onClose(); }}>Adicionar</button></>}>
      <div className="grid g2">
        <Field label="Nome"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Origem"><select className="select" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{['Indicação', ...JOB_PLATFORMS.map((p) => p.name)].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="WhatsApp" error={f.phone && !isValidPhoneBR(f.phone) ? 'Telefone inválido' : null}><input className="input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="E-mail"><input className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Currículo (cole o texto)" className="span2" help="Mínimo 20 caracteres"><textarea className="textarea" style={{ minHeight: 160 }} value={f.resume} onChange={(e) => setF({ ...f, resume: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function EmployeeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addEmployee = useApp((s) => s.addEmployee);
  const [f, setF] = useState({ name: '', role: '', phone: '', email: '', admission: toYMD(new Date()), contract: 'CLT' as Employee['contract'], notes: '' });
  return (
    <Modal open={open} onClose={onClose} agent="sherlock" title="Novo funcionário"
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!f.name.trim() || !f.role.trim()} onClick={() => { addEmployee({ ...f, active: true }); toast.ok('Funcionário cadastrado.'); onClose(); }}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Nome"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Cargo"><input className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></Field>
        <Field label="WhatsApp" error={f.phone && !isValidPhoneBR(f.phone) ? 'Telefone inválido' : null}><input className="input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="E-mail"><input className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Admissão"><input className="input" type="date" value={f.admission} onChange={(e) => setF({ ...f, admission: e.target.value })} /></Field>
        <Field label="Vínculo"><select className="select" value={f.contract} onChange={(e) => setF({ ...f, contract: e.target.value as Employee['contract'] })}>{['CLT', 'PJ', 'Estágio', 'Temporário', 'Freelancer'].map((t) => <option key={t}>{t}</option>)}</select></Field>
      </div>
    </Modal>
  );
}

function TeamComms() {
  const employees = useApp(useShallow((s) => s.employees.filter((e) => e.active)));
  const { addApproval, log } = useApp.getState();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [goal, setGoal] = useState('');
  const [text, setText] = useState('');
  const [groupLink, setGroupLink] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { const c = takePendingCommand('sherlock'); if (c) setGoal(c); }, []);
  const recipients = employees.filter((e) => selected.has(e.id) && e.phone);
  const draft = async () => {
    setBusy(true);
    try { setText(await draftTeamMessage(goal)); } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  const request = (msg: string, title: string) => {
    if (!recipients.length) return toast.err('Selecione quem vai receber (com WhatsApp cadastrado).');
    addApproval({ agent: 'sherlock', type: 'sherlock.message', title, detail: `Para: ${recipients.map((r) => r.name).join(', ')}\n\n${msg}`, payload: { recipients: recipients.map((r) => ({ name: r.name, phone: r.phone })), text: msg } });
    log('sherlock', nm(`Sherlock preparou uma mensagem para ${recipients.length} pessoa(s) e aguarda sua aprovação.`), '#/aprovacoes');
    toast.ok('Enviado para sua aprovação.');
    setText('');
  };
  return (
    <div className="grid g2">
      <div className="card">
        <div className="card-title"><h3>Quem recebe</h3><button className="btn ghost sm" onClick={() => setSelected(selected.size === employees.length ? new Set() : new Set(employees.map((e) => e.id)))}>{selected.size === employees.length ? 'Nenhum' : 'Todos'}</button></div>
        {!employees.length ? <Empty icon={<Users size={22} />} title="Cadastre a equipe primeiro" /> : (
          <div className="list">
            {employees.map((e) => (
              <div key={e.id} className="list-item clickable" onClick={() => { const n = new Set(selected); n.has(e.id) ? n.delete(e.id) : n.add(e.id); setSelected(n); }}>
                <span className={cls('checkbox', selected.has(e.id) && 'on')} />
                <Person name={e.name} size={32} />
                <div className="grow"><div className="small bold">{e.name}</div><div className="xsmall muted">{e.role}{!e.phone ? ' · sem WhatsApp' : ''}</div></div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="col" style={{ gap: 16 }}>
        <div className="card col" style={{ gap: 12 }}>
          <div className="card-title" style={{ marginBottom: 0 }}><h3>Comunicado ou cobrança</h3></div>
          <div className="row"><input className="input grow" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder='Ex.: folga no sábado' /><MicButton size="sm" onResult={(r) => r.transcript && setGoal(r.transcript)} /></div>
          <button className="btn soft" onClick={draft} disabled={busy || !goal.trim()}>{busy ? <Espera id="recado-equipe" segundos={8} texto="Escrevendo" curto /> : <><Sparkles size={16} />{nm(" Sherlock, escreve pra mim")}</>}</button>
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensagem (use {nome} para personalizar)" />
          <button className="btn agent" disabled={!text.trim()} onClick={() => request(text, 'Enviar mensagem para a equipe')}><Send size={16} /> Pedir aprovação e enviar</button>
        </div>
        <div className="card col" style={{ gap: 10 }}>
          <div className="card-title" style={{ marginBottom: 0 }}><h3>Grupo da equipe no WhatsApp</h3></div>
          <p className="small text2">1) No WhatsApp, crie o grupo e copie o <b>link de convite</b>{nm(" (Dados do grupo → Convidar via link). 2) Cole aqui. 3) O Sherlock manda o convite para as pessoas selecionadas.")}</p>
          <div className="row"><Link2 size={18} color="var(--agent)" /><input className="input grow" value={groupLink} onChange={(e) => setGroupLink(e.target.value)} placeholder="Cole o link do grupo" /></div>
          <button className="btn ghost" disabled={!/^https:\/\/chat\.whatsapp\.com\/\w+/.test(groupLink.trim())} onClick={() => request(`Olá, {nome}! Criamos o grupo oficial da equipe para organizar avisos e escalas. Entre por aqui: ${groupLink.trim()}`, 'Convidar equipe para o grupo do WhatsApp')}>
            <MessageCircle size={16} /> Convidar selecionados
          </button>
        </div>
      </div>
    </div>
  );
}

export function SherlockPage() {
  const [tab, setTab] = useState<'vagas' | 'candidatos' | 'equipe' | 'comunicar' | 'treinar'>(() => (sessionStorage.getItem('cvs-pending-command')?.includes('"agent":"sherlock"') ? 'comunicar' : 'vagas'));
  const jobs = useApp((s) => s.jobs);
  const candidates = useApp((s) => s.candidates);
  const employees = useApp((s) => s.employees);
  const { removeJob, updateJob, updateCandidate, removeCandidate, updateEmployee, removeEmployee, log } = useApp.getState();
  const [jobModal, setJobModal] = useState<{ open: boolean; initial?: Job }>({ open: false });
  const [jobId, setJobId] = useState<string>('');
  const [candModal, setCandModal] = useState(false);
  const [empModal, setEmpModal] = useState(false);
  const [viewCand, setViewCand] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];

  const screen = async (c: Candidate) => {
    const j = jobs.find((x) => x.id === c.jobId);
    if (!j) return;
    setBusy(c.id);
    try {
      const r = await screenCandidate(c, j);
      updateCandidate(c.id, { score: r.score, summary: r.summary, stage: c.stage === 'novo' ? 'triagem' : c.stage });
      log('sherlock', nm(`Sherlock analisou ${c.name}: nota ${r.score}.`));
      setViewCand({ ...c, score: r.score, summary: r.summary });
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(null);
  };
  const jobText = (j: Job) => `📢 VAGA: ${j.title} (${j.type})\n\n${j.description}\n\n${j.requirements}\n\n💰 ${j.salary}`;

  return (
    <AgentScope agent="sherlock" className="page">
      <AgentHero id="sherlock" stats={[
        { label: 'vagas abertas', value: jobs.filter((j) => j.status === 'aberta').length },
        { label: 'candidatos', value: candidates.length },
        { label: 'em entrevista', value: candidates.filter((c) => c.stage === 'entrevista').length },
        { label: 'na equipe', value: employees.filter((e) => e.active).length },
      ]}>
        <button className="btn white" onClick={() => setJobModal({ open: true })}><Briefcase size={18} /> Nova vaga</button>
      </AgentHero>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'vagas', label: 'Vagas' }, { id: 'candidatos', label: 'Candidatos', count: candidates.filter((c) => c.stage === 'novo').length }, { id: 'equipe', label: 'Equipe' }, { id: 'comunicar', label: 'Comunicar' }, { id: 'treinar', label: 'Treinar por áudio' }]} />
      {tab === 'vagas' && <div className="mt16"><Radar id="sherlock" /></div>}
      <div className="mt16 stack">
        {tab === 'vagas' && (!jobs.length ? <div className="card"><Empty icon={<Briefcase size={24} />} title="Nenhuma vaga" text={nm("O Sherlock escreve a vaga e prepara a divulgação.")} action={<button className="btn agent" onClick={() => setJobModal({ open: true })}>Criar vaga</button>} /></div> : (
          <div className="grid g2">
            {jobs.map((j) => (
              <div key={j.id} className="card">
                <div className="row between"><b style={{ fontSize: 16 }}>{j.title}</b><select className="select" style={{ height: 34, width: 130 }} value={j.status} onChange={(e) => updateJob(j.id, { status: e.target.value as Job['status'] })}><option value="aberta">Aberta</option><option value="pausada">Pausada</option><option value="encerrada">Encerrada</option><option value="rascunho">Rascunho</option></select></div>
                <div className="xsmall muted mt8">{j.type} · {j.salary || 'salário a combinar'} · {plural(`${candidates.filter((c) => c.jobId === j.id).length} candidato(s)`)}</div>
                <p className="small text2 mt8" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{j.description}</p>
                <div className="row wrap mt12" style={{ gap: 6 }}>
                  {j.platforms.map((p) => <span key={p} className="chip">{JOB_PLATFORMS.find((x) => x.id === p)?.name}</span>)}
                </div>
                <div className="row wrap mt12" style={{ gap: 6 }}>
                  <button className="btn soft sm" onClick={() => { void copiarTexto(jobText(j)).then(() => toast.ok('Texto da vaga copiado — cole nas plataformas.'), () => toast.err('Não deu para copiar. Segure o dedo no texto e copie.')); }}><Copy size={14} /> Copiar</button>
                  <a className="btn ghost sm" href={waLink('', jobText(j))} target="_blank" rel="noreferrer"><Share2 size={14} /> WhatsApp</a>
                  <button className="btn ghost sm" onClick={() => { setJobId(j.id); setTab('candidatos'); }}>Candidatos</button>
                  <button className="btn ghost sm" onClick={() => setJobModal({ open: true, initial: j })}>Editar</button>
                  <button className="icon-btn sm plain" onClick={async () => (await confirmDialog('Excluir a vaga e seus candidatos?')) && removeJob(j.id)}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        ))}
        {tab === 'candidatos' && (!job ? <div className="card"><Empty icon={<Briefcase size={24} />} title="Crie uma vaga primeiro" /></div> : (
          <>
            <div className="row wrap between" style={{ gap: 10 }}>
              <select className="select" style={{ maxWidth: 360 }} value={job.id} onChange={(e) => setJobId(e.target.value)}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
              <button className="btn agent sm" onClick={() => setCandModal(true)}><UserPlus size={16} /> Candidato</button>
            </div>
            <div className="kanban" style={{ ['--cols' as string]: 6 }}>
              {STAGES.map((s) => {
                const list = candidates.filter((c) => c.jobId === job.id && c.stage === s.id).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
                return (
                  <div key={s.id} className="kanban-col">
                    <h4><span>{s.label}</span><span>{list.length}</span></h4>
                    {list.map((c) => (
                      <div key={c.id} className="kcard">
                        <div className="row between"><b className="small ellipsis" style={{ cursor: 'pointer' }} onClick={() => setViewCand(c)}>{c.name}</b>{c.score !== undefined && <span className={cls('chip', c.score >= 75 ? 'good' : c.score >= 50 ? 'warn' : 'bad')}>{c.score}</span>}</div>
                        <div className="xsmall muted">{c.source}</div>
                        <div className="row mt8" style={{ gap: 4 }}>
                          <button className="btn soft sm" style={{ height: 36, padding: '0 12px', fontSize: 13 }} disabled={!!busy} onClick={() => screen(c)}>{busy === c.id ? <Espera id="triagem" segundos={12} texto="Lendo" curto /> : <><ScanSearch size={12} /> Triagem</>}</button>
                          <select className="select" style={{ height: 28, fontSize: 12, padding: '0 8px' }} value={c.stage} onChange={(e) => updateCandidate(c.id, { stage: e.target.value as CandidateStage })}>{STAGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </>
        ))}
        {tab === 'equipe' && (
          <div className="card">
            <div className="card-title"><h3>Equipe</h3><button className="btn agent sm" onClick={() => setEmpModal(true)}><Plus size={16} /> Funcionário</button></div>
            {!employees.length ? <Empty icon={<Users size={24} />} title="Ninguém cadastrado" /> : (
              <div className="list">
                {employees.map((e) => (
                  <div key={e.id} className="list-item linha-larga" style={{ opacity: e.active ? 1 : 0.5 }}>
                    <Person name={e.name} />
                    <div className="grow"><div className="small bold">{e.name}</div><div className="xsmall muted">{e.role} · {e.contract} · desde {fmtDate(e.admission, { year: true })}{e.phone ? ` · ${formatPhoneBR(e.phone)}` : ''}</div></div>
                    {e.phone && <a className="icon-btn sm" href={waLink(e.phone, `Olá, ${e.name.split(' ')[0]}!`)} target="_blank" rel="noreferrer"><MessageCircle size={14} /></a>}
                    <button className="btn ghost sm" onClick={() => updateEmployee(e.id, { active: !e.active })}>{e.active ? 'Desligar' : 'Reativar'}</button>
                    <button className="icon-btn sm plain" onClick={async () => (await confirmDialog(`Excluir ${e.name}?`)) && removeEmployee(e.id)}><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === 'comunicar' && <TeamComms />}
        {tab === 'treinar' && <AudioTrainer agent="sherlock" />}
      </div>
      <JobModal open={jobModal.open} initial={jobModal.initial} onClose={() => setJobModal({ open: false })} />
      {job && <CandidateModal open={candModal} jobId={job.id} onClose={() => setCandModal(false)} />}
      <EmployeeModal open={empModal} onClose={() => setEmpModal(false)} />
      <Modal open={!!viewCand} onClose={() => setViewCand(null)} agent="sherlock" title={viewCand?.name ?? ''}>
        {viewCand && (
          <div className="col" style={{ gap: 12 }}>
            <div className="row wrap" style={{ gap: 6 }}>{viewCand.score !== undefined && <span className="chip agent">Nota {viewCand.score}</span>}<span className="chip">{viewCand.source}</span>{viewCand.phone && <a className="chip" href={waLink(viewCand.phone, `Olá, ${viewCand.name.split(' ')[0]}! Aqui é da equipe de recrutamento. Recebemos seu currículo e gostaríamos de conversar.`)} target="_blank" rel="noreferrer"><MessageCircle size={12} /> Chamar no WhatsApp</a>}</div>
            {viewCand.summary && <div className="card flat tight"><div className="small bold">{nm("Análise do Sherlock")}</div><p className="small md mt8">{viewCand.summary}</p></div>}
            <div><div className="small bold">Currículo</div><p className="small text2 md mt8">{viewCand.resume}</p></div>
            <button className="btn danger sm" style={{ alignSelf: 'flex-start' }} onClick={() => { removeCandidate(viewCand.id); setViewCand(null); }}><Trash2 size={14} /> Remover candidato</button>
          </div>
        )}
      </Modal>
    </AgentScope>
  );
}
