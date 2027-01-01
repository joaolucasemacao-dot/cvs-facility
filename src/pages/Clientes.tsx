// Painel da revenda: cada cliente recebe um link para instalar o app com só os agentes contratados.
// O cliente usa a chave do Claude do SEU servidor (o gasto aparece aqui) e conecta o WhatsApp/Instagram dele.
import { erroClaro } from '../lib/erroClaro.ts';
import { LigarMapa } from './clientes/LigarMapa';
import { FaltaLigar, LigarAnuncios, quantasFaltam, type Ligacoes } from './clientes/LigarAnuncios';
import { LigarMeta } from './clientes/LigarMeta';
import { Ic } from '../components/Ic';
import { copiarTexto } from '../lib/copiar';
import { CarrosselDe, Divulgar, EditarResumo, EscolherFerramentas, type PerfilResumo } from './clientes/Divulgar';
import { CartaoEmpresa, EsperandoVoce, FichaEmpresa, SaudeServidor, type Saude, type Servidor } from './clientes/Empresas';
import { Andamento, VENDA, VenderEndereco, type SiteDoCliente, type VendaSite } from './clientes/Sites';
import { FERRAMENTA_IDS, type FerramentaId } from '../lib/ferramentas';
import { Espera } from '../components/Espera';
import { n as nm } from '../lib/nomes';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Link2, MessageCircle, Plus, Users } from 'lucide-react';
import { AGENTS, AGENT_ORDER, nomesCom, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { testKey } from '../lib/ai';
import { Empty, Field, Modal, toast, confirmDialog } from '../components/ui';
import { cApi, connectorConf, refreshConnector } from '../services/connector';
import { cls, parseMoneyInput } from '../lib/util';
import { custoUS } from '../lib/consumo';
import { creditosDe, creditosDoCliente, GASTO_MEDIO, MARGEM_PADRAO, numero, type Saldo } from '../lib/creditos';

interface Cliente {
  id: string; nome: string; agentes: AgentId[]; ativo: boolean; criadoEm: string; link: string | null; empresa: string; conversas: number;
  instalar: string; usuario: string; senha: string; telefone: string; versao: number; revivido?: boolean; custoUS: number; margem: number; extraUS: number; extraMes: string; saldo: Saldo | null; pedido: { em: string; recado: string } | null;
  ferramentas: FerramentaId[]; perfil: PerfilResumo; site?: SiteDoCliente; saude?: Saude;
  canais: { whatsapp: boolean; instagram: boolean };
  consumo: { chamadas: number; porModelo: { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number }[] };
}

const cotacao = () => Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5') || 5.5;
const gastoMes = (c: Cliente) => c.consumo.porModelo.reduce((a, r) => a + custoUS(r), 0);
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const nomeDe = (c: Pick<Cliente, 'agentes'>) => nomesCom(AGENT_ORDER.filter((a) => c.agentes.includes(a)), false);
const conta = (c: Cliente) => [c.agentes.includes('joe') && 'WhatsApp', c.agentes.includes('mac') && 'Instagram'].filter(Boolean).join(' e ');
const mensagem = (c: Cliente) => `Olá! O seu aplicativo com ${nomesCom(AGENT_ORDER.filter((a) => c.agentes.includes(a)))} está pronto.\n\n1) Abra este link no celular:\n${c.instalar}\n\n2) Toque em "Instalar" (no iPhone: abra no Safari › Compartilhar › Adicionar à Tela de Início).\n\n3) Abra o app instalado e entre com:\nUsuário: ${c.usuario}\nSenha: ${c.senha}\n\n4) Conte por áudio como a sua empresa funciona${conta(c) ? ` e conecte o seu ${conta(c)}` : ''}. O app mostra o caminho.`;
/** o que cada agente faz, em poucas palavras, para escolher rápido */
const FAZ: Record<AgentId, string> = { joe: 'Atende e vende no WhatsApp', mac: 'Cria artes e posts', hamilton: 'Emite notas fiscais', finn: 'Cuida do dinheiro', op: 'Agenda e tarefas', harvey: 'Contratos', sherlock: 'Contratação e equipe', espiao: 'Mostra os anúncios que dão certo' };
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

const lerUS = (v: string) => Math.min(5000, Math.max(0, parseMoneyInput(v)));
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
    } catch (e) { setMsg(erroClaro(e)); } finally { setBusy(false); }
  };
  return (
    <details className="cerebro muse"><summary><span aria-hidden><Ic e="🧠" /></span><span className="grow"><b>Falta só a sua chave do Claude</b><small>Com ela, tudo pensa de verdade. É uma vez só</small></span></summary><div>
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
    } catch (e) { setMsg(erroClaro(e)); } finally { setBusy(false); }
  };
  const guardar = async () => {
    const k = chave.trim(); setBusy(true); setMsg('');
    try { await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { MUSE_API_KEY: k } }) }); setChave(''); await testar(); } catch (e) { setMsg(erroClaro(e)); setBusy(false); }
  };
  if (!m) return null;
  return (
    <details className={cls('cerebro muse', img && 'ligado')} open={!!img || !!msg || m.semCobranca || undefined}><summary><span aria-hidden><Ic e="🎨" /></span><span className="grow"><b>Imagens da Jesse (Muse)</b><small>{img ? 'Funcionando' : !m.chave ? 'Falta a chave' : m.semCobranca ? 'Falta o cartão na Meta' : 'Chave guardada. Toque para testar'}</small></span></summary>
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
    } catch (e) { setMsg(erroClaro(e)); } finally { setBusy(false); }
  };
  if (!g) return null;
  const abrir = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return (
    <details className={cls('cerebro muse', g.pronto && 'ligado')} open={!!msg || undefined}><summary><span aria-hidden><Ic e="✉️" /></span><span className="grow"><b>Envio automático pelo Gmail</b><small>{g.pronto ? 'Funcionando para todos os clientes' : 'Falta ligar: leva uns 10 minutos, uma vez só'}</small></span></summary>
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

export type AbaPainel = 'inicio' | 'divulgar' | 'ligacoes';
export function ClientesPage({ aba = 'inicio', nova = false }: { aba?: AbaPainel; nova?: boolean }) {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [info, setInfo] = useState<{ ligacoes?: Ligacoes; ia: boolean; publico: boolean; ondeChave?: string; ondeSite?: string; host?: string; venda?: VendaSite; servidor?: Servidor | null } | null>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState('');
  const [usuario, setUsuario] = useState('');
  const [telefone, setTelefone] = useState('');
  const [demora, setDemora] = useState(false);
  const [demo, setDemo] = useState(false);
  const [ficha, setFicha] = useState(''), [dominio, setDominio] = useState(''), [busca, setBusca] = useState(''), [viagem, setViagem] = useState(0);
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
    try { if (demo) await carregar(); await cApi(`/api/clientes/${c.id}/creditos`, { method: 'POST', body: JSON.stringify({ us: valor }) }); await carregar(); setMais(null); if (valor) { toast.ok(`${c.nome} recebeu mais ${numero(creditosDoCliente(valor, c.margem))} créditos.`); } } catch (e) { toast.err(erroClaro(e)); }
  };
  const [editar, setEditar] = useState<Cliente | null>(null);
  const [qr, setQr] = useState<Cliente | null>(null);
  const [busy, setBusy] = useState(false);

  // o botão + do menu abre a janela em qualquer tela do painel
  useEffect(() => { if (nova) {
    // veio da calculadora: nome, agentes e créditos já preenchidos
    try { const r = JSON.parse(sessionStorage.getItem('cvs-empresa-pronta') ?? 'null') as { nome?: string; agentes?: AgentId[]; us?: number } | null; sessionStorage.removeItem('cvs-empresa-pronta'); if (r) { const a = AGENT_ORDER.filter((x) => r.agentes?.includes(x)); setNome(r.nome ?? ''); if (a.length) setAgentes(a); if (r.us) setUs(String(r.us)); } } catch { /* abre vazia */ }
    setNovo(true); window.location.replace('#/'); } }, [nova]);

  const carregar = async () => {
    try {
      let r = await cApi<{ clientes: Cliente[]; ligacoes?: Ligacoes; ia: boolean; publico: boolean; demo?: boolean; ondeChave?: string; ondeSite?: string; host?: string; venda?: VendaSite; servidor?: Servidor | null }>('/api/clientes');
      if (r.demo) {
        const sumiram = lembrados().filter((x) => x.senha && !r.clientes.some((c) => c.id === x.id && !c.revivido));
        const k = localStorage.getItem(CHAVE);
        if (!r.ia && k) { await ligarChave(k).catch(() => undefined); r = await cApi('/api/clientes'); }
        const venda = !r.venda?.pix && localStorage.getItem(VENDA);
        if (sumiram.length || venda) { await cApi('/api/clientes/restaurar', { method: 'POST', body: JSON.stringify({ clientes: sumiram, ...(venda ? { venda: JSON.parse(venda) } : {}) }) }); r = await cApi('/api/clientes'); }
        lembrar(r.clientes);
      }
      setDemo(!!r.demo);
      setLista(r.clientes); setInfo({ ligacoes: r.ligacoes, ia: r.ia, publico: r.publico, ondeChave: r.ondeChave, ondeSite: r.ondeSite, host: r.host, venda: r.venda, servidor: r.servidor }); setErro('');
      const t0 = performance.now(); void cApi('/api/health').then(() => setViagem(performance.now() - t0)).catch(() => undefined); }
    catch (e) { setErro(erroClaro(e)); setLista([]); }
  };
  useEffect(() => {
    if (!connectorConf()) return;
    const t = setTimeout(() => setDemora(true), 4000);
    void carregar().finally(() => clearTimeout(t));
    // aberto na mesa, o painel se atualiza sozinho
    const de = setInterval(() => { if (!document.hidden) void carregar(); }, 60_000), volta = () => { if (!document.hidden) void carregar(); };
    document.addEventListener('visibilitychange', volta);
    return () => { clearTimeout(t); clearInterval(de); document.removeEventListener('visibilitychange', volta); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
     
    } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(false); }
  };
  const salvar = async (c: Cliente, p: Partial<Pick<Cliente, 'agentes' | 'ativo' | 'nome' | 'telefone' | 'custoUS' | 'margem' | 'ferramentas'>>, ok = 'Salvo. Já vale no app do cliente.'): Promise<boolean> => {
    try {
      if (demo) await carregar(); // se o servidor grátis dormiu, os clientes voltam antes de mudar
      await cApi(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify(p) }); await carregar(); toast.ok(ok); return true;
    } catch (e) { toast.err(erroClaro(e)); return false; }
  };
  const senhaNova = async (c: Cliente) => {
    if (!await confirmDialog('Gerar uma senha nova? A antiga para de funcionar e os aparelhos pedem para entrar de novo. Os dados continuam.')) return;
    try { if (demo) await carregar(); const x = await cApi<Cliente>(`/api/clientes/${c.id}/nova-senha`, { method: 'POST' }); await carregar(); setQr(x); toast.ok('Senha nova pronta. Envie para o cliente.'); } catch (e) { toast.err(erroClaro(e)); }
  };
  const copiar = async (t: string, ok = 'Link copiado.') => { try { await copiarTexto(t); toast.ok(ok); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };

  const ligar = async (c: Cliente, v: boolean) => {
    if (!v && !await confirmDialog(`Desativar ${c.nome}? O app, o Joe e o site dela param agora. Os dados ficam guardados e você religa quando quiser.`, { danger: true, okLabel: 'Desativar' })) return;
    if (await salvar(c, { ativo: v }, v ? `${c.nome} voltou a funcionar.` : `${c.nome} foi desativada.`)) setFicha('');
  };
  const liso = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mostradas = (lista ?? []).filter((c) => !busca.trim() || liso(`${c.nome} ${c.empresa} ${c.perfil.faz} ${c.perfil.cidade}`).includes(liso(busca.trim()))).sort((a, b) => Number(b.ativo) - Number(a.ativo));
  const aberta = lista?.find((c) => c.id === ficha), comDominio = lista?.find((c) => c.id === dominio);
  const ativos = (lista ?? []).filter((c) => c.ativo);
  const gastoTotal = (lista ?? []).reduce((t, c) => t + gastoMes(c) * cotacao(), 0);
  return (
    <div className="page painel-vendas">
      {aba !== 'inicio' ? <header className="pe-topo"><div className="grow"><h1>{aba === 'divulgar' ? 'Divulgar' : 'Suas ligações'}</h1><p>{aba === 'divulgar' ? 'Artes e anúncios para as suas empresas.' : 'Você liga uma vez e vale para todas as empresas.'}</p></div></header> : <header className="pe-topo"><div className="grow"><h1>Suas empresas</h1><p>{lista?.length ? `${ativos.length} ${ativos.length === 1 ? 'ativa' : 'ativas'} · ${brl(gastoTotal)} de custo no mês` : 'Escolha o que cada uma pagou e o acesso sai na hora.'}</p></div><button className="btn primary verde" onClick={() => setNovo(true)}><Plus size={18} /> Nova</button></header>}
      {erro && <div className="banner bad">{erro}</div>}
      {info?.ligacoes && aba === 'ligacoes' && <FaltaLigar l={info.ligacoes} />}
      {info && !info.ia && aba !== 'divulgar' && <div id="lig-ia"><LigarInteligencia demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} onLigada={() => void carregar()} /></div>}
      {info?.ligacoes && info.ia && aba === 'inicio' && quantasFaltam(info.ligacoes) > 0 && <a className="pc-alerta" href="#/ligacoes"><span className="grow">{quantasFaltam(info.ligacoes) === 1 ? 'Falta 1 ligação' : `Faltam ${quantasFaltam(info.ligacoes)} ligações`} para tudo funcionar</span><b>Ver</b></a>}
      {lista === null ? <div className="col mt24" style={{ alignItems: 'center', gap: 10 }}><Espera key={String(demora)} id={demora ? 'acordar' : 'clientes'} segundos={demora ? 50 : 3} texto={demora ? 'Acordando o servidor' : 'Abrindo as suas empresas'} />{demora && <p className="small text2" style={{ textAlign: 'center' }}>Isso só acontece na primeira vez do dia.</p>}</div> : aba === 'ligacoes' ? null : !lista.length ? (
        !erro && <Empty icon={<Users size={24} />} title="Nenhuma empresa ainda" text="Crie a primeira: escolha o que ela pagou e o link sai na hora." action={<button className="btn primary verde" onClick={() => setNovo(true)}>Criar empresa</button>} />
      ) : aba === 'divulgar' ? (ativos.length ? <Divulgar demo={demo} lista={lista} onMudou={() => void carregar()} /> : <p className="fe-nota">Ligue uma empresa para divulgar.</p>) : <>
        <EsperandoVoce lista={lista} onAbrir={(id, acao) => { const c = lista.find((x) => x.id === id)!; if (acao === 'creditos') { setUsMais('5'); setMais(c); } else if (acao === 'dominio') setDominio(id); else setFicha(id); }} />
        {info && <SaudeServidor s={info.servidor} ia={info.ia} lista={ativos} viagem={viagem} />}
        <section aria-label="Empresas"><h2 className="fe-titulo">Empresas</h2>
          {lista.length > 5 && <input className="input grande" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar uma empresa" aria-label="Procurar uma empresa" style={{ marginBottom: 12 }} />}
          <div className="ce-lista">{mostradas.map((c) => <CartaoEmpresa key={c.id} c={c} onAbrir={() => setFicha(c.id)} onLigar={(v) => void ligar(c, v)} />)}</div>
          {!mostradas.length && <p className="fe-nota">Nenhuma empresa com esse nome.</p>}
        </section>
      </>}
      {aberta && !resumo && !carr && !editar && !mais && !qr && !dominio && <FichaEmpresa c={aberta} gasto={brl(gastoMes(aberta) * cotacao())} zap={zap(aberta)} onClose={() => setFicha('')} on={{ creditos: () => { if (!aberta.saldo) return abrirEdicao(aberta); setUsMais('5'); setMais(aberta); }, carrossel: () => setCarr(aberta), editar: () => abrirEdicao(aberta), resumo: () => setResumo(aberta), acesso: () => setQr(aberta), dominio: () => setDominio(aberta.id), ligar: (v) => void ligar(aberta, v) }} />}
      {comDominio?.site?.dominio && info && <Andamento key={comDominio.id} c={comDominio} onde={info.ondeSite ?? ''} host={info.host ?? ''} copiar={(t, ok) => void copiar(t, ok)} onMudou={carregar} onClose={() => setDominio('')} />}

      {info && aba === 'ligacoes' && <section className="col" style={{ gap: 12 }}>
        {demo && <div id="lig-servidor"><details className="pv-aviso"><summary>Este é o servidor de demonstração (grátis)</summary><p>Os links abrem e instalam de verdade. Quando ninguém usa, ele dorme: a primeira abertura pode levar cerca de um minuto, as conversas são apagadas e uma empresa desativada só volta a ficar bloqueada quando você abre este painel. Para clientes de verdade, use o plano pago do Render.</p></details></div>}
        {!info.publico && <div className="banner">O servidor não sabe o próprio endereço público (PUBLIC_URL). No Render isso é automático.</div>}
        {info.venda && <VenderEndereco key={info.venda.pix + info.venda.preco} venda={info.venda} demo={demo} onMudou={carregar} />}
        <div id="lig-anuncios"><LigarAnuncios demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} onMudou={() => void carregar()} /></div>
        <div id="lig-imagens"><LigarMuse onLigado={() => void refreshConnector().catch(() => undefined)} /></div>
        <div id="lig-mapa"><LigarMapa demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} /></div>
        <div id="lig-gmail"><LigarGoogle demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} /></div>
        <LigarMeta demo={demo} ondeChave={info.ondeChave} copiar={(t, ok) => void copiar(t, ok)} />
      </section>}
      {resumo && <EditarResumo c={resumo} onClose={() => setResumo(null)} onSalvo={() => { setResumo(null); void carregar(); }} />}
      {carr && <CarrosselDe key={carr.id} c={carr} onClose={() => setCarr(null)} onEditar={() => { setResumo(carr); setCarr(null); }} />}

      <Modal open={novo} onClose={() => setNovo(false)} title="Nova empresa"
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

      <Modal open={!!editar} onClose={() => setEditar(null)} title="Mudar plano"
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
          {mais.saldo && <p className="text2">{mais.saldo.restam ? `Ainda tem ${numero(mais.saldo.restam)} de ${numero(mais.saldo.total)}.` : 'Os créditos acabaram.'} O extra vale só neste mês. Para mudar todo mês, use Mudar plano.</p>}
          <div className="row wrap" style={{ gap: 8 }}>{['2', '5', '10', '20'].map((x) => <button type="button" key={x} className={cls('chip combo', usMais === x && 'sim')} onClick={() => setUsMais(x)}>US$ {x}</button>)}</div>
          <label className="cr-campo"><span>US$</span><input inputMode="decimal" value={usMais} onChange={(e) => setUsMais(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Valor extra em dólar" /><small>= {numero(creditosDoCliente(lerUS(usMais), mais?.margem))} créditos para o cliente</small></label>
        </div>}
      </Modal>

      <Modal open={!!qr} onClose={() => setQr(null)} title={`App de ${qr?.nome ?? ''}`}
        footer={<><button className="btn ghost" onClick={() => qr && copiar(mensagem(qr), 'Mensagem copiada.')}><Copy size={14} /> Copiar tudo</button>{qr && <a className="btn primary verde" href={zap(qr)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Enviar pelo WhatsApp</a>}</>}>
        {qr && <div className="col" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 12 }}><div className="pilha">{AGENT_ORDER.filter((a) => qr.agentes.includes(a)).slice(0, 4).map((a) => <span key={a}><AgentAvatar id={a} size={48} /></span>)}</div><div><b>Pronto para enviar!</b><div className="small text2">{nomeDe(qr)}</div></div></div>
          <Acesso c={qr} copiar={(t, ok) => void copiar(t, ok)} />
          <a className="btn soft" style={{ justifyContent: 'center' }} href={qr.instalar} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir como o cliente vê</a>
          <button type="button" className="pr-link" onClick={() => void senhaNova(qr)}>Gerar senha nova</button>
          <details className="wa-mais"><summary>Mostrar QR code</summary><div className="mt12"><Qr texto={qr.instalar} /></div></details>
        </div>}
      </Modal>
    </div>
  );
}
