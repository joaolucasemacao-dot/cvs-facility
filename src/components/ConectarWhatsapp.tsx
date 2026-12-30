// Conectar o WhatsApp como um caminho: uma parada por vez, o Joe anda junto e cada parada acende quando fica pronta.
// A pessoa só cola dois códigos (token e chave secreta). O servidor faz o resto na API oficial da Meta.
import { copiarTexto } from '../lib/copiar';
import { Espera } from './Espera';
import { n as nm, gen } from '../lib/nomes';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { cApi, refreshConnector } from '../services/connector';
import { chave } from '../lib/espaco';
import { cls } from '../lib/util';
import { AgentAvatar } from './AgentAvatar';
import { soltarConfete } from './Confete';
import { Spinner, toast } from './ui';
import { useWhats, type Etapa, type SituacaoWhats } from './useWhats';

type Precisa = 'appId' | 'phoneId' | 'numero' | 'pin' | 'troca';
interface Resultado { ok: boolean; etapas: Etapa[]; precisa?: Precisa; numeros?: { id: string; numero: string; nome: string; teste: boolean }[]; numero?: string; nome?: string; pin?: string }
export interface Paginas { privacidade: string; termos: string; exclusao: string }

const GUARDADO = chave('cvs-whats-parada');
const PARADAS = [
  { emoji: '📱', nome: 'O número' },
  { emoji: '🏗️', nome: 'O app' },
  { emoji: '☎️', nome: 'Ligar os dois' },
  { emoji: '🔑', nome: 'O token' },
  { emoji: '🤫', nome: 'A chave' },
  { emoji: '🚀', nome: 'Publicar' },
  { emoji: '👋', nome: 'O oi' },
];
const msgErro = (e: unknown) => (e instanceof Error ? e.message : String(e));
const copiar = async (t: string) => { try { await copiarTexto(t); toast.ok('Copiado.'); } catch { toast.err('Segure o dedo no texto e copie.'); } };

/** Um passinho dentro da parada: o que fazer e o que procurar na tela da Meta. */
function Passinhos({ itens, de = 1 }: { itens: { t: ReactNode; ver?: string }[]; de?: number }) {
  return (
    <ol className="wa-passinhos" start={de}>
      {itens.map((x, i) => <li key={i}><span className="n">{i + de}</span><div className="grow" style={{ minWidth: 0 }}>{x.t}{x.ver && <span className="wa-ver">👀 Procure: <b>{x.ver}</b></span>}</div></li>)}
    </ol>
  );
}
const IrParaMeta = ({ url, children }: { url: string; children: ReactNode }) => <a className="btn soft wa-ir" href={url} target="_blank" rel="noreferrer">{children} <ExternalLink size={15} /></a>;

export function Luzes({ etapas }: { etapas: Etapa[] }) {
  const cara = { ok: '✅', erro: '🔴', atencao: '🟡', fazer: '⚪' } as const;
  return (
    <ul className="wa-luzes">
      {etapas.map((e, i) => <li key={e.id} className={e.estado} style={{ animationDelay: `${i * 90}ms` }}><span aria-hidden>{cara[e.estado]}</span><div className="grow" style={{ minWidth: 0 }}><b>{e.titulo}</b><div className="small">{e.texto}</div></div></li>)}
    </ul>
  );
}

/** Campo para colar um código: confere na hora com a Meta e guarda no servidor (nada fica no celular). */
function Colar({ campo, rotulo, exemplo, jaTem, onOk }: { campo: 'token' | 'appSecret'; rotulo: string; exemplo: string; jaTem: boolean; onOk: () => void }) {
  const [v, setV] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [etapa, setEtapa] = useState<Etapa | null>(null);
  const guardar = async (valor: string) => {
    if (!valor.trim() || ocupado) return;
    setOcupado(true); setEtapa(null);
    try {
      const r = await cApi<{ etapa: Etapa }>('/api/whatsapp/rascunho', { method: 'POST', body: JSON.stringify({ [campo]: valor }) });
      setEtapa(r.etapa);
      if (r.etapa.estado !== 'erro') { setV(''); onOk(); }
    } catch (e) { setEtapa({ id: campo, titulo: rotulo, estado: 'erro', texto: msgErro(e) }); }
    finally { setOcupado(false); }
  };
  return (
    <div className="wa-colar">
      <label className="small bold" htmlFor={`wa-${campo}`}>{rotulo}</label>
      <div className="row" style={{ gap: 8 }}>
        <input id={`wa-${campo}`} className="input grow" value={v} placeholder={jaTem ? 'Guardado ✓' : exemplo} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setV(e.target.value)} onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setV(t.trim()); void guardar(t); } }} />
        <button type="button" className="btn primary" disabled={!v.trim() || ocupado} onClick={() => guardar(v)}>{ocupado ? <Espera id="wa-chave" segundos={3} texto="Conferindo" curto /> : 'Conferir'}</button>
      </div>
      {etapa && <Luzes etapas={[etapa]} />}
    </div>
  );
}

export function ConectarWhatsapp({ paginas, onMudou }: { paginas: Paginas | null; onMudou?: () => void | Promise<void> }) {
  const { sit, erro, atualizar } = useWhats();
  const [refazer, setRefazer] = useState(false);
  const [festejando, setFestejando] = useState(false); // está na última parada: só sai dela quando a pessoa tocar no botão
  const [escolheu, setEscolheu] = useState(false);
  const [parada, setParadaState] = useState(() => { const n = Number(localStorage.getItem(GUARDADO) ?? 0); return n >= 0 && n < PARADAS.length ? n : 0; });
  const topo = useRef<HTMLElement>(null);
  const setParada = useCallback((n: number) => {
    setParadaState(n);
    try { localStorage.setItem(GUARDADO, String(n)); } catch { /* sem espaço */ }
    setTimeout(() => topo.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  }, []);
  // já conectado mas sem a primeira mensagem: continua de onde falta
  const conectado = !!sit?.completo;
  useEffect(() => { if (conectado && !sit?.recebidaEm && !refazer && parada < 5) setParadaState(5); }, [conectado, sit?.recebidaEm]); // eslint-disable-line react-hooks/exhaustive-deps

  if (erro) return <section className="wa-caixa"><p>Não consegui falar com o servidor agora.</p><button className="btn soft" onClick={() => void atualizar()}><RefreshCw size={15} /> Tentar de novo</button></section>;
  if (!sit) return <section className="wa-caixa" aria-busy="true"><Espera id="wa-abrir" segundos={3} texto="Olhando a sua conexão" /></section>;
  if (conectado && sit.recebidaEm && !refazer && !festejando) return <CentralWhatsapp sit={sit} atualizar={atualizar} onRefazer={() => { setRefazer(true); setParada(3); }} />;

  const seguir = () => setParada(Math.min(parada + 1, PARADAS.length - 1));
  const tela = [
    <ParadaNumero key={0} onEscolha={() => setEscolheu(true)} />,
    <ParadaApp key={1} />,
    <ParadaLigar key={2} />,
    <ParadaToken key={3} jaTem={sit.rascunho.token} onOk={atualizar} />,
    <ParadaChave key={4} sit={sit} onOk={atualizar} onPronto={async () => { setRefazer(false); await atualizar(); await refreshConnector(); await onMudou?.(); setParada(sit.recebidaEm ? 6 : 5); }} />,
    <ParadaPublicar key={5} paginas={paginas} />,
    <ParadaOi key={6} sit={sit} atualizar={atualizar} onChegou={() => setFestejando(true)} onFim={() => { setFestejando(false); setRefazer(false); void onMudou?.(); }} />,
  ][parada];
  const podeSeguir = parada === 0 ? escolheu : parada === 3 ? sit.rascunho.token || conectado : parada === 4 ? conectado && !refazer : true;

  return (
    <section className="wa-trilha" ref={topo} aria-label="Conectar o WhatsApp">
      <ol className="wa-caminho" aria-label={`Parada ${parada + 1} de ${PARADAS.length}`}>
        {PARADAS.map((p, i) => (
          <li key={p.nome} className={cls(i < parada && 'feita', i === parada && 'aqui')}>
            <button type="button" onClick={() => i < parada && setParada(i)} disabled={i > parada} aria-current={i === parada ? 'step' : undefined} aria-label={p.nome}>
              {i === parada ? <AgentAvatar id="joe" size={42} /> : i < parada ? <Check size={16} /> : <span className="wa-emo">{p.emoji}</span>}
            </button>
          </li>
        ))}
      </ol>
      <div className="wa-cartao" key={parada}>
        <div className="wa-cab"><span className="wa-emojao" aria-hidden>{PARADAS[parada].emoji}</span><span className="wa-conta">Parada {parada + 1} de {PARADAS.length}</span></div>
        {tela}
        <div className="wa-pe">
          {parada > 0 ? <button className="btn ghost" onClick={() => setParada(parada - 1)}><ArrowLeft size={16} /> Voltar</button> : <span />}
          {parada < PARADAS.length - 1 && parada !== 4 && <button className="btn primary wa-segue" disabled={!podeSeguir} onClick={seguir}>{parada === 3 || parada === 0 ? 'Próxima' : 'Já fiz, próxima'} <ArrowRight size={17} /></button>}
          {parada === 4 && podeSeguir && <button className="btn primary wa-segue" onClick={seguir}>Próxima <ArrowRight size={17} /></button>}
        </div>
      </div>
      {refazer && <button className="btn ghost sm" style={{ alignSelf: 'center' }} onClick={() => { setRefazer(false); setFestejando(false); }}>Cancelar e manter como está</button>}
    </section>
  );
}

function ParadaNumero({ onEscolha }: { onEscolha: () => void }) {
  const [qual, setQual] = useState<'novo' | 'meu' | null>(null);
  return <>
    <h2>{nm("Qual número o Joe vai atender?")}</h2>
    <div className="wa-escolhas">
      <button type="button" className={cls('wa-escolha', qual === 'novo' && 'sim')} onClick={() => { setQual('novo'); onEscolha(); }}><span>🆕</span><div><b>{nm("Um número só para o Joe")}</b><small>Um chip novo, ou um número que não está no WhatsApp. É o mais fácil.</small></div></button>
      <button type="button" className={cls('wa-escolha', qual === 'meu' && 'sim')} onClick={() => { setQual('meu'); onEscolha(); }}><span>💬</span><div><b>O número que já uso no WhatsApp</b><small>Dá, mas ele sai do seu celular.</small></div></button>
    </div>
    {qual === 'novo' && <div className="wa-dica bom">👍 Ótima escolha. O número só precisa <b>receber SMS ou ligação</b> uma vez, para confirmar. O seu WhatsApp de hoje continua igual.</div>}
    {qual === 'meu' && <div className="wa-dica aviso">⚠️ <b>Leia antes.</b>{nm(" A Meta não deixa o mesmo número no aplicativo e no Joe por este caminho. Você teria que ")}<b>apagar a conta no aplicativo</b> (Configurações › Conta › Apagar conta) e <b>perderia as conversas</b>. Se elas são importantes, use um número novo.</div>}
    <details className="wa-mais"><summary>Que tipo de negócio a Meta não aceita?</summary><p className="small">A Meta pode bloquear contas que vendem bebida alcoólica, cigarro, drogas, jogos de azar, conteúdo adulto ou suplementos inseguros. Isso vale para o WhatsApp oficial de qualquer empresa. Na dúvida, leia a <a href="https://business.whatsapp.com/policy" target="_blank" rel="noreferrer">política oficial</a> antes de continuar.</p></details>
  </>;
}

function ParadaApp() {
  return <>
    <h2>Crie um app na Meta</h2>
    <p className="wa-porque">{nm("É a \"tomada\" onde o Joe vai se ligar. É grátis, e ninguém precisa baixar nada.")}</p>
    <IrParaMeta url="https://developers.facebook.com/apps">Abrir a Meta</IrParaMeta>
    <Passinhos itens={[
      { t: 'Entre com o seu Facebook. Se for a primeira vez, aceite virar "desenvolvedor".' },
      { t: 'Toque para criar um app e dê um nome, como "Atendimento".', ver: 'Criar app (Create App)' },
      { t: 'Escolha a opção do WhatsApp.', ver: 'Conectar com clientes pelo WhatsApp (Connect with customers through WhatsApp)' },
      { t: 'Escolha a sua empresa na lista, ou crie uma ali mesmo, e termine.' },
    ]} />
    <p className="xsmall muted">A Meta muda os textos das telas de vez em quando. Se não achar igual, procure o nome parecido.</p>
  </>;
}

function ParadaLigar() {
  return <>
    <h2>Coloque o número dentro do app</h2>
    <p className="wa-porque">Ainda na página do app que você acabou de criar.</p>
    <Passinhos itens={[
      { t: 'No menu do WhatsApp, abra a configuração da API.', ver: 'Configuração da API (API Setup)' },
      { t: nm('Adicione o número do Joe e digite o código que chega por SMS ou ligação.'), ver: 'Adicionar número de telefone (Add phone number)' },
      { t: <>Cadastre um cartão na sua conta da Meta. As <b>primeiras 1.000 respostas de cada mês são grátis</b>; sem cartão, a Meta para de entregar depois delas.</>, ver: 'Forma de pagamento (Payment method)' },
    ]} />
    <IrParaMeta url="https://business.facebook.com/billing_hub">Abrir o pagamento da Meta</IrParaMeta>
    <div className="wa-dica">💡 Não use o número que começa com <b>+1 555</b>: ele é só de teste.</div>
  </>;
}

function ParadaToken({ jaTem, onOk }: { jaTem: boolean; onOk: () => void }) {
  return <>
    <h2>Pegue o token</h2>
    <p className="wa-porque">{nm("É o crachá que deixa o Joe entrar. Vá com calma nesta parte: é a mais comprida.")}</p>
    <IrParaMeta url="https://business.facebook.com/settings/system-users">Abrir "Usuários do sistema"</IrParaMeta>
    <Passinhos itens={[
      { t: nm('Adicione um usuário do sistema chamado "Joe", com a função Administrador.'), ver: 'Adicionar (Add)' },
      { t: <>Dê acesso a <b>duas coisas</b>, com controle total: o <b>app</b> que você criou e a <b>conta do WhatsApp</b>.</>, ver: 'Atribuir ativos (Assign assets)' },
      { t: <>Gere o token. Em validade, escolha <b>Nunca</b>.</>, ver: 'Gerar token (Generate token)' },
      { t: <>Marque estas duas permissões: <code>whatsapp_business_messaging</code> e <code>whatsapp_business_management</code>.</> },
      { t: 'Copie o código comprido e cole aqui embaixo. A Meta só mostra uma vez.' },
    ]} />
    <Colar campo="token" rotulo="Cole o token" exemplo="EAA…" jaTem={jaTem} onOk={onOk} />
  </>;
}

const FALAS = ['Conferindo o token…', 'Procurando o seu número…', 'Ativando na API oficial…', 'Ligando o aviso de mensagens…', 'Examinando a saúde da conta…'];

function ParadaChave({ sit, onOk, onPronto }: { sit: SituacaoWhats; onOk: () => void; onPronto: () => Promise<void> }) {
  const [r, setR] = useState<Resultado | null>(null);
  const [fala, setFala] = useState(-1);
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [campo, setCampo] = useState('');
  const ocupado = fala >= 0;
  useEffect(() => { if (fala < 0) return; const t = setInterval(() => setFala((n) => (n < 0 ? n : Math.min(n + 1, FALAS.length - 1))), 1100); return () => clearInterval(t); }, [ocupado]); // eslint-disable-line react-hooks/exhaustive-deps
  const conectar = async (mais: Record<string, unknown> = {}) => {
    const corpo = { ...extra, ...mais };
    setExtra(corpo); setFala(0); setR(null); setCampo('');
    try {
      const x = await cApi<Resultado>('/api/whatsapp/conectar', { method: 'POST', body: JSON.stringify(corpo) });
      setR(x);
      if (x.ok) { soltarConfete(60); if (!x.pin) toast.ok('✅ WhatsApp ligado! Faltam só duas paradas.'); }
    } catch (e) { setR({ ok: false, etapas: [{ id: 'geral', titulo: 'Não deu certo', estado: 'erro', texto: msgErro(e) }] }); }
    finally { setFala(-1); }
  };
  const temOsDois = (sit.rascunho.token || sit.completo) && (sit.rascunho.segredo || sit.completo);
  const perguntas: Partial<Record<Precisa, { t: string; dica: string; ex: string; k: string }>> = {
    appId: { t: 'Qual é o ID do app?', dica: 'É o número que aparece no alto da página do app, na Meta.', ex: 'ex.: 634974688087057', k: 'appId' },
    phoneId: { t: 'Qual é o ID do número?', dica: 'Na Meta: Configuração da API, embaixo do telefone. Não é o telefone.', ex: 'ex.: 106540352242922', k: 'phoneId' },
    pin: { t: 'Qual é o PIN de 6 números?', dica: 'É o da "confirmação em duas etapas" que você criou para este número.', ex: '000000', k: 'pin' },
  };
  const p = r?.precisa ? perguntas[r.precisa] : undefined;
  return <>
    <h2>{sit.rascunho.segredo ? 'Tudo pronto para ligar' : 'Pegue a chave secreta'}</h2>
    {!sit.rascunho.segredo && <>
      <p className="wa-porque">Ela garante que as mensagens vieram mesmo da Meta. É o último código.</p>
      <IrParaMeta url="https://developers.facebook.com/apps">Abrir a Meta</IrParaMeta>
      <Passinhos itens={[
        { t: 'Abra o seu app e vá nas configurações básicas.', ver: 'Configurações do app › Básico (App settings › Basic)' },
        { t: 'Mostre a chave secreta, copie e cole aqui.', ver: 'Chave secreta do app (App secret) › Mostrar' },
      ]} />
    </>}
    {!r?.ok && <Colar campo="appSecret" rotulo="Cole a chave secreta" exemplo="cole aqui" jaTem={sit.rascunho.segredo} onOk={onOk} />}
    {!r?.ok && <button className="btn primary wa-ligar" disabled={!temOsDois || ocupado} onClick={() => conectar()}>{ocupado ? <Espera id="wa-ligar" segundos={12} texto={FALAS[Math.max(fala, 0)].replace(/…$/, '')} curto /> : r ? 'Tentar de novo' : nm('⚡ Ligar o Joe')}</button>}
    {!temOsDois && !ocupado && <p className="xsmall muted" style={{ textAlign: 'center' }}>{sit.rascunho.token ? 'O botão acende quando você colar a chave.' : 'Falta o token: volte uma parada.'}</p>}
    {r && <Luzes etapas={r.etapas} />}
    {r?.precisa === 'numero' && <div className="wa-escolhas"><b>{nm("Achei mais de um número. Qual é o do Joe?")}</b>{r.numeros!.map((n) => <button type="button" key={n.id} className="wa-escolha" onClick={() => conectar({ phoneId: n.id })}><span>📞</span><div><b>{n.numero}</b><small>{n.teste ? 'número de teste da Meta' : n.nome || 'sem nome'}</small></div></button>)}</div>}
    {r?.precisa === 'troca' && <button className="btn soft" onClick={() => conectar({ trocar: true })}>{nm("Entendi, passar as mensagens para o Joe")}</button>}
    {p && <form className="wa-colar" onSubmit={(e) => { e.preventDefault(); if (campo.trim()) void conectar({ [p.k]: campo.trim() }); }}><label className="small bold" htmlFor="wa-extra">{p.t}</label><span className="xsmall muted">{p.dica}</span><div className="row" style={{ gap: 8 }}><input id="wa-extra" className="input grow" inputMode="numeric" value={campo} placeholder={p.ex} onChange={(e) => setCampo(e.target.value)} /><button className="btn primary" disabled={!campo.trim()}>Continuar</button></div></form>}
    {r?.pin && <div className="wa-dica aviso">📝 <b>Anote este PIN: <code>{r.pin}</code></b><br />Ele protege o seu número. A Meta pede este PIN se um dia você mudar de sistema. <button type="button" className="btn soft sm" onClick={() => copiar(r.pin!)}><Copy size={13} /> Copiar</button></div>}
    {r?.ok && <button className="btn primary wa-ligar" onClick={() => void onPronto()}>{r.pin ? 'Já anotei, continuar' : 'Continuar'} <ArrowRight size={17} /></button>}
  </>;
}

function ParadaPublicar({ paginas }: { paginas: Paginas | null }) {
  const links: [string, string | undefined][] = [['Política de Privacidade', paginas?.privacidade], ['Termos de Serviço', paginas?.termos], ['Exclusão de dados', paginas?.exclusao]];
  return <>
    <h2>Publique o app</h2>
    <p className="wa-porque">Enquanto o app está "em desenvolvimento", a Meta não entrega as mensagens dos clientes de verdade.</p>
    <IrParaMeta url="https://developers.facebook.com/apps">Abrir a Meta</IrParaMeta>
    <Passinhos itens={[
      { t: 'No seu app, volte às configurações básicas e cole estes 3 links nos campos de mesmo nome. Depois salve.', ver: 'Configurações do app › Básico' },
    ]} />
    {paginas ? <div className="wa-links">{links.map(([n, u]) => <button type="button" key={n} onClick={() => copiar(u ?? '')}><span><b>{n}</b><small>{u}</small></span><Copy size={16} /></button>)}</div>
      : <div className="wa-dica aviso">Os links aparecem quando o servidor tiver um endereço público.</div>}
    <Passinhos de={2} itens={[{ t: 'Publique o app.', ver: 'Publicar (Publish) ou a chave Desenvolvimento → Ao vivo (Live)' }]} />
  </>;
}

function ParadaOi({ sit, atualizar, onChegou, onFim }: { sit: SituacaoWhats; atualizar: () => Promise<void>; onChegou: () => void; onFim: () => void }) {
  useEffect(() => { onChegou(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const chegou = !!sit.recebidaEm, respondeu = chegou && !!sit.respondidaEm;
  const festa = useRef(false);
  const [desde] = useState(() => Date.now());
  const [, tique] = useState(0);
  useEffect(() => { const t = setInterval(() => { tique((n) => n + 1); if (document.visibilityState === 'visible' && !respondeu) void atualizar(); }, 4000); return () => clearInterval(t); }, [respondeu, atualizar]);
  useEffect(() => { if (respondeu && !festa.current) { festa.current = true; soltarConfete(140); } }, [respondeu]);
  const demora = Date.now() - desde > 60_000;
  const limpo = sit.numero.replace(/\D/g, '');
  return <>
    <h2>{respondeu ? nm('O Joe está no ar! 🎉') : nm('Mande um "oi" para o Joe')}</h2>
    {!respondeu && <p className="wa-porque">Pegue <b>outro celular</b> (ou peça para alguém) e mande um "oi" para {sit.numero ? <b>{sit.numero}</b> : nm('o número do Joe')}. Fique olhando aqui: as luzes acendem sozinhas.</p>}
    <div className="wa-semaforo">
      <div className={cls(chegou && 'on')}><span>{chegou ? '✅' : '📩'}</span><b>Chegou</b></div>
      <i className={cls(chegou && 'on')} />
      <div className={cls(respondeu && 'on')}><span>{respondeu ? '✅' : '🤖'}</span><b>{nm("O Joe respondeu")}</b></div>
    </div>
    {!chegou && limpo && <a className="btn soft wa-ir" href={`https://wa.me/${limpo}?text=oi`} target="_blank" rel="noreferrer">{nm("Abrir a conversa com o Joe ")}<ExternalLink size={15} /></a>}
    {!respondeu && <p className="wa-espera">{chegou ? <Espera id="wa-resposta" segundos={10} texto={nm('Chegou! O Joe está escrevendo')} curto /> : <><Spinner /> Esperando o seu "oi". Depois que você mandar, leva uns 15 segundos.</>}</p>}
    {!chegou && demora && <div className="wa-dica aviso">Ainda nada? O motivo mais comum é o app <b>não estar publicado</b> (parada anterior). Confira também se o "oi" foi para o número certo.</div>}
    {chegou && !respondeu && demora && <div className="wa-dica aviso">{nm("A mensagem chegou, mas o Joe não respondeu. ")}{sit.alerta ? sit.alerta.texto : nm('Veja se você já ensinou o Joe (Início › Ensine o Joe) e se o piloto automático está ligado na conversa.')}</div>}
    {respondeu && <><p className="wa-porque">A partir de agora {gen('joe', 'ele atende sozinho', 'ela atende sozinha')}, 24 horas por dia, mesmo com este app fechado.</p><button className="btn primary wa-ligar" onClick={() => { onFim(); window.location.hash = '#/'; }}>Ir para o início</button></>}
  </>;
}

/** Depois de conectado: como está a saúde do número, quanto já usou do mês e o que o Joe faz para proteger a conta. */
function CentralWhatsapp({ sit, atualizar, onRefazer }: { sit: SituacaoWhats; atualizar: () => Promise<void>; onRefazer: () => void }) {
  const [exame, setExame] = useState<Etapa[] | null>(null);
  const [vendo, setVendo] = useState(false);
  const examinar = useCallback(async () => {
    setVendo(true);
    try { setExame((await cApi<{ etapas: Etapa[] }>('/api/whatsapp/diagnostico')).etapas); await atualizar(); }
    catch (e) { toast.err(msgErro(e)); }
    finally { setVendo(false); }
  }, [atualizar]);
  useEffect(() => { void examinar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { entregues, gratis, cobradas } = sit.mes;
  const pct = Math.min(100, (entregues / gratis) * 100);
  const ruim = exame?.some((e) => e.estado === 'erro') || !!sit.alerta;
  return (
    <div className="wa-central">
      <section className={cls('wa-heroi', ruim && 'ruim')}>
        <AgentAvatar id="joe" size={64} />
        <div className="grow" style={{ minWidth: 0 }}><h2>{ruim ? nm('O Joe precisa de um ajuste') : nm('O Joe está no ar')}</h2><p>{sit.numero}{sit.nome ? ` · ${sit.nome}` : ''}</p></div>
        {!ruim && <span className="pc-ponto" aria-hidden />}
      </section>
      {sit.alerta && <div className="wa-dica aviso"><b>{sit.alerta.titulo}</b><br />{sit.alerta.texto}<div className="row mt8" style={{ gap: 8 }}><button className="btn primary sm" onClick={onRefazer}>Conectar de novo</button><button className="btn ghost sm" onClick={async () => { try { await cApi('/api/whatsapp/alerta/ok', { method: 'POST' }); await atualizar(); } catch (e) { toast.err(msgErro(e)); } }}>Já resolvi</button></div></div>}
      <section className="wa-caixa esq">
        <div className="row between"><b>Respostas grátis deste mês</b><b className="wa-num">{entregues.toLocaleString('pt-BR')} <span className="muted small">de {gratis.toLocaleString('pt-BR')}</span></b></div>
        <div className={cls('wa-medidor', pct >= 80 && 'cheio')} role="progressbar" aria-valuemin={0} aria-valuemax={gratis} aria-valuenow={entregues}><span style={{ width: `${pct}%` }} /></div>
        <p className="xsmall muted">{cobradas > 0 ? `${cobradas.toLocaleString('pt-BR')} já foram cobradas pela Meta, direto na sua conta de lá.` : 'Depois de 1.000, a Meta cobra alguns centavos por resposta, direto no cartão da sua conta de lá.'} Mensagem que você recebe nunca é cobrada.</p>
      </section>
      <section className="wa-caixa esq">
        <div className="row between"><b>Exame da conexão</b><button className="btn soft sm" onClick={examinar} disabled={vendo}>{vendo ? <Espera id="wa-exame" segundos={5} texto="Examinando" curto /> : <><RefreshCw size={14} /> Examinar</>}</button></div>
        {exame ? <Luzes etapas={exame} /> : <p className="small muted">Conferindo com a Meta…</p>}
      </section>
      <section className="wa-caixa esq">
        <b className="row" style={{ gap: 8 }}><ShieldCheck size={18} color="var(--good)" />{nm(" Como o Joe protege o seu número")}</b>
        <ul className="wa-protege">
          <li>Só fala com quem chamou primeiro. Nunca manda mensagem em massa.</li>
          <li>Só responde dentro das 24 horas que a Meta permite.</li>
          <li>Se o cliente pedir para parar, {gen('joe', 'ele', 'ela')} para.</li>
          <li>Se a reputação do número cair, {gen('joe', 'ele', 'ela')} deixa de puxar conversa e te avisa.</li>
        </ul>
        <p className="xsmall muted">Tudo passa pela API oficial da Meta. Quem decide sobre a conta é sempre a Meta, então respeite as regras dela também.</p>
      </section>
      <button className="btn ghost sm" style={{ alignSelf: 'center' }} onClick={onRefazer}>Trocar o número ou os códigos</button>
    </div>
  );
}
