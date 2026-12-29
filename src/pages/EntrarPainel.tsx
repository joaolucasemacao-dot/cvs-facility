// Porta do painel da revenda: quem abre o endereço do próprio servidor só digita a senha do painel (ou chega pelo link com a chave).
import { Espera } from '../components/Espera';
import { useEffect, useState } from 'react';
import { LogIn } from 'lucide-react';
import { useApp } from '../store/store';
import { Logo, toast } from '../components/ui';
import { checkConnector } from '../services/connector';
import { onConnectorConnected } from '../services/sync';
import { nowISO } from '../lib/util';

const base = () => (window.location.origin + window.location.pathname).replace(/index\.html$/, '').replace(/\/+$/, '');

export function EntrarPainel({ chave }: { chave?: string }) {
  const [senha, setSenha] = useState('');
  const [busy, setBusy] = useState(false);
  const entrar = async (token: string) => {
    if (!token.trim() || busy) return;
    setBusy(true);
    const r = await checkConnector(base(), token);
    if (r.ok) {
      const s = useApp.getState();
      s.setIntegration('connector', { status: 'conectado', fields: { url: base(), token: token.trim() }, connectedAt: nowISO(), lastError: undefined, ...(r.info ? { info: r.info } : {}) });
      s.setSettings({ onboarded: true });
      window.location.hash = '#/clientes';
      void onConnectorConnected();
    } else toast.err(/inválido/i.test(r.message) ? 'Senha do painel incorreta.' : r.message);
    setBusy(false);
  };
  useEffect(() => { if (chave) { history.replaceState(null, '', window.location.pathname + '#/painel'); void entrar(chave); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="onboard do-cliente">
      <form className="onboard-card entrar" onSubmit={(e) => { e.preventDefault(); void entrar(senha); }}>
        <Logo altura={92} />
        <h1 className="onboard-title mt16">Painel de vendas</h1>
        <p className="text2 small mt8">Aqui você cria o app de cada cliente. Digite a senha do seu painel.</p>
        {busy && chave ? <Espera id="entrar-painel" segundos={4} texto="Entrando no painel" /> : <>
          <label className="col mt16" style={{ gap: 6 }}><span className="small bold">Senha do painel</span><input className="input" type="password" autoCapitalize="none" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} /></label>
          <button className="btn primary block mt16" disabled={busy || !senha.trim()}>{busy ? <Espera id="entrar-painel" segundos={4} texto="Entrando" curto /> : <><LogIn size={18} /> Entrar</>}</button>
          <p className="xsmall muted mt12">É o CONNECTOR_TOKEN do seu servidor no Render.</p>
        </>}
      </form>
    </div>
  );
}
