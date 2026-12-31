// O outro lado da prospecção: o Joe acha empresas no Google Maps e a pessoa chama no WhatsApp com um toque.
import { useEffect, useState } from 'react';
import { Check, ExternalLink, Globe, MapPin, MessageCircle, Phone, Search, Star } from 'lucide-react';
import { AGENTS } from '../agents/registry';
import { AgentScope, toast } from '../components/ui';
import { Espera } from '../components/Espera';
import { LadosProspeccao } from '../components/LadosProspeccao';
import { friendlyError, useAiOn } from '../lib/ai';
import { linkDoMaps, mensagemPara, type BuscaMapa, type Lugar } from '../lib/mapa';
import { cls, waLink } from '../lib/util';
import { buscarNoMapa, marcarChamado, melhorarMensagem, mensagemPronta, minhaCidade, publicos, verMapa } from '../services/mapa';
import { chave } from '../lib/espaco';

const MSG = chave('cvs-mapa-mensagem');
export function MapaPage() {
  const [ideias] = useState(publicos), [quem, setQuem] = useState(ideias[0] ?? ''), [cidade, setCidade] = useState(minhaCidade), [b, setB] = useState<BuscaMapa | null>(null);
  const [busy, setBusy] = useState(false), [mais, setMais] = useState(false), [erro, setErro] = useState(''), [exemplo, setExemplo] = useState(false), [msg, setMsg] = useState(() => localStorage.getItem(MSG) || mensagemPronta()), [melhorando, setMelhorando] = useState(false), ia = useAiOn();
  useEffect(() => { void verMapa().then((x) => setExemplo(x.exemplo)).catch(() => undefined); }, []);
  const mudarMsg = (t: string) => { setMsg(t); try { localStorage.setItem(MSG, t); } catch { /* sem espaço */ } };
  const buscar = async (proxima?: string) => {
    if (quem.trim().length < 3 || cidade.trim().length < 2) return setErro('Diga quem você quer achar e em qual cidade.');
    setErro(''); (proxima ? setMais : setBusy)(true); if (!proxima) setB(null);
    try { const r = await buscarNoMapa(proxima ? b!.quem : quem, proxima ? b!.cidade : cidade, proxima); setB((a) => (proxima && a ? { ...r, lugares: [...a.lugares, ...r.lugares.filter((l) => !a.lugares.some((x) => x.id === l.id))] } : r)); if (!proxima) setCidade(r.cidade); }
    catch (e) { setErro(friendlyError(e)); } finally { setBusy(false); setMais(false); }
  };
  const chamou = (l: Lugar, v: boolean) => { setB((a) => a && { ...a, lugares: a.lugares.map((x) => (x.id === l.id ? { ...x, chamado: v } : x)) }); void marcarChamado(l.id, !v).catch(() => undefined); };
  const melhorar = async () => { setMelhorando(true); try { mudarMsg(await melhorarMensagem(msg, quem)); } catch (e) { toast.err(friendlyError(e)); } finally { setMelhorando(false); } };
  const comZap = b?.lugares.filter((l) => l.zap).length ?? 0;
  return (
    <AgentScope agent="joe" className="page mp">
      <LadosProspeccao aqui="mapa" />
      <section className="mp-heroi">
        <div className="mp-topo"><div><small>{AGENTS.joe.name}{exemplo ? ' · demonstração' : ''}</small><h1>Quem você quer como cliente?</h1></div><img src={AGENTS.joe.body ?? ''} alt="" /></div>
        <form onSubmit={(e) => { e.preventDefault(); void buscar(); }}>
          <label className="mp-campo"><Search size={19} aria-hidden /><input value={quem} maxLength={60} onChange={(e) => setQuem(e.target.value)} placeholder="Ex.: restaurantes" aria-label="Quem procurar" /></label>
          {ideias.length > 1 && <div className="mp-ideias">{ideias.map((i) => <button type="button" key={i} className={cls(i === quem && 'on')} onClick={() => setQuem(i)}>{i}</button>)}</div>}
          <label className="mp-campo"><MapPin size={19} aria-hidden /><input value={cidade} maxLength={60} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" aria-label="Em qual cidade" /></label>
          <button className="btn mp-ir grande" disabled={busy}>{busy ? 'Procurando' : 'Procurar no mapa'}</button>
        </form>
      </section>
      {erro && <div className="col" style={{ gap: 10 }}><p className="fe-erro" role="alert" style={{ margin: 0 }}>{erro}</p>{quem.trim().length > 2 && cidade.trim().length > 1 && <a className="btn ghost grande" href={linkDoMaps(quem, cidade)} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Abrir o Google Maps</a>}</div>}
      {busy && <Espera id="mapa-busca" segundos={5} texto="Procurando no mapa" />}

      <details className="fe-cartao mp-msg"><summary><MessageCircle size={19} aria-hidden /><span className="grow"><b>A mensagem que vai junto</b><small>{mensagemPara(msg, 'Padaria Exemplo')}</small></span><em>Mudar</em></summary>
        <textarea className="textarea" rows={5} maxLength={600} value={msg} onChange={(e) => mudarMsg(e.target.value)} aria-label="Mensagem de apresentação" />
        <p className="fe-nota"><b>{'{empresa}'}</b> vira o nome de cada lugar.</p>
        <div className="fe-dois"><button type="button" className="btn ghost" onClick={() => mudarMsg(mensagemPronta())}>Voltar ao início</button>{ia && <button type="button" className="btn agent" disabled={melhorando} onClick={() => void melhorar()}>{melhorando ? 'Escrevendo' : 'Melhorar para mim'}</button>}</div>
      </details>

      {b && !busy && (b.lugares.length ? <section className="mp-lista">
        <h2 className="fe-titulo">{b.lugares.length} {b.lugares.length === 1 ? 'lugar' : 'lugares'} em {b.cidade}</h2>
        <p className="fe-nota">{comZap ? `${comZap} com celular, que costuma ter WhatsApp.` : 'Aqui a maioria só tem telefone fixo.'} {exemplo ? 'Na demonstração, os lugares são de exemplo.' : b.fonte === 'google' ? 'Dados do Google Maps.' : 'Dados do OpenStreetMap.'}</p>
        {b.lugares.map((l) => <Cartao key={l.id} l={l} msg={msg} exemplo={exemplo} chamou={(v) => chamou(l, v)} />)}
        {b.proxima && <button type="button" className="btn ghost grande" disabled={mais} onClick={() => void buscar(b.proxima)}>{mais ? <Espera id="mapa-mais" segundos={3} texto="Procurando mais" curto /> : 'Ver mais lugares'}</button>}
        {b.fonte === 'aberto' && <a className="btn ghost grande" href={linkDoMaps(b.quem, b.cidade)} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Ver mais no Google Maps</a>}
      </section> : <section className="fe-cartao centro"><b className="fe-titulo" style={{ margin: 0 }}>Não achei telefone de “{b.quem}” em {b.cidade}</b><p className="fe-nota">Tente uma palavra mais comum, ou veja direto no Google Maps.</p><a className="btn agent grande" href={linkDoMaps(b.quem, b.cidade)} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Abrir o Google Maps</a></section>)}
      <p className="fe-nota">Chame um por vez, com calma. Mandar para muita gente que não te conhece faz o WhatsApp bloquear o número, por isso o Joe não dispara sozinho aqui.</p>
    </AgentScope>
  );
}
function Cartao({ l, msg, exemplo, chamou }: { l: Lugar; msg: string; exemplo: boolean; chamou: (v: boolean) => void }) {
  const fone = l.telefone.replace(/[^\d+]/g, '');
  return (
    <article className={cls('mp-lugar', l.chamado && 'foi')}>
      <header><b>{l.nome}</b>{l.nota > 0 && <span className="mp-nota"><Star size={15} aria-hidden /> {l.nota.toFixed(1).replace('.', ',')}<small>({l.avaliacoes.toLocaleString('pt-BR')})</small></span>}</header>
      <p>{[l.tipo, l.endereco].filter(Boolean).join(' · ')}</p>
      <p className="mp-links">{l.telefone && <span><Phone size={15} aria-hidden /> {l.telefone}</span>}{l.site && <a href={l.site} target="_blank" rel="noreferrer nofollow"><Globe size={15} aria-hidden /> Site</a>}{l.mapa && <a href={l.mapa} target="_blank" rel="noreferrer"><MapPin size={15} aria-hidden /> Mapa</a>}</p>
      {l.chamado ? <div className="mp-feito"><Check size={18} aria-hidden /><span className="grow">Você já chamou</span><button type="button" className="btn ghost sm" onClick={() => chamou(false)}>Desfazer</button></div>
        : exemplo ? <button type="button" className="btn agent" onClick={() => chamou(true)}><MessageCircle size={18} /> Chamar no WhatsApp</button>
        : l.telefone && <div className={cls(l.zap && 'mp-botoes')}>{l.zap && <a className="btn agent" href={waLink(l.telefone, mensagemPara(msg, l.nome))} target="_blank" rel="noreferrer" onClick={() => chamou(true)}><MessageCircle size={18} /> Chamar no WhatsApp</a>}<a className={cls('btn', l.zap ? 'ghost' : 'soft block')} href={`tel:${fone}`} aria-label={`Ligar para ${l.nome}`} onClick={() => chamou(true)}><Phone size={18} />{l.zap ? '' : ' Ligar'}</a></div>}
    </article>
  );
}
