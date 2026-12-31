// Gravação de áudio + transcrição ao vivo (reconhecimento de fala do próprio aparelho, em pt-BR).
import { useCallback, useEffect, useRef, useState } from 'react';
import { hostDictation } from './host';
import { Cortador, juntar, juntarDitado, palavras, paraWav, reduzir } from './audioFala';
import { entenderPedaco, podeOuvir, prepararOuvido, useOuvido } from './ouvido';
import { connectorConf, connectorFeatures } from '../services/connector';
import { CELULAR, IPHONE } from './aparelho';

type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const SpeechRecognitionCtor: (new () => SR) | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition)
    : undefined;

const SEM_DITADO = 'cvs-sem-ditado';
/** o navegador tem ditado que funciona? (no iPhone, fora do Safari, ele existe mas não funciona) */
function ditadoServe(): boolean {
  if (!SpeechRecognitionCtor) return false;
  try { if (localStorage.getItem(SEM_DITADO)) return false; } catch { /* sem armazenamento */ }
  const ua = navigator.userAgent;
  const instalado = (navigator as { standalone?: boolean }).standalone === true;
  return !IPHONE || (!instalado && /version\/[\d.]+.*safari/i.test(ua) && !/crios|fxios|edgios|copilot|opt\/|gsa\/|duckduckgo/i.test(ua));
}
const servidorOuve = () => !!connectorFeatures()?.audio;
/** Existe algum jeito de transformar a fala em texto neste aparelho? (se não, o app oferece escrever ou o 🎤 do teclado) */
export const falaServe = () => !!hostDictation() || (canRecord && (servidorOuve() || ditadoServe() || podeOuvir()));
export const FALE_PELO_TECLADO = 'Toque no campo de texto e use o 🎤 do teclado do celular para falar.';
/** o que é falado num som que já existe (vídeo de um anúncio). Vazio se não deu para entender. */
export async function ouvirSom(pcm: Float32Array): Promise<string> {
  if (!pcm.length) return '';
  if (servidorOuve()) return noServidor(pcm);
  if (!podeOuvir()) return '';
  const partes: Float32Array[] = [], c = new Cortador((x) => partes.push(x)), out: string[] = [];
  for (let i = 0; i < pcm.length; i += 1600) c.receber(pcm.slice(i, i + 1600));
  c.cortar();
  for (const x of partes.slice(0, 4)) out.push(await entenderPedaco(x));
  return out.join(' ').trim();
}
/** Chame ao abrir uma tela de voz: se este navegador não tem ditado, já baixa o que falta. No celular espera a pessoa terminar de falar, para não pesar. */
export function prepararFala() { if (!CELULAR && !hostDictation() && !ditadoServe() && !servidorOuve()) prepararOuvido(); }

async function noServidor(pcm: Float32Array): Promise<string> {
  const c = connectorConf();
  if (!c || !pcm.length) return '';
  try {
    const r = await fetch(`${c.url}/api/transcrever`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'audio/wav' }, body: paraWav(pcm) });
    return r.ok ? String(((await r.json()) as { texto?: string }).texto ?? '') : '';
  } catch { return ''; }
}

export const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export interface RecorderResult {
  blob: Blob | null;
  transcript: string;
  durationSec: number;
}

function pickMime() {
  const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg'];
  for (const m of opts) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}

export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [mudo, setMudo] = useState(false); // gravando há um tempo e não chegou voz nenhuma
  const [aoVivo, setAoVivo] = useState(true); // o texto aparece enquanto a pessoa fala?

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const srRef = useRef<SR | null>(null);
  const finalRef = useRef('');
  const startRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const ligarRef = useRef<() => void>(() => undefined);
  const vigiaRef = useRef<number | null>(null);
  const resolveRef = useRef<((r: RecorderResult) => void) | null>(null);
  const keepListening = useRef(false);
  const cortRef = useRef<Cortador | null>(null);
  const pcmRef = useRef<Float32Array[]>([]); // tudo o que foi gravado, em 16 kHz
  const ouvindoRef = useRef(false); // o motor do aparelho está entendendo esta gravação
  const pedacosRef = useRef<{ p: Promise<void>; texto: string }[]>([]);
  const baseRef = useRef(''); // ditado do navegador: o que já ficou das sessões anteriores
  const dictRef = useRef<(() => void)[] | null>(null); // ditado do Claude ligado (com as inscrições a desfazer)

  const cleanup = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (vigiaRef.current) window.clearInterval(vigiaRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    streamRef.current = null;
    setLevel(0);
  }, []);

  useEffect(() => () => {
    keepListening.current = false;
    try { srRef.current?.stop(); } catch { /* noop */ }
    try { if (mediaRef.current?.state === 'recording') mediaRef.current.stop(); } catch { /* noop */ }
    cleanup();
  }, [cleanup]);

  const start = useCallback(async () => {
    setError(null);
    setLive('');
    finalRef.current = '';
    chunksRef.current = [];
    setElapsed(0); setMudo(false); setAoVivo(true);
    baseRef.current = ''; pcmRef.current = []; pedacosRef.current = []; ouvindoRef.current = false;
    // Dentro do Claude: o próprio Claude ouve e devolve o texto (precisa começar direto no toque, sem esperar nada antes)
    const d = hostDictation();
    if (d) {
      const begin = d.start();
      const subs: (() => void)[] = [
        d.onPartial(({ text }: { text: string }) => setLive(`${finalRef.current} ${text}`.trim())),
        d.onFinal(({ text }: { text: string }) => { finalRef.current += text; setLive(finalRef.current.trim()); }),
        d.onState(({ state, reason }: { state: string; reason?: string }) => {
          if (state === 'idle' && reason && reason !== 'stopped') {
            setRecording(false);
            if (timerRef.current) window.clearInterval(timerRef.current);
            if (reason !== 'viewer_stopped' && reason !== 'hidden') setError(reason === 'not_granted' ? 'Permita o ditado quando o Claude perguntar, ou digite.' : 'O ditado parou. Toque de novo ou digite.');
          }
        }),
      ];
      dictRef.current = subs;
      try {
        await begin;
        startRef.current = Date.now();
        timerRef.current = window.setInterval(() => setElapsed(Math.round((Date.now() - startRef.current) / 1000)), 250);
        setRecording(true);
      } catch (e) {
        subs.forEach((u) => u());
        dictRef.current = null;
        const code = (e as { code?: string })?.code;
        setError(code === 'not_granted' ? 'O ditado não foi permitido. Libere em Permissões do artefato, ou digite.' : code === 'dismissed' ? 'Toque de novo e escolha Permitir para falar.' : 'Não consegui ouvir agora. Tente de novo ou digite.');
      }
      return;
    }
    if (!falaServe()) {
      setError(CELULAR ? FALE_PELO_TECLADO : 'Este aparelho não permite gravar áudio pelo navegador. Digite no campo de texto.');
      return;
    }
    // criado já no toque: no iPhone, depois de esperar a permissão, ele nasceria mudo
    let ctx: AudioContext | null = null;
    try { ctx = new AudioContext(); void ctx.resume().catch(() => undefined); } catch { /* sem medidor */ }
    const pedaco = (p: Float32Array) => {
      const x = { texto: '', p: Promise.resolve() };
      pedacosRef.current.push(x);
      useOuvido.setState((o) => ({ total: o.total + 1 }));
      x.p = entenderPedaco(p).then((t) => { x.texto = t; setLive(pedacosRef.current.map((y) => y.texto).join(' ').trim()); }).catch(() => undefined).finally(() => useOuvido.setState((o) => ({ feitos: o.feitos + 1 })));
    };
    /** liga o motor do aparelho e passa a ele o que já foi falado até aqui */
    const ligarOuvido = () => {
      if (ouvindoRef.current || servidorOuve() || !podeOuvir() || !cortRef.current) return;
      ouvindoRef.current = true;
      useOuvido.setState({ feitos: 0, total: 0 });
      const c = new Cortador(pedaco);
      for (const x of pcmRef.current) c.receber(x);
      cortRef.current = c;
      prepararOuvido();
    };
    ligarRef.current = ligarOuvido;
    // no celular só entende depois que a pessoa termina: gravar e entender ao mesmo tempo não cabe na memória
    const semDitado = () => { setAoVivo(false); if (!CELULAR) ligarOuvido(); };
    try {
      if (canRecord) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streamRef.current = stream;
        const mime = pickMime();
        const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
        rec.onstop = () => {
          const blob = chunksRef.current.length ? new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }) : null;
          const durationSec = Math.round((Date.now() - startRef.current) / 1000);
          cleanup();
          resolveRef.current?.({ blob, transcript: finalRef.current.trim(), durationSec });
          resolveRef.current = null;
        };
        rec.start(250);
        mediaRef.current = rec;
        // o som também passa por aqui: medidor do botão e cópia em 16 kHz para entender a fala no aparelho
        if (ctx) {
          audioCtxRef.current = ctx;
          const taxa = ctx.sampleRate, src = ctx.createMediaStreamSource(stream), no = ctx.createScriptProcessor(4096, 1, 1), mudo = ctx.createGain();
          mudo.gain.value = 0;
          cortRef.current = new Cortador(() => undefined);
          no.onaudioprocess = (e) => {
            const x = reduzir(e.inputBuffer.getChannelData(0), taxa);
            let p = 0;
            for (const v of x) p = Math.max(p, Math.abs(v));
            setLevel(Math.min(1, p * 2));
            pcmRef.current.push(x);
            cortRef.current?.receber(x);
          };
          src.connect(no); no.connect(mudo); mudo.connect(ctx.destination);
        }
      }
      if (SpeechRecognitionCtor && ditadoServe() && !servidorOuve()) {
        const sr = new SpeechRecognitionCtor();
        sr.lang = 'pt-BR';
        sr.continuous = true;
        sr.interimResults = true;
        let sessao = '';
        let curtas = 0, comecou = Date.now();
        const desistir = () => { keepListening.current = false; try { sr.stop(); } catch { /* noop */ } semDitado(); };
        sr.onresult = (e) => {
          sessao = juntarDitado(Array.from(e.results as ArrayLike<{ 0: { transcript: string } }>, (r) => r[0].transcript));
          finalRef.current = `${baseRef.current} ${sessao}`.trim();
          if (!ouvindoRef.current) setLive(finalRef.current);
        };
        sr.onerror = (e) => {
          if (e.error === 'no-speech' || e.error === 'aborted') return;
          // o microfone foi liberado (chegamos até aqui), então o problema é o ditado deste navegador: usa o motor do aparelho
          if (e.error !== 'network') { try { localStorage.setItem(SEM_DITADO, '1'); } catch { /* sem armazenamento */ } }
          desistir();
        };
        sr.onend = () => {
          // ele para sozinho depois de um silêncio: guarda o que ouviu e recomeça enquanto grava
          curtas = sessao || Date.now() - comecou > 1500 ? 0 : curtas + 1;
          baseRef.current = finalRef.current; sessao = '';
          if (!keepListening.current) return;
          if (curtas >= 4) { desistir(); return; } // liga e desliga sem ouvir nada: insistir travaria o aparelho
          window.setTimeout(() => { if (keepListening.current) { comecou = Date.now(); try { sr.start(); } catch { /* noop */ } } }, 150);
        };
        keepListening.current = true;
        try { sr.start(); srRef.current = sr; } catch { desistir(); }
        // falou por alguns segundos e o ditado não devolveu nada: não espera mais por ele
        vigiaRef.current = window.setInterval(() => { if (!finalRef.current && (cortRef.current?.voz ?? 0) > 5) { desistir(); if (vigiaRef.current) clearInterval(vigiaRef.current); } }, 1000);
      } else semDitado();
      startRef.current = Date.now();
      timerRef.current = window.setInterval(() => { const s = Math.round((Date.now() - startRef.current) / 1000); setElapsed(s); setMudo(s >= 12 && !finalRef.current && !!cortRef.current && cortRef.current.voz < 0.4); }, 250);
      setRecording(true);
    } catch (e) {
      void ctx?.close().catch(() => undefined);
      cleanup();
      const name = (e as { name?: string })?.name;
      setError(name === 'NotAllowedError' ? 'Permita o uso do microfone nas configurações do navegador.' : 'Não foi possível acessar o microfone.');
    }
  }, [cleanup]);

  const stop = useCallback(async (): Promise<RecorderResult> => {
    const fechar = (r: RecorderResult) => { pcmRef.current = []; cortRef.current = null; return r; };
    keepListening.current = false;
    setRecording(false);
    if (dictRef.current) {
      const subs = dictRef.current;
      dictRef.current = null;
      try { await hostDictation()?.stop(); } catch { /* já parou */ }
      subs.forEach((u) => u());
      if (timerRef.current) window.clearInterval(timerRef.current);
      return { blob: null, transcript: finalRef.current.trim(), durationSec: Math.round((Date.now() - startRef.current) / 1000) };
    }
    try { srRef.current?.stop(); } catch { /* noop */ }
    srRef.current = null;
    const durationSec = Math.round((Date.now() - startRef.current) / 1000);
    const rec = mediaRef.current;
    const blob = rec && rec.state === 'recording'
      ? await new Promise<Blob | null>((ok) => { resolveRef.current = (r) => ok(r.blob); rec.stop(); })
      : (cleanup(), null);
    await new Promise((ok) => setTimeout(ok, 350)); // o último resultado do ditado ainda está chegando
    const dito = finalRef.current.trim();
    const voz = cortRef.current?.voz ?? 0;
    if (servidorOuve()) {
      useOuvido.setState({ esperando: true, feitos: 0, total: 0 });
      const t = await noServidor(juntar(pcmRef.current));
      useOuvido.setState({ esperando: false });
      if (t) return fechar({ blob, transcript: t, durationSec });
    }
    // sem ditado, ou ele perdeu quase tudo: entende a gravação com o motor do aparelho
    if (!ouvindoRef.current && voz > 1.5 && palavras(dito) < voz) { cortRef.current ??= new Cortador(() => undefined); ligarRef.current(); }
    if (ouvindoRef.current) {
      cortRef.current?.cortar();
      const desistiu = new Promise<void>((ok) => { const fim = useOuvido.subscribe((o) => { if (!o.esperando) { fim(); ok(); } }); });
      useOuvido.setState({ esperando: true });
      await Promise.race([Promise.all(pedacosRef.current.map((x) => x.p)), desistiu]);
      useOuvido.setState({ esperando: false });
      const ouvido = pedacosRef.current.map((x) => x.texto).join(' ').replace(/\s+/g, ' ').trim();
      if (!ouvido && !dito && useOuvido.getState().estado === 'erro') setError('Não consegui preparar o entendimento de áudio neste aparelho. Confira a internet, ou escreva.');
      return fechar({ blob, transcript: palavras(ouvido) > palavras(dito) ? ouvido : dito, durationSec });
    }
    return fechar({ blob, transcript: dito, durationSec });
  }, [cleanup]);

  return { recording, elapsed, live, error, level, mudo, aoVivo, start, stop };
}

export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
