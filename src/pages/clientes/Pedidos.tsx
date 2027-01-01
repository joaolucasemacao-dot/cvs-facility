// O que as empresas mandaram: o vídeo, o assunto e como é o trabalho da pessoa. A revenda vê tudo em uma folha e decide.
import { erroClaro } from '../../lib/erroClaro.ts';
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, CircleCheck, Download, Film, Megaphone, MessageCircle, RotateCcw, Upload } from 'lucide-react';
import { Espera } from '../../components/Espera';
import { Modal, toast } from '../../components/ui';
import type { Cena } from '../../lib/campeao';
import { numero } from '../../lib/creditos';
import { timeAgo } from '../../lib/dates';
import { cls } from '../../lib/util';
import { LUZ_ESTADO, NOME_ESTADO, type VideoCliente } from '../../lib/videos';
import { cApi, connectorConf } from '../../services/connector';
import { contarPedidos } from '../../services/pedidos';
import { subir } from '../../services/videos';
import { AnunciarVideo } from './AnunciarVideo';

export interface Pedido extends VideoCliente { cliente: string; nome: string; telefone: string; premio: number; trabalho: { empresa: string; ramo: string; sobre: string; cidade: string; instagram: string; vende: string[]; estilo: string } }
interface R { lista: Pedido[]; premio: number; ganhou?: number }
const msg = (e: unknown) => erroClaro(e);
export const verPedidos = () => cApi<R>('/api/clientes/solicitacoes');

export function PedidosPage() {
  const [r, setR] = useState<R | null>(null), [erro, setErro] = useState(''), [aba, setAba] = useState<'novos' | 'todos'>('novos'), [id, setId] = useState(''), [premio, setPremio] = useState('');
  useEffect(() => { const c = () => verPedidos().then((x) => { setR(x); setErro(''); }).catch((e) => setErro(msg(e))); void c(); const t = setInterval(() => { if (!document.hidden) void c(); }, 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (r) contarPedidos(r.lista.filter((v) => v.estado === 'enviado').length); }, [r]);
  const novos = r?.lista.filter((v) => v.estado === 'enviado') ?? [], l = aba === 'novos' ? novos : r?.lista ?? [], aberto = r?.lista.find((v) => `${v.cliente}/${v.id}` === id);
  const salvarPremio = async () => { try { setR(await cApi<R>('/api/clientes/solicitacoes/premio', { method: 'PUT', body: JSON.stringify({ creditos: Number(premio.replace(/\D/g, '')) }) })); setPremio(''); toast.ok('Prêmio salvo.'); } catch (e) { toast.err(msg(e)); } };
  return (
    <div className="page painel-vendas">
      <header className="pe-topo"><div className="grow"><h1>Pedidos</h1><p>Os vídeos que as empresas mandaram.</p></div></header>
      <div className="cq-seg" role="radiogroup" aria-label="Quais pedidos"><button type="button" role="radio" aria-checked={aba === 'novos'} className={cls(aba === 'novos' && 'sim')} onClick={() => setAba('novos')}>Para ver{novos.length ? ` (${novos.length})` : ''}</button><button type="button" role="radio" aria-checked={aba === 'todos'} className={cls(aba === 'todos' && 'sim')} onClick={() => setAba('todos')}>Todos</button></div>
      {erro && <p className="fe-erro">{erro}</p>}
      {!r && !erro && <Espera id="pedidos" segundos={2} texto="Abrindo" curto />}
      {r && !l.length && <p className="pe-nada"><CircleCheck size={19} aria-hidden /> {aba === 'novos' ? 'Nenhum vídeo esperando você.' : 'Nenhuma empresa mandou vídeo ainda.'}</p>}
      {!!l.length && <div className="pd-lista">{l.map((v) => <button type="button" key={`${v.cliente}${v.id}`} className="pd" onClick={() => setId(`${v.cliente}/${v.id}`)}>{v.capa ? <img src={v.capa} alt="" /> : <span className="vd-semcapa"><Film size={24} /></span>}<span className="grow"><b>{v.tema}</b><small>{v.trabalho.empresa || v.nome}{v.trabalho.ramo ? `, ${v.trabalho.ramo}` : ''}</small><em><i className={cls('luz', LUZ_ESTADO[v.estado])} aria-hidden />{v.estado === 'enviado' ? `Chegou ${timeAgo(v.em)}` : NOME_ESTADO[v.estado]}{v.querTrafego && v.estado === 'enviado' ? ' · quer anunciar' : ''}</em></span><ChevronRight size={18} /></button>)}</div>}
      {r && <section className="fe-cartao"><b>Prêmio por vídeo aprovado</b><p className="fe-nota">Hoje: {numero(r.premio)} créditos (cerca de US$ {(r.premio / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} para você). Até 8 vídeos por mês em cada empresa.</p><form className="cerebro-chave" onSubmit={(e) => { e.preventDefault(); void salvarPremio(); }}><input className="input" inputMode="numeric" value={premio} onChange={(e) => setPremio(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder={String(r.premio)} aria-label="Créditos por vídeo aprovado" /><button className="btn soft" disabled={!premio}>Salvar</button></form></section>}
      {aberto && <Folha key={id} v={aberto} onClose={() => setId('')} onMudou={setR} />}
    </div>
  );
}
function Folha({ v, onClose, onMudou }: { v: Pedido; onClose: () => void; onMudou: (r: R) => void }) {
  const [e, setE] = useState<{ video: string; editado: string } | null>(null), [erro, setErro] = useState(''), [busy, setBusy] = useState(false), [muda, setMuda] = useState(false), [texto, setTexto] = useState(''), [foi, setFoi] = useState<number | null>(null), [anuncia, setAnuncia] = useState(false), arq = useRef<HTMLInputElement>(null), t = v.trabalho, base = `/api/clientes/${v.cliente}/videos/${v.id}`;
  useEffect(() => { let on = true; void cApi<{ video: string; editado: string }>(`${base}/ver`).then((x) => { const u = connectorConf()!.url; if (on) setE({ video: `${u}/${x.video}`, editado: x.editado ? `${u}/${x.editado}` : '' }); }).catch((x) => on && setErro(msg(x))); return () => { on = false; }; }, [base, v.editado]);
  const responder = async (acao: 'aprovar' | 'mudar' | 'trafego', depois?: 'anuncio') => {
    setBusy(true);
    try { const r = await cApi<R>(base, { method: 'POST', body: JSON.stringify({ acao, resposta: texto.trim() }) }); onMudou(r); toast.ok(acao === 'mudar' ? 'Pedido de mudança enviado.' : r.ganhou ? `Aprovado. A empresa ganhou ${numero(r.ganhou)} créditos.` : 'Aprovado.'); if (depois) setAnuncia(true); else onClose(); }
    catch (x) { toast.err(msg(x)); } finally { setBusy(false); }
  };
  const editado = async (f?: File) => { if (!f) return; setFoi(0); try { onMudou(await subir(`${base}/editado`, f, setFoi) as R); toast.ok('Vídeo editado entregue para a empresa.'); } catch (x) { toast.err(msg(x)); } finally { setFoi(null); } };
  const visto = v.estado === 'aprovado' || v.estado === 'trafego', linhas: [string, string][] = [['Trabalho', [t.ramo, t.cidade].filter(Boolean).join(', ')], ['Como é', t.sobre], ['Vende', t.vende.join(', ')], ['Estilo', t.estilo], ['Instagram', t.instagram], ['Recado', v.recado]];
  if (anuncia && e) return <AnunciarVideo v={v} url={e.editado || e.video} onClose={() => setAnuncia(false)} onNoAr={() => { setAnuncia(false); void responder('trafego'); }} />;
  return (
    <Modal open onClose={onClose} title={v.tema} footer={muda ? <><button className="btn ghost" disabled={busy} onClick={() => setMuda(false)}>Voltar</button><button className="btn primary verde grow" disabled={busy || texto.trim().length < 3} onClick={() => void responder('mudar')}>Enviar pedido</button></> : visto ? undefined : <><button className="btn ghost" disabled={busy} onClick={() => setMuda(true)}><RotateCcw size={17} /> Pedir mudança</button><button className="btn primary verde grow" disabled={busy} onClick={() => void responder('aprovar')}>{busy ? 'Salvando…' : 'Aprovar'}</button></>}>
      <div className="col" style={{ gap: 14 }}>
        {muda ? <><p>O que {t.empresa || v.nome} precisa mudar?</p><textarea className="textarea" rows={4} maxLength={500} autoFocus value={texto} onChange={(x) => setTexto(x.target.value)} placeholder="Ex.: grave mais perto e com mais luz" aria-label="O que precisa mudar" /><div className="fe-chips">{['Grave com mais luz', 'O som ficou baixo', 'Fique mais perto da câmera', 'Deixe mais curto'].map((x) => <button type="button" key={x} onClick={() => setTexto((y) => (y.includes(x) ? y : [y.trim(), `${x}.`].filter(Boolean).join(' ')))}>{x}</button>)}</div></> : <>
          {erro ? <p className="fe-erro">{erro}</p> : e ? <video className="vd-tela" src={e.editado || e.video} poster={v.capa || undefined} controls playsInline preload="metadata" /> : <Espera id="abrir-video" segundos={2} texto="Abrindo o vídeo" curto />}
          {v.estado !== 'enviado' && <p className="vd-estado"><i className={cls('luz', LUZ_ESTADO[v.estado])} aria-hidden /><b>{NOME_ESTADO[v.estado]}</b><small>{timeAgo(v.mudouEm)}</small></p>}
          {v.estado !== 'trafego' && <button type="button" className={cls('btn grande', v.querTrafego ? 'soft' : 'ghost')} disabled={busy} onClick={() => (visto ? setAnuncia(true) : void responder('aprovar', 'anuncio'))}><Megaphone size={18} /> {visto ? 'Anunciar este vídeo' : 'Aprovar e anunciar'}</button>}
          <dl className="pd-dados"><div><dt>Empresa</dt><dd>{t.empresa || v.nome}</dd></div>{linhas.filter(([, x]) => x).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}<div><dt>Duração</dt><dd>{v.seg ? `${v.seg} segundos` : 'não informada'}</dd></div>{v.premio > 0 && !visto && <div><dt>Prêmio</dt><dd>{numero(v.premio)} créditos ao aprovar</dd></div>}</dl>
          {!!v.roteiro.length && <details className="cerebro"><summary><span className="grow"><b>O roteiro que ela leu</b></span></summary><div><Roteiro l={v.roteiro} /></div></details>}
          <input ref={arq} type="file" accept="video/*" hidden onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; void editado(f); }} />
          {foi !== null ? <Espera id="enviar-video" segundos={20} texto="Enviando o vídeo editado" progresso={foi} /> : <div className="fe-dois">{e && <a className="btn ghost" href={e.video} download={`${(t.empresa || v.nome).slice(0, 30)} - ${v.tema.slice(0, 40)}.mp4`}><Download size={17} /> Baixar</a>}<button type="button" className="btn ghost" onClick={() => arq.current?.click()}><Upload size={17} /> {v.editado ? 'Trocar editado' : 'Enviar editado'}</button></div>}
          {v.telefone && <a className="pr-link centro" href={`https://wa.me/${v.telefone}?text=${encodeURIComponent(`Oi! Vi o seu vídeo "${v.tema}".`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Falar no WhatsApp</a>}</>}
      </div>
    </Modal>
  );
}
const Roteiro = ({ l }: { l: Cena[] }) => <ol className="pd-roteiro">{l.map((c, i) => <li key={i}><b>{c.fala}</b><small>{c.faz}</small></li>)}</ol>;
