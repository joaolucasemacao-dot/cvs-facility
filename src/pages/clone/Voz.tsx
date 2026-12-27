import { useEffect, useRef, useState } from 'react';
import { Check, Mic, Square } from 'lucide-react';
import { Spinner } from '../../components/ui';
import { Envio, FORMATOS_SOM, FORMATOS_VIDEO, conferir, erroDeCamera, formato, type Clone, type Passo } from '../../services/clone';

const TEXTOS: { id: Passo; titulo: string; porque: string; obrigatorio: boolean }[] = [
  { id: 'autorizacao', titulo: 'A sua autorização', porque: 'Com a câmera ligada, leia em voz alta. As três palavras sorteadas mostram que é você mesmo, agora.', obrigatorio: true },
  { id: 'natural', titulo: 'O seu jeito normal de falar', porque: 'Fale como numa conversa, sem pressa. É daqui que sai o timbre da sua voz.', obrigatorio: true },
  { id: 'explicacao', titulo: 'Explicando alguma coisa', porque: 'Deixa o clone com o seu tom de reunião.', obrigatorio: false },
  { id: 'entusiasmo', titulo: 'Com entusiasmo', porque: 'Ensina a sua animação ao clone.', obrigatorio: false },
];
const ritmo = (p: number) => (p < 115 ? 'calmo' : p > 205 ? 'rápido' : 'natural'), melodia = (s: number) => (s < 5 ? 'mais constante' : s > 11 ? 'bem expressiva' : 'natural');

export function Voz({ clone, mudou, seguir }: { clone: Clone; mudou: (c: Clone) => void; seguir: () => void }) {
  const [aberto, setAberto] = useState<Passo | null>(null), [fase, setFase] = useState<'pronto' | 'abrindo' | 'gravando' | 'conferindo'>('pronto');
  const [erro, setErro] = useState(''), [semRede, setSemRede] = useState(false), [ouvir, setOuvir] = useState<Record<string, string>>({});
  const nivel = useRef<HTMLElement>(null), video = useRef<HTMLVideoElement>(null), vivo = useRef(true), parar = useRef<(() => void) | null>(null), correntes = useRef<MediaStream | null>(null);
  const soltar = () => { correntes.current?.getTracks().forEach((t) => t.stop()); correntes.current = null; };
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; soltar(); }; }, []);
  const proximo = TEXTOS.find((t) => !clone.passos[t.id]?.pronto)?.id ?? null, mostrar = aberto ?? proximo;
  const pronto = TEXTOS.filter((t) => t.obrigatorio).every((t) => clone.passos[t.id]?.pronto);

  async function gravar(passo: Passo) {
    setErro(''); setFase('abrindo'); setAberto(passo);
    const comRosto = passo === 'autorizacao';
    let ctx: AudioContext | null = null, quadro = 0;
    try {
      // sem os filtros do aparelho: eles mudam o timbre, e é o timbre que queremos
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: comRosto ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false });
      correntes.current = s;
      if (!vivo.current) return soltar();
      setFase('gravando');
      if (comRosto) setTimeout(() => { if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined); } }, 30);
      const tipo = formato(comRosto ? FORMATOS_VIDEO : FORMATOS_SOM), envio = new Envio(clone.id, passo, setSemRede), pedacos: Blob[] = [];
      const r = new MediaRecorder(s, { ...(tipo ? { mimeType: tipo } : {}), audioBitsPerSecond: 160_000, ...(comRosto ? { videoBitsPerSecond: 1_200_000 } : {}) });
      r.ondataavailable = (e) => { envio.por(e.data); if (e.data.size) pedacos.push(e.data); };
      const parou = new Promise<void>((ok) => { r.onstop = () => ok(); r.onerror = () => ok(); });
      try {
        ctx = new AudioContext();
        const a = ctx.createAnalyser(); a.fftSize = 512; ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(a);
        const b = new Uint8Array(512);
        const ver = () => { a.getByteTimeDomainData(b); let m = 0; for (const v of b) m = Math.max(m, Math.abs(v - 128)); if (nivel.current) nivel.current.style.width = `${Math.min(100, m * 1.4)}%`; quadro = window.setTimeout(ver, 90); };
        ver();
      } catch { /* sem o medidor, a gravação continua */ }
      r.start(1000);
      await new Promise<void>((ok) => { const t = setTimeout(ok, 45_000); parar.current = () => { clearTimeout(t); ok(); }; });
      r.stop(); await parou; soltar();
      if (!vivo.current) return;
      setFase('conferindo');
      const velho = ouvir[passo]; if (velho) URL.revokeObjectURL(velho);
      setOuvir((o) => ({ ...o, [passo]: URL.createObjectURL(new Blob(pedacos, { type: tipo })) }));
      await envio.terminar();
      const novo = await conferir(clone.id, passo);
      if (!vivo.current) return;
      mudou(novo); setAberto(novo.passos[passo]?.pronto ? null : passo);
    } catch (e) { if (vivo.current) setErro((e as Error).name && correntes.current === null && !(e as { status?: number }).status && (e as Error).name !== 'Error' ? erroDeCamera(e) : (e as Error).message); }
    finally { clearTimeout(quadro); void ctx?.close(); soltar(); if (vivo.current) setFase('pronto'); }
  }

  return (
    <div className="card">
      <h2 style={{ fontSize: 21 }}>Agora a sua voz</h2>
      <p className="text2 mt8">Num lugar silencioso, a um palmo do aparelho. Leia cada texto do seu jeito, sem imitar locutor.</p>
      {erro && <div className="banner bad mt12" role="alert">{erro}</div>}
      {semRede && <div className="banner mt12" role="status"><Spinner /> Sem internet. A gravação continua sozinha quando a conexão voltar.</div>}
      <ul className="cl-lista mt12">
        {TEXTOS.map((t) => {
          const p = clone.passos[t.id], ativo = mostrar === t.id, a = ativo && fase !== 'pronto' ? undefined : p?.analise, m = a?.medidas;
          return (
            <li key={t.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row between wrap">
                <b>{t.titulo}{!t.obrigatorio && <span className="muted small"> · recomendado</span>}</b>
                {a ? <span className={`chip ${a.ok ? 'good' : 'bad'}`}>{a.ok ? <><Check size={14} /> Serviu</> : 'Refazer'}</span> : null}
                {!ativo && fase === 'pronto' && <button className="btn ghost sm" onClick={() => { setErro(''); setAberto(t.id); }}>{p?.pronto ? 'Gravar de novo' : 'Abrir'}</button>}
              </div>
              {ativo && (
                <div className="stack">
                  <p className="small text2">{t.porque}</p>
                  {fase === 'gravando' && t.id === 'autorizacao' && <div className="cl-camera" style={{ maxWidth: 170, borderRadius: 18 }}><video ref={video} muted playsInline autoPlay /></div>}
                  <p className="cl-texto">{clone.textos[t.id]}</p>
                  {fase === 'gravando' && <div className="cl-nivel" aria-label="Volume do microfone"><i ref={nivel} /></div>}
                  <div className="row wrap">
                    {fase === 'gravando' ? <button className="btn danger solid lg" onClick={() => parar.current?.()}><Square size={18} /> Terminei de ler</button>
                      : <button className="btn primary lg" disabled={fase !== 'pronto'} onClick={() => void gravar(t.id)}>{fase === 'pronto' ? <Mic size={20} /> : <Spinner />} {fase === 'conferindo' ? 'Conferindo…' : fase === 'abrindo' ? 'Abrindo…' : a ? 'Gravar de novo' : 'Gravar'}</button>}
                    {!t.obrigatorio && fase === 'pronto' && !p?.pronto && <span className="small muted">Pode pular, mas a voz fica mais parecida com os quatro textos.</span>}
                  </div>
                </div>
              )}
              {a && a.dicas.map((d) => <p key={d} className="small" style={{ color: a.ok ? 'var(--warn)' : 'var(--bad)' }}>{d}</p>)}
              {a?.ok && m && <p className="small text2">Pronúncia {m.pronuncia}% clara · ritmo {ritmo(m.palavras_por_minuto)} ({m.palavras_por_minuto} palavras/min){m.tom_hz ? ` · tom ${m.tom_hz} Hz` : ''}{m.melodia_semitons ? ` · entonação ${melodia(m.melodia_semitons)}` : ''} · {m.ruido_db >= 25 ? 'ambiente silencioso' : 'um pouco de ruído'}</p>}
              {ouvir[t.id] && fase === 'pronto' && <audio controls src={ouvir[t.id]} style={{ width: '100%', maxWidth: 420 }} />}
            </li>
          );
        })}
      </ul>
      {pronto && <div className="mt16 row wrap"><span className="chip good"><Check size={14} /> Voz suficiente</span><button className="btn primary" disabled={fase !== 'pronto'} onClick={seguir}>Continuar para a personalidade</button></div>}
    </div>
  );
}
