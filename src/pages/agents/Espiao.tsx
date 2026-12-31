// Espião: escreve o ramo, vê os anúncios que estão dando certo, manda um print ou vídeo e recebe ideias prontas.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, ChevronRight, Clapperboard, Copy, ExternalLink, GalleryHorizontal, Image as Foto, Layers, Lightbulb, Quote, Search, ShieldAlert, Tag, Trash2, Type, Users, Clock, Wand2 } from 'lucide-react';
import { AGENTS, temNoPlano } from '../../agents/registry';
import { AgentScope, confirmDialog, toast } from '../../components/ui';
import { Espera } from '../../components/Espera';
import { MicButton } from '../../components/Voice';
import { go } from '../../components/router';
import { aiReady, friendlyError, useAiOn } from '../../lib/ai';
import { copiarTexto } from '../../lib/copiar';
import { timeAgo } from '../../lib/dates';
import { FORMATO, gente, ideiaEmTexto, limparNicho, linkDaBiblioteca, motivo, NOME_SINAL, pedidoParaArte, tempoNoAr, type Analise, type AnuncioVisto, type FormatoIdeia, type Ideia, type Vistoria } from '../../lib/espiao';
import { cls } from '../../lib/util';
import { setPendingCommand, takePendingCommand } from '../../services/command';
import { analisar, apagarAnalise, eVideo, procurar, ramoDaEmpresa, situacao, type Material, type Passo, type Situacao } from '../../services/espiao';

const copiar = async (t: string) => { try { await copiarTexto(t); toast.ok('Copiado.'); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };
const PASSO: Record<Passo, [string, number]> = { video: ['Olhando o vídeo, cena por cena', 8], som: ['Ouvindo o que é falado', 15], pensando: ['Descobrindo por que funciona', 14] };
const topo = () => window.scrollTo(0, 0);

export function EspiaoPage() {
  const [s, setS] = useState<Situacao | null>(null), [nicho, setNicho] = useState(ramoDaEmpresa), [v, setV] = useState<Vistoria | null>(null), [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false), [passo, setPasso] = useState<[Passo, number | undefined] | null>(null), [aberta, setAberta] = useState<Analise | null>(null), [figura, setFigura] = useState('');
  const ia = useAiOn(), caixa = useRef<HTMLInputElement>(null);
  useEffect(() => { const c = limparNicho(takePendingCommand('espiao')?.replace(/^.*?\b(anúncios?|concorrentes?)\s+(de|do|da|dos|das|para)\s+/i, '')); if (c && c.length < 40) setNicho(c); void situacao().then((x) => { setS(x); setV((a) => a ?? x.ultima); if (x.ultima) setNicho((n) => n || x.ultima!.nicho); }).catch((e) => { setS({ ligado: false, ultima: null, analises: [] }); setErro(friendlyError(e)); }); }, []);
  useEffect(() => () => { if (figura) URL.revokeObjectURL(figura); }, [figura]);

  const buscar = async () => {
    if (limparNicho(nicho).length < 3) { setErro('Escreva o ramo. Ex.: clínica odontológica.'); caixa.current?.focus(); return; }
    setErro(''); setBuscando(true);
    try { setV(await procurar(nicho)); }
    catch (e) { setErro(friendlyError(e)); void situacao().then(setS).catch(() => undefined); } finally { setBuscando(false); }
  };
  const olhar = async (m: Material) => {
    setErro(''); setPasso(['pensando', undefined]); topo();
    const img = m.tipo === 'arquivos' ? m.arquivos.find((f) => !eVideo(f)) : undefined;
    setFigura(img ? URL.createObjectURL(img) : '');
    try { const a = await analisar(m, (p, q) => setPasso([p, q])); setAberta(a); setS((x) => x && { ...x, analises: [a, ...x.analises].slice(0, 20) }); }
    catch (e) { setErro(friendlyError(e)); } finally { setPasso(null); topo(); }
  };
  const fechar = () => { setAberta(null); setFigura(''); topo(); };

  if (passo) return <AgentScope agent="espiao" className="page es"><section className="es-olhando"><img src="./agents/espiao-tablet.webp" alt="" /><h1>Analisando</h1></section><Espera key={passo[0]} id={`espiao-${passo[0]}`} segundos={PASSO[passo[0]][1]} texto={PASSO[passo[0]][0]} progresso={passo[1]} /></AgentScope>;
  if (aberta) return <AgentScope agent="espiao" className="page es"><Resultado a={aberta} figura={figura} voltar={fechar} apagar={async () => { if (!(await confirmDialog('Apagar esta análise?', { danger: true, okLabel: 'Apagar' }))) return; try { const l = await apagarAnalise(aberta.id); setS((x) => x && { ...x, analises: l }); fechar(); } catch (e) { toast.err(friendlyError(e)); } }} /></AgentScope>;

  const n = limparNicho(nicho), nome = AGENTS.espiao.name;
  return (
    <AgentScope agent="espiao" className="page es">
      <section className="es-heroi">
        <div className="es-topo"><div><small>{nome}</small><h1>O que está vendendo no seu ramo?</h1></div><img src="./agents/espiao-espreita.webp" alt="" /></div>
        <form onSubmit={(e) => { e.preventDefault(); if (s?.ligado) void buscar(); }}>
          <label className="es-campo"><Search size={20} aria-hidden /><input ref={caixa} value={nicho} maxLength={60} enterKeyHint="search" onChange={(e) => { setNicho(e.target.value); setErro(''); }} placeholder="Ex.: clínica odontológica" aria-label="Qual é o ramo?" /><MicButton size="sm" onResult={(r) => { const t = limparNicho(r.transcript); if (t) setNicho(t); }} /></label>
          {!s || s.ligado ? <button className="es-botao" disabled={!s || buscando}>{buscando ? 'Procurando' : 'Procurar anúncios'}</button>
            : <a className={cls('es-botao', n.length < 3 && 'off')} href={n.length < 3 ? undefined : linkDaBiblioteca(n, 30)} target="_blank" rel="noreferrer" onClick={(e) => { if (n.length < 3) { e.preventDefault(); setErro('Escreva o ramo. Ex.: clínica odontológica.'); caixa.current?.focus(); } }}>Ver anúncios do Brasil <ExternalLink size={17} /></a>}
        </form>
      </section>
      {erro && <p className="fe-erro" role="alert" style={{ marginTop: 0 }}>{erro}</p>}

      {buscando ? <section className="es-corre"><div className="es-pista"><i /><img src="./agents/espiao-correndo.webp" alt="" /></div><Espera id="espiao-busca" segundos={ia ? 9 : 6} texto="Procurando anúncios no ar" className="colada" /></section>
        : v && s?.ligado && <Lista v={v} onIdeias={(a) => void olhar({ tipo: 'anuncio', a })} />}

      <Mandar ia={ia} comBotao={!!s?.ligado} nicho={n} onMandar={(m) => void olhar(m)} />

      {!!s?.analises.length && !buscando && <section><h2 className="fe-titulo">Já analisados</h2><div className="fe-lista">{s.analises.map((a) => <button type="button" key={a.id} className="fe-linha" onClick={() => { setAberta(a); topo(); }}><span className="fe-mini"><Lightbulb size={20} aria-hidden /></span><span className="grow"><b>{a.de}</b><small>{a.ideias.length} {a.ideias.length === 1 ? 'ideia' : 'ideias'} · {timeAgo(a.quando)}</small></span><ChevronRight size={18} aria-hidden /></button>)}</div></section>}
      <p className="fe-nota">Os anúncios são públicos, da Biblioteca de Anúncios da Meta. Ela não mostra quanto cada empresa gastou ou vendeu.</p>
    </AgentScope>
  );
}

function Lista({ v, onIdeias }: { v: Vistoria; onIdeias: (a: AnuncioVisto) => void }) {
  const [todos, setTodos] = useState(false), l = todos ? v.anuncios : v.anuncios.slice(0, 5);
  if (!v.anuncios.length) return <section className="fe-cartao centro"><img className="es-vazio" src="./agents/espiao-tablet.webp" alt="" /><b className="fe-titulo" style={{ margin: 0 }}>Nenhum anúncio de “{v.nicho}” agora</b><p className="fe-nota">Tente uma palavra mais comum, como “dentista” no lugar de “odontologia especializada”. Ou veja os do Brasil logo abaixo.</p></section>;
  const fortes = v.anuncios.filter((a) => a.sinal === 'forte').length;
  return (
    <section className="es-lista">
      <h2 className="fe-titulo">{fortes ? `${fortes} ${fortes === 1 ? 'anúncio dando' : 'anúncios dando'} muito certo` : `${v.anuncios.length} ${v.anuncios.length === 1 ? 'anúncio' : 'anúncios'} no ar`}</h2>
      <p className="fe-nota">{v.exemplo ? 'Aqui na demonstração os anúncios são de exemplo.' : `Li ${v.lidos} anúncios em português, de Portugal e do resto da Europa. Busca feita ${timeAgo(v.quando)}.`}</p>
      {l.map((a) => <Cartao key={a.id} a={a} exemplo={v.exemplo} onIdeias={() => onIdeias(a)} />)}
      {v.anuncios.length > 5 && !todos && <button type="button" className="btn ghost grande" onClick={() => setTodos(true)}>Ver mais {v.anuncios.length - 5}</button>}
    </section>
  );
}
function Cartao({ a, exemplo, onIdeias }: { a: AnuncioVisto; exemplo?: boolean; onIdeias: () => void }) {
  const [tudo, setTudo] = useState(false), t = a.texto || a.titulo, longo = t.length > 150;
  return (
    <article className="es-cartao">
      <header><b>{a.pagina}</b><span className={cls('es-selo', a.sinal)}>{NOME_SINAL[a.sinal]}</span></header>
      <p className={cls('es-texto', !tudo && 'corta')}>{t}</p>
      {longo && <button type="button" className="es-mais" onClick={() => setTudo(!tudo)}>{tudo ? 'Mostrar menos' : 'Ler tudo'}</button>}
      <ul className="es-dados"><li><Clock size={16} aria-hidden /><b>{tempoNoAr(a.dias)}</b> no ar</li>{a.alcance > 0 && <li><Users size={16} aria-hidden /><b>{gente(a.alcance)}</b> {/ mi$/.test(gente(a.alcance)) ? 'de pessoas' : 'pessoas'}</li>}{a.versoes > 1 && <li><Layers size={16} aria-hidden /><b>{a.versoes}</b> versões</li>}</ul>
      <p className="es-motivo">{motivo(a)}</p>
      <div className="fe-dois">{exemplo ? <button type="button" className="btn ghost" disabled>Ver anúncio</button> : <a className="btn ghost" href={a.link} target="_blank" rel="noreferrer"><ExternalLink size={17} /> Ver anúncio</a>}<button type="button" className="btn agent" onClick={onIdeias}><Lightbulb size={17} /> Quero ideias</button></div>
    </article>
  );
}

/** o caminho dos anúncios do Brasil: abre a biblioteca, tira o print e manda aqui */
function Mandar({ ia, comBotao, nicho, onMandar }: { ia: boolean; comBotao: boolean; nicho: string; onMandar: (m: Material) => void }) {
  const [texto, setTexto] = useState(''), [abre, setAbre] = useState(!ia), arq = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!ia) setAbre(true); }, [ia]);
  return (
    <section className="fe-cartao">
      <div className="es-mandar"><span aria-hidden><Camera size={22} /></span><div><h2 className="fe-titulo" style={{ margin: 0 }}>Viu um anúncio bom?</h2><p className="fe-nota">{ia ? 'Mande o print ou o vídeo. Eu digo por que funciona e dou 3 ideias para você.' : 'Cole o texto dele. Eu digo por que funciona e dou 3 ideias para você.'}</p></div></div>
      <input ref={arq} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])].slice(0, 4); e.target.value = ''; if (l.length) onMandar({ tipo: 'arquivos', arquivos: l, texto }); }} />
      {ia && <button type="button" className="btn agent grande" onClick={() => arq.current?.click()}><Foto size={19} /> Mandar print ou vídeo</button>}
      {comBotao && <a className={cls('btn ghost grande', nicho.length < 3 && 'off')} href={linkDaBiblioteca(nicho || 'promoção', 30)} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Ver anúncios do Brasil</a>}
      {abre ? <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); onMandar({ tipo: 'texto', texto }); }}><textarea className="textarea" rows={4} maxLength={3000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Cole aqui o texto do anúncio" aria-label="Texto do anúncio" /><button className={cls('btn grande', ia ? 'soft' : 'agent')} disabled={texto.trim().length < 12}>Analisar o texto</button></form>
        : <button type="button" className="es-mais centro" onClick={() => setAbre(true)}><Type size={16} aria-hidden /> Prefiro colar o texto</button>}
      {!ia && <p className="fe-nota">Para eu enxergar foto e vídeo, a inteligência precisa estar ligada.</p>}
      <details className="pr-ajuda"><summary>Como mandar um anúncio do Brasil</summary><ol className="es-passos"><li>Toque em <b>Ver anúncios do Brasil</b>. A biblioteca da Meta abre no seu ramo, só com os que estão no ar há mais de um mês.</li><li>Achou um bom? Tire um print, ou grave a tela se for vídeo.</li><li>Volte aqui e mande.</li></ol></details>
    </section>
  );
}

const ICONE: Record<FormatoIdeia, typeof Foto> = { foto: Foto, video: Clapperboard, carrossel: GalleryHorizontal };
function Resultado({ a, figura, voltar, apagar }: { a: Analise; figura: string; voltar: () => void; apagar: () => void }) {
  const jesse = temNoPlano('mac');
  return (
    <>
      <div className="es-volta"><button type="button" className="btn ghost sm" onClick={voltar}><ArrowLeft size={17} /> Voltar</button><button type="button" className="icon-btn plain" aria-label="Apagar esta análise" onClick={apagar}><Trash2 size={19} /></button></div>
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
