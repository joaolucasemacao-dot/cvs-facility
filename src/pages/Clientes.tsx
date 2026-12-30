// Painel da revenda: cada cliente recebe um link para instalar o app com só os agentes contratados.
// O cliente usa a chave do Claude do SEU servidor (o gasto aparece aqui) e conecta o WhatsApp/Instagram dele.
import { copiarTexto } from '../lib/copiar';
import { CarrosselDe, Divulgar, EditarResumo, EscolherFerramentas, ResumoEmpresa, type PerfilResumo } from './clientes/Divulgar';
import { PedidosDeSite, VENDA, VenderEndereco, type SiteDoCliente, type VendaSite } from './clientes/Sites';
import { FERRAMENTAS, FERRAMENTA_IDS, type FerramentaId } from '../lib/ferramentas';
import { Espera } from '../components/Espera';
import { n as nm } from '../lib/nomes';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, ChevronDown, Copy, ExternalLink, Link2, MessageCircle, Plus, QrCode, RefreshCw, Power, Users } from 'lucide-react';
import { AGENTS, AGENT_ORDER, nomesCom, type AgentId } from '../agents/registry';
import { soltarConfete } from '../components/Confete';
import { AgentAvatar } from '../components/AgentAvatar';
import { testKey } from '../lib/ai';
import { Empty, Field, Modal, toast, confirmDialog } from '../components/ui';
import { cApi, connectorConf, refreshConnector } from '../services/connector';
import { cls } from '../lib/util';
import { custoUS } from '../lib/consumo';
import { creditosDe, creditosDoCliente, GASTO_MEDIO, MARGEM_PADRAO, nivelDe, numero, type Saldo } from '../lib/creditos';

interface Cliente {
  id: string; nome: string; agentes: AgentId[]; ativo: boolean; criadoEm: string; link: string | null; empresa: string; conversas: number;
  instalar: string; usuario: string; senha: string; telefone: string; versao: number; revivido?: boolean; custoUS: number; margem: number; extraUS: number; extraMes: string; saldo: Saldo | null; pedido: { em: string; recado: string } | null;
  ferramentas: FerramentaId[]; perfil: PerfilResumo; site?: SiteDoCliente;
  canais: { whatsapp: boolean; instagram: boolean };
  consumo: { chamadas: number; porModelo: { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number }[] };
}

const cotacao = () => Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5') || 5.5;
const gastoMes = (c: Cliente) => c.consumo.porModelo.reduce((a, r) => a + custoUS(r), 0);
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const nomeDe = (c: Pick<Cliente, 'agentes'>) => nomesCom(AGENT_ORDER.filter((a) => c.agentes.includes(a)), false);
const conta = (c: Cliente) => [c.agentes.includes('joe') && 'WhatsApp', c.agentes.includes('mac') && 'Instagram'].filter(Boolean).join(' e ');
const mensagem = (c: Cliente) => `Olá! O seu aplicativo com ${nomesCom(AGENT_ORDER.filter((a) => c.agentes.includes(a)))} está pronto. 🎉\n\n1) Abra este link no celular:\n${c.instalar}\n\n2) Toque em "Instalar" (no iPhone: abra no Safari › Compartilhar › Adicionar à Tela de Início).\n\n3) Abra o app instalado e entre com:\nUsuário: ${c.usuario}\nSenha: ${c.senha}\n\n4) Conte por áudio como a sua empresa funciona${conta(c) ? ` e conecte o seu ${conta(c)}` : ''}. O app mostra o caminho.`;
/** o que cada agente faz, em poucas palavras, para escolher rápido */
const FAZ: Record<AgentId, string> = { joe: 'Atende e vende no WhatsApp', mac: 'Cria artes e posts', hamilton: 'Emite notas fiscais', finn: 'Cuida do dinheiro', op: 'Agenda e tarefas', harvey: 'Contratos', sherlock: 'Contratação e equipe' };
const COMBOS: { nome: string; agentes: AgentId[] }[] = [{ nome: nm('Só o Joe'), agentes: ['joe'] }, { nome: nm('Joe + Jesse'), agentes: ['joe', 'mac'] }, { nome: 'Todos', agentes: [...AGENT_ORDER] }];
const sugerir = (n: string) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20);
// servidor de demonstração (plano grátis) esquece tudo quando dorme: este aparelho lembra e devolve
const LEMBRA = 'cvs-demo-clientes';
type Lembrado = Pick<Cliente, 'id' | 'nome' | 'agentes' | 'usuario' | 'senha' | 'telefone' | 'versao' | 'ativo' | 'custoUS' | 'margem' | 'extraUS' | 'extraMes' | 'ferramentas' | 'perfil' | 'site'>;
/** abre a conversa direto com o cliente quando o número foi informado; sem número, o WhatsApp pergunta para quem */
const zap = (c: Cliente) => `https://wa.me/${c.telefone || ''}?text=${encodeURIComponent(mensagem(c))}`;
const mostrarTel = (t: string) => t.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
const lembrados = (): Lembrado[] => { try { return JSON.parse(localStorage.getItem(LEMBRA) || '[]') as Lembrado[]; } catch { return []; } };
const lembrar = (l: Cliente[]) => { try { localStorage.setItem(LEMBRA, JSON.stringify(l.map(({ id, nome, agentes, usuario, senha, telefone, versao, ativo, custoUS, margem, extraUS, extraMes, ferramentas, perfil, site }) => ({ id, nome, agentes, usuario, senha, telefone, versao, ativo, custoUS, margem, extraUS, extraMes, ferramentas, perfil, site })))); } catch { /* sem espaço */ } };

function EscolherAgentes({ valor, onChange }: { valor: AgentId[]; onChange: (v: AgentId[]) => void }) {
  const igual = (x: AgentId[]) => x.length === valor.length && x.every((a) => valor.includes(a));
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>{COMBOS.map((c) => <button type="button" key={c.nome} className={cls('chip combo', igual(c.agentes) && 'sim')} onClick={() => onChange(c.agentes)}>{c.nome}</button>)}</div>
      <div className="pv-agentes">
        {AGENT_ORDER.map((a) => {
          const on = valor.includes(a);
          return (
            <label key={a} className={cls('pv-agente', on && 'sim')} style={{ ['--cor' as string]: AGENTS[a].color, ['--suave' as string]: AGENTS[a].soft }}>
              <input type="checkbox" checked={on} onChange={() => onChange(on ? valor.filter((x) => x !== a) : AGENT_ORDER.filter((x) => x === a || valor.includes(x)))} aria-label={AGENTS[a].name} />
              <span className="pv-check" aria-hidden>{on && <Check size={14} />}</span>
              <AgentAvatar id={a} size={58} />
              <b>{AGENTS[a].name}</b><small>{FAZ[a]}</small>
            </label>
          );
        })}
      </div>
    </div>
  );
}

const lerUS = (v: string) => Math.min(5000, Math.max(0, Number(v.replace(',', '.').replace(/[^\d.]/g, '')) || 0));
/** quanto a revenda paga por mês → quantos créditos o cliente recebe, com a conta aberta */
function EscolherCreditos({ us, margem, onUs, onMargem }: { us: string; margem: number; onUs: (v: string) => void; onMargem: (v: number) => void }) {
  const v = lerUS(us), dele = creditosDoCliente(v, margem);
  return (
    <div className="cr-escolha">
      <div className="row wrap" style={{ gap: 8 }}>{['5', '10', '20', '50'].map((x) => <button type="button" key={x} className={cls('chip combo', us === x && 'sim')} onClick={() => onUs(x)}>US$ {x}</button>)}<button type="button" className={cls('chip combo', !v && 'sim')} onClick={() => onUs('')}>Sem limite</button></div>
      <label className="cr-campo"><span>US$</span><input inputMode="decimal" value={us} onChange={(e) => onUs(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" aria-label="Quanto você paga por mês em dólar" /><small>por mês</small></label>
      {v > 0 ? <>
        <div className="cr-conta">
          <div><small>Você paga</small><b>{numero(creditosDe(v))}</b><small>créditos (cerca de {brl(v * cotacao())})</small></div>
          <span aria-hidden>→</span>
          <div className="dele"><small>O cliente recebe</small><b>{numero(dele)}</b><small>créditos por mês</small></div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}><span className="small text2">Sua folga:</span>{[10, 20, 30].map((m) => <button type="button" key={m} className={cls('chip combo', margem === m && 'sim')} onClick={() => onMargem(m)}>{m}%</button>)}</div>
        <p className="small text2">Dá para perto de {numero(dele / GASTO_MEDIO.resposta)} respostas ou {numero(dele / (GASTO_MEDIO.busca + 20))} buscas de clientes. Quando acaba, os agentes dele param e você recebe um aviso.</p>
      </> : <p className="small text2">Sem limite, o cliente usa à vontade e a conta é sua.</p>}
    </div>
  );
}

/** link, usuário e senha, cada um com o seu botão de copiar */
function Acesso({ c, copiar }: { c: Cliente; copiar: (t: string, ok?: string) => void }) {
  const linhas: [string, string, string][] = [['Link para baixar', c.instalar, 'Link copiado.'], ['Usuário', c.usuario, 'Usuário copiado.'], ['Senha', c.senha || '', 'Senha copiada.']];
  return (
    <div className="pv-acesso">
      {linhas.map(([n, v, ok]) => <button type="button" key={n} onClick={() => (v ? copiar(v, ok) : toast.err('Gere uma senha nova para este cliente.'))}><span><small>{n}</small><b className={cls(v.startsWith('http') && 'ellipsis')}>{v || '(gere uma senha nova)'}</b></span><Copy size={16} aria-label="Copiar" /></button>)}
    </div>
  );
}

function Qr({ texto }: { texto: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { void QRCode.toDataURL(texto, { margin: 1, width: 240 }).then(setSrc); }, [texto]);
  return src ? <img src={src} alt="QR code do link de instalação" width={240} height={240} style={{ display: 'block', margin: '0 auto' }} /> : null;
}

// na demonstração o servidor esquece a chave quando dorme: este aparelho devolve ao abrir o painel
const CHAVE = 'cvs-demo-chave';
const ligarChave = (k: string) => cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { ANTHROPIC_API_KEY: k } }) });

/** Liga a inteligência de todos os clientes: cola a chave, testa de verdade e guarda no servidor. */
function LigarInteligencia({ demo, ondeChave, copiar, onLigada }: { demo: boolean; ondeChave?: string; copiar: (t: string, ok?: string) => void; onLigada: () => void }) {
  const [chave, setChave] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const ligar = async () => {
    const k = chave.trim();
    if (!/^sk-ant-/.test(k)) return setMsg('A chave começa com sk-ant-. Copie de novo, inteira.');
    setBusy(true); setMsg('');
    try {
      const r = await testKey(k);
      if (!r.ok) return setMsg(r.message);
      await ligarChave(k);
      if (demo) { try { localStorage.setItem(CHAVE, k); } catch { /* sem espaço */ } }
      setChave(''); toast.ok('Inteligência ligada para todos os clientes!'); onLigada();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <details className="cerebro muse" open><summary><span aria-hidden>🧠</span><span className="grow"><b>Falta só a sua chave do Claude</b><small>Com ela, tudo pensa de verdade. É uma vez só</small></span></summary><div>
      <p>Hoje os agentes estão no <b>modo básico</b>: só respondem com o que está na ficha. Com a sua chave do Claude eles pensam de verdade, em todos os clientes.</p>
      <ol>
        <li>Entre em <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>, coloque crédito em <b>Billing</b> e crie uma chave.</li>
        <li>Cole a chave aqui e toque em <b>Ligar</b>.</li>
      </ol>
      <form className="cerebro-chave" onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
        <input className="input" type="password" autoComplete="off" placeholder="sk-ant-…" aria-label="Chave do Claude" value={chave} onChange={(e) => setChave(e.target.value)} />
        <button className="btn primary" disabled={busy || !chave.trim()}>{busy ? <Espera id="ligar-ia" segundos={6} texto="Testando" curto /> : 'Ligar'}</button>
      </form>
      {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
      <details><summary className="small">O plano Pro ou Max do Claude serve?</summary><p className="small">Não para os apps dos clientes. A Anthropic só permite o plano para uso pessoal; produto vendido usa a chave, paga pelo que gastar.</p></details>
      {demo && <details><summary className="small">Deixar ligada para sempre, mesmo quando o servidor grátis dormir</summary><p className="small">{ondeChave ? <><a href={ondeChave} target="_blank" rel="noreferrer">Abra esta página do Render</a>, toque em <b>Add Environment Variable</b>, em Key escreva </> : <>Nas variáveis do servidor, crie </>}<button type="button" className="copiavel" onClick={() => copiar('ANTHROPIC_API_KEY', 'Nome copiado.')}>ANTHROPIC_API_KEY</button>, em Value cole a chave e salve.</p></details>}
    </div></details>
  );
}

interface Muse { chave: boolean; semCobranca: boolean; link: string; modelo: string }
/** Imagens da Jesse: a chave do Muse, o cartão na Meta e um teste que cria uma imagem de verdade. */
function LigarMuse({ onLigado }: { onLigado: () => void }) {
  const [m, setM] = useState<Muse | null>(null), [chave, setChave] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [img, setImg] = useState('');
  useEffect(() => { void cApi<Muse>('/api/muse').then(setM).catch(() => undefined); }, []);
  const testar = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await cApi<Muse & { ok: boolean; imagem?: { mime: string; data: string } }>('/api/muse/testar', { method: 'POST' });
      setM(r);
      if (r.ok && r.imagem) { setImg(`data:${r.imagem.mime};base64,${r.imagem.data}`); toast.ok('O Muse está funcionando!'); onLigado(); } else setMsg('A chave está certa. Falta só o cartão na sua conta da Meta.');
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const guardar = async () => {
    const k = chave.trim(); setBusy(true); setMsg('');
    try { await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { MUSE_API_KEY: k } }) }); setChave(''); await testar(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };
  if (!m) return null;
  return (
    <details className={cls('cerebro muse', img && 'ligado')} open={!!img || !!msg || m.semCobranca || undefined}><summary><span aria-hidden>🎨</span><span className="grow"><b>Imagens da Jesse (Muse)</b><small>{img ? 'Funcionando' : !m.chave ? 'Falta a chave' : m.semCobranca ? 'Falta o cartão na Meta' : 'Chave guardada. Toque para testar'}</small></span></summary>
      <div className="col" style={{ gap: 12 }}>
        {img && <img src={img} alt="Imagem criada agora pelo Muse" className="muse-foto" />}
        <p>O Muse é da Meta e não vende pacote de créditos: você cadastra um cartão e paga só o que usar, <b>US$ 0,01 por imagem</b>. Uma conta só serve para todos os seus clientes.</p>
        <ol>
          <li>Abra a <a href={m.link} target="_blank" rel="noreferrer">página de cobrança da Meta</a> e toque em <b>Add payment method</b>.</li>
          <li>Coloque o cartão, toque em <b>Save</b>, preencha o seu nome e endereço e toque em <b>Save</b> de novo.</li>
          <li>Na mesma página, em <b>Spend Limits</b>, escolha um valor para receber aviso por e-mail.</li>
          <li>Volte aqui e toque em <b>Criar uma imagem de teste</b>.</li>
        </ol>
        {!m.chave && <form className="cerebro-chave" onSubmit={(e) => { e.preventDefault(); void guardar(); }}><input className="input" type="password" autoComplete="off" placeholder="LLM…" aria-label="Chave do Muse" value={chave} onChange={(e) => setChave(e.target.value)} /><button className="btn primary" disabled={busy || chave.trim().length < 20}>Guardar</button></form>}
        {busy ? <Espera id="muse-teste" segundos={25} texto="Criando a imagem de teste" className="colada" /> : m.chave && <><a className="btn soft grande" href={m.link} target="_blank" rel="noreferrer">Cadastrar o cartão na Meta</a><button type="button" className="btn primary grande" onClick={() => void testar()}>Criar uma imagem de teste</button></>}
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
      </div>
    </details>
  );
}

const GOOGLE = 'cvs-demo-google';
/** "Entrar com o Google" dos clientes: o dono da revenda cria a chave uma vez e todos enviam pelo próprio Gmail. */
function LigarGoogle({ demo, ondeChave, copiar }: { demo: boolean; ondeChave?: string; copiar: (t: string, ok?: string) => void }) {
  const [g, setG] = useState<{ pronto: boolean; volta: string } | null>(null), [id, setId] = useState(''), [chave, setChave] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [ok, setOk] = useState(false);
  const mandar = (v: { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string }) => cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: v }) });
  useEffect(() => { void (async () => {
    let x = await cApi<{ pronto: boolean; volta: string }>('/api/google');
    const k = localStorage.getItem(GOOGLE);
    if (!x.pronto && k) { await mandar(JSON.parse(k)); x = await cApi('/api/google'); } // o servidor grátis esquece quando dorme
    setG(x);
  })().catch(() => undefined); }, []);
  const ligar = async () => {
    setBusy(true); setMsg('');
    const v = { GOOGLE_CLIENT_ID: id.trim(), GOOGLE_CLIENT_SECRET: chave.trim() };
    try {
      await mandar(v); await cApi('/api/google/testar', { method: 'POST' });
      if (demo) { try { localStorage.setItem(GOOGLE, JSON.stringify(v)); } catch { /* sem espaço */ } }
      setG(await cApi('/api/google')); setOk(true); setId(''); setChave(''); toast.ok('Envio automático ligado para todos os clientes!');
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  if (!g) return null;
  const abrir = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return (
    <details className={cls('cerebro muse', g.pronto && 'ligado')} open={!!msg || undefined}><summary><span aria-hidden>✉️</span><span className="grow"><b>Envio automático pelo Gmail</b><small>{g.pronto ? 'Funcionando para todos os clientes' : 'Falta ligar: leva uns 10 minutos, uma vez só'}</small></span></summary>
      <div className="col" style={{ gap: 12 }}>
        <p>Com isto, o cliente toca em <b>Entrar com o Google</b> e a prospecção envia todas as mensagens sozinha. O Google não cobra por isso.</p>
        {(!g.pronto || !ok) && <><ol>
          <li>{abrir('https://console.cloud.google.com/projectcreate', 'Crie um projeto no Google')} com o nome <b>CVS Facility</b>.</li>
          <li>{abrir('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Abra a Gmail API')} e toque em <b>Ativar</b>.</li>
          <li>{abrir('https://console.cloud.google.com/auth/overview', 'Abra a tela de permissão')}, toque em <b>Começar</b>, escreva o nome do app e o seu e-mail e escolha <b>Externo</b>. Depois, em {abrir('https://console.cloud.google.com/auth/audience', 'Público-alvo')}, toque em <b>Publicar app</b>. Sem isso, o Gmail desliga a cada 7 dias.</li>
          <li>{abrir('https://console.cloud.google.com/auth/clients', 'Abra Clientes')}, toque em <b>Criar cliente</b>, escolha <b>Aplicativo da Web</b> e, em <b>URIs de redirecionamento autorizados</b>, cole este endereço:<br /><button type="button" className="copiavel" onClick={() => copiar(g.volta, 'Endereço copiado.')}>{g.volta || 'o servidor ainda não tem endereço público'}</button></li>
          <li>Toque em <b>Criar</b> e cole aqui o <b>ID do cliente</b> e a <b>Chave secreta</b>.</li>
        </ol>
        <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
          <input className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="….apps.googleusercontent.com" aria-label="ID do cliente do Google" value={id} onChange={(e) => setId(e.target.value)} />
          <input className="input" type="password" autoComplete="off" placeholder="GOCSPX-…" aria-label="Chave secreta do Google" value={chave} onChange={(e) => setChave(e.target.value)} />
          <button className="btn primary grande" disabled={busy || !id.trim() || !chave.trim()}>{busy ? <Espera id="google" segundos={4} texto="Testando" curto /> : g.pronto ? 'Trocar a chave' : 'Testar e ligar'}</button>
        </form></>}
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
        <details><summary className="small">O cliente vai ver um aviso do Google?</summary><p className="small">Sim, no começo: “O Google não verificou este app”. Ele toca em <b>Avançado</b> e <b>Acessar</b>. Nessa fase o Google aceita até 100 contas. Quando você tiver mais clientes, peça a verificação em {abrir('https://console.cloud.google.com/auth/verification', 'Central de verificação')}: o aviso e o limite somem.</p></details>
        {demo && <details><summary className="small">Deixar ligado para sempre, mesmo quando o servidor grátis dormir</summary><p className="small">{ondeChave ? <>{abrir(ondeChave, 'Abra esta página do Render')} e crie </> : <>Nas variáveis do servidor, crie </>}<button type="button" className="copiavel" onClick={() => copiar('GOOGLE_CLIENT_ID', 'Nome copiado.')}>GOOGLE_CLIENT_ID</button> e <button type="button" className="copiavel" onClick={() => copiar('GOOGLE_CLIENT_SECRET', 'Nome copiado.')}>GOOGLE_CLIENT_SECRET</button> com os mesmos valores. No servidor grátis o cliente precisa entrar de novo no Google quando ele reinicia; no pago, não.</p></details>}
      </div>
    </details>
  );
}

export function ClientesPage() {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [info, setInfo] = useState<{ ia: boolean; publico: boolean; ondeChave?: string; ondeSite?: string; host?: string; venda?: VendaSite } | null>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState('');
  const [usuario, setUsuario] = useState('');
  const [telefone, setTelefone] = useState('');
  const [demora, setDemora] = useState(false);
  const [demo, setDemo] = useState(false);
  const [abertos, setAbertos] = useState<string[]>([]);
  const [agentes, setAgentes] = useState<AgentId[]>(['joe']);
  const [ferr, setFerr] = useState<FerramentaId[]>([...FERRAMENTA_IDS]);
  const [resumo, setResumo] = useState<Cliente | null>(null), [carr, setCarr] = useState<Cliente | null>(null);
  const [us, setUs] = useState('20');
  const [margem, setMargem] = useState(MARGEM_PADRAO);
  const [usEd, setUsEd] = useState('');
  const [mais, setMais] = useState<Cliente | null>(null);
  const [usMais, setUsMais] = useState('5');
  const abrirEdicao = (c: Cliente) => { setEditar({ ...c }); setUsEd(c.custoUS ? String(c.custoUS).replace('.', ',') : ''); };
  const darMais = async (c: Cliente, valor: number) => {
    try { if (demo) await carregar(); await cApi(`/api/clientes/${c.id}/creditos`, { method: 'POST', body: JSON.stringify({ us: valor }) }); await carregar(); setMais(null); if (valor) { toast.ok(`${c.nome} recebeu mais ${numero(creditosDoCliente(valor, c.margem))} créditos.`); soltarConfete(50); } } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); }
  };
  const [editar, setEditar] = useState<Cliente | null>(null);
  const [qr, setQr] = useState<Cliente | null>(null);
  const [busy, setBusy] = useState(false);

  const carregar = async () => {
    try {
      let r = await cApi<{ clientes: Cliente[]; ia: boolean; publico: boolean; demo?: boolean; ondeChave?: string; ondeSite?: string; host?: string; venda?: VendaSite }>('/api/clientes');
      if (r.demo) {
        const sumiram = lembrados().filter((x) => x.senha && !r.clientes.some((c) => c.id === x.id && !c.revivido));
        const k = localStorage.getItem(CHAVE);
        if (!r.ia && k) { await ligarChave(k).catch(() => undefined); r = await cApi('/api/clientes'); }
        const venda = !r.venda?.pix && localStorage.getItem(VENDA);
        if (sumiram.length || venda) { await cApi('/api/clientes/restaurar', { method: 'POST', body: JSON.stringify({ clientes: sumiram, ...(venda ? { venda: JSON.parse(venda) } : {}) }) }); r = await cApi('/api/clientes'); }
        lembrar(r.clientes);
      }
      setDemo(!!r.demo);
      setLista(r.clientes); setInfo({ ia: r.ia, publico: r.publico, ondeChave: r.ondeChave, ondeSite: r.ondeSite, host: r.host, venda: r.venda }); setErro(''); }
    catch (e) { setErro(e instanceof Error ? e.message : String(e)); setLista([]); }
  };
  useEffect(() => {
    if (!connectorConf()) return;
    const t = setTimeout(() => setDemora(true), 4000);
    void carregar().finally(() => clearTimeout(t));
    return () => clearTimeout(t);
  }, []);

  if (!connectorConf()) return (
    <div className="page"><div className="topbar"><div><h1>Clientes</h1></div></div>
      <Empty icon={<Users size={24} />} title="Conecte o seu servidor primeiro" text="Os clientes ficam no seu servidor (CVS Connector) e usam a sua chave do Claude. Conecte em Conexões › Servidor da empresa." action={<a className="btn primary" href="#/integracoes">Ir para Conexões</a>} />
    </div>
  );

  const criar = async () => {
    if (!nome.trim()) return toast.err('Dê um nome ao cliente.');
    if (!agentes.length) return toast.err('Escolha pelo menos um agente.');
    setBusy(true);
    try {
      const c = await cApi<Cliente>('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: nome.trim(), agentes, ferramentas: ferr, usuario: usuario.trim() || undefined, telefone: telefone.trim() || undefined, custoUS: lerUS(us), margem }) });
      setNovo(false); setNome(''); setUsuario(''); setTelefone(''); setAgentes(['joe']); setFerr([...FERRAMENTA_IDS]); setUs('20'); setMargem(MARGEM_PADRAO);
      await carregar();
      setQr(c);
      soltarConfete(80);
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const salvar = async (c: Cliente, p: Partial<Pick<Cliente, 'agentes' | 'ativo' | 'nome' | 'telefone' | 'custoUS' | 'margem' | 'ferramentas'>>): Promise<boolean> => {
    try {
      if (demo) await carregar(); // se o servidor grátis dormiu, os clientes voltam antes de mudar
      await cApi(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify(p) }); await carregar(); toast.ok('Salvo. Vale na hora no app do cliente.'); return true;
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); return false; }
  };
  const copiar = async (t: string, ok = 'Link copiado.') => { try { await copiarTexto(t); toast.ok(ok); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };

  const ativos = (lista ?? []).filter((c) => c.ativo);
  const gastoTotal = ativos.reduce((t, c) => t + gastoMes(c) * cotacao(), 0);
  return (
    <div className="page painel-vendas">
      <section className="pv-topo">
        <div className="grow" style={{ minWidth: 0 }}>
          <h1>Seus clientes</h1>
          <p>Escolha o que cada cliente pagou. O link, o usuário e a senha saem na hora.</p>
          <button className="btn white" onClick={() => setNovo(true)}><Plus size={18} /> Criar app de um cliente</button>
        </div>
        <div className="pilha grande" aria-hidden>{(['joe', 'mac', 'hamilton'] as AgentId[]).map((a) => <span key={a}><AgentAvatar id={a} size={72} light /></span>)}</div>
      </section>
      {!!lista?.length && <div className="pc-numeros">
        <div><span className="pc-emoji">🤝</span><span className="pc-n">{ativos.length}</span><span>clientes ativos</span></div>
        <div><span className="pc-emoji">📲</span><span className="pc-n">{ativos.filter((c) => c.canais.whatsapp).length}</span><span>com WhatsApp ligado</span></div>
        <div><span className="pc-emoji">🧠</span><span className="pc-n pv-dinheiro">{brl(gastoTotal)}</span><span>gasto de IA no mês</span></div>
      </div>}
      {info && (info.ia
        ? <div className="cerebro ligado"><span aria-hidden>🧠</span><div className="grow"><b>Inteligência ligada</b><p>Os agentes de todos os seus clientes já pensam e respondem com a sua conta do Claude.</p></div></div>
        : <LigarInteligencia demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} onLigada={() => void carregar()} />)}
      {!!lista?.length && info && <PedidosDeSite lista={lista} onde={info.ondeSite ?? ''} host={info.host ?? ''} copiar={(t, ok) => void copiar(t, ok)} onMudou={carregar} />}
      {!!lista?.length && <Divulgar demo={demo} lista={lista} onMudou={() => void carregar()} />}
      {demo && <details className="pv-aviso"><summary>🧪 Este é o servidor de demonstração (grátis)</summary><p>Os links abrem e instalam de verdade. Quando ninguém usa, ele dorme: a primeira abertura pode levar cerca de um minuto e as conversas são apagadas. Os acessos deste painel voltam sozinhos quando você o abre. Para entregar a clientes de verdade, use o plano pago do Render.</p></details>}
      {info && !info.publico && <div className="banner mt8">O servidor não sabe o próprio endereço público (PUBLIC_URL). No Render isso é automático; aqui o link usa o endereço que você está acessando.</div>}
      {erro && <div className="banner bad mt8">{erro}</div>}
      {lista === null ? <div className="col mt24" style={{ alignItems: 'center', gap: 10 }}><Espera key={String(demora)} id={demora ? 'acordar' : 'clientes'} segundos={demora ? 50 : 3} texto={demora ? 'Acordando o servidor' : 'Abrindo os seus clientes'} />{demora && <p className="small text2" style={{ textAlign: 'center' }}>Isso só acontece na primeira vez do dia.</p>}</div> : !lista.length ? (
        <Empty icon={<Users size={24} />} title="Nenhum cliente ainda" text="Crie o primeiro: escolha o que ele pagou e o link sai na hora." action={<button className="btn primary" onClick={() => setNovo(true)}>Criar cliente</button>} />
      ) : (
        <div className="col mt16" style={{ gap: 12 }}>
          {lista.map((c) => (
            <article key={c.id} className={cls('pv-cliente', !c.ativo && 'pausado')}>
              <div className="row pv-cab" style={{ gap: 12 }}>
                <div className="pilha">{AGENT_ORDER.filter((a) => c.agentes.includes(a)).slice(0, 4).map((a) => <span key={a} title={AGENTS[a].name}><AgentAvatar id={a} size={44} /></span>)}</div>
                <div className="grow" style={{ minWidth: 0 }}><h2 className="ellipsis">{c.nome}</h2><span className="small text2">{nomeDe(c)}</span></div>
                <span className={cls('chip', c.ativo ? 'good' : 'bad')}>{c.ativo ? 'ativo' : 'suspenso'}</span>
              </div>
              <ResumoEmpresa c={c} onEditar={() => setResumo(c)} />
              {c.ativo && c.pedido && <div className="cr-pedido"><span aria-hidden>📨</span><span className="grow"><b>Pediu mais créditos</b>{c.pedido.recado && <small>“{c.pedido.recado}”</small>}</span><button className="btn primary verde sm" onClick={() => { setUsMais('5'); setMais(c); }}>Ver</button></div>}
              {c.ativo && c.saldo && <button type="button" className={cls('cr-mini', nivelDe(c.saldo))} onClick={() => { setUsMais('5'); setMais(c); }}><span className="cr-raio" aria-hidden>⚡</span><span className="grow"><b>{numero(c.saldo.restam)} de {numero(c.saldo.total)} créditos</b><span className="wa-medidor"><span style={{ width: `${Math.max(2, (c.saldo.restam / c.saldo.total) * 100)}%` }} /></span></span><em>Dar mais</em></button>}
              {c.ativo && <>
                <div className="pv-botoes">
                  <a className="btn primary verde" href={zap(c)} target="_blank" rel="noreferrer"><MessageCircle size={17} /> Enviar acesso</a>
                  <button className="btn soft" onClick={() => setCarr(c)}>🎠 Carrossel</button>
                </div>
              </>}
              <button type="button" className="pv-mais" aria-expanded={abertos.includes(c.id)} onClick={() => setAbertos((x) => (x.includes(c.id) ? x.filter((i) => i !== c.id) : [...x, c.id]))}><span>{c.canais.whatsapp ? '🟢 WhatsApp ligado' : c.agentes.includes('joe') ? '⚪ WhatsApp ainda não ligado' : `${c.consumo.chamadas} respostas no mês`} · {brl(gastoMes(c) * cotacao())} de IA</span><ChevronDown size={18} className={cls(abertos.includes(c.id) && 'virado')} /></button>
              {abertos.includes(c.id) && <div className="col" style={{ gap: 12 }}>
                <p className="small text2">{c.consumo.chamadas} respostas e {c.conversas} conversas neste mês.{c.empresa && c.empresa !== c.nome ? ` No app: ${c.empresa}.` : ''}{c.agentes.includes('mac') ? ` Instagram ${c.canais.instagram ? 'ligado' : 'ainda não ligado'}.` : ''}{` Gasto real: ${brl(gastoMes(c) * cotacao())}.`}</p>
                {c.site?.dominio?.estado === 'noar' && <p className="small text2">🌐 Site em <a href={`https://${c.site.dominio.nome}`} target="_blank" rel="noreferrer">{c.site.dominio.nome}</a>.</p>}
                {c.ferramentas.length > 0 && <p className="small text2">Ferramentas: {FERRAMENTAS.filter((f) => c.ferramentas.includes(f.id)).map((f) => `${f.emoji} ${f.nome}`).join(', ')}.</p>}
                <div className="row wrap" style={{ gap: 8 }}>
                  {c.ativo && <button className="btn ghost sm" onClick={() => setQr(c)}><QrCode size={14} /> Link e senha</button>}
                  <button className="btn ghost sm" onClick={() => abrirEdicao(c)}><Users size={14} /> Editar cliente</button>
                  {c.ativo && <button className="btn ghost sm" onClick={async () => { if (await confirmDialog('Gerar uma senha nova? A senha antiga para de funcionar e os aparelhos do cliente pedem para entrar de novo (os dados dele continuam).')) { try { if (demo) await carregar(); const novoAcesso = await cApi<Cliente>(`/api/clientes/${c.id}/nova-senha`, { method: 'POST' }); await carregar(); setQr(novoAcesso); toast.ok('Senha nova gerada. Envie para o cliente.'); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } } }}><RefreshCw size={14} /> Senha nova</button>}
                  <button className="btn ghost sm" onClick={async () => { if (c.ativo ? await confirmDialog(`Suspender ${c.nome}? O app dele para de funcionar até você reativar (os dados ficam guardados).`) : true) await salvar(c, { ativo: !c.ativo }); }}><Power size={14} /> {c.ativo ? 'Suspender' : 'Reativar'}</button>
                </div>
              </div>}
            </article>
          ))}
        </div>
      )}

      {info && <section className="col mt24" style={{ gap: 12 }}><h2 className="fe-titulo">Suas ligações</h2>
        {info.venda && <VenderEndereco key={info.venda.pix + info.venda.preco} venda={info.venda} demo={demo} onMudou={carregar} />}
        <LigarGoogle demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} />
        <LigarMuse onLigado={() => void refreshConnector().catch(() => undefined)} />
      </section>}
      {resumo && <EditarResumo c={resumo} onClose={() => setResumo(null)} onSalvo={() => { setResumo(null); void carregar(); }} />}
      {carr && <CarrosselDe key={carr.id} c={carr} onClose={() => setCarr(null)} onEditar={() => { setResumo(carr); setCarr(null); }} />}

      <Modal open={novo} onClose={() => setNovo(false)} title="Criar app de um cliente"
        footer={<><button className="btn ghost" onClick={() => setNovo(false)}>Cancelar</button><button className="btn primary" disabled={busy} onClick={criar}>{busy ? <Espera id="gerar-link" segundos={3} texto="Gerando" curto /> : <><Link2 size={16} /> Gerar link e senha</>}</button></>}>
        <div className="pv-passo"><span>1</span><b>Quem é o cliente?</b></div>
        <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Pizzaria do Zé" aria-label="Nome do cliente" autoFocus />
        <div className="pv-passo"><span>2</span><b>O que ele pagou?</b></div>
        <EscolherAgentes valor={agentes} onChange={setAgentes} />
        <div className="pv-passo"><span>3</span><b>Quais ferramentas?</b></div>
        <EscolherFerramentas valor={ferr} onChange={setFerr} />
        <div className="pv-passo"><span>4</span><b>Quanto você vai pagar de créditos?</b></div>
        <EscolherCreditos us={us} margem={margem} onUs={setUs} onMargem={setMargem} />
        <div className="pv-passo"><span>5</span><b>WhatsApp dele</b> <small className="muted">opcional</small></div>
        <input className="input" type="tel" inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(13) 99999-0000" aria-label="WhatsApp do cliente" />
        <p className="xsmall muted mt8">Com o número, o botão de enviar abre direto a conversa com ele.</p>
        <div className="pv-passo"><span>6</span><b>Nome de usuário</b> <small className="muted">opcional</small></div>
        <input className="input" value={usuario} onChange={(e) => setUsuario(e.target.value.toLowerCase().replace(/\s+/g, ''))} placeholder={sugerir(nome) || 'pizzariadoze'} aria-label="Nome de usuário" autoCapitalize="none" autoCorrect="off" />
        <p className="xsmall muted mt8">A senha é criada sozinha, fácil de ditar por telefone.</p>
      </Modal>

      <Modal open={!!editar} onClose={() => setEditar(null)} title="Editar cliente"
        footer={<><button className="btn ghost" onClick={() => setEditar(null)}>Cancelar</button><button className="btn primary" onClick={async () => { if (!editar) return; if (!editar.nome.trim()) return toast.err('Dê um nome ao cliente.'); if (!editar.agentes.length) return toast.err('Escolha pelo menos um agente.'); if (await salvar(editar, { nome: editar.nome.trim(), telefone: editar.telefone, ferramentas: editar.ferramentas, agentes: editar.agentes, custoUS: lerUS(usEd), margem: editar.margem })) setEditar(null); }}>Salvar</button></>}>
        {editar && <Field label="Nome do cliente"><input className="input" value={editar.nome} onChange={(e) => setEditar({ ...editar, nome: e.target.value })} /></Field>}
        {editar && <Field label="WhatsApp do cliente (opcional)"><input className="input" type="tel" inputMode="tel" value={mostrarTel(editar.telefone)} placeholder="(13) 99999-0000" onChange={(e) => setEditar({ ...editar, telefone: e.target.value })} /></Field>}
        {editar && <EscolherAgentes valor={editar.agentes} onChange={(v) => setEditar({ ...editar, agentes: v })} />}
        {editar && <div className="field mt16"><span>Ferramentas</span><EscolherFerramentas valor={editar.ferramentas} onChange={(v) => setEditar({ ...editar, ferramentas: v })} /></div>}
        {editar && <Field label="Créditos por mês"><EscolherCreditos us={usEd} margem={editar.margem} onUs={setUsEd} onMargem={(m) => setEditar({ ...editar, margem: m })} /></Field>}
      </Modal>

      <Modal open={!!mais} onClose={() => setMais(null)} title={`Mais créditos para ${mais?.nome ?? ''}`}
        footer={<>{mais?.pedido ? <button className="btn ghost" onClick={() => mais && void darMais(mais, 0)}>Agora não</button> : <button className="btn ghost" onClick={() => setMais(null)}>Cancelar</button>}<button className="btn primary verde" disabled={!lerUS(usMais)} onClick={() => mais && void darMais(mais, lerUS(usMais))}>Dar {numero(creditosDoCliente(lerUS(usMais), mais?.margem))}</button></>}>
        {mais && <div className="col" style={{ gap: 14 }}>
          {mais.saldo && <p className="text2">{mais.saldo.restam ? `Ainda tem ${numero(mais.saldo.restam)} de ${numero(mais.saldo.total)}.` : 'Os créditos acabaram.'} O extra vale só neste mês. Para mudar todo mês, use Editar cliente.</p>}
          <div className="row wrap" style={{ gap: 8 }}>{['2', '5', '10', '20'].map((x) => <button type="button" key={x} className={cls('chip combo', usMais === x && 'sim')} onClick={() => setUsMais(x)}>US$ {x}</button>)}</div>
          <label className="cr-campo"><span>US$</span><input inputMode="decimal" value={usMais} onChange={(e) => setUsMais(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Valor extra em dólar" /><small>= {numero(creditosDoCliente(lerUS(usMais), mais?.margem))} créditos para o cliente</small></label>
        </div>}
      </Modal>

      <Modal open={!!qr} onClose={() => setQr(null)} title={`App de ${qr?.nome ?? ''}`}
        footer={<><button className="btn ghost" onClick={() => qr && copiar(mensagem(qr), 'Mensagem copiada.')}><Copy size={14} /> Copiar tudo</button>{qr && <a className="btn primary verde" href={zap(qr)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Enviar pelo WhatsApp</a>}</>}>
        {qr && <div className="col" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 12 }}><div className="pilha">{AGENT_ORDER.filter((a) => qr.agentes.includes(a)).slice(0, 4).map((a) => <span key={a}><AgentAvatar id={a} size={48} /></span>)}</div><div><b>Pronto para enviar! 🎉</b><div className="small text2">{nomeDe(qr)}</div></div></div>
          <Acesso c={qr} copiar={(t, ok) => void copiar(t, ok)} />
          <a className="btn soft" style={{ justifyContent: 'center' }} href={qr.instalar} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir como o cliente vê</a>
          <details className="wa-mais"><summary>Mostrar QR code</summary><div className="mt12"><Qr texto={qr.instalar} /></div></details>
        </div>}
      </Modal>
    </div>
  );
}
