// Câmera com o roteiro na tela: a pessoa lê olhando para a lente. Sem edição. Se o aparelho não deixa gravar aqui, usa a câmera do celular.
import { AoVoltar } from './voltar';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RefreshCcw, X } from 'lucide-react';
import type { Cena } from '../lib/campeao';
import { MAX_SEG } from '../lib/videos';
import { cls } from '../lib/util';

const TIPOS = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const podeGravarAqui = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && TIPOS.some((t) => MediaRecorder.isTypeSupported(t));
const relogio = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Camera({ roteiro, onVideo, onFechar, onErro }: { roteiro: Cena[]; onVideo: (b: Blob) => void; onFechar: () => void; onErro: (m: string) => void }) {
  const tela = useRef<HTMLVideoElement>(null), som = useRef<MediaStream | null>(null), rec = useRef<MediaRecorder | null>(null), jogou = useRef(false);
  const [lado, setLado] = useState<'user' | 'environment'>('user'), [pronta, setPronta] = useState(false), [conta, setConta] = useState(0), [seg, setSeg] = useState(-1), [cena, setCena] = useState(0);
  const gravando = seg >= 0, fecha = () => { som.current?.getTracks().forEach((t) => t.stop()); som.current = null; };
  useEffect(() => {
    let vale = true; setPronta(false);
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: lado, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      if (!vale) return s.getTracks().forEach((t) => t.stop());
      som.current = s; const v = tela.current!; v.srcObject = s; void v.play().catch(() => undefined); setPronta(true);
    }).catch((e: DOMException) => { if (vale) onErro(e.name === 'NotAllowedError' ? 'O celular não deixou usar a câmera. Libere a câmera e o microfone, ou escolha um vídeo da galeria.' : 'A câmera não abriu aqui. Use a câmera do celular e escolha o vídeo da galeria.'); });
    return () => { vale = false; fecha(); };
  }, [lado]); // eslint-disable-line react-hooks/exhaustive-deps
  // a tela não pode apagar no meio da gravação
  useEffect(() => { let t: { release: () => Promise<void> } | undefined; void (navigator as unknown as { wakeLock?: { request: (x: string) => Promise<typeof t> } }).wakeLock?.request('screen').then((x) => { t = x; }).catch(() => undefined); return () => { void t?.release().catch(() => undefined); }; }, []);
  useEffect(() => { if (!conta) return; const t = setTimeout(() => { if (conta === 1) comecar(); setConta(conta - 1); }, 1000); return () => clearTimeout(t); }, [conta]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!gravando) return; const t = setInterval(() => setSeg((s) => s + 1), 1000); return () => clearInterval(t); }, [gravando]);
  useEffect(() => { if (seg >= MAX_SEG) parar(); }, [seg]);
  const comecar = () => {
    if (!som.current) return; const mimeType = TIPOS.find((t) => MediaRecorder.isTypeSupported(t)), partes: Blob[] = [];
    try {
      const r = new MediaRecorder(som.current, { mimeType, videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000 }); rec.current = r; jogou.current = false;
      r.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      r.onstop = () => { if (jogou.current) return; const b = new Blob(partes, { type: (r.mimeType || mimeType || 'video/mp4').split(';')[0] }); if (b.size < 2000) return onErro('A gravação saiu vazia. Tente de novo.'); fecha(); onVideo(b); };
      r.start(1000); setCena(0); setSeg(0);
    } catch { onErro('Este celular não gravou por aqui. Use a câmera dele e escolha o vídeo da galeria.'); }
  };
  const parar = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  const sair = () => { jogou.current = true; if (rec.current?.state === 'recording') rec.current.stop(); fecha(); onFechar(); };
  const c = roteiro[cena];
  return (
    <div className="cam" role="dialog" aria-modal="true" aria-label="Gravar vídeo"><AoVoltar fazer={sair} />
      <video ref={tela} className={cls(lado === 'user' && 'espelho')} playsInline muted autoPlay />
      <div className="cam-topo"><button type="button" onClick={sair} aria-label="Fechar a câmera"><X size={24} /></button>{gravando ? <b role="timer"><i aria-hidden />{relogio(seg)}</b> : <span />}{gravando ? <span /> : <button type="button" onClick={() => setLado(lado === 'user' ? 'environment' : 'user')} aria-label="Virar a câmera"><RefreshCcw size={22} /></button>}</div>
      {c && <div className="cam-fala" aria-live="polite"><small>{cena + 1} de {roteiro.length} · {c.faz}</small><p>{c.fala}</p></div>}
      {conta > 0 && <div className="cam-conta" role="status">{conta}</div>}
      <div className="cam-baixo">
        <button type="button" disabled={!c || cena === 0} onClick={() => setCena(cena - 1)} aria-label="Fala anterior"><ArrowLeft size={24} /></button>
        <button type="button" className={cls('cam-rec', gravando && 'sim')} disabled={!pronta || conta > 0} onClick={() => (gravando ? parar() : setConta(3))} aria-label={gravando ? 'Parar e ver' : 'Começar a gravar'}><i /></button>
        <button type="button" disabled={!c || cena >= roteiro.length - 1} onClick={() => setCena(cena + 1)} aria-label="Próxima fala"><ArrowRight size={24} /></button>
      </div>
    </div>
  );
}
