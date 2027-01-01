// Tela de entrada do cliente da revenda: usuário e senha que a revenda passou. Depois de entrar, o aparelho fica conectado.
import { Espera } from '../components/Espera';
import { useEffect, useState } from 'react';
import { AGENTS, AGENT_ORDER, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { LogIn } from 'lucide-react';
import { useApp } from '../store/store';
import { Logo, toast } from '../components/ui';
import { refreshConnector } from '../services/connector';
import { onConnectorConnected } from '../services/sync';
import { nowISO } from '../lib/util';
import { SeloEntrada } from '../components/Protecao';
import { InstalarApp, instalado, ios } from '../components/InstalarApp';

const base = () => (window.location.origin + window.location.pathname).replace(/index\.html$/, '').replace(/\/+$/, '');

export function EntrarCliente() {
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [ver, setVer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState<{ agentes: AgentId[]; nome: string } | null>(null);
  useEffect(() => { fetch(`${base()}/api/convite`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.agentes) setTime({ nome: String(d.nome ?? ''), agentes: AGENT_ORDER.filter((a) => d.agentes.includes(a)) }); }).catch(() => undefined); }, []);
  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuario.trim() || !senha.trim()) return toast.err('Preencha o usuário e a senha.');
    setBusy(true);
    try {
      const r = await fetch(`${base()}/api/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: usuario.trim(), senha: senha.trim() }) });
      const d = await r.json().catch(() => ({})) as { token?: string; mensagem?: string };
      if (!r.ok || !d.token) { toast.err(d.mensagem || 'Não consegui entrar. Confira sua internet.'); return; }
      useApp.getState().setIntegration('connector', { status: 'conectado', fields: { url: base(), token: d.token }, connectedAt: nowISO(), lastError: undefined });
      await refreshConnector();
      await onConnectorConnected();
    } catch {
      toast.err('Sem conexão com o servidor. Confira sua internet e tente de novo.');
    } finally { setBusy(false); }
  };
  return (
    <div className="onboard do-cliente">
      <form className="onboard-card entrar" onSubmit={entrar}>
        <div className="row" style={{ gap: 14 }}><Logo altura={84} /><div className="pilha">{(time?.agentes ?? []).slice(0, 7).map((a) => <span key={a} title={AGENTS[a].name}><AgentAvatar id={a} size={(time?.agentes.length ?? 1) > 5 ? 34 : (time?.agentes.length ?? 1) > 3 ? 40 : 58} /></span>)}</div></div>
        <h1 className="onboard-title mt16">{time?.nome ? `Olá, ${time.nome}!` : 'Entrar'}</h1>
        <p className="text2 small mt8">{instalado() && ios() ? 'O aplicativo está instalado. Entre com o mesmo usuário e senha, só desta vez.' : 'Use o usuário e a senha que você recebeu junto com o link.'}</p>
        <label className="col mt16" style={{ gap: 6 }}><span className="small bold">Usuário</span>
          <input className="input" autoCapitalize="none" autoCorrect="off" autoComplete="username" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="ex.: pizzariadoze" /></label>
        <label className="col mt12" style={{ gap: 6 }}><span className="small bold">Senha</span>
          <input className="input" type={ver ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="ex.: abcd-2345" /></label>
        <label className="row small mt8" style={{ gap: 8 }}><input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} /> Mostrar a senha</label>
        <button className="btn primary block mt16" type="submit" disabled={busy}>{busy ? <Espera id="entrar" segundos={3} texto="Entrando" curto /> : <><LogIn size={18} /> Entrar</>}</button>
        <details className="esqueci"><summary>Esqueci a senha</summary><p>Ela está na mesma mensagem do link. Se não achar, peça uma senha nova para quem mandou o aplicativo. Os seus dados continuam guardados.</p></details>
        <SeloEntrada />
        <div className="mt16"><InstalarApp /></div>
        <p className="xsmall muted mt16" style={{ textAlign: 'center' }}><a href="privacidade" target="_blank" rel="noreferrer">Privacidade</a> · <a href="termos" target="_blank" rel="noreferrer">Termos de uso</a></p>
      </form>
    </div>
  );
}
