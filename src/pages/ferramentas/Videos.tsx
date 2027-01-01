// Meus vídeos: a pessoa diz o assunto, lê o roteiro na tela enquanto grava e manda. Quem cuida dos anúncios aprova, pede mudança ou põe no ar.
import { AoVoltar } from '../../components/voltar';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Download, Film, Pencil, Trash2, Video } from 'lucide-react';
import { Camera, podeGravarAqui } from '../../components/Camera';
import { Espera } from '../../components/Espera';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { MicButton } from '../../components/Voice';
import { confirmDialog, Modal, Switch, toast } from '../../components/ui';
import { friendlyError } from '../../lib/ai';
import type { Cena } from '../../lib/campeao';
import { numero } from '../../lib/creditos';
import { timeAgo } from '../../lib/dates';
import { cls } from '../../lib/util';
import { LUZ_ESTADO, NOME_ESTADO, type VideoCliente } from '../../lib/videos';
import { apagarVideo, enderecoDoVideo, enviarVideo, escreverRoteiro, pegarRoteiro, verVideos, type SituacaoVideos } from '../../services/videos';
import { useApp } from '../../store/store';

type Passo = 'lista' | 'tema' | 'roteiro' | 'camera' | 'conferir';
const TAMANHO = (n: number) => `${Math.max(1, Math.round(n / 1048576))} MB`;
export function VideosPage() {
  const [s, setS] = useState<SituacaoVideos | null>(null), [erro, setErro] = useState(''), [passo, setPasso] = useState<Passo>('lista'), [tema, setTema] = useState(''), [roteiro, setRoteiro] = useState<Cena[]>([]), [pensa, setPensa] = useState(false);
  const [f, setF] = useState<Blob | null>(null), [u, setU] = useState(''), [recado, setRecado] = useState(''), [anuncio, setAnuncio] = useState(true), [foi, setFoi] = useState<number | null>(null), [ver, setVer] = useState<VideoCliente | null>(null), [muda, setMuda] = useState(-1);
  const galeria = useRef<HTMLInputElement>(null), corta = useRef<AbortController | null>(null), ramo = useApp((x) => x.company.segment);
  const ir = (p: Passo) => { setPasso(p); setErro(''); window.scrollTo(0, 0); };
  const carregar = () => verVideos().then(setS).catch((e) => setErro(friendlyError(e)));
  useEffect(() => { const r = pegarRoteiro(); if (r) { setTema(r.tema); setRoteiro(r.roteiro); setPasso(r.roteiro.length ? 'roteiro' : 'tema'); } void carregar(); const t = setInterval(() => { if (!document.hidden) void carregar(); }, 45_000); return () => { clearInterval(t); corta.current?.abort(); }; }, []);
  useEffect(() => { if (!f) return setU(''); const x = URL.createObjectURL(f); setU(x); return () => URL.revokeObjectURL(x); }, [f]);
  const montar = async () => { setPensa(true); try { setRoteiro(await escreverRoteiro(tema.trim())); ir('roteiro'); } finally { setPensa(false); } };
  const receber = (b: Blob) => { setF(b); ir('conferir'); };
  const enviar = async () => {
    if (!f) return; setFoi(0); setErro(''); corta.current = new AbortController();
    try { await enviarVideo(f, { tema: tema.trim() || 'Meu vídeo', recado: recado.trim(), querTrafego: anuncio, roteiro }, setFoi, corta.current.signal); setF(null); setTema(''); setRecado(''); setRoteiro([]); await carregar(); ir('lista'); toast.ok('Vídeo enviado. Você recebe um aviso com a resposta.'); }
    catch (e) { setErro(friendlyError(e)); } finally { setFoi(null); corta.current = null; }
  };
  const escolher = <input ref={galeria} type="file" accept="video/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (!x) return; if (!/^video\//.test(x.type) && !/\.(mp4|mov|webm|m4v)$/i.test(x.name)) return setErro('Escolha um vídeo.'); receber(x); }} />;
  const volta = (p: Passo, t: string) => <div className="st-cabeca"><AoVoltar fazer={() => ir(p)} /><button type="button" className="icon-btn" onClick={() => ir(p)} aria-label="Voltar"><ArrowLeft size={20} /></button><h1>{t}</h1></div>;

  if (passo === 'camera') return <Camera roteiro={roteiro} onVideo={receber} onFechar={() => ir('roteiro')} onErro={(m) => { ir('roteiro'); setErro(m); }} />;
  if (passo === 'tema') return (
    <div className="page fe vd">{volta('lista', 'Sobre o que é o vídeo?')}
      <section className="fe-cartao centro"><MicButton size="sm" onResult={(r) => { if (r.transcript.trim()) setTema(r.transcript.trim().slice(0, 120)); }} label="Fale sobre o que é o vídeo" /><textarea className="textarea" rows={3} maxLength={120} value={tema} onChange={(e) => setTema(e.target.value)} placeholder={`Ex.: ${ramo ? `uma dúvida que todo cliente de ${ramo.toLowerCase()} tem` : 'uma dúvida que todo cliente tem'}`} aria-label="Assunto do vídeo" /></section>
      <div className="fe-chips">{['Como funciona o meu trabalho', 'Dúvida que todo cliente tem', 'Por que escolher a gente', 'Uma novidade'].map((t) => <button type="button" key={t} className={cls(tema === t && 'sim')} onClick={() => setTema(t)}>{t}</button>)}</div>
      {pensa ? <Espera id="roteiro" segundos={10} texto="Escrevendo o seu roteiro" /> : <button type="button" className="btn primary verde grande" disabled={tema.trim().length < 3} onClick={() => void montar()}>Montar o roteiro</button>}
    </div>);
  if (passo === 'roteiro') return (
    <div className="page fe vd">{volta('tema', 'O seu roteiro')}{escolher}
      {erro && <p className="fe-erro" role="alert">{erro}</p>}
      <ol className="vd-cenas">{roteiro.map((c, i) => <li key={i}><small>{c.tempo}</small><button type="button" onClick={() => setMuda(i)}><b>{c.fala || 'Sem fala'}</b><span>{c.faz}</span><Pencil size={16} aria-label="Mudar esta fala" /></button></li>)}</ol>
      <p className="fe-nota">O texto aparece na tela enquanto você grava. Grave direto, sem editar.</p>
      <button type="button" className="btn primary verde grande" onClick={() => (podeGravarAqui() ? ir('camera') : galeria.current?.click())}><Video size={20} /> Gravar agora</button>
      <button type="button" className="btn ghost grande" onClick={() => galeria.current?.click()}><Film size={19} /> Já tenho o vídeo</button>
      {muda >= 0 && roteiro[muda] && <Modal open onClose={() => setMuda(-1)} title={`Parte ${muda + 1}`} footer={<button className="btn primary verde grande" onClick={() => setMuda(-1)}>Pronto</button>}><div className="col" style={{ gap: 12 }}><label className="field"><span>O que você fala</span><textarea className="textarea" rows={3} maxLength={260} value={roteiro[muda].fala} onChange={(e) => setRoteiro(roteiro.map((c, i) => (i === muda ? { ...c, fala: e.target.value } : c)))} /></label><label className="field"><span>O que aparece</span><textarea className="textarea" rows={2} maxLength={220} value={roteiro[muda].faz} onChange={(e) => setRoteiro(roteiro.map((c, i) => (i === muda ? { ...c, faz: e.target.value } : c)))} /></label></div></Modal>}
    </div>);
  if (passo === 'conferir' && f) return (
    <div className="page fe vd">{volta('roteiro', 'Ficou bom?')}{escolher}
      <video className="vd-tela" src={u} controls playsInline preload="metadata" />
      {erro && <p className="fe-erro" role="alert">{erro}</p>}
      {foi !== null ? <><Espera id="enviar-video" segundos={Math.max(4, Math.round(f.size / 700_000))} texto={foi >= 1 ? 'Conferindo o vídeo' : `Enviando ${TAMANHO(f.size)}`} progresso={foi} /><button type="button" className="btn ghost grande" onClick={() => corta.current?.abort()}>Cancelar</button></> : <>
        <section className="fe-cartao"><label className="field"><span>Assunto</span><input className="input" maxLength={120} value={tema} onChange={(e) => setTema(e.target.value)} placeholder="Ex.: clareamento dental" /></label><label className="field"><span>Recado (opcional)</span><textarea className="textarea" rows={2} maxLength={500} value={recado} onChange={(e) => setRecado(e.target.value)} placeholder="Ex.: pode cortar o começo" /></label>
          <label className="ja-liga"><span className="grow"><b>Quero usar em anúncio</b><small>Você combina o valor antes de ir ao ar</small></span><Switch on={anuncio} onChange={setAnuncio} label="Quero usar em anúncio" /></label></section>
        <button type="button" className="btn primary verde grande" disabled={tema.trim().length < 3} onClick={() => void enviar()}>Enviar para aprovação</button>
        <button type="button" className="btn ghost grande" onClick={() => (podeGravarAqui() ? ir('camera') : galeria.current?.click())}>Gravar de novo</button></>}
    </div>);

  const l = s?.videos.filter((v) => v.estado !== 'subindo') ?? [], ganhos = l.reduce((t, v) => t + v.creditos, 0);
  return (
    <div className="page fe vd">{escolher}
      <HeroiFerramenta id="videos" titulo="Grave e a gente cuida do resto" texto={s?.premio ? `Cada vídeo aprovado rende ${numero(s.premio)} créditos.` : 'Você grava direto, sem editar.'}><button type="button" className="btn white" onClick={() => ir('tema')}><Video size={19} /> Gravar um vídeo</button></HeroiFerramenta>
      {erro && <p className="fe-erro" role="alert">{erro}</p>}
      {s?.exemplo && <p className="fe-nota">Demonstração: o vídeo fica só nesta página.</p>}
      {!s && !erro && <Espera id="videos" segundos={2} texto="Abrindo" curto />}
      {!!l.length && <section><h2 className="fe-titulo">Enviados{ganhos > 0 && <span className="vd-ganhos">{numero(ganhos)} créditos ganhos</span>}</h2><div className="fe-lista">{l.map((v) => <button type="button" key={v.id} className="fe-linha vd-linha" onClick={() => setVer(v)}>{v.capa ? <img src={v.capa} alt="" /> : <span className="vd-semcapa"><Film size={22} /></span>}<span className="grow"><b>{v.tema}</b><small><i className={cls('luz', LUZ_ESTADO[v.estado])} aria-hidden />{NOME_ESTADO[v.estado]}{v.creditos ? ` · +${numero(v.creditos)}` : ''}</small></span><ChevronRight size={18} /></button>)}</div></section>}
      {s && !l.length && <section className="fe-lista vd-como">{[['Diga o assunto', 'Falando ou escrevendo.'], ['Leia o roteiro na tela', 'Ele passa enquanto você grava.'], ['Mande sem editar', 'A gente responde e avisa você.']].map(([t, d], i) => <div key={t} className="fe-linha"><span className="ja-n">{i + 1}</span><span className="grow"><b>{t}</b><small>{d}</small></span></div>)}</section>}
      {ver && <Aberto v={ver} onClose={() => setVer(null)} onApagar={(videos) => { setVer(null); setS((x) => x && { ...x, videos }); }} onDeNovo={() => { setTema(ver.tema); setRoteiro(ver.roteiro); setVer(null); ir(ver.roteiro.length ? 'roteiro' : 'tema'); }} />}
    </div>);
}
function Aberto({ v, onClose, onApagar, onDeNovo }: { v: VideoCliente; onClose: () => void; onApagar: (l: VideoCliente[]) => void; onDeNovo: () => void }) {
  const [e, setE] = useState<{ video: string; editado: string } | null>(null), [erro, setErro] = useState('');
  useEffect(() => { let on = true; void enderecoDoVideo(v.id).then((x) => on && setE(x)).catch((x) => on && setErro(friendlyError(x))); return () => { on = false; }; }, [v.id, v.editado]);
  const apagar = async () => { if (!(await confirmDialog('Apagar este vídeo? Ele sai daqui e de quem recebeu.', { danger: true, okLabel: 'Apagar' }))) return; try { onApagar(await apagarVideo(v.id)); } catch (x) { toast.err(friendlyError(x)); } };
  return (
    <Modal open onClose={onClose} title={v.tema} footer={v.estado === 'mudar' ? <button className="btn primary verde grande" onClick={onDeNovo}><Video size={19} /> Gravar de novo</button> : e?.editado ? <a className="btn primary verde grande" href={e.editado} download={`${v.tema.slice(0, 40)}.mp4`}><Download size={19} /> Baixar o vídeo pronto</a> : undefined}>
      <div className="col" style={{ gap: 14 }}>
        <p className="vd-estado"><i className={cls('luz', LUZ_ESTADO[v.estado])} aria-hidden /><b>{NOME_ESTADO[v.estado]}</b><small>{timeAgo(v.mudouEm)}</small></p>
        {v.resposta && <p className="vd-resposta">{v.resposta}</p>}
        {v.creditos > 0 && <p className="vd-credito"><Check size={18} aria-hidden /> Você ganhou {numero(v.creditos)} créditos neste vídeo.</p>}
        {erro ? <p className="fe-erro">{erro}</p> : e ? <video className="vd-tela" src={e.editado || e.video} poster={v.capa || undefined} controls playsInline preload="metadata" /> : <Espera id="abrir-video" segundos={2} texto="Abrindo o vídeo" curto />}
        {e?.editado && <p className="fe-nota">Este é o vídeo pronto, já editado.</p>}
        {v.estado !== 'trafego' && <button type="button" className="pr-link centro perigo" onClick={() => void apagar()}><Trash2 size={16} /> Apagar</button>}
      </div>
    </Modal>
  );
}
