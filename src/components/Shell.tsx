import { Calculator, Film } from 'lucide-react';
import { usePedidosNovos } from '../services/pedidos';
import { Ic } from './Ic';
import type { ReactNode } from 'react';
import { Building2, Megaphone, Plus, Wallet, Home, Inbox, Search, Zap, Plug, Settings, Users, Mic, BookOpen, Volume2, VolumeX } from 'lucide-react';
import { AGENTS, agentList, ferramentasLigadas, planoCliente, type AgentId, temNoPlano } from '../agents/registry';
import { syncNow, useSync } from '../services/sync';
import { setVoz, useVozConfig } from '../lib/voz';
import { ehRevenda } from '../services/connector';
import { useBlobUrl } from './useBlobUrl';
import { useAiOn } from '../lib/ai';
import { useApp } from '../store/store';
import { cls } from '../lib/util';
import { nivelDe, numero } from '../lib/creditos';
import { useSaldo } from '../pages/Creditos';
import { Logo, agentVars } from './ui';
import { AgentAvatar } from './AgentAvatar';

export function Shell({ route, children, onVoice }: { route: string; children: ReactNode; onVoice: () => void }) {
  const pending = useApp((s) => s.approvals.filter((a) => a.status === 'pendente').length);
  const company = useApp((s) => s.company);
  const aiOn = useAiOn();
  const saldo = useSaldo();
  const pedido = route.startsWith('/agente/') ? (route.split('/')[2] as AgentId) : null;
  const agentRoute = pedido && AGENTS[pedido] && temNoPlano(pedido) ? pedido : null; // agente fora do plano (ou que não existe): vale o início

  const revenda = ehRevenda(), logo = useBlobUrl(useApp((s) => s.brand.logoKey));
  const atalho = ferramentasLigadas()[0], novos = usePedidosNovos(revenda);
  const navItem = (href: string, label: string, icon: ReactNode, extra?: ReactNode) => (
    <a key={href} href={`#${href}`} className={cls('nav-item', (route === href || (href !== '/' && route.startsWith(href))) && 'active')}>
      {icon}
      <span>{label}</span>
      {extra}
    </a>
  );

  return (
    <div className="app" style={agentVars(agentRoute && AGENTS[agentRoute] ? agentRoute : null)}>
      <aside className="sidebar">
        <div className="brand">
          <Logo altura={78} />
          <div className="brand-sub">{company.tradeName || company.name || 'Sua empresa no automático'}</div>
        </div>
        {revenda ? <>
          {navItem('/', 'Suas empresas', <Building2 size={18} />)}
          {navItem('/pedidos', 'Pedidos', <Film size={18} />, novos ? <span className="count">{novos}</span> : null)}
          {navItem('/custos', 'Quanto cobrar', <Calculator size={18} />)}
          {navItem('/divulgar', 'Divulgar', <Megaphone size={18} />)}
          {navItem('/ligacoes', 'Ligações', <Plug size={18} />)}
          {navItem('/dono', 'Gasto real', <Wallet size={18} />)}
          {navItem('/meus-agentes', 'Meus agentes', <Users size={18} />)}
          {navItem('/manual', 'Manual', <BookOpen size={18} />)}
          {navItem('/ajustes', 'Ajustes', <Settings size={18} />)}
          <div className="sidebar-foot"><a className="btn primary verde block" href="#/nova"><Plus size={18} /> Nova empresa</a></div>
        </> : <>
        {navItem('/', 'Início', <Home size={18} />)}
        {ferramentasLigadas().map((f) => navItem(f.rota, f.nome, <span className="emo" aria-hidden><Ic e={f.emoji} /></span>))}
        {!planoCliente() && navItem('/aprovacoes', 'Aprovações', <Inbox size={18} />, pending ? <span className="count">{pending}</span> : null)}
        <div className="nav-label">Sua equipe</div>
        {agentList().map((a) => (
          <a
            key={a.id}
            href={`#/agente/${a.id}`}
            className={cls('nav-item agent-nav', agentRoute === a.id && 'active')}
            style={{ ['--nav-color' as string]: a.color }}
          >
            <AgentAvatar id={a.id} size={26} light={agentRoute === a.id} />
            <span className="grow">{a.name}</span>
            <span className="xsmall" style={{ opacity: 0.7 }}>{a.area.split(' ')[0]}</span>
          </a>
        ))}
        <div className="nav-label">Configurar</div>
        {navItem('/integracoes', 'Conexões', <Plug size={18} />)}
        {!!saldo && navItem('/creditos', 'Créditos', <Zap size={18} />)}
        {!planoCliente() && navItem('/clientes', 'Clientes', <Users size={18} />)}
        {!planoCliente() && navItem('/manual', 'Manual', <BookOpen size={18} />)}
        {navItem('/ajustes', 'Ajustes', <Settings size={18} />)}
        <div className="sidebar-foot">
          <button className="btn block" onClick={onVoice}><Mic size={18} /> Falar com a equipe</button>
          <div className="xsmall muted" style={{ textAlign: 'center', marginTop: 10 }}>
            {aiOn ? '● Cérebro dos agentes conectado' : '○ Modo demonstração'}
          </div>
          <MuteToggle />
          <SyncBadge />
        </div>
        </>}
      </aside>

      <main className="main">
        <div className="mobile-top">
          <a href="#/" className="row" style={{ textDecoration: 'none', gap: 8 }}>
            {agentRoute ? <><AgentAvatar id={agentRoute} size={34} /><b style={{ fontSize: 17 }}>{AGENTS[agentRoute].name}</b></> : !revenda && logo ? <img className="topo-logo" src={logo} alt={company.tradeName || 'Início'} /> : <Logo altura={34} simbolo />}
          </a>
          <div className="row" style={{ gap: 2 }}>
            <RaioCreditos />
            {!(revenda && !agentRoute) && <MuteIcon />}
            {!revenda && <a href="#/ajustes" className="icon-btn plain" aria-label="Ajustes"><Settings size={20} /></a>}
          </div>
        </div>
        {children}
      </main>

      {revenda ? <nav className="bottom-nav" aria-label="Menu do painel">
        <a href="#/" className={cls(['/', '/clientes', '/painel', '/nova'].includes(route) && 'active')}><Building2 size={21} />Empresas</a>
        <a href="#/pedidos" className={cls(route === '/pedidos' && 'active')}><span className="bn-conta"><Film size={21} />{novos > 0 && <i>{novos > 9 ? '9+' : novos}</i>}</span>Pedidos</a>
        <a href="#/nova" className="fab" aria-label="Nova empresa"><Plus size={26} /></a>
        <a href="#/custos" className={cls(['/custos', '/dono'].includes(route) && 'active')}><Calculator size={21} />Cobrar</a>
        <a href="#/ajustes" className={cls((route.startsWith('/ajustes') || ['/divulgar', '/ligacoes', '/manual', '/meus-agentes'].includes(route)) && 'active')}><Settings size={21} />Ajustes</a>
      </nav> : <nav className="bottom-nav">
        <a href="#/" className={cls(route === '/' && 'active')}><Home size={21} />Início</a>
        {planoCliente()?.length === 1
          ? <a href={`#/agente/${planoCliente()![0]}`} className={cls(!!agentRoute && 'active')}><Users size={21} />{AGENTS[planoCliente()![0]].name}</a>
          : <a href="#/agentes" className={cls((route === '/agentes' || !!agentRoute) && 'active')}><Users size={21} />Equipe</a>}
        <button className="fab" onClick={onVoice} aria-label="Falar com a equipe"><Mic size={24} /></button>
        {planoCliente()
          ? atalho
            ? <a href={`#${atalho.rota}`} className={cls((route === atalho.rota || (route === '/mapa' && atalho.id === 'prospeccao')) && 'active')}>{atalho.id === 'prospeccao' ? <Search size={21} /> : <span className="emo" aria-hidden><Ic e={atalho.emoji} s={21} /></span>}{atalho.curto ?? atalho.nome}</a>
            : <a href="#/ajustes" className={cls(route === '/ajustes' && 'active')}><Settings size={21} />Ajustes</a>
          : <a href="#/aprovacoes" className={cls(route === '/aprovacoes' && 'active')}><Inbox size={21} />Aprovar{pending ? <span className="badge-dot" /> : null}</a>}
        <a href="#/integracoes" className={cls(route === '/integracoes' && 'active')}><Plug size={21} />Conectar</a>
      </nav>}
    </div>
  );
}

/** Situação da sincronização com o servidor (só aparece com o CVS Connector ligado). */
function SyncBadge() {
  const st = useSync();
  if (st.state === 'desligado') return null;
  const label = st.state === 'ok' ? 'Sincronizado' : st.state === 'sincronizando' ? 'Sincronizando…' : st.state === 'offline' ? 'Sem internet — sincroniza ao voltar' : 'Erro ao sincronizar';
  const color = st.state === 'ok' ? 'var(--good)' : st.state === 'erro' ? 'var(--bad)' : 'var(--muted)';
  return (
    <button className="xsmall" title={st.message || label} onClick={() => void syncNow()} style={{ display: 'block', margin: '4px auto 0', background: 'none', border: 0, color, cursor: 'pointer' }}>
      ⟳ {label}
    </button>
  );
}

/** Voz dos agentes: ligada de fábrica; um toque silencia. */
function MuteToggle() {
  const cfg = useVozConfig();
  if (!cfg.ativo) return null;
  return (
    <button className="xsmall" onClick={() => setVoz({ mudo: !cfg.mudo })} style={{ display: 'block', margin: '4px auto 0', background: 'none', border: 0, color: 'var(--muted)', cursor: 'pointer' }}>
      {cfg.mudo ? 'Voz dos agentes silenciada' : 'Voz dos agentes ligada'}
    </button>
  );
}

/** créditos do cliente, sempre à vista no alto */
function RaioCreditos() {
  const s = useSaldo();
  if (!s) return null;
  return <a href="#/creditos" className={cls('cr-topo', nivelDe(s))} aria-label={`${numero(s.restam)} créditos`}><Zap size={16} fill="currentColor" />{numero(s.restam)}</a>;
}

function MuteIcon() {
  const cfg = useVozConfig();
  if (!cfg.ativo) return null;
  return (
    <button className="icon-btn plain" onClick={() => setVoz({ mudo: !cfg.mudo })} aria-label={cfg.mudo ? 'Ligar a voz dos agentes' : 'Silenciar a voz dos agentes'}>
      {cfg.mudo ? <VolumeX size={20} /> : <Volume2 size={20} />}
    </button>
  );
}
