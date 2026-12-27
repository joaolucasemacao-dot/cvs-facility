import { useEffect, useRef, useState } from 'react';
import { Camera, Check, RotateCcw } from 'lucide-react';
import { Spinner } from '../../components/ui';
import { Envio, FORMATOS_VIDEO, conferir, erroDeCamera, formato, type Clone, type Passo } from '../../services/clone';

/** O tempo de cada passo é fixo: conferir se deu certo é trabalho do servidor, e não do celular. */
const PASSOS: { id: Passo; titulo: string; dica: string; seg: number; seta?: string }[] = [
  { id: 'frente', titulo: 'Olhe para a câmera', dica: 'Boca fechada, rosto relaxado.', seg: 3 },
  { id: 'esquerda', titulo: 'Vire devagar para a esquerda', dica: 'Acompanhe a seta.', seg: 4.5, seta: '←' },
  { id: 'direita', titulo: 'Agora para a direita', dica: 'Acompanhe a seta.', seg: 4.5, seta: '→' },
  { id: 'cima', titulo: 'Levante o queixo', dica: 'Só um pouco.', seg: 4, seta: '↑' },
  { id: 'baixo', titulo: 'Abaixe o queixo', dica: 'Só um pouco.', seg: 4, seta: '↓' },
  { id: 'centro', titulo: 'Volte ao centro e escute', dica: 'Boca fechada, como numa chamada. Pisque à vontade.', seg: 14 },
  { id: 'sorriso', titulo: 'Sorria de leve e acene que sim', dica: 'Como quem gosta do que está ouvindo.', seg: 12 },
];
export const ROSTO = PASSOS.map((x) => x.id);

let som: AudioContext | null = null;
function bipe(alto = false) {
  try {
    som ??= new AudioContext();
    const o = som.createOscillator(), g = som.createGain();
    o.frequency.value = alto ? 880 : 620; g.gain.setValueAtTime(0.12, som.currentTime); g.gain.exponentialRampToValueAtTime(0.001, som.currentTime + 0.18);
    o.connect(g).connect(som.destination); o.start(); o.stop(som.currentTime + 0.2);
  } catch { /* sem som, a tela ainda guia */ }
}
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function Rosto({ clone, mudou, seguir }: { clone: Clone; mudou: (c: Clone) => void; seguir: () => void }) {
  const video = useRef<HTMLVideoElement>(null), corrente = useRef<MediaStream | null>(null), vivo = useRef(true), envios = useRef<Envio[]>([]);
  const [fase, setFase] = useState<'pronto' | 'abrindo' | 'camera' | 'gravando' | 'conferindo'>('pronto');
  const [n, setN] = useState(0), [parte, setParte] = useState(0), [conta, setConta] = useState(0), [erro, setErro] = useState(''), [semRede, setSemRede] = useState(false), [larga, setLarga] = useState(false);
  const servem = PASSOS.filter((x) => clone.passos[x.id]?.pronto).length, faltam = PASSOS.filter((x) => !clone.passos[x.id]?.pronto);

  const fechar = () => { corrente.current?.getTracks().forEach((t) => t.stop()); corrente.current = null; };
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; envios.current.forEach((e) => e.desistir()); fechar(); }; }, []);

  async function abrir() {
    setErro(''); setFase('abrindo');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
      if (!vivo.current) { s.getTracks().forEach((t) => t.stop()); return; }
      corrente.current = s;
      s.getVideoTracks()[0].onended = () => { if (vivo.current) { setErro('A câmera foi desligada. Abra de novo para continuar.'); setFase('pronto'); } };
      setFase('camera');
      await pausa(30);
      if (video.current) { video.current.srcObject = s; video.current.onloadedmetadata = () => setLarga((video.current?.videoWidth ?? 0) > (video.current?.videoHeight ?? 1)); await video.current.play().catch(() => undefined); video.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    } catch (e) { setErro(erroDeCamera(e)); setFase('pronto'); }
  }

  async function gravar(lista: typeof PASSOS) {
    const s = corrente.current, tipo = formato(FORMATOS_VIDEO);
    if (!s) return;
    if (typeof MediaRecorder === 'undefined') { setErro('Este navegador não grava vídeo. Atualize-o ou use o Chrome.'); return; }
    setErro(''); setFase('gravando');
    const esperas: Promise<unknown>[] = [];
    try {
      for (let i = 0; i < lista.length; i++) {
        const passo = lista[i];
        setN(PASSOS.indexOf(passo)); setParte(0);
        // o tempo de ler o que fazer, sem gravar
        for (let c = i ? 2 : 3; c > 0; c--) { setConta(c); bipe(); await pausa(700); if (!vivo.current || !corrente.current) return; }
        setConta(0); bipe(true);
        const envio = new Envio(clone.id, passo.id, setSemRede), r = new MediaRecorder(s, { ...(tipo ? { mimeType: tipo } : {}), videoBitsPerSecond: 8_000_000 });
        envios.current.push(envio);
        const parou = new Promise<void>((ok) => { r.onstop = () => ok(); r.onerror = () => ok(); });
        r.ondataavailable = (e) => envio.por(e.data);
        r.start(1000);
        const t0 = performance.now();
        while (performance.now() - t0 < passo.seg * 1000) { setParte((performance.now() - t0) / passo.seg / 1000); await pausa(120); if (!vivo.current) return; if (!corrente.current?.active) throw new Error('A câmera foi desligada no meio da gravação.'); }
        r.stop(); await parou;
        esperas.push(envio.terminar().then(() => conferir(clone.id, passo.id)));
        // o servidor compara cada lado com a pose de frente: ela precisa estar conferida antes
        if (passo.id === 'frente') { setConta(-1); await esperas[0]; }
      }
      setFase('conferindo'); bipe(true);
      const fim = await Promise.allSettled(esperas), falhou = fim.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined;
      const novo = await conferir(clone.id, lista[lista.length - 1].id);
      if (!vivo.current) return;
      mudou(novo);
      if (falhou) setErro((falhou.reason as Error).message);
      if (ROSTO.every((x) => novo.passos[x]?.pronto)) fechar();
      setFase(corrente.current ? 'camera' : 'pronto');
    } catch (e) { if (vivo.current) { setErro((e as Error).message); setFase(corrente.current?.active ? 'camera' : 'pronto'); } }
  }

  const atual = PASSOS[n], aberta = fase === 'camera' || fase === 'gravando' || fase === 'conferindo';
  return (
    <div className="card">
      <h2 style={{ fontSize: 21 }}>Mostre o seu rosto</h2>
      <p className="text2 mt8">Fique num lugar claro, com a luz à sua frente, e siga o que aparece na tela. Leva menos de um minuto.</p>
      {erro && <div className="banner bad mt12" role="alert">{erro}</div>}
      {semRede && <div className="banner mt12" role="status"><Spinner /> Sem internet. A gravação está guardada aqui e segue sozinha quando a conexão voltar.</div>}
      {aberta && (
        <div className="mt16">
          <div className={`cl-camera${larga ? ' larga' : ''}`}>
            <video ref={video} muted playsInline autoPlay />
            <div className={`cl-molde${fase === 'gravando' && !conta ? ' gravando' : ''}`} />
            {fase === 'gravando' && atual.seta && !conta && <span className={`cl-seta ${atual.id}`} aria-hidden>{atual.seta}</span>}
            {fase === 'gravando' && <div className="cl-trilho"><i style={{ width: `${Math.round(100 * (n + parte) / PASSOS.length)}%` }} /></div>}
            <div className="cl-fala" aria-live="assertive">
              {fase === 'camera' && <><b>{servem ? 'Vamos refazer só o que faltou' : 'Encaixe o rosto no círculo'}</b><span className="small">{servem ? faltam.map((x) => x.titulo).join(' · ') : 'Quando estiver bem posicionado, comece.'}</span></>}
              {fase === 'gravando' && <><b>{conta === -1 ? 'Só um instante…' : atual.titulo}</b><span className="small">{conta > 0 ? `Começa em ${conta}` : conta === -1 ? 'Conferindo a luz e a posição' : atual.dica}</span></>}
              {fase === 'conferindo' && <b><Spinner /> Conferindo a gravação…</b>}
            </div>
          </div>
          {fase === 'camera' && faltam.length > 0 && <div className="row mt16" style={{ justifyContent: 'center' }}><button className="btn primary lg" onClick={() => void gravar(faltam)}>{servem ? `Refazer ${faltam.length === 1 ? 'este passo' : `${faltam.length} passos`}` : 'Começar'}</button></div>}
        </div>
      )}
      {!aberta && faltam.length > 0 && <button className="btn primary lg mt16" disabled={fase === 'abrindo'} onClick={() => void abrir()}>{fase === 'abrindo' ? <Spinner /> : <Camera size={20} />} {servem ? 'Abrir a câmera e refazer' : 'Abrir a câmera'}</button>}
      {PASSOS.some((x) => clone.passos[x.id]?.analise) && fase !== 'gravando' && (
        <ul className="cl-lista mt16">
          {PASSOS.map((x) => { const a = clone.passos[x.id]?.analise; return (
            <li key={x.id}>
              <span className={`chip ${a?.ok ? 'good' : 'bad'}`}>{a?.ok ? <Check size={14} /> : <RotateCcw size={14} />}{a?.ok ? 'Serviu' : 'Refazer'}</span>
              <div className="grow"><b className="small">{x.titulo}</b>{a?.dicas.map((d) => <p key={d} className="small text2">{d}</p>)}</div>
              {a?.ok && fase === 'camera' && <button className="btn ghost sm" onClick={() => void gravar([x])}>Gravar de novo</button>}
            </li>
          ); })}
        </ul>
      )}
      {!faltam.length && <div className="mt16 row wrap"><span className="chip good"><Check size={14} /> Rosto completo</span><button className="btn primary" onClick={seguir}>Continuar para a voz</button>{fase === 'pronto' && <button className="btn ghost" onClick={() => void abrir()}>Quero regravar algum passo</button>}</div>}
    </div>
  );
}
