import { n } from '../lib/nomes';
import { PainelCliente } from './PainelCliente';
import { PrimeirosPassos } from '../components/PrimeirosPassos';
import { AtivarNotificacoes } from '../components/AtivarNotificacoes';
import { FotoGuardada } from '../components/BusinessPhotos';
import { useShallow } from 'zustand/react/shallow';
import { ArrowRight, Sparkles, Inbox, CalendarDays, Activity as ActivityIcon, Plug, ImagePlus, ScanFace } from 'lucide-react';
import { useAiOn } from '../lib/ai';
import { useApp } from '../store/store';
import { AGENTS, agentList, planoCliente, temClone, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { agentVars, Empty, Stat } from '../components/ui';
import { greeting, timeAgo, toYMD, addDays, fmtTime, relativeDay } from '../lib/dates';
import { money, plural } from '../lib/util';
import { monthTotals, ym } from '../services/finn';
import { ApprovalCard } from './Approvals';
import { irParaConexao } from '../services/integrations';

function useAgentMetrics(): Record<AgentId, string> {
  const s = useApp();
  const today = toYMD(new Date());
  const week = toYMD(addDays(new Date(), 7));
  const pendingSales = s.sales.filter((x) => !s.invoices.some((i) => i.id === x.invoiceId && (i.status === 'autorizada' || i.status === 'aguardando_aprovacao'))).length;
  return {
    hamilton: plural(`${pendingSales} venda(s) para faturar`),
    joe: plural(`${s.conversations.length} conversa(s) · ${s.conversations.filter((c) => c.needsHuman).length} ${s.conversations.filter((c) => c.needsHuman).length === 1 ? 'pede' : 'pedem'} você`),
    mac: plural(`${s.posts.filter((p) => p.status === 'agendado' || p.status === 'aprovado').length} post(s) programado(s)`),
    finn: plural(`${s.charges.filter((c) => c.status !== 'paga' && c.due < today).length} cobrança(s) atrasada(s)`),
    op: plural(`${s.events.filter((e) => e.status === 'confirmado' && e.start.slice(0, 10) >= today && e.start.slice(0, 10) <= week).length} compromisso(s) em 7 dias`),
    harvey: plural(`${s.documents.length} documento(s) no cofre`),
    sherlock: plural(`${s.jobs.filter((j) => j.status === 'aberta').length} vaga(s) aberta(s) · ${s.employees.filter((e) => e.active).length} na equipe`),
  };
}

export function Home() {
  if (planoCliente()) return <PainelCliente />; // cliente da revenda: início próprio, tranquilo
  return <HomeRevenda />;
}

function HomeRevenda() {
  const plano = planoCliente();
  const tem = (a: string) => !plano || plano.includes(a as never); // cliente da revenda: só o que ele contratou
  const conversas = useApp((s) => s.conversations);
  const company = useApp((s) => s.company);
  const activity = useApp((s) => s.activity);
  const approvals = useApp(useShallow((s) => s.approvals.filter((a) => a.status === 'pendente')));
  const events = useApp((s) => s.events);
  const invoices = useApp((s) => s.invoices);
  const posts = useApp((s) => s.posts);
  useApp((s) => s.transactions);
  const aiOn = useAiOn();
  const metrics = useAgentMetrics();
  const now = new Date();
  const month = monthTotals(ym(now));
  const today = toYMD(now);
  const upcoming = events.filter((e) => e.status === 'confirmado' && e.start.slice(0, 10) >= today).slice(0, 5);
  const firstName = (company.owner || '').replace(/^(dr|dra|sr|sra)\.?\s+/i, '').split(' ')[0];

  return (
    <div className="page">
      <div className="col" style={{ gap: 14, marginBottom: 14 }}><PrimeirosPassos /><AtivarNotificacoes /></div>
      {company.capa ? (
        <section className="capa-painel">
          <FotoGuardada chave={company.capa} alt={company.tradeName || company.name || 'Sua empresa'} />
          <div className="capa-texto">
            <div>
              <h1>{greeting()}{firstName ? `, ${firstName}` : ''} 👋</h1>
              <div className="sub">Sua equipe da {company.tradeName || company.name || 'CVS Facility'} está trabalhando.</div>
            </div>
            <a href="#/aprovacoes" className="btn ghost hide-mobile"><Inbox size={18} /> {approvals.length} para aprovar</a>
          </div>
        </section>
      ) : (
        <>
          <div className="topbar">
            <div>
              <h1>{greeting()}{firstName ? `, ${firstName}` : ''} 👋</h1>
              <div className="sub">Sua equipe da {company.tradeName || company.name || 'CVS Facility'} está trabalhando.</div>
            </div>
            <a href="#/aprovacoes" className="btn ghost hide-mobile"><Inbox size={18} /> {approvals.length} para aprovar</a>
          </div>
          <a href="#/ajustes" className="banner info" style={{ textDecoration: 'none', marginBottom: 16 }}>
            <ImagePlus size={20} />
            <span className="grow"><b>Deixe o painel com a cara do seu negócio.</b> Coloque até 3 fotos da sua empresa em Ajustes e escolha a capa.</span>
            <ArrowRight size={18} />
          </a>
        </>
      )}

      {!aiOn && (
        <a href="#/integracoes" onClick={(e) => { e.preventDefault(); irParaConexao('claude'); }} className="banner info mt8" style={{ textDecoration: 'none', marginBottom: 16 }}>
          <Sparkles size={20} />
          <span className="grow"><b>Falta a chave API do cérebro.</b> Os agentes estão em modo demonstração (respostas simples). Toque aqui para colar a chave — tem o passo a passo de como conseguir.</span>
          <ArrowRight size={18} />
        </a>
      )}

      <div className="grid g4">
        {tem('finn') && <Stat label="Receitas do mês" value={money(month.income)} delta={`Lucro ${money(month.profit)}`} tone={month.profit >= 0 ? 'good' : 'bad'} />}
        {tem('hamilton') && <Stat label="Notas autorizadas no mês" value={invoices.filter((i) => i.status === 'autorizada' && i.competence.startsWith(today.slice(0, 7))).length} delta={`${invoices.filter((i) => i.status === 'aguardando_aprovacao').length} aguardando aprovação`} />}
        <Stat label="Próximos compromissos" value={upcoming.length} delta={upcoming[0] ? `Próximo: ${relativeDay(upcoming[0].start)} ${fmtTime(upcoming[0].start)}` : 'Agenda livre'} />
        {tem('mac') && <Stat label={n("Posts da Jesse")} value={posts.filter((p) => p.format === 'feed').length} delta={plural(`${posts.filter((p) => p.status === 'agendado').length} agendado(s)`)} />}
        {plano && tem('joe') && <Stat label={n("Conversas do Joe")} value={conversas.filter((c) => c.channel !== 'simulacao').length} delta={`${conversas.filter((c) => c.needsHuman).length} pedem você`} />}
      </div>

      {approvals.length > 0 && (
        <div className="mt24">
          <div className="row between"><h3 style={{ fontSize: 17 }}>Precisa de você</h3><a href="#/aprovacoes" className="small bold" style={{ textDecoration: 'none' }}>Ver todas</a></div>
          <div className="grid g2 mt12">{approvals.slice(0, 2).map((a) => <ApprovalCard key={a.id} a={a} />)}</div>
        </div>
      )}

      <h3 className="mt24" style={{ fontSize: 17 }}>Sua equipe</h3>
      <div className="grid g4 mt12">
        {agentList().map((a) => (
          <a key={a.id} href={`#/agente/${a.id}`} className="card agent-card" style={agentVars(a.id)}>
            <span className="bar" />
            <div className="row between">
              <AgentAvatar id={a.id} size={60} />
              <span className="chip agent hide-mobile">{a.role}</span>
            </div>
            <div>
              <b style={{ fontSize: 17 }}>{a.name}</b><div className="xsmall bold hide-desktop" style={{ color: a.color }}>{a.role}</div>
              <p className="small text2" style={{ marginTop: 2 }}>{a.tagline}</p>
            </div>
            <div className="metric"><span className="nav-dot" style={{ background: a.color, width: 8, height: 8 }} />{metrics[a.id]}</div>
          </a>
        ))}
        {temClone() && (
          <a href="#/clone" className="card agent-card" style={{ ['--agent' as string]: 'var(--ink)', ['--agent-soft' as string]: 'var(--surface-2)' }}>
            <span className="bar" />
            <span aria-hidden style={{ width: 60, height: 60, borderRadius: '50%', background: 'var(--ink)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ScanFace size={30} /></span>
            <div><b style={{ fontSize: 17 }}>Digital Twin</b><p className="small text2" style={{ marginTop: 2 }}>O seu clone, com o seu rosto e a sua voz, participa das reuniões por você.</p></div>
            <div className="metric">Abrir meu clone</div>
          </a>
        )}
        <a href="#/integracoes" className="card agent-card" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center', borderStyle: 'dashed' }}>
          <span className="icon-btn" style={{ width: 48, height: 48 }}><Plug size={22} /></span>
          <b>Conectar suas contas</b>
          <span className="small muted">{plano ? 'WhatsApp e Instagram' : 'WhatsApp, Instagram, emissor de notas…'}</span>
        </a>
      </div>

      <div className="grid g2 mt24">
        <div className="card">
          <div className="card-title"><h3><CalendarDays size={18} style={{ verticalAlign: -3, marginRight: 6 }} />{tem('op') ? n('Agenda da Lex') : 'Agenda'}</h3><a href={tem('op') ? '#/agente/op' : '#/agente/joe'} className="small bold" style={{ textDecoration: 'none' }}>Abrir</a></div>
          {!upcoming.length ? <Empty icon={<CalendarDays size={22} />} title="Agenda livre" text={n("Reuniões fechadas pelo Joe aparecem aqui automaticamente.")} /> : (
            <div className="list">
              {upcoming.map((e) => (
                <div key={e.id} className="list-item">
                  <div style={{ width: 64 }} className="col"><b className="small">{relativeDay(e.start)}</b><span className="xsmall muted">{fmtTime(e.start)}</span></div>
                  <div className="grow"><div className="small bold ellipsis">{e.title}</div><div className="xsmall muted">{e.contactName || 'Interno'} · {e.durationMin} min</div></div>
                  {e.source === 'joe' && <span className="chip" style={{ background: AGENTS.joe.soft, color: AGENTS.joe.color, border: 0 }}>{n("via Joe")}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-title"><h3><ActivityIcon size={18} style={{ verticalAlign: -3, marginRight: 6 }} />O que a equipe fez</h3></div>
          {!activity.length ? <Empty icon={<ActivityIcon size={22} />} title="Nada ainda" text="As ações dos agentes aparecem aqui em tempo real." /> : (
            <div className="timeline">
              {activity.slice(0, 8).map((a) => (
                <a key={a.id} href={a.link || '#/'} className="t-item" style={{ textDecoration: 'none' }}>
                  <span className="t-dot" style={{ background: a.agent === 'system' ? '#9aa3af' : AGENTS[a.agent].color }} />
                  <div className="grow"><div className="small">{a.text}</div><div className="xsmall muted">{a.agent === 'system' ? 'Sistema' : AGENTS[a.agent].name} · {timeAgo(a.at)}</div></div>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
