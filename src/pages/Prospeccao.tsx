// Prospecção: achar clientes novos em poucos toques. Uma decisão por tela, tudo já preenchido com o que a empresa contou no começo.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, ExternalLink, Pencil, Send, X } from 'lucide-react';
import { CenaBusca, quemProcura } from '../components/CenaBusca';
import { soltarConfete } from '../components/Confete';
import { AgentAvatar } from '../components/AgentAvatar';
import { Field, Modal, Spinner, confirmDialog, toast } from '../components/ui';
import { GASTO_MEDIO } from '../lib/creditos';
import { ALVOS, linkGmail, qtd, rodape, sugerirAlvos, TIPOS, TRABALHANDO, type Busca, type Chance, type Contato, type TipoEmail } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { connectorConf } from '../services/connector';
import { apagarBusca, conectarGmail, desligarGmail, enviarTodas, escreverMensagens, mudarContato, pararBusca, procurarClientes, verBusca, verProspeccao, type Situacao } from '../services/prospeccao';
import { useApp } from '../store/store';

const CHANCE: Record<Chance, { emoji: string; nome: string }> = { boa: { emoji: '🟢', nome: 'Boa chance' }, media: { emoji: '🟡', nome: 'Pode funcionar' }, fora: { emoji: '⚪', nome: 'Tirei da lista' } };
const erroDe = (e: unknown) => toast.err(e instanceof Error ? e.message : String(e));

export function ProspeccaoPage() {
  const [sit, setSit] = useState<Situacao | null>(null);
  const [erro, setErro] = useState('');
  const [b, setB] = useState<Busca | null>(null);
  const [novo, setNovo] = useState(false);
  const carregar = useCallback(async (abrir = false) => {
    try {
      const s = await verProspeccao(); setSit(s); setErro('');
      if (abrir) { const viva = s.buscas.find((x) => !['feito', 'erro'].includes(x.etapa)); if (viva) setB(viva); }
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void carregar(true); }, [carregar]);
  const id = b?.id, etapa = b?.etapa;
  useEffect(() => { window.scrollTo(0, 0); }, [id, etapa, novo]);
  useEffect(() => {
    if (!id || !etapa || !(TRABALHANDO.includes(etapa) || etapa === 'enviando')) return;
    let vivo = true;
    const t = setInterval(() => { void verBusca(id).then((x) => { if (!vivo) return; if (x.etapa === 'prontos' && etapa !== 'prontos') soltarConfete(60); if (x.etapa === 'feito') { soltarConfete(90); void carregar(); } setB(x); }).catch(() => undefined); }, etapa === 'enviando' ? 5000 : 1200);
    return () => { vivo = false; clearInterval(t); };
  }, [id, etapa, carregar]);

  const inicio = () => { setB(null); setNovo(false); void carregar(); };
  const parar = async () => { if (!b) return; if (b.etapa !== 'enviando' && !(await confirmDialog('Cancelar a busca?', { okLabel: 'Cancelar busca' }))) return; try { setB(await pararBusca(b.id)); } catch (e) { erroDe(e); } };

  let tela;
  if (erro) tela = <div className="pr-vazio"><span className="pr-emoji" aria-hidden>📡</span><b>Não consegui abrir agora</b><p>{erro}</p><button className="btn primary" onClick={() => void carregar(true)}>Tentar de novo</button></div>;
  else if (!sit) tela = <div className="pr-vazio"><Spinner /></div>;
  else if (b && (TRABALHANDO.includes(b.etapa) || b.etapa === 'enviando')) tela = <CenaBusca busca={b} onParar={() => void parar()} />;
  else if (b?.etapa === 'erro') tela = <div className="pr-vazio"><AgentAvatar id={quemProcura()} size={96} /><b>Desta vez não deu</b><p>{b.recado}</p><button className="btn primary" onClick={() => { setB(null); setNovo(true); }}>Procurar de novo</button><button className="btn ghost" onClick={inicio}>Voltar</button></div>;
  else if (b?.etapa === 'prontos') tela = <Achados b={b} setB={setB} />;
  else if (b) tela = <Mensagens b={b} setB={setB} sit={sit} setSit={(s) => setSit({ ...sit, ...s })} onNovo={() => { setB(null); setNovo(true); }} />;
  else tela = <Comecar sit={sit} passos={novo} setPassos={setNovo} onBusca={setB} />;

  const noComeco = !b && !novo;
  return (
    <div className="page prospec">
      <header className="pr-topo">{!noComeco && <button className="icon-btn" aria-label="Voltar" onClick={inicio}><ArrowLeft size={20} /></button>}<h1>Prospecção</h1>{sit?.exemplo && <span className="chip">demonstração</span>}</header>
      {tela}
      {noComeco && sit && sit.buscas.length > 0 && (
        <section className="pr-antes"><h2>Buscas anteriores</h2>
          {sit.buscas.map((x) => { const n = x.contatos.filter((c) => c.estado === 'enviado').length, alvo = x.tipo === 'lista' ? 'Minha lista' : x.alvo; return (
            <div key={x.id} className="pr-linha"><button type="button" onClick={() => setB(x)}><span aria-hidden>{TIPOS.find((t) => t.id === x.tipo)?.emoji}</span><span className="grow"><b>{alvo}</b><small>{x.etapa === 'erro' ? 'não deu certo' : `${x.achados} e-mails${n ? ` · ${qtd(n, 'enviado', 'enviados')}` : ''}`}{x.cidade ? ` · ${x.cidade}` : ''}</small></span><ChevronRight size={18} /></button>
              <button type="button" className="icon-btn plain" aria-label={`Apagar a busca ${alvo}`} onClick={async () => { if (await confirmDialog('Apagar esta busca?', { danger: true, okLabel: 'Apagar' })) { try { await apagarBusca(x.id); await carregar(); } catch (e) { erroDe(e); } } }}><X size={16} /></button></div>); })}
        </section>
      )}
    </div>
  );
}

// ---------------- começo: a sugestão pronta (um toque) ou escolher passo a passo ----------------
function Comecar({ sit, passos, setPassos, onBusca }: { sit: Situacao; passos: boolean; setPassos: (v: boolean) => void; onBusca: (b: Busca) => void }) {
  const company = useApp((s) => s.company);
  const sugeridos = useMemo(() => sugerirAlvos(`${company.segment} ${company.sobre ?? ''}`), [company.segment, company.sobre]);
  const [passo, setPasso] = useState(0);
  const [tipo, setTipo] = useState<TipoEmail>('empresa');
  const [alvo, setAlvo] = useState(sugeridos[0]);
  const [outro, setOutro] = useState('');
  const [cidade, setCidade] = useState(company.city ? `${company.city}${company.uf ? `, ${company.uf}` : ''}` : '');
  const [quantos, setQuantos] = useState(20);
  const [oferta, setOferta] = useState('');
  const [lista, setLista] = useState('');
  const [busy, setBusy] = useState(false);
  const quem = quemProcura();
  const publico = outro.trim() || alvo;
  const falta = tipo === 'lista' ? !lista.includes('@') : !publico || !cidade.trim();
  const semRamo = !company.segment && !company.sobre;
  const ir = async () => {
    setBusy(true);
    try { onBusca(await procurarClientes({ tipo, alvo: publico, cidade: cidade.trim(), quantos, oferta: oferta.trim(), lista })); } catch (e) { erroDe(e); } finally { setBusy(false); }
  };
  const campoCidade = <input className="input grande" value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" aria-label="Cidade" autoComplete="address-level2" />;

  if (!passos) return (<>
    <section className="pr-convite">
      <div className="pr-convite-fala"><h2>Vou achar clientes novos para você</h2><p>{semRamo ? 'Procuro empresas, confiro os e-mails e escrevo uma mensagem para cada uma.' : <>Pelo que você contou da <b>{company.tradeName || company.name || 'sua empresa'}</b>, eu começaria por:</>}</p></div>
      <img src={`./agents/${quem}-corpo.webp`} alt="" />
    </section>
    <div className="pr-plano">
      <div><span aria-hidden>{ALVOS.find((a) => a.nome === alvo)?.emoji}</span><b>{alvo}</b></div>
      <div><span aria-hidden>📧</span><b>{quantos} e-mails de empresa</b></div>
      <div><span aria-hidden>📍</span>{company.city ? <b>{cidade}</b> : campoCidade}</div>
      {semRamo && <div><span aria-hidden>💼</span><input className="input grande" value={oferta} maxLength={400} onChange={(e) => setOferta(e.target.value)} placeholder="O que você vende?" aria-label="O que a sua empresa vende" /></div>}
    </div>
    <button className="btn primary verde grande" disabled={busy || !cidade.trim() || (semRamo && !oferta.trim())} onClick={() => void ir()}>{busy ? <Spinner /> : 'Procurar clientes'}</button>
    <button className="btn ghost grande" onClick={() => { setPasso(0); setPassos(true); }}>Quero escolher</button>
    {sit.ia && <p className="small text2" style={{ textAlign: 'center' }}>Gasta perto de {GASTO_MEDIO.busca + quantos * GASTO_MEDIO.mensagem} créditos, com as mensagens.</p>}
    <ol className="pr-como">{[['🔎', 'Procuro', 'empresas que combinam com você'], ['✨', 'Peneiro', 'fico só com os e-mails que funcionam'], ['✍️', 'Escrevo', 'uma mensagem para cada um'], ['✉️', 'Envio', 'pelo seu Gmail, depois que você ler']].map(([e, t, d]) => <li key={t}><span aria-hidden>{e}</span><div><b>{t}</b><small>{d}</small></div></li>)}</ol>
  </>);

  const telas = tipo === 'lista' ? ['tipo', 'lista', 'oferta'] : ['tipo', 'quem', 'onde', 'oferta'];
  const t = telas[passo], ultimo = passo === telas.length - 1;
  const trava = (t === 'lista' && !lista.includes('@')) || (t === 'quem' && !publico) || (t === 'onde' && !cidade.trim());
  return (
    <div className="pr-passos">
      <div className="pr-barra" aria-label={`Passo ${passo + 1} de ${telas.length}`}>{telas.map((x, i) => <i key={x} className={cls(i <= passo && 'on')} />)}</div>
      {t === 'tipo' && <><h2>Que tipo de e-mail você quer?</h2>
        <div className="pr-opcoes">{TIPOS.map((x) => <button type="button" key={x.id} aria-pressed={tipo === x.id} className={cls('pr-opcao', tipo === x.id && 'sim')} onClick={() => setTipo(x.id)}><span className="pr-emoji" aria-hidden>{x.emoji}</span><span className="grow"><b>{x.nome}</b><small>{x.texto}</small><code>{x.exemplo}</code></span><span className="pr-bola">{tipo === x.id && <Check size={15} />}</span></button>)}</div></>}
      {t === 'quem' && <><h2>Quem você quer como cliente?</h2>{!semRamo && <p className="text2">Os primeiros combinam mais com a sua empresa.</p>}
        <div className="pr-grade">{[...sugeridos, ...ALVOS.map((a) => a.nome).filter((n) => !sugeridos.includes(n))].map((n) => <button type="button" key={n} aria-pressed={!outro.trim() && alvo === n} className={cls(!outro.trim() && alvo === n && 'sim')} onClick={() => { setAlvo(n); setOutro(''); }}><span aria-hidden>{ALVOS.find((a) => a.nome === n)?.emoji}</span>{n}</button>)}</div>
        <Field label="Não achou? Escreva aqui"><input className="input" value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="Ex.: gráficas" /></Field></>}
      {t === 'onde' && <><h2>Em qual cidade?</h2>{campoCidade}<h2>Quantos e-mails?</h2>
        <div className="pr-quantos">{[10, 20, 30, 40].map((n) => <button type="button" key={n} aria-pressed={quantos === n} className={cls(quantos === n && 'sim')} onClick={() => setQuantos(n)}>{n}</button>)}</div><p className="small text2">Até esse número: depende de quantas empresas da cidade divulgam o e-mail.</p></>}
      {t === 'lista' && <><h2>Cole a sua lista</h2><p className="text2">Um por linha, só de quem já te conhece. Pode ter o nome junto.</p><textarea className="textarea" rows={7} value={lista} onChange={(e) => setLista(e.target.value)} placeholder={'Ana Souza, ana@gmail.com\nCarlos, carlos@empresa.com.br'} aria-label="Lista de e-mails" /></>}
      {t === 'oferta' && <><h2>O que você quer oferecer?</h2><p className="text2">{semRamo ? 'Conte em uma frase o que a sua empresa faz.' : 'Se deixar vazio, uso o que você já me contou da empresa.'}</p><textarea className="textarea" rows={4} maxLength={400} value={oferta} onChange={(e) => setOferta(e.target.value)} placeholder="Ex.: entregamos marmitas para equipes, com cardápio novo toda semana" aria-label="O que você quer oferecer" /></>}
      <div className="pr-pe fixo"><button className="btn ghost grande" onClick={() => (passo ? setPasso(passo - 1) : setPassos(false))}>Voltar</button>
        <button className="btn primary verde grande" disabled={busy || trava || (ultimo && (falta || (semRamo && !oferta.trim())))} onClick={() => (ultimo ? void ir() : setPasso(passo + 1))}>{busy ? <Spinner /> : ultimo ? (tipo === 'lista' ? 'Conferir lista' : 'Procurar clientes') : 'Continuar'}</button></div>
    </div>
  );
}

// ---------------- o que passou na peneira ----------------
function Achados({ b, setB }: { b: Busca; setB: (b: Busca) => void }) {
  const [ids, setIds] = useState(() => b.contatos.filter((c) => c.marcado).map((c) => c.id));
  const [busy, setBusy] = useState(false);
  const de = (x: Chance) => b.contatos.filter((c) => c.chance === x);
  const fora = de('fora'), servem = b.contatos.length - fora.length;
  const linha = (c: Contato) => <label key={c.id} className="pr-contato"><input type="checkbox" checked={ids.includes(c.id)} onChange={() => setIds((x) => (x.includes(c.id) ? x.filter((i) => i !== c.id) : [...x, c.id]))} /><span className="pr-bola"><Check size={15} /></span><span className="grow"><b>{c.nome}</b><small>{c.email}</small></span></label>;
  return (<>
    <section className="pr-resultado"><span className="pr-emoji" aria-hidden>🎯</span><h2>{servem === 1 ? '1 e-mail passou' : `${servem} e-mails passaram`} na peneira!</h2>
      <p>{b.tipo !== 'lista' && servem < b.quantos ? `Você pediu ${b.quantos}. Estes são os que encontrei publicados pelas próprias empresas.` : 'Toque para tirar quem você não quer.'}</p>
      {b.recado && <p className="small" style={{ color: 'var(--bad)' }}>{b.recado}</p>}</section>
    {(['boa', 'media'] as Chance[]).map((x) => de(x).length > 0 && <section key={x} className="pr-grupo"><h3>{CHANCE[x].emoji} {CHANCE[x].nome} <i>{de(x).length}</i></h3><p className="small text2">{x === 'boa' ? (b.tipo === 'lista' ? 'O endereço recebe e-mail.' : 'Está no site da empresa e o endereço recebe e-mail.') : 'O endereço recebe e-mail, mas pode ser antigo.'}</p>{de(x).map(linha)}</section>)}
    {fora.length > 0 && <details className="pr-fora"><summary>⚪ {qtd(fora.length, 'e-mail que tirei', 'e-mails que tirei')} da lista</summary>{fora.slice(0, 60).map((c) => <p key={c.id}><b>{c.email}</b><small>{c.motivo}</small></p>)}</details>}
    <p className="small text2">A peneira confere se o endereço existe e recebe e-mail. Não garante que a pessoa vai abrir ou responder.{b.tipo !== 'lista' && ' Fontes: sites das empresas e © colaboradores do OpenStreetMap.'}</p>
    <div className="pr-pe fixo"><button className="btn primary verde grande" disabled={busy || !ids.length} onClick={async () => { setBusy(true); try { setB(await escreverMensagens(b.id, ids)); } catch (e) { erroDe(e); setBusy(false); } }}>{busy ? <Spinner /> : `Escrever ${qtd(ids.length, 'mensagem', 'mensagens')}`}</button></div>
  </>);
}

// ---------------- mensagens: ler, ajustar e enviar ----------------
function Mensagens({ b, setB, sit, setSit, onNovo }: { b: Busca; setB: (b: Busca) => void; sit: Situacao; setSit: (s: Partial<Situacao>) => void; onNovo: () => void }) {
  const [abrir, setAbrir] = useState<Contato | null>(null);
  const [gmail, setGmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const lista = b.contatos.filter((c) => c.marcado || c.estado === 'enviado');
  const enviados = lista.filter((c) => c.estado === 'enviado').length, faltam = lista.filter((c) => c.estado !== 'enviado' && c.chance !== 'fora');
  const enviar = async () => { setBusy(true); try { setB(await enviarTodas(b.id)); } catch (e) { erroDe(e); } finally { setBusy(false); } };
  const fim = b.etapa === 'feito';
  const mudar = async (c: Contato, p: Parameters<typeof mudarContato>[2]) => { try { const x = await mudarContato(b.id, c.id, p); setB(x); return x; } catch (e) { erroDe(e); return null; } };
  const abrirGmail = (c: Contato) => { window.open(linkGmail(c, sit.quem), '_blank', 'noopener'); };
  return (<>
    <section className="pr-resultado"><span className="pr-emoji" aria-hidden>{fim ? '🎉' : '✍️'}</span>
      <h2>{fim ? `${qtd(enviados, 'mensagem enviada', 'mensagens enviadas')}!` : `${qtd(lista.length, 'mensagem pronta', 'mensagens prontas')}`}</h2>
      <p>{fim ? 'As respostas chegam no seu Gmail. Se alguém responder "sair", toque no nome e marque aqui.' : 'Cada uma foi escrita para aquele cliente. Toque para ler e ajustar.'}</p></section>
    {b.recado && <div className="banner">{b.recado}</div>}
    <section className="pr-grupo">{lista.map((c) => <button type="button" key={c.id} className="pr-msg" onClick={() => setAbrir({ ...c })}><span className="grow"><b>{c.nome}</b><small>{c.estado === 'enviado' ? '✅ enviada' : c.estado === 'falhou' ? `⚠️ ${c.erro}` : c.assunto}</small></span>{c.estado === 'enviado' ? <ChevronRight size={18} /> : <Pencil size={17} />}</button>)}</section>
    {!fim && !!faltam.length && <div className="pr-pe fixo coluna">
      {sit.gmail
        ? <><button className="btn primary verde grande" disabled={busy} onClick={() => void enviar()}>{busy ? <Spinner /> : <><Send size={18} /> Enviar {faltam.length === 1 ? 'a mensagem' : `as ${faltam.length}`} agora</>}</button><small>Por {sit.gmail.email} <button type="button" className="pr-link" onClick={() => setGmail(true)}>trocar</button></small></>
        : connectorConf() ? <><button className="btn primary verde grande" onClick={() => setGmail(true)}>Ligar o meu Gmail e enviar todas</button><button className="btn ghost grande" onClick={() => setAbrir({ ...faltam[0] })}>Enviar uma por uma, sem ligar</button></>
        : <button className="btn primary verde grande" onClick={() => setAbrir({ ...faltam[0] })}>Ver a primeira mensagem</button>}
    </div>}
    {fim && <button className="btn primary verde grande" onClick={onNovo}>Procurar mais clientes</button>}

    <Modal open={!!abrir} onClose={() => setAbrir(null)} title={abrir?.nome ?? ''}
      footer={abrir && (abrir.estado === 'enviado'
        ? <button className="btn ghost" onClick={async () => { if (await mudar(abrir, { sair: true })) { toast.ok('Anotado. Não escrevo mais para este e-mail.'); setAbrir(null); } }}>Pediu para sair</button>
        : <><button className="btn ghost" onClick={async () => { if (await mudar(abrir, { assunto: abrir.assunto, texto: abrir.texto })) { toast.ok('Salvo.'); setAbrir(null); } }}>Salvar</button>
          {!sit.exemplo && <button className="btn primary verde" onClick={async () => {
            abrirGmail(abrir); // primeiro abre (o navegador só deixa no toque), depois anota
            const x = await mudar(abrir, { assunto: abrir.assunto, texto: abrir.texto });
            if (x && await confirmDialog(`Você enviou para ${abrir.nome}?`, { okLabel: 'Enviei' })) { const y = await mudar(abrir, { enviado: true }); const prox = y?.contatos.find((c) => c.marcado && c.estado !== 'enviado'); setAbrir(prox ? { ...prox } : null); if (!prox) soltarConfete(90); }
          }}><ExternalLink size={16} /> Abrir no Gmail</button>}</>)}>
      {abrir && <div className="col" style={{ gap: 12 }}><small className="text2">{abrir.email}{abrir.site ? <> · <a href={abrir.site} target="_blank" rel="noreferrer">ver site</a></> : null}</small>
        <Field label="Assunto"><input className="input" value={abrir.assunto} readOnly={abrir.estado === 'enviado'} onChange={(e) => setAbrir({ ...abrir, assunto: e.target.value })} /></Field>
        <Field label="Mensagem"><textarea className="textarea" rows={9} value={abrir.texto} readOnly={abrir.estado === 'enviado'} onChange={(e) => setAbrir({ ...abrir, texto: e.target.value })} /></Field>
        <div className="pr-rodape"><small>Vai junto, sempre:</small>{rodape(sit.quem).trim()}</div></div>}
    </Modal>
    <LigarGmail open={gmail} atual={sit.gmail?.email} onClose={() => setGmail(false)} onSit={setSit} onLigado={() => { setGmail(false); void enviar(); }} />
  </>);
}

function LigarGmail({ open, atual, onClose, onSit, onLigado }: { open: boolean; atual?: string; onClose: () => void; onSit: (s: Partial<Situacao>) => void; onLigado: () => void }) {
  const [email, setEmail] = useState(''), [senha, setSenha] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const ligar = async () => {
    setBusy(true); setMsg('');
    try { const s = await conectarGmail(email, senha); onSit({ gmail: s.gmail }); setSenha(''); toast.ok('Gmail ligado!'); if (await confirmDialog('Gmail ligado! Quer enviar as mensagens agora?', { okLabel: 'Enviar agora' })) onLigado(); else onClose(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Ligar o seu Gmail" footer={<><button className="btn ghost" onClick={onClose}>Agora não</button><button className="btn primary verde" disabled={busy || !email || !senha} onClick={() => void ligar()}>{busy ? <Spinner /> : 'Testar e ligar'}</button></>}>
      <div className="col" style={{ gap: 14 }}>
        <p className="text2">O Google cria uma senha especial só para este app. A sua senha normal não serve e ninguém precisa dela.</p>
        <ol className="pr-guia">
          <li><span>1</span><div><b>Ligue a verificação em duas etapas</b><a href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer">Abrir no Google <ExternalLink size={13} /></a></div></li>
          <li><span>2</span><div><b>Crie a senha de app</b><small>Escreva o nome CVS e toque em Criar. Copie as 16 letras.</small><a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Abrir senhas de app <ExternalLink size={13} /></a></div></li>
          <li><span>3</span><div><b>Cole aqui</b></div></li>
        </ol>
        <Field label="Seu Gmail"><input className="input" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="voce@gmail.com" /></Field>
        <Field label="Senha de app (16 letras)"><input className="input" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="abcd efgh ijkl mnop" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} /></Field>
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
        <p className="small text2">🔒 Fica guardada com cadeado no servidor. São no máximo 40 envios por dia, para proteger a sua conta. Você pode apagar a senha no Google quando quiser.</p>
        {atual && <button type="button" className="pr-link" onClick={async () => { try { const s = await desligarGmail(); onSit({ gmail: s.gmail }); toast.ok('Gmail desligado.'); onClose(); } catch (e) { erroDe(e); } }}>Desligar {atual}</button>}
      </div>
    </Modal>
  );
}
