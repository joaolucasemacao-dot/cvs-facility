// Espião: a pessoa só diz o que vende. Ele resume, busca, escolhe os mais fortes, recomenda e a Jesse já deixa a arte pronta.
// Mandar um print ou um vídeo continua existindo, como segundo caminho.
import { AoVoltar } from '../../components/voltar';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Camera, Check, ChevronRight, Clapperboard, Clock, Copy, ExternalLink, GalleryHorizontal, Image as Foto, Layers, Lightbulb, Quote, Search, ShieldAlert, Tag, Trash2, TrendingUp, Type, Users, Wand2 } from 'lucide-react';
import { AGENTS, temFerramenta, temNoPlano } from '../../agents/registry';
import { AgentScope, confirmDialog, toast } from '../../components/ui';
import { Espera } from '../../components/Espera';
import { MicButton } from '../../components/Voice';
import { go } from '../../components/router';
import { aiReady, friendlyError, useAiOn } from '../../lib/ai';
import { blobUrl } from '../../lib/blobs';
import { roteiroEmTexto, type Campeao } from '../../lib/campeao';
import { copiarTexto } from '../../lib/copiar';
import { timeAgo } from '../../lib/dates';
import { FORMATO, gente, ideiaDaArte, ideiaEmTexto, juntar, motivo, NOME_SINAL, pedidoParaArte, seuNegocio, tempoNoAr, type Analise, type AnuncioVisto, type FormatoIdeia, type Ideia } from '../../lib/espiao';
import { cls } from '../../lib/util';
import { setPendingCommand, takePendingCommand } from '../../services/command';
import { analisar, apagarAnalise, espiar, eVideo, fotoDoAnuncio, pedidoDaVez, ramoDaEmpresa, situacao, trabalho, type Etapa, type Material, type Passo, type Situacao } from '../../services/espiao';
import { levarRoteiro } from '../../services/videos';
import { useApp } from '../../store/store';

const copiar = async (t: string) => { try { await copiarTexto(t); toast.ok('Copiado.'); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };
const PASSO: Record<Passo, [string, number]> = { video: ['Olhando o vídeo, cena por cena', 8], som: ['Ouvindo o que é falado', 15], pensando: ['Descobrindo por que funciona', 14] };
const topo = () => window.scrollTo(0, 0);
const MODELO = 'Ex.: clareamento dental na minha clínica';

export function EspiaoPage() {
  const t = useSyncExternalStore(trabalho.ouvir, trabalho.ver), ia = useAiOn();
  const [s, setS] = useState<Situacao | null>(null), [pedido, setPedido] = useState(''), [erro, setErro] = useState(''), [nova, setNova] = useState(false);
  const [passo, setPasso] = useState<[Passo, number | undefined] | null>(null), [aberta, setAberta] = useState<Analise | null>(null), [figura, setFigura] = useState('');
  useEffect(() => { let on = true; const chat = takePendingCommand('espiao');
    void situacao().then((x) => { if (!on) return; setS(x); const p = chat && x.ligado ? chat : pedidoDaVez(x); if (p) void espiar(p); else if (chat) setPedido(chat); }).catch((e) => { if (on) { setS({ ligado: false, ultima: null, analises: [] }); setErro(friendlyError(e)); } }); return () => { on = false; }; }, []);
  useEffect(() => () => { if (figura) URL.revokeObjectURL(figura); }, [figura]);
  // terminou: mostra a recomendação e guarda na lista
  useEffect(() => { const f = t.feita; if (!f) return; setS((x) => x && { ...x, analises: [f, ...x.analises.filter((a) => a.id !== f.id)].slice(0, 20) }); }, [t.feita]);
  const pronta = t.feita?.id; useEffect(() => { if (pronta) { setNova(false); setAberta(null); topo(); } }, [pronta]);

  const buscar = (texto: string) => { setErro(''); setPedido(texto); setNova(false); setAberta(null); topo(); void espiar(texto); };
  const olhar = async (m: Material) => {
    setErro(''); setPasso(['pensando', undefined]); topo();
    const img = m.tipo === 'arquivos' ? m.arquivos.find((f) => !eVideo(f)) : undefined;
    setFigura(img ? URL.createObjectURL(img) : '');
    try { const a = await analisar(m, (p, q) => setPasso([p, q])); setAberta(a); setS((x) => x && { ...x, analises: [a, ...x.analises].slice(0, 20) }); }
    catch (e) { setErro(friendlyError(e)); } finally { setPasso(null); topo(); }
  };
  const fechar = () => { setAberta(null); setFigura(''); topo(); };
  const apagar = async (a: Analise) => { if (!(await confirmDialog(a.achado ? 'Apagar esta recomendação?' : 'Apagar esta análise?', { danger: true, okLabel: 'Apagar' }))) return; try { const l = await apagarAnalise(a.id); trabalho.limpar(); setS((x) => x && { ...x, analises: l }); fechar(); setNova(true); } catch (e) { toast.err(friendlyError(e)); } };
  const casca = (c: React.ReactNode) => <AgentScope agent="espiao" className="page es">{c}</AgentScope>;

  if (passo) return casca(<><section className="es-olhando"><img src="./agents/espiao-tablet.webp" alt="" /><h1>Analisando</h1></section><Espera key={passo[0]} id={`espiao-${passo[0]}`} segundos={PASSO[passo[0]][1]} texto={PASSO[passo[0]][0]} progresso={passo[1]} /></>);
  if (t.etapa) return casca(<Trabalhando etapa={t.etapa} termos={t.termos} lidos={t.lidos} ia={ia} />);
  if (aberta && !aberta.achado) return casca(<Resultado a={aberta} figura={figura} voltar={fechar} apagar={() => void apagar(aberta)} />);
  const achada = aberta ?? (!nova && !t.nada && !t.erro ? t.feita ?? s?.analises.find((a) => a.achado) : undefined);
  if (achada?.achado) return casca(<Recomendacao key={achada.id} a={achada.id === t.feita?.id ? t.feita : achada} vistos={achada.id === t.feita?.id ? t.vistos : []} desenhando={t.desenhando === achada.id} outra={() => { setNova(true); setAberta(null); setPedido(''); topo(); }} apagar={() => void apagar(achada)} onIdeias={(a) => void olhar({ tipo: 'anuncio', a })} />);

  const ramo = ramoDaEmpresa(), problema = erro || t.erro, guardadas = s?.analises ?? [];
  return casca(<>
    <section className="es-heroi">
      <div className="es-topo"><div><small>{AGENTS.espiao.name}</small><h1>O que você quer vender mais?</h1></div><img src="./agents/espiao-espreita.webp" alt="" /></div>
      <form onSubmit={(e) => { e.preventDefault(); if (s?.ligado) buscar(pedido || ramo); }}>
        <div className="es-campo alto"><textarea value={pedido} rows={2} maxLength={500} enterKeyHint="search" onChange={(e) => { setPedido(e.target.value); setErro(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} placeholder={ramo ? `Ex.: ${ramo}` : MODELO} aria-label="O que você quer vender mais?" /><MicButton size="sm" onResult={(r) => { if (r.transcript.trim()) { if (s?.ligado) buscar(r.transcript); else setPedido(r.transcript); } }} /></div>
        <button className="es-botao" disabled={!s?.ligado || (!pedido.trim() && !ramo)}><Search size={19} aria-hidden /> Procurar para mim</button>
        <p>Fale do seu jeito. Eu escolho as palavras, procuro e te digo o que fazer.</p>
      </form>
    </section>
    {s && !s.ligado && !problema && <p className="es-motivo">{s.venceu ? 'A busca parou de funcionar.' : 'A busca ainda não foi ligada.'} Quem te vendeu o sistema liga isso para você.</p>}
    {problema && <p className="fe-erro" role="alert" style={{ marginTop: 0 }}>{problema}</p>}
    {t.nada && !problema && <section className="fe-cartao centro"><img className="es-vazio" src="./agents/espiao-tablet.webp" alt="" /><b className="fe-titulo" style={{ margin: 0 }}>Ninguém está anunciando isso agora</b><p className="fe-nota">Procurei por {juntar(t.termos)}. Tente dizer de um jeito mais comum.</p></section>}
    {!!guardadas.length && <section><h2 className="fe-titulo">O que eu já achei</h2><div className="fe-lista">{guardadas.map((a) => <button type="button" key={a.id} className="fe-linha" onClick={() => { setAberta(a); topo(); }}><span className="fe-mini">{a.achado ? <TrendingUp size={20} aria-hidden /> : <Lightbulb size={20} aria-hidden />}</span><span className="grow"><b>{a.achado ? a.achado.termos.join(', ') : a.de}</b><small>{a.achado ? 'Recomendação' : 'Anúncio que você mandou'} · {timeAgo(a.quando)}</small></span><ChevronRight size={18} aria-hidden /></button>)}</div></section>}
    <Mandar ia={ia} onMandar={(m) => void olhar(m)} />
    <p className="fe-nota">Os anúncios são públicos. A Meta não mostra quanto cada empresa gastou ou vendeu.</p>
  </>);
}

const ETAPAS: [Etapa, string][] = [['resumo', 'Entendendo o que você quer'], ['busca', 'Procurando os anúncios mais vistos'], ['olhar', 'Separando os que mais crescem'], ['ideias', 'Montando a sua recomendação']];
function Trabalhando({ etapa, termos, lidos, ia }: { etapa: Etapa; termos: string[]; lidos: number; ia: boolean }) {
  const n = ETAPAS.findIndex(([e]) => e === etapa);
  const feito = (e: Etapa) => (e === 'resumo' ? termos.join(' · ') : e === 'busca' ? `${lidos} ${lidos === 1 ? 'anúncio lido' : 'anúncios lidos'}` : '');
  return (
    <section className="es-corre"><div className="es-pista"><i /><img src="./agents/espiao-correndo.webp" alt="" /></div>
      <Espera id={ia ? 'espiao-tudo-ia' : 'espiao-tudo'} segundos={ia ? 32 : 9} texto="Pode deixar comigo" className="colada" />
      <ol className="es-etapas">{ETAPAS.map(([e, nome], i) => <li key={e} className={cls(i < n && 'ok', i === n && 'agora')}><span aria-hidden>{i < n ? <Check size={15} /> : i + 1}</span><div><b>{nome}</b>{i < n && feito(e) && <small>{feito(e)}</small>}</div></li>)}</ol>
    </section>
  );
}

/** "Achei legal para a sua clínica": o tipo de anúncio, a arte pronta, as ideias e de onde veio */
function Recomendacao({ a, vistos, desenhando, outra, apagar, onIdeias }: { a: Analise; vistos: AnuncioVisto[]; desenhando: boolean; outra: () => void; apagar: () => void; onIdeias: (a: AnuncioVisto) => void }) {
  const [todos, setTodos] = useState(false), c = a.achado!, jesse = temNoPlano('mac'), daArte = ideiaDaArte(a.ideias), resto = vistos.filter((v) => !c.base.some((b) => b.id === v.id));
  const post = useApp((x) => (c.arte ? x.posts.find((p) => p.id === c.arte) : undefined));
  return (
    <>
      <div className="es-volta"><button type="button" className="btn soft sm" onClick={outra}><Search size={17} /> Procurar outra coisa</button><button type="button" className="icon-btn plain" aria-label="Apagar esta recomendação" onClick={apagar}><Trash2 size={19} /></button></div>
      <section className="es-heroi curto"><div className="es-topo"><div><small>Achei legal para {seuNegocio(`${ramoDaEmpresa()} ${ramoDaEmpresa() ? '' : c.pedido}`)}</small><h1>{c.frase}</h1></div><img src="./agents/espiao-joinha.webp" alt="" /></div></section>
      {c.exemplo && <p className="es-motivo"><b>Isto é um exemplo.</b> Os anúncios de verdade aparecem quando a busca for ligada.</p>}
      <p className="fe-nota">Procurei por <b>{juntar(c.termos)}</b>{c.exemplo ? '' : ` e li ${c.lidos} anúncios`}{c.exemplo ? '' : c.fonte === 'europa' ? ' em português, de Portugal e da Europa' : c.fonte === 'brasil' ? ' que estão no ar no Brasil' : ''}. {timeAgo(a.quando)[0].toUpperCase()}{timeAgo(a.quando).slice(1)}.</p>
      {c.campeao && <MaisViral c={c.campeao} exemplo={c.exemplo} tema={c.termos[0] ?? c.pedido} />}
      {(desenhando || post) && <section className="es-ideia"><header><b>{post ? 'A arte já está pronta' : `${AGENTS.mac.name} está fazendo a arte`}</b></header>{post ? <Arte chave={post.renderKey} abrir={() => go(`/agente/mac?post=${post.id}`)} /> : <Espera id="espiao-arte" segundos={aiReady() ? 45 : 6} texto="Desenhando a primeira ideia" className="colada" />}</section>}
      <h2 className="fe-titulo">{a.ideias.length === 1 ? 'A ideia pronta' : `${a.ideias.length} ideias prontas`}</h2>
      {a.ideias.map((i) => <CartaoIdeia key={i.titulo + i.frase} i={i} jesse={jesse && !(i === daArte && (desenhando || !!post))} />)}
      {a.porque.length > 0 && <section className="fe-lista es-leitura"><div><Lightbulb size={19} aria-hidden /><span><small>Por que este tipo</small><ul>{a.porque.map((p) => <li key={p}>{p}</li>)}</ul></span></div>{a.cuidado && <div><ShieldAlert size={19} aria-hidden /><span><small>Cuidado</small><p>{a.cuidado}</p></span></div>}</section>}
      {c.base.length > 0 && <section className="es-lista"><h2 className="fe-titulo">De onde eu tirei isso</h2>{(todos ? [...c.base, ...resto] : c.base).map((x) => <Cartao key={x.id} a={x} exemplo={c.exemplo} onIdeias={() => onIdeias(x)} />)}
        {!todos && resto.length > 0 && <button type="button" className="btn ghost grande" onClick={() => setTodos(true)}>Ver os outros {resto.length}</button>}</section>}
      {!a.ia && !aiReady() && <p className="fe-nota">Recomendação básica. Com a inteligência ligada, eu olho as imagens e as ideias saem sob medida.</p>}
    </>
  );
}
/** o que mais viralizou, por que, e o roteiro para a pessoa gravar o dela */
function MaisViral({ c, exemplo, tema }: { c: Campeao; exemplo?: boolean; tema: string }) {
  const [todo, setTodo] = useState(false), { a } = c, t = a.texto || a.titulo;
  return (
    <section className="es-viral"><header><TrendingUp size={19} aria-hidden /><h2>O anúncio que mais viralizou</h2></header>
      {a.foto && <FotoAnuncio a={a} />}
      <b className="es-viral-quem">{a.pagina}</b><p className={cls('es-texto', !todo && 'corta')}>{t}</p>{t.length > 150 && <button type="button" className="es-mais" onClick={() => setTodo(!todo)}>{todo ? 'Mostrar menos' : 'Ler tudo'}</button>}
      <h3>Por que viralizou</h3><ul className="es-viral-por">{c.porque.map((p) => <li key={p}><Check size={17} aria-hidden />{p}</li>)}</ul>
      <h3>Faça o seu assim</h3><ol className="es-viral-cenas">{c.roteiro.map((x, i) => <li key={i}><small>{x.tempo}</small><b>{x.fala}</b><span>{x.faz}</span></li>)}</ol>
      {temFerramenta('videos') && <button type="button" className="btn agent grande" onClick={() => { levarRoteiro({ tema, roteiro: c.roteiro }); go('/videos'); }}><Clapperboard size={18} /> Gravar o meu</button>}
      <div className="fe-dois"><button type="button" className="btn ghost" onClick={() => void copiarTexto(roteiroEmTexto(c)).then(() => toast.ok('Roteiro copiado.')).catch(() => toast.err('Não deu para copiar.'))}><Copy size={17} /> Copiar</button>{exemplo ? <button type="button" className="btn ghost" disabled>Ver anúncio</button> : <a className="btn ghost" href={a.link} target="_blank" rel="noreferrer"><ExternalLink size={17} /> Ver anúncio</a>}</div>
      <p className="fe-nota">Medido pelo lugar na busca, pelo tempo no ar e pelas versões. A Meta não mostra as vendas. Use a ideia, com as suas imagens e palavras.</p>
    </section>
  );
}
function Arte({ chave, abrir }: { chave?: string; abrir: () => void }) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true; void blobUrl(chave).then((x) => { if (on && x) setU(x); }); return () => { on = false; }; }, [chave]);
  return <>{u && <button type="button" className="es-arte" onClick={abrir} aria-label="Abrir a arte"><img src={u} alt="Arte pronta para o seu anúncio" /></button>}<button type="button" className="btn agent grande" onClick={abrir}><Check size={18} /> Ver e aprovar</button></>;
}
function FotoAnuncio({ a }: { a: AnuncioVisto }) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true, f = ''; void fotoDoAnuncio(a.id).then((b) => { if (on && b) { f = URL.createObjectURL(b); setU(f); } }); return () => { on = false; if (f) URL.revokeObjectURL(f); }; }, [a.id]);
  return u ? <span className="es-foto"><img src={u} alt={`Anúncio de ${a.pagina}`} onError={() => setU('')} />{a.midia === 'video' && <i><Clapperboard size={15} aria-hidden /> Vídeo</i>}</span> : null;
}
function Cartao({ a, exemplo, onIdeias }: { a: AnuncioVisto; exemplo?: boolean; onIdeias: () => void }) {
  const [tudo, setTudo] = useState(false), t = a.texto || a.titulo, longo = t.length > 150;
  return (
    <article className="es-cartao">
      <header><b>{a.pagina}</b><span className={cls('es-selo', a.sinal)}>{NOME_SINAL[a.sinal]}</span></header>
      {a.foto && <FotoAnuncio a={a} />}
      <p className={cls('es-texto', !tudo && 'corta')}>{t}</p>
      {longo && <button type="button" className="es-mais" onClick={() => setTudo(!tudo)}>{tudo ? 'Mostrar menos' : 'Ler tudo'}</button>}
      <ul className="es-dados">{!!a.lugar && <li><TrendingUp size={16} aria-hidden /><b>{a.lugar}º</b> mais visto</li>}<li><Clock size={16} aria-hidden /><b>{tempoNoAr(a.dias)}</b> no ar</li>{a.alcance > 0 && <li><Users size={16} aria-hidden /><b>{gente(a.alcance)}</b> {/ mi$/.test(gente(a.alcance)) ? 'de pessoas' : 'pessoas'}</li>}{a.versoes > 1 && <li><Layers size={16} aria-hidden /><b>{a.versoes}</b> versões</li>}</ul>
      <p className="es-motivo">{motivo(a)}</p>
      <div className="fe-dois">{exemplo ? <button type="button" className="btn ghost" disabled>Ver anúncio</button> : <a className="btn ghost" href={a.link} target="_blank" rel="noreferrer"><ExternalLink size={17} /> Ver anúncio</a>}<button type="button" className="btn agent" onClick={onIdeias}><Lightbulb size={17} /> Quero ideias</button></div>
    </article>
  );
}

/** segundo caminho: a pessoa viu um anúncio e quer saber por que ele funciona */
function Mandar({ ia, onMandar }: { ia: boolean; onMandar: (m: Material) => void }) {
  const [texto, setTexto] = useState(''), [abre, setAbre] = useState(false), arq = useRef<HTMLInputElement>(null);
  return (
    <section className="fe-cartao">
      <div className="es-mandar"><span aria-hidden><Camera size={22} /></span><div><h2 className="fe-titulo" style={{ margin: 0 }}>Viu um anúncio bom?</h2><p className="fe-nota">{ia ? 'Mande o print ou o vídeo. Eu digo por que funciona.' : 'Cole o texto dele. Eu digo por que funciona.'}</p></div></div>
      <input ref={arq} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])].slice(0, 4); e.target.value = ''; if (l.length) onMandar({ tipo: 'arquivos', arquivos: l, texto }); }} />
      {ia && <button type="button" className="btn soft grande" onClick={() => arq.current?.click()}><Foto size={19} /> Mandar print ou vídeo</button>}
      {abre ? <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); onMandar({ tipo: 'texto', texto }); }}><textarea className="textarea" rows={4} maxLength={3000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Cole aqui o texto do anúncio" aria-label="Texto do anúncio" /><button className="btn soft grande" disabled={texto.trim().length < 12}>Analisar o texto</button></form>
        : <button type="button" className="es-mais centro" onClick={() => setAbre(true)}><Type size={16} aria-hidden /> {ia ? 'Prefiro colar o texto' : 'Colar o texto'}</button>}
    </section>
  );
}

const ICONE: Record<FormatoIdeia, typeof Foto> = { foto: Foto, video: Clapperboard, carrossel: GalleryHorizontal };
function Resultado({ a, figura, voltar, apagar }: { a: Analise; figura: string; voltar: () => void; apagar: () => void }) {
  const jesse = temNoPlano('mac');
  return (
    <>
      <div className="es-volta"><AoVoltar fazer={voltar} /><button type="button" className="btn ghost sm" onClick={voltar}><ArrowLeft size={17} /> Voltar</button><button type="button" className="icon-btn plain" aria-label="Apagar esta análise" onClick={apagar}><Trash2 size={19} /></button></div>
      <section className="es-heroi curto"><div className="es-topo"><div><small>{a.de}</small><h1>Descobri por que funciona</h1></div><img src="./agents/espiao-joinha.webp" alt="" /></div></section>
      {figura && <img className="es-figura" src={figura} alt="O anúncio que você mandou" />}
      <section className="fe-lista es-leitura">
        {a.gancho && <div><Quote size={19} aria-hidden /><span><small>O que prende</small><p>{a.gancho}</p></span></div>}
        {a.oferta && <div><Tag size={19} aria-hidden /><span><small>A oferta</small><p>{a.oferta}</p></span></div>}
        {a.porque.length > 0 && <div><Lightbulb size={19} aria-hidden /><span><small>Por que chama atenção</small><ul>{a.porque.map((p) => <li key={p}>{p}</li>)}</ul></span></div>}
        {a.cuidado && <div><ShieldAlert size={19} aria-hidden /><span><small>Cuidado</small><p>{a.cuidado}</p></span></div>}
      </section>
      <h2 className="fe-titulo">Ideias para você</h2>
      {a.ideias.map((i) => <CartaoIdeia key={i.titulo + i.frase} i={i} jesse={jesse} />)}
      {!a.ia && !aiReady() && <p className="fe-nota">Leitura básica. Com a inteligência ligada, as ideias são feitas sob medida.</p>}
    </>
  );
}
function CartaoIdeia({ i, jesse }: { i: Ideia; jesse: boolean }) {
  const I = ICONE[i.formato];
  return (
    <article className="es-ideia">
      <header><b>{i.titulo}</b><span className="es-selo"><I size={15} aria-hidden /> {FORMATO[i.formato]}</span></header>
      <p className="es-frase">{i.frase}</p>
      {i.legenda && <p><small>Legenda</small>{i.legenda}</p>}
      <p><small>{i.formato === 'video' ? 'Como gravar' : 'Imagem'}</small>{i.cena}</p>
      <div className={cls(jesse && i.formato !== 'video' && 'fe-dois')}><button type="button" className={cls('btn', jesse && i.formato !== 'video' ? 'ghost' : 'agent block')} onClick={() => void copiar(ideiaEmTexto(i))}><Copy size={17} /> Copiar</button>
        {jesse && i.formato !== 'video' && <button type="button" className="btn agent" onClick={() => { setPendingCommand('mac', pedidoParaArte(i)); go('/agente/mac'); }}><Wand2 size={17} /> Criar arte</button>}</div>
    </article>
  );
}
