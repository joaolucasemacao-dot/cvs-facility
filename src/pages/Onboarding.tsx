import { AoVoltar } from '../components/voltar';
import { Ic } from '../components/Ic';
import { Espera } from '../components/Espera';
import { cls } from '../lib/util';
import { salvarNome } from '../components/JeitoDeAtender';
import { limparNome } from '../lib/nomes';
import { n } from '../lib/nomes';
import { useEffect, useState } from 'react';
import { ArrowRight, ArrowLeft, Brain, Sparkles, Check, Server } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS, AGENT_ORDER, agentList, artigo, nomesCom, planoCliente, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { Field, Logo, Modal, toast } from '../components/ui';
import { checkConnector, cleanUrl } from '../services/connector';
import { onConnectorConnected, useSync } from '../services/sync';
import { CompanyForm } from './Settings';
import { BusinessPhotos } from '../components/BusinessPhotos';
import { testKey, friendlyError, aiReady } from '../lib/ai';
import { ExplicarEmpresa } from '../components/ExplicarEmpresa';
import { PersonalizarAgentes } from '../components/PersonalizarAgentes';
import { RevisaoConfig } from '../components/RevisaoConfig';
import { proporConfiguracao, type PropostaConfig } from '../services/configAudio';
import { loadExampleData } from '../services/seed';
import { nowISO } from '../lib/util';
import { useHost } from '../lib/host';
import { chave } from '../lib/espaco';
import { InstalarApp } from '../components/InstalarApp';
import { VozDoJoe } from '../components/VozDoJoe';
import { AtivarNotificacoes } from '../components/AtivarNotificacoes';

const STEPS = ['Boas-vindas', 'Sua empresa', 'Explique a empresa', 'Seus agentes', 'Cérebro', 'Começar'];

const ETAPA = chave('cvs-etapa');
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** o que cada um faz, em meia frase, para as boas-vindas de quem contratou mais de um */
const FAZ: Record<AgentId, string> = {
  joe: 'atende o seu WhatsApp dia e noite.', mac: 'cria as artes e os posts do Instagram.', hamilton: 'emite as notas fiscais.', finn: 'cuida das contas e do dinheiro.',
  op: 'organiza a agenda e as tarefas.', harvey: 'escreve e confere contratos.', sherlock: 'ajuda a contratar pessoas.', espiao: 'descobre os anúncios que dão certo no seu ramo.',
};

export function Onboarding() {
  // o navegador recarregou no meio (ou a pessoa foi instalar o app e voltou): continua de onde parou
  const [step, setStep] = useState(() => Math.min(5, Math.max(0, Number(localStorage.getItem(ETAPA)) || 0)));
  useEffect(() => { try { localStorage.setItem(ETAPA, String(step)); } catch { /* sem espaço */ } }, [step]);
  const [nomeAt, setNomeAt] = useState(AGENTS.joe.name);
  const [genAt, setGenAt] = useState<'o' | 'a'>('a');
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [example, setExample] = useState(true);
  const company = useApp((s) => s.company);
  const { setSettings } = useApp.getState();
  const [joining, setJoining] = useState(false);
  const plan = useHost((h) => h.sample);
  // cliente da revenda (entrou pelo link): só os agentes contratados, cérebro já incluído, sem dados de exemplo
  const cliente = useApp((s) => s.integrations.connector?.info?.plano ?? null);
  const pularCerebro = !!cliente;
  const time = (cliente ? AGENT_ORDER.filter((a) => cliente.agentes.includes(a)) : AGENT_ORDER);
  const [srv, setSrv] = useState({ url: '', token: '' });
  // áudio de boas-vindas → configuração da equipe
  const [exp, setExp] = useState<{ texto: string; seg: number } | null>(null);
  const [proposta, setProposta] = useState<PropostaConfig | null>(null);
  const [montando, setMontando] = useState(false);
  const [configurado, setConfigurado] = useState(() => localStorage.getItem(`${ETAPA}-ok`) === '1');
  const montar = async (e = exp) => {
    if (!e) return;
    setMontando(true);
    try { setProposta(await proporConfiguracao(e.texto)); }
    catch (err) { toast.err(`${friendlyError(err)} Vou separar a sua fala por assunto mesmo assim.`); const { propostaBasica } = await import('../services/configAudio'); setProposta(propostaBasica(e.texto)); }
    finally { setMontando(false); }
  };
  // chegou ao fim com a explicação gravada e ainda sem configuração: monta sozinho
  // cliente da revenda: chegou ao fim da configuração = festa
  useEffect(() => { if (step === 5 && exp && !configurado && !proposta && !montando) void montar(); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const salvo = (feito: string[]) => { setConfigurado(true); try { localStorage.setItem(`${ETAPA}-ok`, '1'); } catch { /* sem espaço */ } setProposta(null); setExample(false); toast.ok(feito.slice(0, 3).join(' ')); };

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
      setStep(5);
    } catch (e) { toast.err(friendlyError(e)); }
    finally { setTesting(false); }
  };

  const finish = () => {
    if (example && !cliente) loadExampleData();
    setSettings({ onboarded: true });
    toast.ok(example && !cliente ? 'Pronto! Carregamos a Clínica Vitta de exemplo para você explorar.' : cliente ? (time.length > 1 ? 'Pronto! Sua equipe está esperando.' : `Pronto! ${artigo(time[0]).toUpperCase()} ${AGENTS[time[0]].name} está esperando.`) : 'Pronto! Sua equipe está esperando.');
  };

  return (
    <div className={cliente ? 'onboard do-cliente' : 'onboard'}>{step > 0 && <AoVoltar fazer={() => setStep(step === 5 && pularCerebro ? 2 : step - 1)} />}
      <div className="onboard-card">
        <div className="row between">
          <Logo altura={92} />
          <div className="row" style={{ gap: 6 }} aria-label={`Etapa ${pularCerebro && step === 5 ? 5 : step + 1} de ${pularCerebro ? STEPS.length - 1 : STEPS.length}`}>
            {STEPS.map((_, i) => (pularCerebro && i === 4 ? null : <span key={i} className="dot" style={{ width: i === step ? 22 : 8, background: i <= step ? 'var(--ink)' : 'var(--line)' }} />))}
          </div>
        </div>

        {step === 0 && cliente && (
          <div className="mt24 ola-joe">
            <div className={time.length > 1 ? 'pilha grande' : ''}>{time.map((x) => <span key={x}><AgentAvatar id={x} size={time.length === 1 ? 132 : time.length <= 3 ? 104 : time.length <= 5 ? 60 : 52} /></span>)}</div>
            <div className="ola-balao"><b>{time.length > 1 ? 'Oi! Somos a sua equipe.' : `Oi! Eu sou ${nomesCom(time)}.`}</b><span>{time.length > 1 ? <>{maiuscula(nomesCom(time))} já estão prontos para trabalhar{cliente.cliente ? <> na <b>{cliente.cliente}</b></> : ' na sua empresa'}.</> : time[0] === 'joe' ? <>Vou atender o WhatsApp {cliente.cliente ? <>da empresa <b>{cliente.cliente}</b></> : 'da sua empresa'}, de dia e de noite.</> : AGENTS[time[0]].tagline}</span></div>
            {time.length > 1 && <ul className="ola-time">{time.map((x) => <li key={x} style={{ background: AGENTS[x].soft }}><AgentAvatar id={x} size={34} /><span><b>{AGENTS[x].name}</b> {FAZ[x]}</span></li>)}</ul>}
            <ol className="ola-passos">
              <li><span><Ic e="🏪" /></span><div><b>O nome da empresa</b><small>Só isso, e é opcional.</small></div></li>
              <li><span><Ic e="🎙️" /></span><div><b>Um áudio seu</b><small>{time.length > 1 ? 'Você conta como funciona, e todos aprendem juntos.' : 'Você conta como funciona, eu aprendo.'}</small></div></li>
              {time.includes('joe') && <li><span><Ic e="📲" /></span><div><b>O seu WhatsApp</b><small>Um caminho guiado, uma parada por vez.</small></div></li>}
              {!time.includes('joe') && time.includes('mac') && <li><span><Ic e="🎨" /></span><div><b>A primeira arte</b><small>Peça um post e veja nascer.</small></div></li>}
            </ol>
            <button className="btn primary ola-btn" onClick={() => { /* a revenda já escreveu o nome no painel: ninguém digita duas vezes */ if (cliente?.cliente && !company.tradeName) useApp.getState().setCompany({ tradeName: cliente.cliente }); setStep(1); }}>Começar <ArrowRight size={18} /></button>
          </div>
        )}

        {step === 0 && !cliente && (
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
            <div className="row between mt24 wrap rodape" style={{ gap: 10 }}>
              <button className="btn ghost" onClick={() => setJoining(true)}><Server size={16} /> Já uso em outro aparelho</button>
              <button className="btn primary" onClick={() => setStep(1)}>Começar <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 1 && cliente && (
          <div className="mt24">
            <h2 className="onboard-title">Sua empresa</h2>
            <p className="text2 mt8 small">{time.includes('joe') ? n('Só o nome, para o Joe se apresentar.') : 'Só o nome, para a equipe usar.'} É opcional: dá para mudar depois em Ajustes.</p>
            <label className="col mt16" style={{ gap: 6 }}><span className="small bold">Nome da empresa</span><input className="input" value={company.tradeName} onChange={(e) => useApp.getState().setCompany({ tradeName: e.target.value })} placeholder="Ex.: Pizzaria do Zé" /></label>
            {time.includes('joe') && <label className="col mt16" style={{ gap: 6 }}><span className="small bold">Nome de quem vai atender <span className="muted">(se quiser mudar)</span></span><input className="input" value={nomeAt} maxLength={24} onChange={(e) => setNomeAt(e.target.value)} placeholder="Ex.: Ana" /></label>}
            {time.includes('joe') && limparNome(nomeAt) && limparNome(nomeAt) !== 'Joe' && <div className="row mt8" style={{ gap: 6 }}>{(['a', 'o'] as const).map((g) => <button type="button" key={g} className={cls('chip', genAt === g && 'agent')} onClick={() => setGenAt(g)}>{g} {limparNome(nomeAt)}</button>)}</div>}
            <div className="row between mt24 wrap rodape">
              <button className="btn ghost" onClick={() => setStep(0)}><ArrowLeft size={16} /> Voltar</button>
              <button className="btn primary" onClick={() => { if (time.includes('joe')) void salvarNome('joe', nomeAt, limparNome(nomeAt) === 'Joe' ? 'o' : genAt, false); setStep(2); }}>{company.tradeName ? 'Continuar' : 'Pular'} <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 1 && !cliente && (
          <div className="mt24">
            <h2 className="onboard-title">Sua empresa</h2>
            <p className="text2 mt8 small">Digite o CNPJ que nós buscamos o resto. Você pode completar depois em Ajustes.</p>
            <div className="mt16"><CompanyForm /></div>
            <h3 className="mt24" style={{ fontSize: 16 }}>Fotos do seu negócio</h3>
            <p className="small text2 mt8" style={{ marginBottom: 12 }}>Coloque até 3 fotos (fachada, recepção, equipe). Toque na estrela para escolher a capa do seu painel. Dá para fazer depois em Ajustes.</p>
            <BusinessPhotos compacto />
            <div className="row between mt24 wrap rodape">
              <button className="btn ghost" onClick={() => setStep(0)}><ArrowLeft size={16} /> Voltar</button>
              <button className="btn primary" onClick={() => setStep(2)}>{company.tradeName || company.name ? 'Continuar' : 'Pular por agora'} <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt24">
            {montando ? (
              <Espera id="montar" segundos={25} texto={time.length === 1 && cliente ? `${artigo(time[0]).toUpperCase()} ${AGENTS[time[0]].name} está aprendendo sobre a sua empresa` : 'Montando a configuração da sua equipe'} />
            ) : proposta && !configurado ? (
              <RevisaoConfig proposta={proposta} segundos={exp?.seg ?? 0} onSalvo={(f) => { salvo(f); setStep(cliente ? 5 : 3); }} />
            ) : cliente ? (
              <VozDoJoe
                onConcluir={(texto, seg) => { const e = { texto, seg }; setExp(e); setExample(false); if (aiReady()) void montar(e); else setStep(5); }}
                onDepois={() => setStep(5)}
              />
            ) : (
              <ExplicarEmpresa
                onConcluir={(texto, seg) => { const e = { texto, seg }; setExp(e); setExample(false); if (aiReady()) void montar(e); else { toast.ok('Explicação guardada! Depois de escolher o cérebro, a equipe monta a configuração.'); setStep(3); } }}
                onDepois={() => setStep(pularCerebro ? 5 : 4)}
              />
            )}
            {!proposta && !montando && <div className="row mt16"><button className="btn ghost sm" onClick={() => setStep(1)}><ArrowLeft size={14} /> Voltar</button></div>}
          </div>
        )}

        {step === 3 && (
          <div className="mt24">
            <PersonalizarAgentes onFim={() => setStep(pularCerebro ? 5 : 4)} onDepois={() => setStep(pularCerebro ? 5 : 4)} />
          </div>
        )}

        {step === 4 && (
          <div className="mt24">
            <h2 className="onboard-title row" style={{ gap: 10 }}><Brain size={26} /> Cérebro dos agentes</h2>
            <p className="text2 mt8 small">Com a chave do Claude, os agentes entendem tudo, escrevem, analisam fotos e documentos. Sem ela, funcionam em <b>modo demonstração</b>, com respostas prontas — ótimo para conhecer o app.</p>
            {plan && (
              <div className="banner good mt16"><Check size={18} /><span className="small grow">Você abriu a CVS Facility <b>dentro do Claude</b>: os agentes já usam o <b>seu plano do Claude</b> — sem chave e sem pagar à parte. Na primeira vez, o Claude pergunta se pode; toque em Permitir.</span><button className="btn primary sm" onClick={() => setStep(5)}>Continuar</button></div>
            )}
            {!plan && <>
            <ol className="small text2 mt16" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
              <li>Entre em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> e crie sua conta.</li>
              <li>Clique em <b>Create Key</b>, dê o nome "CVS Facility" e copie a chave.</li>
              <li>Cole aqui embaixo.</li>
            </ol>
            <input className="input mt12" type="password" autoComplete="off" placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value)} />
            </>}
            <div className="row between mt24 wrap rodape" style={{ gap: 10 }}>
              <button className="btn ghost" onClick={() => setStep(3)}><ArrowLeft size={16} /> Voltar</button>
              {!plan && <div className="row wrap" style={{ gap: 10 }}>
                <button className="btn ghost" onClick={() => setStep(5)}>Usar modo demonstração</button>
                <button className="btn primary" disabled={!key.trim().startsWith('sk-') || testing} onClick={connect}>{testing ? <Espera id="chave" segundos={5} texto="Testando" curto /> : <><Check size={16} /> Conectar</>}</button>
              </div>}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="mt24">
            <h2 className="onboard-title row" style={{ gap: 10 }}><Sparkles size={26} /> Tudo pronto</h2>
            {exp && !configurado && (
              montando ? <Espera id="montar" segundos={25} texto="Montando a configuração da sua equipe" />
              : proposta ? <div className="mt16"><RevisaoConfig proposta={proposta} segundos={exp.seg} onSalvo={salvo} /></div>
              : <div className="banner mt16"><Sparkles size={18} /><span className="small grow">Sua explicação foi gravada. Agora a equipe monta a configuração para você conferir.</span><button className="btn primary sm" onClick={() => void montar()}>Montar agora</button></div>
            )}
            {configurado && <div className="banner good mt16"><Check size={18} /><span className="small">{planoCliente() ? (time.length > 1 ? 'A equipe já aprendeu com a sua explicação.' : `${artigo(time[0]).toUpperCase()} ${AGENTS[time[0]].name} já aprendeu com a sua explicação.`) : 'Equipe configurada com a sua explicação.'}</span></div>}
            {cliente ? <div className="col mt16" style={{ gap: 12 }}><InstalarApp /><AtivarNotificacoes />{time.includes('joe') && <p className="small text2">Depois é só ligar o seu <b>WhatsApp</b>. O app te leva pelo caminho, uma parada por vez.</p>}</div> : <>
            <p className="text2 mt16 small">Quer explorar com dados de exemplo antes de usar os seus? Dá para apagar tudo depois em Ajustes.</p>
            <label className="card tight row mt16" style={{ gap: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={example} onChange={(e) => setExample(e.target.checked)} style={{ width: 20, height: 20 }} />
              <div><b className="small">Carregar a "Clínica Vitta" de exemplo</b><div className="xsmall text2">Clientes, vendas, agenda, finanças, conversas e vagas fictícias.</div></div>
            </label></>}
            <div className="row between mt24 wrap rodape">
              <button className="btn ghost" onClick={() => setStep(pularCerebro ? 2 : 4)}><ArrowLeft size={16} /> Voltar</button>
              <button className="btn primary" disabled={!!proposta || montando} onClick={finish}>Entrar no app <ArrowRight size={16} /></button>
            </div>
          </div>
        )}
        <Modal open={joining} onClose={() => setJoining(false)} title="Entrar no servidor da empresa"
          footer={<><button className="btn ghost" onClick={() => setJoining(false)}>Voltar</button><button className="btn primary" disabled={testing || !srv.url || !srv.token} onClick={join}>{testing ? <Espera id="entrar" segundos={4} texto="Entrando" curto /> : <><Check size={16} /> Entrar</>}</button></>}>
          <p className="small text2">Use o mesmo endereço e token do servidor (CVS Connector) que você já usa no outro aparelho. Ele está em Conexões › CVS Connector.</p>
          <div className="col mt12" style={{ gap: 12 }}>
            <Field label="Endereço do servidor"><input className="input" inputMode="url" placeholder="https://cvs-sua-empresa.onrender.com" value={srv.url} onChange={(e) => setSrv({ ...srv, url: e.target.value })} /></Field>
            <Field label="Token do servidor"><input className="input" type="password" autoComplete="off" value={srv.token} onChange={(e) => setSrv({ ...srv, token: e.target.value })} /></Field>
          </div>
        </Modal>
      </div>
    </div>
  );
}
