import { Radar } from '../../components/Radar';
import { copiarTexto } from '../../lib/copiar';
import { n as nm } from '../../lib/nomes';
import { useEffect, useState } from 'react';
import { CalendarPlus, Copy, Download, Link2, Plus, Trash2, Sparkles, CheckCircle2, Clock, MessageCircle, ListTodo, Mic } from 'lucide-react';
import { falar } from '../../lib/voz';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { Task } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, CommandBar } from '../../components/Voice';
import { Aos, AgentScope, Empty, Field, Modal, Tabs, toast, confirmDialog } from '../../components/ui';
import { exportICS, planMyDay, tasksFromSpeech, weekDays, type ExtractedTask } from '../../services/op';
import { takePendingCommand } from '../../services/command';
import { AGENTS, temNoPlano } from '../../agents/registry';
import { friendlyError } from '../../lib/ai';
import { cls, plural, waLink } from '../../lib/util';
import { fmtDate, fromYMD, relativeDay, toYMD, WEEKDAYS_SHORT } from '../../lib/dates';

function EventModal({ open, onClose, date }: { open: boolean; onClose: () => void; date: string }) {
  const bookMeeting = useApp((s) => s.bookMeeting);
  const freeSlots = useApp((s) => s.freeSlots);
  useApp((s) => s.events);
  const [f, setF] = useState({ title: '', date, time: '', duration: 60, contact: '', phone: '', notes: '' });
  useEffect(() => { if (open) setF({ title: '', date, time: '', duration: 60, contact: '', phone: '', notes: '' }); }, [open, date]);
  const slots = f.date ? freeSlots(f.date, f.duration) : [];
  // dia cheio, fechado ou que já acabou: aponta o próximo que serve, em vez de deixar a pessoa procurar
  const proximo = open && f.date && !slots.length ? Array.from({ length: 45 }, (_, i) => { const d = new Date(`${f.date}T12:00:00`); d.setDate(d.getDate() + i + 1); return toYMD(d); }).find((d) => d >= toYMD(new Date()) && freeSlots(d, f.duration).length) : undefined;
  const save = () => {
    const r = bookMeeting({ title: f.title.trim(), date: f.date, time: f.time, durationMin: f.duration, contactName: f.contact, phone: f.phone, notes: f.notes, source: 'manual' });
    if (!r.ok) return toast.err(r.reason);
    toast.ok('Compromisso na agenda.');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} agent="op" title="Novo compromisso"
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!f.title.trim() || !f.time} onClick={save}>Agendar</button></>}>
      <div className="grid g2">
        <Field label="Título" className="span2"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Data"><input className="input" type="date" value={f.date} min={toYMD(new Date())} onChange={(e) => setF({ ...f, date: e.target.value, time: '' })} /></Field>
        <Field label="Duração"><select className="select" value={f.duration} onChange={(e) => setF({ ...f, duration: Number(e.target.value), time: '' })}>{[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select></Field>
        <div className="span2">
          <div className="small bold">{nm("Horários livres (a Lex evita conflitos)")}</div>
          <div className="row wrap mt8" style={{ gap: 6 }}>
            {!slots.length && <><span className="small muted">Nenhum horário livre nesse dia.</span>{proximo && <button type="button" className="chip" onClick={() => setF({ ...f, date: proximo, time: '' })}>Ver {proximo.slice(8)}/{proximo.slice(5, 7)}, o próximo dia livre</button>}</>}
            {slots.map((s) => <button key={s} className={cls('chip', f.time === s && 'agent')} onClick={() => setF({ ...f, time: s })}>{s}</button>)}
          </div>
        </div>
        <Field label="Com quem (opcional)"><input className="input" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
        <Field label="WhatsApp (opcional)"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Observações" className="span2"><textarea className="textarea" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

const COLS: { id: Task['status']; label: string }[] = [{ id: 'todo', label: 'A fazer' }, { id: 'doing', label: 'Fazendo' }, { id: 'done', label: 'Feito' }];
const PRIO: Record<Task['priority'], string> = { alta: 'bad', media: 'warn', baixa: '' };

export function OpPage() {
  const [tab, setTab] = useState<'agenda' | 'tarefas' | 'horarios' | 'treinar'>('agenda');
  const events = useApp((s) => s.events);
  const tasks = useApp((s) => s.tasks);
  const company = useApp((s) => s.company);
  const { updateEvent, removeEvent, addTask, updateTask, removeTask, setCompany, log } = useApp.getState();
  const [day, setDay] = useState(toYMD(new Date()));
  const [eventModal, setEventModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedTask[] | null>(null);
  const [plan, setPlan] = useState<string | null>(null);
  const [newTask, setNewTask] = useState('');
  const [subscribe, setSubscribe] = useState(false);
  const calUrl = useApp((s) => (s.integrations.connector.status === 'conectado' ? s.integrations.connector.info?.calendarUrl ?? null : null));
  const today = toYMD(new Date());
  const days = weekDays(fromYMD(day) < fromYMD(today) ? new Date() : fromYMD(today));
  const dayEvents = events.filter((e) => e.start.startsWith(day) && e.status !== 'cancelado');
  const upcoming = events.filter((e) => e.status === 'confirmado' && e.start.slice(0, 10) >= today);

  const onVoice = async (text: string) => {
    setBusy(true);
    try {
      const r = await tasksFromSpeech(text);
      if (!r.length) toast.info(nm('Não identifiquei tarefas. Tente: "Lex, amanhã preciso ligar para o fornecedor".'));
      setExtracted(r);
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  useEffect(() => { const c = takePendingCommand('op'); if (c) { setTab('tarefas'); onVoice(c); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveExtracted = () => {
    (extracted ?? []).forEach((t) => addTask({ title: t.titulo, due: t.prazo ?? undefined, priority: t.prioridade, owner: t.responsavel || undefined, status: 'todo', agent: 'op' }));
    log('op', nm(plural(`Lex criou ${extracted?.length ?? 0} tarefa(s) a partir da sua fala.`)), '#/agente/op');
    toast.ok('Tarefas criadas.');
    setExtracted(null);
  };

  const runPlan = async () => {
    setBusy(true);
    try { const t = await planMyDay(); setPlan(t); void falar('op', t, 'op-plan', { auto: true }); } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };

  return (
    <AgentScope agent="op" className="page">
      <AgentHero id="op" stats={[
        { label: 'compromissos hoje', value: events.filter((e) => e.status === 'confirmado' && e.start.startsWith(today)).length },
        { label: 'próximos', value: upcoming.length },
        ...(temNoPlano('joe') ? [{ label: nm('vindos do Joe'), value: upcoming.filter((e) => e.source === 'joe').length }] : []),
        { label: 'tarefas abertas', value: tasks.filter((t) => t.status !== 'done').length },
      ]}>
        <button className="btn white" onClick={() => setEventModal(true)}><CalendarPlus size={18} /> Novo compromisso</button>
        <button className="btn glass" onClick={runPlan} disabled={busy}><Sparkles size={18} /> Plano do dia</button>
      </AgentHero>
      {plan && <div className="card mt8" style={{ marginBottom: 16 }}><div className="card-title"><h3 className="row" style={{ gap: 6 }}>Plano do dia<SpeakButton agent="op" text={plan} id="op-plan" /></h3><button className="icon-btn sm plain" onClick={() => setPlan(null)}>×</button></div><p className="md small">{plan}</p></div>}
      <Tabs value={tab} onChange={setTab} items={[{ id: 'agenda', label: 'Agenda' }, { id: 'tarefas', label: 'Tarefas', count: tasks.filter((t) => t.status !== 'done' && t.due && t.due < today).length }, { id: 'horarios', label: 'Horários' }, { id: 'treinar', label: 'Treinar por áudio' }]} />
      {tab === 'agenda' && <div className="mt16"><Radar id="op" /></div>}
      <div className="mt16 stack">
        {tab === 'agenda' && (
          <>
            <div className="card tight">
              <div className="row" style={{ gap: 8, overflowX: 'auto' }}>
                {days.map((d) => {
                  const dt = fromYMD(d);
                  const n = events.filter((e) => e.start.startsWith(d) && e.status === 'confirmado').length;
                  return (
                    <button key={d} onClick={() => setDay(d)} className="col" style={{ alignItems: 'center', gap: 2, minWidth: 58, padding: '10px 6px', borderRadius: 999, border: '1px solid var(--line)', background: day === d ? 'var(--agent)' : 'var(--surface)', color: day === d ? '#fff' : undefined, cursor: 'pointer', flex: 1 }}>
                      <span className="xsmall" style={{ opacity: 0.8 }}>{WEEKDAYS_SHORT[dt.getDay()]}</span>
                      <b style={{ fontSize: 18 }}>{dt.getDate()}</b>
                      <span style={{ width: 6, height: 6, borderRadius: 3, background: n ? (day === d ? '#fff' : 'var(--agent)') : 'transparent' }} />
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="card">
              <div className="card-title">
                <h3>{relativeDay(day)} · {fmtDate(day, { weekday: true })}</h3>
                <div className="row" style={{ gap: 8 }}>
                  {calUrl
                    ? <button className="btn ghost sm" onClick={() => setSubscribe(true)} title={nm("Liga a agenda da Lex ao calendário do celular (atualiza sozinha)")}><Link2 size={15} /> Assinar no celular</button>
                    : <button className="btn ghost sm" onClick={() => exportICS(upcoming)} title="Baixa um arquivo para adicionar ao calendário do celular"><Download size={15} /> Levar para o celular</button>}
                  <button className="btn agent sm" onClick={() => setEventModal(true)}><Plus size={15} /> Compromisso</button>
                </div>
              </div>
              {!dayEvents.length ? <Empty icon={<Clock size={24} />} title="Dia livre" text={temNoPlano('joe') ? nm('Quando o Joe fechar uma reunião no WhatsApp, ela aparece aqui sozinha.') : 'Toque em Compromisso para marcar algo.'} /> : (
                <div className="list">
                  {dayEvents.map((e) => (
                    <div key={e.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                      <div style={{ width: 70 }}><b>{e.start.slice(11, 16)}</b><div className="xsmall muted">{e.durationMin} min</div></div>
                      <div className="grow">
                        <div className="row wrap" style={{ gap: 6 }}><b className="small">{e.title}</b>{e.source === 'joe' && <span className="chip" style={{ background: AGENTS.joe.soft, color: AGENTS.joe.color, border: 0 }}><MessageCircle size={11} />{nm(" fechado pelo Joe")}</span>}{e.status === 'concluido' && <span className="chip good">Concluído</span>}</div>
                        {(e.contactName || e.notes) && <div className="xsmall muted mt8" style={{ marginTop: 3 }}>{[e.contactName, e.notes].filter(Boolean).join(' · ')}</div>}
                      </div>
                      {e.phone && <a className="icon-btn sm" href={waLink(e.phone, `Olá, ${e.contactName?.split(' ')[0] ?? ''}! Passando para confirmar nosso horário em ${fmtDate(e.start.slice(0, 10), { weekday: true })} às ${e.start.slice(11, 16)}. Até lá!`)} target="_blank" rel="noreferrer" title="Confirmar pelo WhatsApp"><MessageCircle size={14} /></a>}
                      {e.status === 'confirmado' && <button className="icon-btn sm" onClick={() => updateEvent(e.id, { status: 'concluido' })} title="Concluir"><CheckCircle2 size={14} /></button>}
                      <button className="icon-btn sm plain" onClick={async () => { if (await confirmDialog('Cancelar este compromisso?')) { updateEvent(e.id, { status: 'cancelado' }); toast.ok('Cancelado. O horário ficou livre.'); } }} title="Cancelar"><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {events.some((e) => e.status === 'cancelado') && <button className="btn ghost sm" onClick={() => events.filter((e) => e.status === 'cancelado').forEach((e) => removeEvent(e.id))}>Limpar cancelados</button>}
          </>
        )}
        {tab === 'tarefas' && (
          <>
            <div className="card">
              <div className="card-title"><h3><Mic size={17} style={{ verticalAlign: -3 }} />{nm(" Fale suas tarefas para a Lex")}</h3></div>
              <CommandBar placeholder='Ex.: ligar para o contador' onSubmit={onVoice} busy={busy} />
              {extracted && (
                <div className="mt12">
                  <div className="list">
                    {extracted.map((t, i) => (
                      <div key={i} className="list-item">
                        <ListTodo size={16} color="var(--agent)" />
                        <input className="input grow" style={{ height: 38 }} value={t.titulo} onChange={(e) => setExtracted(extracted.map((x, k) => (k === i ? { ...x, titulo: e.target.value } : x)))} />
                        <input className="input" style={{ height: 38, width: 150 }} type="date" value={t.prazo ?? ''} onChange={(e) => setExtracted(extracted.map((x, k) => (k === i ? { ...x, prazo: e.target.value || null } : x)))} />
                        <select className="select" style={{ height: 38, width: 110 }} value={t.prioridade} onChange={(e) => setExtracted(extracted.map((x, k) => (k === i ? { ...x, prioridade: e.target.value as Task['priority'] } : x)))}><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option></select>
                        <button className="icon-btn sm plain" onClick={() => setExtracted(extracted.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <div className="row mt12" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" onClick={() => setExtracted(null)}>Descartar</button><button className="btn agent" disabled={!extracted.length} onClick={saveExtracted}>Criar {extracted.length} tarefa(s)</button></div>
                </div>
              )}
              <form className="row mt12" onSubmit={(e) => { e.preventDefault(); if (newTask.trim()) { addTask({ title: newTask.trim(), status: 'todo', priority: 'media' }); setNewTask(''); } }}>
                <input className="input grow" value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder="Adicionar tarefa rápida" />
                <button className="icon-btn agent" style={{ width: 46, height: 46 }} aria-label="Adicionar"><Plus size={18} /></button>
              </form>
            </div>
            <div className="kanban">
              {COLS.map((c) => {
                const list = tasks.filter((t) => t.status === c.id).sort((a, b) => (a.due ?? '9') < (b.due ?? '9') ? -1 : 1);
                return (
                  <div key={c.id} className="kanban-col">
                    <h4><span>{c.label}</span><span>{list.length}</span></h4>
                    <Aos itens={list} de={20}>{(t) => (
                      <div key={t.id} className="kcard">
                        <div className="small bold" style={{ textDecoration: t.status === 'done' ? 'line-through' : undefined }}>{t.title}</div>
                        <div className="row wrap mt8" style={{ gap: 4 }}>
                          <span className={cls('chip', PRIO[t.priority])}>{t.priority === 'media' ? 'média' : t.priority}</span>
                          {t.due && <span className={cls('chip', t.due < today && t.status !== 'done' && 'bad')}>{relativeDay(t.due)}</span>}
                          {t.owner && <span className="chip">{t.owner}</span>}
                        </div>
                        <div className="row mt8" style={{ gap: 4 }}>
                          {COLS.filter((x) => x.id !== t.status).map((x) => <button key={x.id} className="btn ghost sm" style={{ height: 28, padding: '0 10px', fontSize: 12 }} onClick={() => updateTask(t.id, { status: x.id })}>{x.label}</button>)}
                          <button className="icon-btn sm plain" style={{ marginLeft: 'auto' }} onClick={() => removeTask(t.id)} aria-label="Excluir"><Trash2 size={13} /></button>
                        </div>
                      </div>
                    )}</Aos>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {tab === 'horarios' && (
          <div className="card">
            <div className="card-title"><h3>Horário de funcionamento</h3><span className="hint">{temNoPlano('joe') ? nm('O Joe só oferece horários dentro disso') : 'Quando a empresa abre e fecha'}</span></div>
            <div className="grid g2">
              <Field label="Abre às"><input className="input" type="time" value={company.openHour} onChange={(e) => setCompany({ openHour: e.target.value })} /></Field>
              <Field label="Fecha às"><input className="input" type="time" value={company.closeHour} onChange={(e) => setCompany({ closeHour: e.target.value })} /></Field>
            </div>
            <div className="small bold mt16">Dias de atendimento</div>
            <div className="row wrap mt8" style={{ gap: 6 }}>
              {WEEKDAYS_SHORT.map((d, i) => (
                <button key={d} className={cls('chip', company.workDays.includes(i) && 'agent')} onClick={() => setCompany({ workDays: company.workDays.includes(i) ? company.workDays.filter((x) => x !== i) : [...company.workDays, i].sort() })}>{d}</button>
              ))}
            </div>
          </div>
        )}
        {tab === 'treinar' && <AudioTrainer agent="op" />}
      </div>
      <EventModal open={eventModal} onClose={() => setEventModal(false)} date={day < today ? today : day} />
      <Modal open={subscribe} onClose={() => setSubscribe(false)} agent="op" title={nm("Agenda da Lex no seu celular")}
        footer={<button className="btn agent" onClick={() => setSubscribe(false)}>Pronto</button>}>
        <p className="small text2">{nm("Este link deixa a agenda da Lex (com as reuniões que o Joe marca) dentro do calendário do seu celular, atualizando sozinha. É um link secreto: não compartilhe.")}</p>
        <div className="row mt12" style={{ gap: 8 }}>
          <input className="input grow" readOnly value={calUrl ?? ''} onFocus={(e) => e.currentTarget.select()} />
          <button className="btn agent" onClick={async () => { try { await copiarTexto(calUrl ?? ''); toast.ok('Link copiado.'); } catch { toast.err('Selecione o link e copie.'); } }}><Copy size={16} /> Copiar</button>
        </div>
        <div className="grid g2 mt16" style={{ gap: 14 }}>
          <div><b className="small">Google Agenda (Android)</b><ol className="small text2" style={{ paddingLeft: 18, marginTop: 6, lineHeight: 1.7 }}><li>No computador, abra calendar.google.com.</li><li>Outras agendas › <b>+</b> › <b>Do URL</b>.</li><li>Cole o link e toque em Adicionar.</li></ol></div>
          <div><b className="small">iPhone</b><ol className="small text2" style={{ paddingLeft: 18, marginTop: 6, lineHeight: 1.7 }}><li>Ajustes › Calendário › Contas.</li><li>Adicionar Conta › Outra › <b>Adicionar Calendário Assinado</b>.</li><li>Cole o link e salve.</li></ol></div>
        </div>
        <p className="xsmall muted mt12">O Google pode levar algumas horas para atualizar; o iPhone, alguns minutos. Lembrete 30 min antes de cada compromisso.</p>
      </Modal>
    </AgentScope>
  );
}
