import { toYMD } from '../lib/dates';
import { copiarTexto } from '../lib/copiar';
import { Protecao } from '../components/Protecao';
import { Espera } from '../components/Espera';
import { NomesDaEquipe } from '../components/JeitoDeAtender';
import { n as nm } from '../lib/nomes';
import { chave } from '../lib/espaco';
import { useEffect, useRef, useState } from 'react';
import { Download, Upload, Trash2, Building2, Brain, Database, Volume1, Volume2, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import { BusinessPhotos } from '../components/BusinessPhotos';
import { AGENTS, agentList, planoCliente, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { CELULAR } from '../lib/aparelho';
import { VOZES_PADRAO, VOZ_FABRICA, falar, listarVozes, motorDisponivel, nomeMotor, setVoz, useVozConfig, useVozInfo, type ClaudeVoice } from '../lib/voz';
import { VOZES_AGENTES } from '../lib/vozesAgentes';
import { prepararVozesNavegador, useVozNavegador, vozesNoNavegadorInstaladas } from '../lib/vozNavegador';
import { gravar, ler } from '../lib/aperto';
import { guardarAgora } from '../store/guardar';
import { useApp, DEFAULT_MODEL } from '../store/store';
import { ExplicarEmpresa } from '../components/ExplicarEmpresa';
import { PersonalizarAgentes } from '../components/PersonalizarAgentes';
import { RevisaoConfig } from '../components/RevisaoConfig';
import { proporConfiguracao, propostaBasica, type PropostaConfig } from '../services/configAudio';
import { Field, Modal, Switch, toast, confirmDialog } from '../components/ui';
import { cls, downloadBlob, onlyDigits } from '../lib/util';
import { clearBlobs } from '../lib/blobs';
import { buscarCnpj } from '../lib/cnpj';
import { formatDocument, isValidCNPJ, isValidEmail, isValidIBGE, UFS } from '../lib/validators';
import { loadExampleData } from '../services/seed';
import { brainWhere, friendlyError, useAiOn } from '../lib/ai';
import type { TaxRegime } from '../store/types';
import { irParaConexao } from '../services/integrations';
import { cApi, ehRevenda } from '../services/connector';
import { LogoDaEmpresa } from '../components/LogoDaEmpresa';
import { EscolherCores } from '../components/CoresDoApp';
import { lerConsumo, resumir, type LinhaConsumo } from '../lib/consumo';
import { BarChart3, Palette, Mic, KeyRound } from 'lucide-react';

export function CompanyForm() {
  const c = useApp((s) => s.company);
  const setCompany = useApp((s) => s.setCompany);
  const fiscal = !planoCliente() || planoCliente()!.includes('hamilton'); // dados de nota fiscal: só para quem emite nota
  const cnpjOk = !c.cnpj || isValidCNPJ(c.cnpj);
  const lookupCnpj = async () => {
    if (!isValidCNPJ(c.cnpj)) return;
    const d = await buscarCnpj(c.cnpj); if (!d) return; // sem internet: preenche à mão
    setCompany({
      name: c.name || d.razao, tradeName: c.tradeName || d.fantasia, city: c.city || d.city, uf: c.uf || d.uf, ibgeCode: c.ibgeCode || d.ibgeCode,
      address: c.address || [d.street, d.number, d.district].filter(Boolean).join(', '), ...(d.mei ? { regime: 'mei' as TaxRegime } : d.simples ? { regime: 'simples' as TaxRegime } : {}),
    });
    toast.ok('Dados do CNPJ preenchidos.');
  };
  return (
    <div className="grid g2">
      <Field label="Nome fantasia"><input className="input" value={c.tradeName} onChange={(e) => setCompany({ tradeName: e.target.value })} placeholder="Ex.: Clínica Vitta" /></Field>
      {fiscal && <Field label="Razão social"><input className="input" value={c.name} onChange={(e) => setCompany({ name: e.target.value })} /></Field>}
      <Field label={fiscal ? 'CNPJ' : 'CNPJ (opcional)'} error={!cnpjOk ? 'CNPJ inválido' : null} help={c.cnpj && cnpjOk ? 'Válido — buscamos os dados na Receita' : undefined}>
        <input className="input" inputMode="numeric" value={formatDocument(c.cnpj)} onChange={(e) => setCompany({ cnpj: onlyDigits(e.target.value).slice(0, 14) })} onBlur={lookupCnpj} />
      </Field>
      <Field label="Ramo de atividade"><input className="input" value={c.segment} onChange={(e) => setCompany({ segment: e.target.value })} placeholder="Ex.: Clínica odontológica" /></Field>
      {fiscal && <Field label="Regime tributário">
        <select className="select" value={c.regime} onChange={(e) => setCompany({ regime: e.target.value as TaxRegime })}>
          <option value="mei">MEI</option><option value="simples">Simples Nacional</option><option value="presumido">Lucro Presumido</option><option value="real">Lucro Real</option>
        </select>
      </Field>}
      {fiscal && <Field label="Inscrição municipal"><input className="input" value={c.inscricaoMunicipal} onChange={(e) => setCompany({ inscricaoMunicipal: e.target.value })} /></Field>}
      <Field label="Cidade / UF"><div className="row"><input className="input grow" value={c.city} onChange={(e) => setCompany({ city: e.target.value })} /><select className="select" style={{ width: 90 }} value={c.uf} onChange={(e) => setCompany({ uf: e.target.value })}><option value="" />{UFS.map((u) => <option key={u}>{u}</option>)}</select></div></Field>
      {fiscal && <Field label="Código IBGE do município" error={c.ibgeCode && !isValidIBGE(c.ibgeCode) ? '7 dígitos' : null} help="Preenchido pelo CNPJ. Ex.: São Paulo = 3550308"><input className="input" inputMode="numeric" value={c.ibgeCode} onChange={(e) => setCompany({ ibgeCode: onlyDigits(e.target.value).slice(0, 7) })} /></Field>}
      <Field label="Endereço" className="span2"><input className="input" value={c.address} onChange={(e) => setCompany({ address: e.target.value })} /></Field>
      <Field label="Seu nome"><input className="input" value={c.owner} onChange={(e) => setCompany({ owner: e.target.value })} /></Field>
      <Field label="WhatsApp da empresa"><input className="input" inputMode="tel" value={c.phone} onChange={(e) => setCompany({ phone: e.target.value })} /></Field>
      <Field label="E-mail" error={c.email && !isValidEmail(c.email) ? 'E-mail inválido' : null}><input className="input" type="email" value={c.email} onChange={(e) => setCompany({ email: e.target.value })} /></Field>
      <Field label="Instagram"><input className="input" value={c.instagram} onChange={(e) => setCompany({ instagram: e.target.value })} placeholder="@suaempresa" /></Field>
    </div>
  );
}

/** Vozes e áudio: liga/desliga, automático/manual, voz de cada agente, demonstração, velocidade, volume. */
function VozesAudio() {
  const cfg = useVozConfig();
  const info = useVozInfo();
  const [lista, setLista] = useState<{ id: string; idioma: string; genero: string; portugues: boolean }[]>([]);
  const [checando, setChecando] = useState(false);
  const nav = useVozNavegador();
  const [temNavegador, setTemNavegador] = useState(false);
  useEffect(() => { void vozesNoNavegadorInstaladas().then(setTemNavegador); }, []);
  const verificar = async () => {
    setChecando(true);
    await motorDisponivel(true);
    setLista(await listarVozes().catch(() => []));
    setChecando(false);
  };
  useEffect(() => { void verificar(); }, [cfg.servico]); // eslint-disable-line react-hooks/exhaustive-deps
  const demo = (id: AgentId) => `Oi! Eu sou ${AGENTS[id].name}, ${AGENTS[id].role.toLowerCase()} da equipe CVS Facility. Hoje temos R$ 1.250,00 a receber e 2 reuniões às 14h30.`;
  const pt = lista.filter((v) => v.portugues);
  const outras = lista.filter((v) => !v.portugues);
  const restaurar = async () => {
    if (!(await confirmDialog('Restaurar as configurações de voz de fábrica?', { okLabel: 'Restaurar' }))) return;
    setVoz({ ...VOZ_FABRICA });
    toast.ok('Vozes restauradas.');
  };
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Volume2 size={18} /> Vozes e áudio</h3><span className="hint">{nomeMotor(info.motor, info.onde)}</span></div>
      <div className="grid g2">
        <div className="row between"><div><b className="small">Respostas por voz</b><div className="xsmall muted">Os agentes falam as respostas.</div></div><Switch on={cfg.ativo} onChange={(v) => setVoz({ ativo: v })} /></div>
        <div className="row between"><div><b className="small">Silenciar</b><div className="xsmall muted">Mudo rápido, sem perder suas escolhas.</div></div><Switch on={cfg.mudo} onChange={(v) => setVoz({ mudo: v })} /></div>
        <Field label="Quando falar">
          <div className="seg">
            <button className={cls('seg-b', cfg.modo === 'auto' && 'on')} onClick={() => setVoz({ modo: 'auto' })}>Automático</button>
            <button className={cls('seg-b', cfg.modo === 'manual' && 'on')} onClick={() => setVoz({ modo: 'manual' })}>Só quando eu tocar em ouvir</button>
          </div>
        </Field>
        <Field label={`Velocidade da fala: ${cfg.velocidade.toFixed(2).replace('.', ',')}×`}>
          <div className="range-row"><span className="xsmall muted">mais calma</span><input type="range" min={0.8} max={1.25} step={0.05} value={cfg.velocidade} onChange={(e) => setVoz({ velocidade: Number(e.target.value) })} /><span className="xsmall muted">mais rápida</span></div>
        </Field>
        <Field label={`Volume: ${Math.round(cfg.volume * 100)}%`}>
          <div className="range-row"><Volume1 size={16} /><input type="range" min={0} max={1} step={0.05} value={cfg.volume} onChange={(e) => setVoz({ volume: Number(e.target.value) })} /><Volume2 size={16} /></div>
        </Field>
        <Field label="Endereço do serviço de voz" help="Deixe vazio: o app acha sozinho (no computador ou pelo servidor).">
          <div className="row" style={{ gap: 6 }}><input className="input grow" placeholder="automático" value={cfg.servico} onChange={(e) => setVoz({ servico: e.target.value })} /><button className="btn ghost sm" onClick={verificar} disabled={checando}>{checando ? <span className="spinner" /> : 'Verificar'}</button></div>
        </Field>
      </div>

      {CELULAR && info.motor === 'aparelho' && <div className="banner info mt12"><Volume2 size={18} /><span className="small grow">No celular os agentes usam a voz do próprio aparelho, só quando você toca em <b>ouvir</b>. Assim o app fica leve e não trava.</span></div>}
      {temNavegador && !CELULAR && (
        <div className="voz-nav mt12">
          <div className="grow">
            <b className="small">Vozes naturais neste aparelho</b>
            <div className="xsmall muted">
              {cfg.navegador === false ? 'Desligado: usa o serviço de voz do servidor ou a voz do Claude.'
                : nav.estado === 'pronto' ? 'Prontas. Cada agente com a sua voz (masculina ou feminina), sem servidor e sem custo.'
                  : nav.estado === 'baixando' ? `Preparando… ${Math.round(nav.progresso * 100)}% (só na primeira vez, cerca de 110 MB)`
                    : nav.estado === 'erro' ? `Não deu para preparar: ${nav.erro ?? 'erro'}`
                      : 'Fala com a voz certa de cada agente direto no aparelho (baixa cerca de 110 MB uma vez).'}
            </div>
            {nav.estado === 'baixando' && cfg.navegador !== false && <div className="progress mt8"><i style={{ width: `${Math.round(nav.progresso * 100)}%` }} /></div>}
          </div>
          {cfg.navegador !== false && nav.estado !== 'pronto' && nav.estado !== 'baixando' && <button className="btn ghost sm" onClick={() => { void prepararVozesNavegador().then(() => motorDisponivel(true)).catch((e: Error) => toast.err(e.message)); }}>Preparar agora</button>}
          <Switch on={cfg.navegador !== false} onChange={(v) => { setVoz({ navegador: v }); void motorDisponivel(true); }} />
        </div>
      )}

      {info.checado && !info.motor && (
        <div className="banner mt12"><AlertTriangle size={18} /><span className="small">Nenhuma voz disponível agora. Ligue <b>Vozes naturais neste aparelho</b> acima, ou, no computador, rode <b>iniciar-voz.bat</b> da pasta <b>voz</b>.</span></div>
      )}

      <h4 className="mt16 small bold">Voz de cada agente</h4>
      <div className="col mt8" style={{ gap: 10 }}>
        {agentList().map((a) => {
          const atual = info.motor === 'claude' ? (cfg.vozesClaude[a.id] ?? '') : (cfg.vozes[a.id] ?? '');
          return (
            <div key={a.id} className="voz-row">
              <AgentAvatar id={a.id} size={34} />
              <div style={{ minWidth: 0 }}><b className="small">{a.name}</b><div className="xsmall muted ellipsis">{VOZES_PADRAO[a.id].perfil}</div></div>
              {info.motor === 'navegador' || info.motor === 'aparelho' ? (
                <span className="chip">{VOZES_AGENTES[a.id].genero === 'feminina' ? 'Voz feminina' : 'Voz masculina'}{VOZES_AGENTES[a.id].tom <= 0.96 ? ', grave' : ''}</span>
              ) : info.motor === 'claude' ? (
                <select className="select" value={atual || ''} onChange={(e) => setVoz({ vozesClaude: { ...cfg.vozesClaude, [a.id]: (e.target.value || undefined) as ClaudeVoice } })}>
                  <option value="">Padrão do agente</option>
                  {(['airy', 'buttery', 'glassy', 'rounded'] as ClaudeVoice[]).map((v, i) => <option key={v} value={v}>Voz do Claude {i + 1} ({v})</option>)}
                </select>
              ) : (
                <select className="select" value={atual} onChange={(e) => setVoz({ vozes: { ...cfg.vozes, [a.id]: e.target.value || undefined } })}>
                  <option value="">Padrão do agente ({VOZES_PADRAO[a.id].voz.replace(/\*[\d.]+/g, '').replace(/\+/g, ' + ')})</option>
                  {pt.length > 0 && <optgroup label="Português do Brasil">{pt.map((v) => <option key={v.id} value={v.id}>{v.id} — {v.genero}</option>)}</optgroup>}
                  {outras.length > 0 && <optgroup label="Outras línguas (falam com sotaque)">{outras.map((v) => <option key={v.id} value={v.id}>{v.id} — {v.idioma}, {v.genero}</option>)}</optgroup>}
                </select>
              )}
              <button className="btn ghost sm" disabled={!info.motor} onClick={async () => { const err = await falar(a.id, demo(a.id), `demo-${a.id}`); if (err) toast.err(err); }}><Volume2 size={14} /> Ouvir</button>
            </div>
          );
        })}
      </div>
      <div className="row between mt16 wrap" style={{ gap: 8 }}>
        <p className="xsmall muted grow">{nm("Vozes do Kokoro: 3 nativas em português (1 feminina, 2 masculinas), misturadas para dar a cada agente o seu timbre. Hamilton e Harvey têm voz grave; Jesse e Lex, voz feminina.")}</p>
        <button className="btn ghost sm" onClick={restaurar}>Restaurar padrão</button>
      </div>
    </div>
  );
}

/** Consumo de IA: quanto a equipe usou (tokens) e o custo estimado — para o dono ter controle e saber quanto cobrar. */
function AcessosEquipe() {
  const conectado = useApp((s) => s.integrations.connector.status === 'conectado');
  const papel = useApp((s) => s.integrations.connector.info?.eu?.papel ?? 'dono');
  const [lista, setLista] = useState<{ id: string; nome: string; papel: string; criado_em: string }[] | null>(null);
  const [nome, setNome] = useState('');
  const [novoPapel, setNovoPapel] = useState<'fiscal' | 'equipe' | 'consulta'>('equipe');
  const [criado, setCriado] = useState<{ nome: string; token: string } | null>(null);
  const [erro, setErro] = useState('');
  const carregar = async () => { try { setLista((await cApi<{ usuarios: typeof lista }>('/api/usuarios')).usuarios ?? []); setErro(''); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } };
  useEffect(() => { if (conectado && papel === 'dono') void carregar(); }, [conectado, papel]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!conectado) return null;
  if (papel !== 'dono') return <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><KeyRound size={18} /> Seu acesso</h3></div><p className="small text2">Você entrou como <b>{useApp.getState().integrations.connector.info?.eu?.nome}</b> ({papel}). Quem gerencia os acessos é o dono.</p></div>;
  const NOMES: Record<string, string> = { fiscal: 'Fiscal — emite e cancela notas', equipe: 'Equipe — usa o app, não emite notas', consulta: 'Consulta — só vê (ex.: contador)' };
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><KeyRound size={18} /> Acessos da equipe</h3><span className="hint">cada pessoa com a própria senha</span></div>
      <p className="small text2">Crie um acesso para cada pessoa. O servidor confere o que cada uma pode fazer, e o histórico fiscal registra quem emitiu ou cancelou cada nota. Para entrar, a pessoa usa "Já uso em outro aparelho" com o endereço do servidor e a senha de acesso dela.</p>
      {erro && <p className="small" style={{ color: 'var(--bad)' }}>{erro}</p>}
      {criado && (
        <div className="banner good mt12" style={{ alignItems: 'flex-start' }}>
          <div className="grow"><b className="small">Acesso de {criado.nome} criado. Copie a senha agora — ela não aparece de novo:</b><div className="code mt8" style={{ wordBreak: 'break-all' }}>{criado.token}</div></div>
          <button className="btn soft sm" onClick={() => { void copiarTexto(criado.token).then(() => toast.ok('Senha copiada.'), () => toast.err('Não deu para copiar. Segure o dedo no texto e copie.')); }}>Copiar</button>
        </div>
      )}
      <div className="row wrap mt12" style={{ gap: 8 }}>
        <input className="input grow" style={{ minWidth: 160 }} placeholder="Nome da pessoa" value={nome} onChange={(e) => setNome(e.target.value)} aria-label="Nome da pessoa" />
        <select className="select" style={{ width: 'auto' }} value={novoPapel} onChange={(e) => setNovoPapel(e.target.value as typeof novoPapel)} aria-label="Papel">
          {Object.entries(NOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn primary" disabled={nome.trim().length < 2} onClick={async () => {
          try { const r = await cApi<{ nome: string; token: string }>('/api/usuarios', { method: 'POST', body: JSON.stringify({ nome: nome.trim(), papel: novoPapel }) }); setCriado(r); setNome(''); void carregar(); }
          catch (e) { toast.err(e instanceof Error ? e.message : String(e)); }
        }}>Criar acesso</button>
      </div>
      {!!lista?.length && (
        <div className="list mt12">
          {lista.map((u) => (
            <div key={u.id} className="list-item">
              <div className="grow"><b className="small">{u.nome}</b><div className="xsmall muted">{NOMES[u.papel] ?? u.papel} · desde {new Date(u.criado_em).toLocaleDateString('pt-BR')}</div></div>
              <button className="btn ghost sm" onClick={async () => { if (!(await confirmDialog(`Remover o acesso de ${u.nome}? A senha dela para de funcionar na hora.`))) return; try { await cApi(`/api/usuarios/${u.id}`, { method: 'DELETE' }); void carregar(); toast.ok('Acesso removido.'); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } }}>Remover</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ExplicarDeNovo() {
  const [aberto, setAberto] = useState(false);
  const [exp, setExp] = useState<{ texto: string; seg: number } | null>(null);
  const [proposta, setProposta] = useState<PropostaConfig | null>(null);
  const [montando, setMontando] = useState(false);
  const sobre = useApp((s) => s.company.sobre);
  const fechar = () => { setAberto(false); setExp(null); setProposta(null); };
  const montar = async (e: { texto: string; seg: number }) => {
    setExp(e); setMontando(true);
    try { setProposta(await proporConfiguracao(e.texto)); } catch (err) { toast.err(friendlyError(err)); setProposta(propostaBasica(e.texto)); }
    setMontando(false);
  };
  return (
    <div className="card row wrap" style={{ gap: 12 }}>
      <Mic size={20} />
      <div className="grow" style={{ minWidth: 200 }}><b className="small">Explique como é a sua empresa</b><div className="xsmall text2">{sobre ? 'A equipe já conhece a empresa. Grave de novo se algo mudou.' : 'Um áudio de 3 minutos e a equipe fica configurada.'}</div></div>
      <button className="btn soft" onClick={() => setAberto(true)}>{sobre ? 'Explicar de novo' : 'Gravar agora'}</button>
      <Modal open={aberto} onClose={fechar} title="Sua empresa em áudio" wide>
        {montando ? <Espera id="montar" segundos={25} texto="Montando a configuração da sua equipe" />
          : proposta && exp ? <RevisaoConfig proposta={proposta} segundos={exp.seg} onSalvo={(f) => { toast.ok(f.slice(0, 3).join(' ')); fechar(); }} />
          : <ExplicarEmpresa onConcluir={(texto, seg) => void montar({ texto, seg })} />}
      </Modal>
    </div>
  );
}

function PersonalizarDeNovo() {
  const [aberto, setAberto] = useState(false);
  const aceite = useApp((s) => s.settings.aceiteInstrucoes);
  return (
    <div className="card row wrap" style={{ gap: 12 }}>
      <Mic size={20} />
      <div className="grow" style={{ minWidth: 200 }}><b className="small">Personalizar os agentes por áudio</b><div className="xsmall text2">{aceite ? `Feito em ${new Date(aceite).toLocaleDateString('pt-BR')}. Refaça quando algo mudar (preços, regras de desconto…).` : 'Cada agente faz as perguntas dele e você responde falando. É o cérebro deles.'}</div></div>
      <button className="btn soft" onClick={() => setAberto(true)}>{aceite ? 'Personalizar de novo' : 'Começar'}</button>
      <Modal open={aberto} onClose={() => setAberto(false)} title="Personalizar os agentes" wide>
        {aberto && <PersonalizarAgentes onFim={() => { setAberto(false); toast.ok('Agentes personalizados.'); }} />}
      </Modal>
    </div>
  );
}

function ConsumoIA() {
  const aiWhere = brainWhere();
  const [dados, setDados] = useState<{ linhas: LinhaConsumo[]; servidor: boolean } | null>(null);
  const [cotacao, setCotacao] = useState(() => Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5'));
  useEffect(() => { void lerConsumo().then(setDados); }, []);
  const d = new Date();
  const hojeS = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const mesS = hojeS.slice(0, 7);
  const hoje = dados ? resumir(dados.linhas, (x) => x === hojeS) : null;
  const mes = dados ? resumir(dados.linhas, (x) => x.startsWith(mesS)) : null;
  const diasNoMes = Number(hojeS.slice(8, 10));
  const brl = (us: number) => (us * cotacao).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const usd = (us: number) => `US$ ${us.toFixed(us < 1 ? 3 : 2).replace('.', ',')}`;
  const mil = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',')} mil` : String(n));
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><BarChart3 size={18} /> Consumo de IA</h3><span className="hint">{aiWhere === 'plano' ? 'Dentro do Claude: usa o seu plano' : 'Chave API'}</span></div>
      {aiWhere === 'plano' && <p className="small text2">Aqui dentro do Claude, os agentes usam o seu plano do Claude (sem cobrança por token; conta nos limites do plano). Com a chave API (app instalado e WhatsApp), o consumo aparece abaixo.</p>}
      {!dados ? <Espera id="servidor" segundos={3} texto="Olhando o servidor" curto /> : (
        <>
          <div className="grid g3 mt12">
            <div className="consumo-box"><span className="xsmall muted">Hoje</span><b>{brl(hoje!.custo)}</b><span className="xsmall muted">{usd(hoje!.custo)} · {hoje!.chamadas} chamadas</span></div>
            <div className="consumo-box"><span className="xsmall muted">Este mês</span><b>{brl(mes!.custo)}</b><span className="xsmall muted">{usd(mes!.custo)} · {mil(mes!.entrada)} tokens lidos, {mil(mes!.saida)} escritos</span></div>
            <div className="consumo-box"><span className="xsmall muted">Projeção do mês</span><b>{brl(diasNoMes ? (mes!.custo / diasNoMes) * 30 : 0)}</b><span className="xsmall muted">no ritmo atual{mes!.joe ? nm(` · Joe no WhatsApp: ${brl(mes!.joe)}`) : ''}</span></div>
          </div>
          <div className="row mt12 wrap" style={{ gap: 10 }}>
            <span className="xsmall muted grow">{dados.servidor ? nm('Inclui o que o servidor usou (Joe no WhatsApp e pedidos pela chave do servidor).') : nm('Só o que este aparelho usou. Conecte o servidor para ver o consumo do Joe no WhatsApp.')} Preços oficiais por milhão de tokens: Haiku 5.5 US$ 0,10 / 0,50, Sonnet 5.5 US$ 2 / 10, Opus 5.5 US$ 4 / 20.</span>
            <label className="row xsmall" style={{ gap: 6 }}>US$ 1 = R$ <input className="input num" style={{ width: 80, height: 34 }} inputMode="decimal" defaultValue={String(cotacao).replace('.', ',')} onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (v > 0) { setCotacao(v); localStorage.setItem('cvs-cotacao-dolar', String(v)); } }} /></label>
          </div>
        </>
      )}
    </div>
  );
}

export function SettingsPage() {
  const empresa = useApp((s) => s.company);
  const settings = useApp((s) => s.settings);
  useAiOn();
  const aiWhere = brainWhere();
  const { setSettings, resetAll } = useApp.getState();
  const file = useRef<HTMLInputElement>(null);

  const exportData = async () => {
    await guardarAgora();
    const raw = (await ler(chave('cvs-facility-v1'))) ?? '{}';
    const data = JSON.parse(raw);
    if (data.state?.settings) data.state.settings.anthropicKey = '';
    if (data.state?.integrations) for (const k of Object.keys(data.state.integrations)) data.state.integrations[k].fields = {};
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `cvs-facility-backup-${toYMD(new Date())}.json`);
    toast.ok('Cópia exportada (sem chaves de API, por segurança).');
  };
  const importData = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!data.state) throw new Error();
      const key = settings.anthropicKey;
      await guardarAgora();
      data.state.integrations = useApp.getState().integrations; // a cópia sai sem as chaves: as ligações deste aparelho continuam valendo
      if (!(await gravar(chave('cvs-facility-v1'), JSON.stringify(data)))) return toast.err('O celular está sem espaço para esta cópia.');
      await useApp.persist.rehydrate();
      if (key) setSettings({ anthropicKey: key });
      toast.ok('Dados importados.');
    } catch { toast.err('Arquivo inválido.'); }
  };

  return (
    <div className="page">
      <div className="topbar"><div><h1>Ajustes</h1><div className="sub">{planoCliente() ? 'Os dados da sua empresa.' : 'Dados da empresa, cérebro dos agentes e seus dados.'}</div></div></div>
      <div className="stack">
        <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><ImageIcon size={18} /> Sua logo</h3></div><LogoDaEmpresa nome={empresa.tradeName || empresa.name} ramo={empresa.segment} nota="Vai para o aplicativo, o site, as artes e o banner dos e-mails." /></div>
        {!ehRevenda() && <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><Palette size={18} /> Cor do aplicativo</h3></div><EscolherCores /></div>}
        <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><Building2 size={18} /> Empresa</h3><span className="hint">Usado por todos os agentes e nas notas fiscais</span></div><CompanyForm /></div>
        <div className="card"><div className="card-title"><h3>Nomes da sua equipe</h3><span className="hint">Chame cada um como quiser</span></div><NomesDaEquipe /></div>
        <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><ImageIcon size={18} /> Fotos do seu negócio</h3><span className="hint">A escolhida vira a capa do painel</span></div><BusinessPhotos /></div>
        {planoCliente() && <a href="#/ensinar" className="card row" style={{ gap: 12, textDecoration: 'none', color: 'inherit' }}><Mic size={20} /><span className="grow"><b className="small">Ensinar de novo</b><span className="xsmall text2" style={{ display: 'block' }}>Mudou preço, horário ou serviço? Conte por áudio.</span></span></a>}
        {!planoCliente() && (<>
        <div className="card">
          <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Brain size={18} /> Cérebro dos agentes</h3><a href="#/integracoes" onClick={(e) => { e.preventDefault(); irParaConexao('claude'); }} className="small bold" style={{ textDecoration: 'none' }}>Conectar chave</a></div>
          <div className="grid g2">
            <Field label="Modelo dos agentes" help="Padrão: Haiku 5.5, o mais econômico (cerca de 40 vezes mais barato que o Opus). Se alguma tarefa pedir mais capricho, troque aqui.">
              <select className="select" value={settings.model} onChange={(e) => setSettings({ model: e.target.value })}>
                <option value={DEFAULT_MODEL}>Claude Haiku 5.5 (econômico — padrão)</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (equilíbrio)</option>
                <option value="claude-opus-5-5">Claude Opus 5.5 (máxima qualidade, mais caro)</option>
              </select>
            </Field>
            <Field label={nm("Joe no WhatsApp")} help="É o que mais consome. O Sonnet custa metade; o Haiku custa cerca de 40 vezes menos que o Opus e dá conta de atendimento simples (preço, horário, agendar). Para negociação difícil, prefira Sonnet ou Opus.">
              <select className="select" value={settings.modeloJoe ?? ''} onChange={(e) => setSettings({ modeloJoe: e.target.value })}>
                <option value="">O mesmo modelo dos agentes</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (metade do custo)</option>
                <option value="claude-haiku-5-5">Claude Haiku 5.5 (o mais barato: ~40x menos que o Opus)</option>
                <option value="claude-opus-5-5">Claude Opus 5.5</option>
              </select>
            </Field>
            <Field label="Status"><div className="input row" style={{ background: 'var(--surface-2)' }}>{aiWhere === 'aparelho' ? '● Conectado (chave neste aparelho)' : aiWhere === 'servidor' ? '● Conectado (chave no servidor)' : aiWhere === 'plano' ? '● Usando o seu plano do Claude' : '○ Modo demonstração'}</div></Field>
          </div>
        </div>
        <ExplicarDeNovo />
        <AcessosEquipe />
        <PersonalizarDeNovo />
        <VozesAudio />
        <ConsumoIA />
        </>)}
        <div className="card">
          <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Database size={18} /> Seus dados</h3></div>
          <div className="row wrap" style={{ gap: 10 }}>
            <button className="btn ghost" onClick={exportData}><Download size={16} /> Exportar cópia de segurança</button>
            <button className="btn ghost" onClick={() => file.current?.click()}><Upload size={16} /> Importar cópia</button>
            <input ref={file} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = ''; }} />
            {!planoCliente() && <button className="btn ghost" onClick={async () => { if (await confirmDialog('Carregar dados de exemplo (Clínica Vitta)? Eles serão somados aos atuais.')) { loadExampleData(); toast.ok('Exemplo carregado.'); } }}>Carregar exemplo</button>}
            <button className="btn danger" onClick={async () => { if (await confirmDialog('Apagar TODOS os dados deste aparelho? Essa ação não pode ser desfeita.')) { await clearBlobs(); resetAll(); toast.ok('Tudo apagado.'); } }}><Trash2 size={16} /> Apagar tudo</button>
          </div>
          <p className="xsmall muted mt12">Fotos, áudios e documentos ficam no armazenamento interno do app neste aparelho. A cópia de segurança leva os cadastros e lançamentos.</p>
        </div>
        <Protecao />
        {!planoCliente() && <a href="#/clientes" className="card row" style={{ gap: 12, textDecoration: 'none', color: 'inherit' }}><b className="grow">Clientes (revenda)</b><span className="small text2">escolha os agentes de cada cliente, gere o link de instalação e veja o gasto</span></a>}
        {!planoCliente() && <a href="#/dono" className="card row" style={{ gap: 12, textDecoration: 'none', color: 'inherit' }}><b className="grow">Painel do dono da CVS</b><span className="small text2">gasto por empresa e por agente, mensalidade, lucro e margem (protegido por PIN)</span></a>}
        <p className="xsmall muted" style={{ textAlign: 'center' }}>CVS Facility · versão 1.2 · <a href="#/privacidade">Privacidade e LGPD</a></p>
      </div>
    </div>
  );
}
