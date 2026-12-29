// Prospecção: o Sherlock acha clientes novos em poucos toques. Tudo já vem preenchido com o que a empresa contou no áudio do começo.
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, ExternalLink, Image as Imagem, List, Pencil, Send, Share2, Wand2, X } from 'lucide-react';
import { BannerEmail } from '../components/BannerEmail';
import { CenaBusca } from '../components/CenaBusca';
import { soltarConfete } from '../components/Confete';
import { SherlockVivo } from '../components/SherlockVivo';
import { Field, Modal, confirmDialog, toast } from '../components/ui';
import { Espera } from '../components/Espera';
import { MicButton } from '../components/Voice';
import { GASTO_MEDIO } from '../lib/creditos';
import { ALVOS, falta as tempo, lerLista, linkGmail, qtd, rodape, TIPOS, TRABALHANDO, type Banner, type Busca, type Chance, type Contato, type Ideia, type QuemEscreve, type TipoEmail } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { connectorConf } from '../services/connector';
import { apagarBusca, conectarGmail, desligarGmail, enviarTodas, escreverMensagens, ideiaDaEmpresa, ideiaPronta, mudarContato, pararBusca, procurarClientes, verBusca, verProspeccao, type Situacao } from '../services/prospeccao';
import { useApp } from '../store/store';

const CHANCE: Record<Chance, { emoji: string; nome: string }> = { boa: { emoji: '🟢', nome: 'Boa chance' }, media: { emoji: '🟡', nome: 'Pode funcionar' }, fora: { emoji: '⚪', nome: 'Tirei da lista' } };
const erroDe = (e: unknown) => toast.err(e instanceof Error ? e.message : String(e));

export function ProspeccaoPage() {
  const [sit, setSit] = useState<Situacao | null>(null);
  const [erro, setErro] = useState('');
  const [b, setB] = useState<Busca | null>(null);
  const carregar = useCallback(async (abrir = false) => {
    try {
      const s = await verProspeccao(); setSit(s); setErro('');
      if (abrir) { const viva = s.buscas.find((x) => !['feito', 'erro'].includes(x.etapa)); if (viva) setB(viva); }
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void carregar(true); }, [carregar]);
  const id = b?.id, etapa = b?.etapa;
  useEffect(() => { window.scrollTo(0, 0); }, [id, etapa]);
  // durante a busca e as mensagens a tela é toda do trabalho, sem menus em volta
  useEffect(() => { document.body.classList.toggle('imersivo', !!id); return () => document.body.classList.remove('imersivo'); }, [id]);
  useEffect(() => {
    if (!id || !etapa || !(TRABALHANDO.includes(etapa) || etapa === 'enviando')) return;
    let vivo = true;
    const t = setInterval(() => { void verBusca(id).then((x) => { if (!vivo) return; if (x.etapa === 'prontos' && etapa !== 'prontos') soltarConfete(60); if (x.etapa === 'feito') { soltarConfete(90); void carregar(); } setB(x); }).catch(() => undefined); }, etapa === 'enviando' ? 5000 : 1200);
    return () => { vivo = false; clearInterval(t); };
  }, [id, etapa, carregar]);

  const inicio = () => { setB(null); void carregar(); };
  const parar = async () => { if (!b) return; if (b.etapa !== 'enviando' && !(await confirmDialog('Cancelar a busca?', { okLabel: 'Cancelar busca' }))) return; try { setB(await pararBusca(b.id)); } catch (e) { erroDe(e); } };

  if (erro) return <div className="page prospec"><div className="pr-vazio"><span className="pr-emoji" aria-hidden>📡</span><b>Não consegui abrir agora</b><p>{erro}</p><button className="btn primary" onClick={() => void carregar(true)}>Tentar de novo</button></div></div>;
  if (!sit) return <div className="page prospec"><Espera id="abrir-prospeccao" segundos={3} texto="Abrindo a prospecção" /></div>;
  if (!b) return <div className="page prospec"><Comecar sit={sit} setSit={(s) => setSit({ ...sit, ...s })} onBusca={setB} abrir={setB} recarregar={() => void carregar()} /></div>;

  const cena = TRABALHANDO.includes(b.etapa) || b.etapa === 'enviando';
  const titulo = cena ? 'Prospecção' : b.etapa === 'prontos' ? 'Escolha os clientes' : b.etapa === 'erro' ? 'Prospecção' : b.etapa === 'feito' ? 'Enviadas' : 'Suas mensagens';
  return (
    <div className="page prospec cheia">
      <header className="pr-topo"><button className="icon-btn" aria-label="Voltar" onClick={inicio}><ArrowLeft size={20} /></button><h1>{titulo}</h1>{sit.exemplo && <span className="chip">demonstração</span>}</header>
      {cena ? <CenaBusca busca={b} onParar={() => void parar()} />
        : b.etapa === 'erro' ? <div className="pr-vazio"><SherlockVivo pose="escrever" className="pr-sherlock" /><b>Desta vez não deu</b><p>{b.recado}</p><button className="btn primary grande" onClick={inicio}>Procurar de novo</button></div>
        : b.etapa === 'prontos' ? <Achados b={b} setB={setB} />
        : <Mensagens key={b.id} b={b} setB={setB} sit={sit} setSit={(s) => setSit({ ...sit, ...s })} onNovo={inicio} />}
    </div>
  );
}

// ---------------- começo: tudo preenchido; tocar em uma linha abre só aquela escolha ----------------
type Folha = 'quem' | 'oferta' | 'onde' | 'tipo' | 'banner' | null;
function Comecar({ sit, setSit, onBusca, abrir, recarregar }: { sit: Situacao; setSit: (s: Partial<Situacao>) => void; onBusca: (b: Busca) => void; abrir: (b: Busca) => void; recarregar: () => void }) {
  const company = useApp((s) => s.company);
  const [ideia, setIdeia] = useState<Ideia>(ideiaPronta);
  const [mexeu, setMexeu] = useState({ alvo: false, oferta: false });
  const [tipo, setTipo] = useState<TipoEmail>('empresa');
  const [alvo, setAlvo] = useState(ideia.alvos[0].nome);
  const [outro, setOutro] = useState('');
  const [cidade, setCidade] = useState(company.city ? `${company.city}${company.uf ? `, ${company.uf}` : ''}` : '');
  const [quantos, setQuantos] = useState(20);
  const [oferta, setOferta] = useState(ideia.oferta);
  const [lista, setLista] = useState('');
  const [folha, setFolha] = useState<Folha>(null);
  const [busy, setBusy] = useState(false);
  // a ideia feita sob medida chega depois; só troca o que a pessoa ainda não mexeu
  useEffect(() => { let vivo = true; void ideiaDaEmpresa().then((i) => { if (vivo) setIdeia(i); }).catch(() => undefined); return () => { vivo = false; }; }, []);
  useEffect(() => { if (!mexeu.alvo) setAlvo(ideia.alvos[0].nome); if (!mexeu.oferta) setOferta(ideia.oferta); }, [ideia]); // eslint-disable-line react-hooks/exhaustive-deps
  const publico = outro.trim() || alvo, doAudio = !!ideia.oferta && oferta.trim() === ideia.oferta, pessoas = lerLista(lista).length;
  const falta: Folha = tipo === 'lista' ? (!pessoas ? 'tipo' : !oferta.trim() ? 'oferta' : null) : !oferta.trim() ? 'oferta' : !cidade.trim() ? 'onde' : null;
  const ir = async () => {
    if (falta) return setFolha(falta);
    setBusy(true);
    try { onBusca(await procurarClientes({ tipo, alvo: publico, cidade: cidade.trim(), quantos, oferta: oferta.trim(), lista })); } catch (e) { erroDe(e); } finally { setBusy(false); }
  };
  const linha = (f: Folha, emoji: string, rotulo: string, valor: string, selo = '') => (
    <button type="button" className={cls('pr-escolha', !valor && 'vazia')} onClick={() => setFolha(f)}>{emoji && <span className="pr-ic" aria-hidden>{emoji}</span>}<span className="grow"><small>{rotulo}{selo && <em>{selo}</em>}</small><b>{valor || 'Toque aqui'}</b></span><ChevronRight size={20} /></button>
  );
  const pronto = <button className="btn primary verde grande" onClick={() => setFolha(null)}>Pronto</button>;
  return (<>
    <section className="pr-heroi">
      <div><small>Prospecção{sit.exemplo ? ' · demonstração' : ''}</small><h1>Vou achar clientes para você</h1><p>{ideia.oferta ? 'Já preparei tudo com o que você me contou.' : 'Conte o que você vende e eu começo.'}</p></div>
      <SherlockVivo pose="olhar" className="pr-sherlock" />
    </section>
    <div className="pr-escolhas">
      {tipo === 'lista' ? linha('tipo', '📋', 'Quem vai receber', pessoas ? qtd(pessoas, 'pessoa da sua lista', 'pessoas da sua lista') : '') : linha('quem', ALVOS.find((a) => a.nome === publico)?.emoji ?? '🎯', 'Quem procurar', publico, outro.trim() || mexeu.alvo ? '' : 'combina com você')}
      {linha('oferta', '💼', 'O que você oferece', oferta, doAudio ? 'você já me contou' : '')}
      {tipo !== 'lista' && <div className="pr-duas">{linha('onde', '', 'Cidade', cidade)}{linha('tipo', '', 'Quantos', `${quantos} ${tipo === 'gmail' ? 'Gmails' : 'e-mails'}`)}</div>}
      <button type="button" className="pr-escolha" onClick={() => setFolha('banner')}><span className="pr-ic" aria-hidden>🖼️</span><span className="grow"><small>Banner no e-mail</small>{sit.banner ? <img src={sit.banner.imagem} alt="Banner da sua empresa" /> : <b>Colocar o banner da empresa</b>}</span><ChevronRight size={20} /></button>
    </div>
    <div className="pr-pe fixo coluna"><button className="btn primary verde grande" disabled={busy} onClick={() => void ir()}>{busy ? 'Começando…' : tipo === 'lista' ? 'Conferir a lista' : 'Procurar clientes'}</button>
      <small>⏱️ {tipo === 'lista' ? 'Leva menos de 1 minuto' : `Leva perto de ${tempo(60 + quantos * 3)}`}{sit.ia && ` · uns ${(tipo === 'lista' ? pessoas : GASTO_MEDIO.busca + quantos) * GASTO_MEDIO.mensagem} créditos`}</small></div>

    {sit.buscas.length > 0 && <section className="pr-antes"><h2>Buscas anteriores</h2>
      {sit.buscas.map((x) => { const n = x.contatos.filter((c) => c.estado === 'enviado').length, nome = x.tipo === 'lista' ? 'Minha lista' : x.alvo; return (
        <div key={x.id} className="pr-linha"><button type="button" onClick={() => abrir(x)}><span aria-hidden>{TIPOS.find((t) => t.id === x.tipo)?.emoji}</span><span className="grow"><b>{nome}</b><small>{x.etapa === 'erro' ? 'não deu certo' : `${x.achados} e-mails${n ? ` · ${qtd(n, 'enviado', 'enviados')}` : ''}`}{x.cidade ? ` · ${x.cidade}` : ''}</small></span><ChevronRight size={18} /></button>
          <button type="button" className="icon-btn plain" aria-label={`Apagar a busca ${nome}`} onClick={async () => { if (await confirmDialog('Apagar esta busca?', { danger: true, okLabel: 'Apagar' })) { try { await apagarBusca(x.id); recarregar(); } catch (e) { erroDe(e); } } }}><X size={16} /></button></div>); })}
    </section>}

    <Modal open={folha === 'quem'} onClose={() => setFolha(null)} title="Quem você quer como cliente?" footer={pronto}>
      <p className="text2 small">Os primeiros combinam mais com a sua empresa.</p>
      <div className="pr-opcoes mt12">{ideia.alvos.map((a) => { const sim = !outro.trim() && alvo === a.nome; return <button type="button" key={a.nome} aria-pressed={sim} className={cls('pr-opcao', sim && 'sim')} onClick={() => { setAlvo(a.nome); setOutro(''); setMexeu({ ...mexeu, alvo: true }); }}><span className="pr-emoji" aria-hidden>{ALVOS.find((x) => x.nome === a.nome)?.emoji}</span><span className="grow"><b>{a.nome}</b><small>{a.porque}</small></span><span className="pr-bola">{sim && <Check size={15} />}</span></button>; })}</div>
      <h4 className="pr-sub">Outros</h4>
      <div className="pr-grade">{ALVOS.filter((a) => !ideia.alvos.some((x) => x.nome === a.nome)).map((a) => <button type="button" key={a.id} aria-pressed={!outro.trim() && alvo === a.nome} className={cls(!outro.trim() && alvo === a.nome && 'sim')} onClick={() => { setAlvo(a.nome); setOutro(''); setMexeu({ ...mexeu, alvo: true }); }}><span aria-hidden>{a.emoji}</span>{a.nome}</button>)}</div>
      <div className="mt16"><Field label="Não achou? Escreva aqui"><input className="input" value={outro} maxLength={60} onChange={(e) => setOutro(e.target.value)} placeholder="Ex.: gráficas" /></Field></div>
    </Modal>
    <Modal open={folha === 'oferta'} onClose={() => setFolha(null)} title="O que você oferece?" footer={pronto}>
      <CampoOferta valor={oferta} onChange={(v) => { setOferta(v); setMexeu({ ...mexeu, oferta: true }); }} ideia={ideia.oferta} />
    </Modal>
    <Modal open={folha === 'onde'} onClose={() => setFolha(null)} title="Em qual cidade?" footer={pronto}>
      <input className="input grande" value={cidade} maxLength={60} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" aria-label="Cidade" autoComplete="address-level2" /><p className="small text2 mt12">Se for pequena, olho também as vizinhas.</p>
    </Modal>
    <Modal open={folha === 'tipo'} onClose={() => setFolha(null)} title="Que tipo de e-mail?" footer={pronto}>
      <div className="pr-opcoes">{TIPOS.map((x) => <button type="button" key={x.id} aria-pressed={tipo === x.id} className={cls('pr-opcao', tipo === x.id && 'sim')} onClick={() => setTipo(x.id)}><span className="pr-emoji" aria-hidden>{x.emoji}</span><span className="grow"><b>{x.nome}</b><small>{x.texto}</small></span><span className="pr-bola">{tipo === x.id && <Check size={15} />}</span></button>)}</div>
      {tipo === 'lista' ? <div className="mt16"><Field label="Cole a lista, um por linha" help="Só de quem já te conhece. Pode ter o nome junto."><textarea className="textarea" rows={6} value={lista} onChange={(e) => setLista(e.target.value)} placeholder={'Ana Souza, ana@gmail.com\nCarlos, carlos@empresa.com.br'} /></Field></div>
        : <><h4 className="pr-sub">Quantos?</h4><div className="pr-quantos">{[10, 20, 30, 40].map((n) => <button type="button" key={n} aria-pressed={quantos === n} className={cls(quantos === n && 'sim')} onClick={() => setQuantos(n)}>{n}</button>)}</div><p className="small text2 mt12">Até esse número: depende de quantas empresas da cidade divulgam o e-mail.</p></>}
    </Modal>
    <BannerEmail open={folha === 'banner'} onClose={() => setFolha(null)} banner={sit.banner ?? null} oferta={oferta} onBanner={(banner) => setSit({ banner })} />
  </>);
}

function CampoOferta({ valor, onChange, ideia }: { valor: string; onChange: (v: string) => void; ideia: string }) {
  return (<div className="col" style={{ gap: 12 }}>
    <p className="text2 small">{ideia ? 'Isto veio do que você me contou no começo. Quer oferecer outra coisa? Troque aqui.' : 'Conte em uma ou duas frases. Quanto mais claro, melhor a mensagem.'}</p>
    <textarea className="textarea" rows={5} maxLength={600} value={valor} onChange={(e) => onChange(e.target.value)} placeholder="Ex.: entregamos marmitas para equipes, com cardápio novo toda semana" aria-label="O que você oferece" />
    <div className="row" style={{ gap: 10 }}><MicButton size="sm" onResult={(r) => r.transcript && onChange((valor ? `${valor.trim()} ${r.transcript}` : r.transcript).slice(0, 600))} /><span className="small text2 grow">Ou fale</span>{ideia && valor.trim() !== ideia && <button type="button" className="pr-link" onClick={() => onChange(ideia)}>Voltar ao que contei</button>}</div>
  </div>);
}

// ---------------- o que passou na peneira ----------------
function Achados({ b, setB }: { b: Busca; setB: (b: Busca) => void }) {
  const [ids, setIds] = useState(() => b.contatos.filter((c) => c.marcado).map((c) => c.id));
  const [busy, setBusy] = useState(false);
  const de = (x: Chance) => b.contatos.filter((c) => c.chance === x);
  const fora = de('fora'), servem = b.contatos.length - fora.length;
  const linha = (c: Contato) => <label key={c.id} className="pr-contato"><input type="checkbox" checked={ids.includes(c.id)} onChange={() => setIds((x) => (x.includes(c.id) ? x.filter((i) => i !== c.id) : [...x, c.id]))} /><span className="pr-bola"><Check size={15} /></span><span className="grow"><b>{c.nome}</b><small>{c.email}</small>{c.km && <small className="pr-longe">📍 a {c.km} km de {b.cidade.split(',')[0]}</small>}</span></label>;
  return (<>
    <section className="pr-resultado"><SherlockVivo pose="achou" className="pr-sherlock" /><div><h2>{servem === 1 ? 'Achei 1 cliente!' : `Achei ${servem} clientes!`}</h2>
      <p>{b.tipo !== 'lista' && servem < b.quantos ? `Você pediu ${b.quantos}. Estes são os que divulgam o próprio e-mail.` : 'Toque para tirar quem você não quer.'}</p>
      {b.recado && <p className="small" style={{ color: 'var(--bad)' }}>{b.recado}</p>}</div></section>
    {(['boa', 'media'] as Chance[]).map((x) => de(x).length > 0 && <section key={x} className="pr-grupo"><h3>{CHANCE[x].emoji} {CHANCE[x].nome} <i>{de(x).length}</i></h3><p className="small text2">{x === 'boa' ? (b.tipo === 'lista' ? 'O endereço recebe e-mail.' : 'Está no site da empresa e o endereço recebe e-mail.') : 'O endereço recebe e-mail, mas pode ser antigo.'}</p>{de(x).map(linha)}</section>)}
    {fora.length > 0 && <details className="pr-fora"><summary>⚪ {qtd(fora.length, 'e-mail que tirei', 'e-mails que tirei')} da lista</summary>{fora.slice(0, 60).map((c) => <p key={c.id}><b>{c.email}</b><small>{c.motivo}</small></p>)}</details>}
    <p className="small text2">Conferi se o endereço existe e recebe e-mail. Não dá para garantir que a pessoa vai abrir ou responder.{b.tipo !== 'lista' && ' Fontes: sites das empresas e © colaboradores do OpenStreetMap.'}</p>
    <div className="pr-pe fixo coluna"><button className="btn primary verde grande" disabled={busy || !ids.length} onClick={async () => { setBusy(true); try { setB(await escreverMensagens(b.id, ids)); } catch (e) { erroDe(e); setBusy(false); } }}>{ids.length ? `Escrever ${qtd(ids.length, 'mensagem', 'mensagens')}` : 'Escolha pelo menos um'}</button><small>Você lê tudo antes de enviar</small></div>
  </>);
}

// ---------------- mensagens: ver como chega, ajustar e enviar ----------------
/** o e-mail do jeito que o cliente vê, com o banner e a assinatura */
function Email({ c, quem, banner }: { c: Contato; quem: QuemEscreve; banner?: Banner | null }) {
  const img = banner && <img className="em-banner" src={banner.imagem} alt="Banner da sua empresa" />;
  const [nome, resto] = [quem.dono || quem.empresa, rodape(quem).trim().split('\n\n')];
  return (
    <article className="em">
      <header><span className="em-foto" aria-hidden>{nome.charAt(0).toUpperCase()}</span><span className="grow"><b>{quem.empresa}</b><small>para {c.email}</small></span></header>
      <h3>{c.assunto}</h3>
      {banner?.onde === 'topo' && img}
      <div className="em-texto">{c.texto}</div>
      <div className="em-assina">{resto[0]}</div>
      {banner?.onde === 'fim' && img}
      <small className="em-sair">{resto[1]}</small>
    </article>
  );
}

function Mensagens({ b, setB, sit, setSit, onNovo }: { b: Busca; setB: (b: Busca) => void; sit: Situacao; setSit: (s: Partial<Situacao>) => void; onNovo: () => void }) {
  const [cid, setCid] = useState('');
  const [folha, setFolha] = useState<'editar' | 'todas' | 'oferta' | 'banner' | 'gmail' | null>(null);
  const [ass, setAss] = useState(''), [texto, setTexto] = useState(''), [oferta, setOferta] = useState(b.oferta);
  const [umPorUm, setUmPorUm] = useState(false);
  const [busy, setBusy] = useState(false);
  const lista = b.contatos.filter((c) => c.marcado || c.estado === 'enviado');
  const faltam = lista.filter((c) => c.estado !== 'enviado' && c.chance !== 'fora'), enviados = lista.filter((c) => c.estado === 'enviado').length;
  const i = Math.max(0, lista.findIndex((c) => c.id === cid)), c = lista[i], fim = b.etapa === 'feito';
  const enviar = async () => { setBusy(true); try { setB(await enviarTodas(b.id)); } catch (e) { erroDe(e); } finally { setBusy(false); } };
  const mudar = async (p: Parameters<typeof mudarContato>[2]) => { try { const x = await mudarContato(b.id, c.id, p); setB(x); return x; } catch (e) { erroDe(e); return null; } };
  const confirmarEnvio = async () => {
    if (!(await confirmDialog(`Você enviou para ${c.nome}?`, { okLabel: 'Enviei' }))) return;
    const x = await mudar({ enviado: true }), prox = x?.contatos.find((y) => y.marcado && y.estado !== 'enviado');
    if (prox) setCid(prox.id); else if (x) soltarConfete(90);
  };
  const arquivo = async () => { const r = await fetch(sit.banner!.imagem); const bl = await r.blob(); return new File([bl], bl.type === 'image/png' ? 'banner.png' : 'banner.jpg', { type: bl.type }); };
  const podeMandarFoto = !!sit.banner && typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] });
  const comBanner = async () => {
    try {
      const f = await arquivo();
      await navigator.clipboard?.writeText(c.email).then(() => toast.ok(`${c.email} copiado. Cole no campo Para.`), () => undefined);
      await navigator.share({ files: [f], title: c.assunto, text: c.texto + rodape(sit.quem) });
      await confirmarEnvio();
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.err('Este aparelho não deixou mandar a imagem junto. Use o botão Abrir no Gmail.'); }
  };
  if (!c) return <div className="pr-vazio"><SherlockVivo pose="olhar" className="pr-sherlock" /><b>Nenhuma mensagem por aqui</b><button className="btn primary grande" onClick={onNovo}>Procurar clientes</button></div>;
  return (<>
    {fim && <section className="pr-resultado"><SherlockVivo pose="achou" className="pr-sherlock" /><div><h2>{qtd(enviados, 'mensagem enviada', 'mensagens enviadas')}!</h2><p>As respostas chegam no seu Gmail. Se alguém pedir para sair, marque aqui.</p></div></section>}
    {b.recado && <div className="banner">{b.recado}</div>}
    <div className="pr-passa"><button type="button" className="icon-btn" aria-label="Mensagem anterior" disabled={i === 0} onClick={() => setCid(lista[i - 1].id)}><ChevronLeft size={20} /></button>
      <button type="button" className="pr-qual" onClick={() => setFolha('todas')}><b>{c.nome}</b><small><List size={14} /> {i + 1} de {lista.length}{c.estado === 'enviado' ? ' · ✅ enviada' : c.estado === 'falhou' ? ' · ⚠️ não foi' : ''}</small></button>
      <button type="button" className="icon-btn" aria-label="Próxima mensagem" disabled={i === lista.length - 1} onClick={() => setCid(lista[i + 1].id)}><ChevronRight size={20} /></button></div>
    {c.estado === 'falhou' && c.erro && <div className="banner">{c.erro}</div>}
    <Email c={c} quem={sit.quem} banner={sit.banner} />
    {c.estado === 'enviado'
      ? <button className="btn ghost grande" onClick={async () => { if (await mudar({ sair: true })) toast.ok('Anotado. Não escrevo mais para este e-mail.'); }}>{c.nome} pediu para sair</button>
      : <div className="pr-acoes">
        <button type="button" onClick={() => { setAss(c.assunto); setTexto(c.texto); setFolha('editar'); }}><Pencil size={19} />Editar</button>
        <button type="button" onClick={() => setFolha('banner')}><Imagem size={19} />{sit.banner ? 'Banner' : 'Pôr banner'}</button>
        <button type="button" onClick={() => { setOferta(b.oferta || sit.quem.oferta); setFolha('oferta'); }}><Wand2 size={19} />Oferecer outra coisa</button>
      </div>}

    {fim ? <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={onNovo}>Procurar mais clientes</button></div>
      : !!faltam.length && <div className="pr-pe fixo coluna">
        {sit.exemplo ? <button className="btn primary verde grande" disabled={i === lista.length - 1} onClick={() => setCid(lista[i + 1].id)}>{i === lista.length - 1 ? 'Você viu todas' : 'Ver a próxima'}</button>
          : umPorUm && c.estado !== 'enviado' ? <>
            <button className="btn primary verde grande" onClick={() => { window.open(linkGmail(c, sit.quem), '_blank', 'noopener'); void confirmarEnvio(); }}><ExternalLink size={18} /> Abrir no Gmail</button>
            {podeMandarFoto ? <button className="btn ghost grande" onClick={() => void comBanner()}><Share2 size={18} /> Mandar com o banner</button> : sit.banner && <small>O banner vai sozinho quando você liga o Gmail.</small>}
            <button type="button" className="pr-link" onClick={() => setUmPorUm(false)}>Voltar</button></>
          : sit.gmail ? <><button className="btn primary verde grande" disabled={busy} onClick={() => void enviar()}><Send size={18} /> {busy ? 'Começando…' : `Enviar ${faltam.length === 1 ? 'a mensagem' : `as ${faltam.length} mensagens`}`}</button><small>Por {sit.gmail.email} · leva {tempo(faltam.length * 75)} <button type="button" className="pr-link" onClick={() => setFolha('gmail')}>trocar</button></small></>
          : connectorConf() && <><button className="btn primary verde grande" onClick={() => setFolha('gmail')}><Send size={18} /> Enviar todas pelo meu Gmail</button><button type="button" className="pr-link" onClick={() => { setUmPorUm(true); setCid(faltam[0].id); }}>Enviar uma por uma, sem ligar o Gmail</button></>}
      </div>}

    <Modal open={folha === 'todas'} onClose={() => setFolha(null)} title={qtd(lista.length, 'mensagem', 'mensagens')}>
      {lista.map((x) => <button type="button" key={x.id} className="pr-msg" onClick={() => { setCid(x.id); setFolha(null); }}><span className="grow"><b>{x.nome}</b><small>{x.estado === 'enviado' ? '✅ enviada' : x.estado === 'falhou' ? `⚠️ ${x.erro}` : x.assunto}</small></span><ChevronRight size={18} /></button>)}
    </Modal>
    <Modal open={folha === 'editar'} onClose={() => setFolha(null)} title={c.nome} footer={<button className="btn primary verde grande" onClick={async () => { if (await mudar({ assunto: ass, texto })) { toast.ok('Salvo.'); setFolha(null); } }}>Salvar</button>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Assunto"><input className="input" value={ass} maxLength={120} onChange={(e) => setAss(e.target.value)} /></Field>
        <Field label="Mensagem"><textarea className="textarea" rows={13} maxLength={3000} value={texto} onChange={(e) => setTexto(e.target.value)} /></Field>
        <small className="text2">A assinatura{sit.banner ? ' e o banner entram' : ' entra'} sozinha depois do texto.</small></div>
    </Modal>
    <Modal open={folha === 'oferta'} onClose={() => setFolha(null)} title="Oferecer outra coisa" footer={<button className="btn primary verde grande" disabled={!oferta.trim() || oferta.trim() === b.oferta} onClick={async () => { try { const x = await escreverMensagens(b.id, faltam.map((y) => y.id), oferta.trim()); setFolha(null); setB(x); } catch (e) { erroDe(e); } }}>Escrever {faltam.length === 1 ? 'de novo' : `as ${faltam.length} de novo`}</button>}>
      <CampoOferta valor={oferta} onChange={setOferta} ideia={sit.quem.oferta} /><p className="small text2 mt12">As mensagens que ainda não foram enviadas mudam, inclusive as que você editou.</p>
    </Modal>
    <BannerEmail open={folha === 'banner'} onClose={() => setFolha(null)} banner={sit.banner ?? null} oferta={b.oferta || sit.quem.oferta} onBanner={(banner) => setSit({ banner })} />
    <LigarGmail open={folha === 'gmail'} atual={sit.gmail?.email} onClose={() => setFolha(null)} onSit={setSit} onLigado={() => { setFolha(null); void enviar(); }} />
  </>);
}

function LigarGmail({ open, atual, onClose, onSit, onLigado }: { open: boolean; atual?: string; onClose: () => void; onSit: (s: Partial<Situacao>) => void; onLigado: () => void }) {
  const [email, setEmail] = useState(''), [senha, setSenha] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const ligar = async () => {
    setBusy(true); setMsg('');
    try { const s = await conectarGmail(email, senha); onSit({ gmail: s.gmail }); setSenha(''); toast.ok('Gmail ligado!'); if (await confirmDialog('Gmail ligado! Quer enviar as mensagens agora?', { okLabel: 'Enviar agora' })) onLigado(); else onClose(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Ligar o seu Gmail" footer={<><button className="btn ghost" onClick={onClose}>Agora não</button><button className="btn primary verde" disabled={busy || !email || !senha} onClick={() => void ligar()}>{busy ? <Espera id="gmail" segundos={5} texto="Testando" curto /> : 'Testar e ligar'}</button></>}>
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
