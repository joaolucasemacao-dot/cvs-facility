import { useState } from 'react';
import { ArrowRight, ArrowLeft, Brain, Sparkles, Check, Server } from 'lucide-react';
import { useApp } from '../store/store';
import { agentList } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { Field, Logo, Modal, Spinner, toast } from '../components/ui';
import { checkConnector, cleanUrl } from '../services/connector';
import { onConnectorConnected, useSync } from '../services/sync';
import { CompanyForm } from './Settings';
import { BusinessPhotos } from '../components/BusinessPhotos';
import { testKey, friendlyError } from '../lib/ai';
import { loadExampleData } from '../services/seed';
import { nowISO } from '../lib/util';
import { useHost } from '../lib/host';

const STEPS = ['Boas-vindas', 'Sua empresa', 'Cérebro', 'Começar'];

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [example, setExample] = useState(true);
  const company = useApp((s) => s.company);
  const { setSettings } = useApp.getState();
  const [joining, setJoining] = useState(false);
  const plan = useHost((h) => h.sample);
  const [srv, setSrv] = useState({ url: '', token: '' });

  /** Aparelho novo: entra no servidor da empresa e baixa tudo de lá. */
  const join = async () => {
    setTesting(true);
    const r = await checkConnector(srv.url, srv.token);
    if (!r.ok || !r.info) { setTesting(false); return toast.err(r.message); }
    useApp.getState().setIntegration('connector', { status: 'conectado', fields: { url: cleanUrl(srv.url), token: srv.token.trim() }, connectedAt: nowISO(), info: r.info });
    if (r.info.features.nfse) useApp.getState().setHamilton({ provider: 'focusnfe' });
    await onConnectorConnected();
    setTesting(false);
    if (useSync.getState().state !== 'ok') return toast.err(`Conectei, mas não consegui baixar os dados: ${useSync.getState().message}`);
    setSettings({ onboarded: true });
    toast.ok('Pronto! Os dados da empresa foram baixados do servidor.');
  };

  const connect = async () => {
    setTesting(true);
    try {
      const r = await testKey(key.trim());
      if (!r.ok) { toast.err(r.message); return; }
      setSettings({ anthropicKey: key.trim() });
      useApp.getState().setIntegration('claude', { status: 'conectado', fields: { apiKey: key.trim() }, connectedAt: nowISO(), lastError: undefined });
      toast.ok('Cérebro conectado! Os agentes estão com inteligência completa.');
      setStep(3);
    } catch (e) { toast.err(friendlyError(e)); }
    finally { setTesting(false); }
  };

  const finish = () => {
    if (example) loadExampleData();
    setSettings({ onboarded: true });
    toast.ok(example ? 'Pronto! Carregamos a Clínica Vitta de exemplo para você explorar.' : 'Pronto! Sua equipe está esperando.');
  };

  return (
    <div className="onboard">
      <div className="onboard-card">
        <div className="row between">
          <Logo size={84} />
          <div className="row" style={{ gap: 6 }} aria-label={`Etapa ${step + 1} de ${STEPS.length}`}>
            {STEPS.map((_, i) => <span key={i} className="dot" style={{ width: i === step ? 22 : 8, background: i <= step ? 'var(--ink)' : 'var(--line)' }} />)}
          </div>
        </div>

        {step === 0 && (
          <div className="mt24">
            <h1 className="onboard-title">Conheça sua nova equipe.</h1>
            <p className="text2 mt8">Sete funcionários virtuais, cada um cuidando de uma área da sua empresa. Você comanda por voz ou texto — e aprova tudo o que importa.</p>
            <div className="grid g2 mt16" style={{ gap: 10 }}>
              {agentList().map((a) => (
                <div key={a.id} className="row" style={{ gap: 10, padding: 10, borderRadius: 18, background: a.soft }}>
                  <AgentAvatar id={a.id} size={40} />
                  <div style={{ minWidth: 0 }}><b className="small">{a.name}</b><div className="xsmall text2">{a.role}</div></div>
                </div>
              ))}
            </div>
            <div className="row between mt24 wrap" style={{ gap: 10 }}>
              <button className="btn ghost" onClick={() => setJoining(true)}><Server size={16} /> Já uso em outro aparelho</button>
              <button className="btn primary" onClick={() => setStep(1)}>Começar <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="mt24">
            <h2 className="onboard-title">Sua empresa</h2>
            <p className="text2 mt8 small">Digite o CNPJ que nós buscamos o resto. Você pode completar depois em Ajustes.</p>
            <div className="mt16"><CompanyForm /></div>
            <h3 className="mt24" style={{ fontSize: 16 }}>Fotos do seu negócio</h3>
            <p className="small text2 mt8" style={{ marginBottom: 12 }}>Coloque até 3 fotos (fachada, recepção, equipe). Toque na estrela para escolher a capa do seu painel. Dá para fazer depois em Ajustes.</p>
            <BusinessPhotos compacto />
            <div className="row between mt24">
              <button className="btn ghost" onClick={() => setStep(0)}><ArrowLeft size={16} /> Voltar</button>
              <button className="btn primary" onClick={() => setStep(2)}>{company.tradeName || company.name ? 'Continuar' : 'Pular por agora'} <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt24">
            <h2 className="onboard-title row" style={{ gap: 10 }}><Brain size={26} /> Cérebro dos agentes</h2>
            <p className="text2 mt8 small">Com a chave do Claude, os agentes entendem tudo, escrevem, analisam fotos e documentos. Sem ela, funcionam em <b>modo demonstração</b>, com respostas prontas — ótimo para conhecer o app.</p>
            {plan && (
              <div className="banner good mt16"><Check size={18} /><span className="small grow">Você abriu a CVS Facility <b>dentro do Claude</b>: os agentes já usam o <b>seu plano do Claude</b> — sem chave e sem pagar à parte. Na primeira vez, o Claude pergunta se pode; toque em Permitir.</span><button className="btn primary sm" onClick={() => setStep(3)}>Continuar</button></div>
            )}
            {!plan && <>
            <ol className="small text2 mt16" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
              <li>Entre em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> e crie sua conta.</li>
              <li>Clique em <b>Create Key</b>, dê o nome "CVS Facility" e copie a chave.</li>
              <li>Cole aqui embaixo.</li>
            </ol>
            <input className="input mt12" type="password" autoComplete="off" placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value)} />
            </>}
            <div className="row between mt24 wrap" style={{ gap: 10 }}>
              <button className="btn ghost" onClick={() => setStep(1)}><ArrowLeft size={16} /> Voltar</button>
              {!plan && <div className="row" style={{ gap: 10 }}>
                <button className="btn ghost" onClick={() => setStep(3)}>Usar modo demonstração</button>
                <button className="btn primary" disabled={!key.trim().startsWith('sk-') || testing} onClick={connect}>{testing ? <Spinner /> : <Check size={16} />} Conectar</button>
              </div>}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="mt24">
            <h2 className="onboard-title row" style={{ gap: 10 }}><Sparkles size={26} /> Tudo pronto</h2>
            <p className="text2 mt8 small">Quer explorar com dados de exemplo antes de usar os seus? Dá para apagar tudo depois em Ajustes.</p>
            <label className="card tight row mt16" style={{ gap: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={example} onChange={(e) => setExample(e.target.checked)} style={{ width: 20, height: 20 }} />
              <div><b className="small">Carregar a "Clínica Vitta" de exemplo</b><div className="xsmall text2">Clientes, vendas, agenda, finanças, conversas e vagas fictícias.</div></div>
            </label>
            <div className="row between mt24">
              <button className="btn ghost" onClick={() => setStep(2)}><ArrowLeft size={16} /> Voltar</button>
              <button className="btn primary" onClick={finish}>Entrar no app <ArrowRight size={16} /></button>
            </div>
          </div>
        )}
        <Modal open={joining} onClose={() => setJoining(false)} title="Entrar no servidor da empresa"
          footer={<><button className="btn ghost" onClick={() => setJoining(false)}>Voltar</button><button className="btn primary" disabled={testing || !srv.url || !srv.token} onClick={join}>{testing ? <Spinner /> : <Check size={16} />} Entrar</button></>}>
          <p className="small text2">Use o mesmo endereço e token do servidor (CVS Connector) que você já usa no outro aparelho. Ele está em Integrações › CVS Connector.</p>
          <div className="col mt12" style={{ gap: 12 }}>
            <Field label="Endereço do servidor"><input className="input" inputMode="url" placeholder="https://cvs-sua-empresa.onrender.com" value={srv.url} onChange={(e) => setSrv({ ...srv, url: e.target.value })} /></Field>
            <Field label="Token do servidor"><input className="input" type="password" autoComplete="off" value={srv.token} onChange={(e) => setSrv({ ...srv, token: e.target.value })} /></Field>
          </div>
        </Modal>
      </div>
    </div>
  );
}
