// Gravação de áudio + transcrição ao vivo (reconhecimento de fala do próprio aparelho, em pt-BR).
import { useCallback, useEffect, useRef, useState } from 'react';
import { hostDictation } from './host';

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

export const canTranscribe = Boolean(SpeechRecognitionCtor);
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

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const srRef = useRef<SR | null>(null);
  const finalRef = useRef('');
  const startRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const resolveRef = useRef<((r: RecorderResult) => void) | null>(null);
  const keepListening = useRef(false);
  const dictRef = useRef<(() => void)[] | null>(null); // ditado do Claude ligado (com as inscrições a desfazer)

  const cleanup = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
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
    setElapsed(0);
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
    if (!canRecord && !canTranscribe) {
      setError('Este aparelho não permite gravar áudio pelo navegador. Digite a instrução no campo de texto.');
      return;
    }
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
        // medidor de nível (animação do botão)
        try {
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const an = ctx.createAnalyser();
          an.fftSize = 256;
          src.connect(an);
          const data = new Uint8Array(an.frequencyBinCount);
          const tick = () => {
            an.getByteTimeDomainData(data);
            let peak = 0;
            for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
            setLevel(Math.min(1, peak / 64));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        } catch { /* sem medidor */ }
      }
      if (SpeechRecognitionCtor) {
        const sr = new SpeechRecognitionCtor();
        sr.lang = 'pt-BR';
        sr.continuous = true;
        sr.interimResults = true;
        sr.onresult = (e) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) finalRef.current += (finalRef.current ? ' ' : '') + r[0].transcript.trim();
            else interim += r[0].transcript;
          }
          setLive((finalRef.current + ' ' + interim).trim());
        };
        sr.onerror = (e) => {
          if (e.error === 'not-allowed') setError('Permita o uso do microfone para gravar.');
        };
        sr.onend = () => {
          // o reconhecimento do navegador para sozinho após silêncio — reiniciamos enquanto grava
          if (keepListening.current) {
            try { sr.start(); } catch { /* noop */ }
          }
        };
        keepListening.current = true;
        sr.start();
        srRef.current = sr;
      }
      startRef.current = Date.now();
      timerRef.current = window.setInterval(() => setElapsed(Math.round((Date.now() - startRef.current) / 1000)), 250);
      setRecording(true);
    } catch (e) {
      cleanup();
      const name = (e as { name?: string })?.name;
      setError(name === 'NotAllowedError' ? 'Permita o uso do microfone nas configurações do navegador.' : 'Não foi possível acessar o microfone.');
    }
  }, [cleanup]);

  const stop = useCallback(async (): Promise<RecorderResult> => {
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
    const rec = mediaRef.current;
    if (rec && rec.state === 'recording') {
      return new Promise((resolve) => {
        resolveRef.current = (r) => {
          // dá um instante para o último resultado da transcrição chegar
          setTimeout(() => resolve({ ...r, transcript: finalRef.current.trim() || live.trim() }), 350);
        };
        rec.stop();
      });
    }
    cleanup();
    const durationSec = Math.round((Date.now() - startRef.current) / 1000);
    return new Promise((resolve) => setTimeout(() => resolve({ blob: null, transcript: finalRef.current.trim() || live.trim(), durationSec }), 350));
  }, [cleanup, live]);

  return { recording, elapsed, live, error, level, start, stop };
}

export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
