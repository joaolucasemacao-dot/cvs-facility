// Olha um vídeo sem enviar o arquivo: tira os quadros mais importantes e o som, tudo no próprio aparelho.
import { momentos } from './espiao';
import { reduzir, TAXA } from './audioFala';

const espera = (v: HTMLVideoElement, evento: string, ms = 6000) => new Promise<void>((ok, erro) => {
  const t = setTimeout(() => fim(new Error('tempo')), ms), bom = () => fim(), ruim = () => fim(new Error('video'));
  function fim(e?: Error) { clearTimeout(t); v.removeEventListener(evento, bom); v.removeEventListener('error', ruim); if (e) erro(e); else ok(); }
  v.addEventListener(evento, bom, { once: true }); v.addEventListener('error', ruim, { once: true });
});

export async function quadrosDoVideo(f: Blob, aoAndar?: (p: number) => void): Promise<{ quadros: { seg: number; data: string }[]; duracao: number }> {
  const v = document.createElement('video'), url = URL.createObjectURL(f);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    v.load();
    if (v.readyState < 1) await espera(v, 'loadedmetadata', 12_000);
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await espera(v, 'timeupdate').catch(() => undefined); } // gravação de tela sem duração
    const duracao = Number.isFinite(v.duration) ? v.duration : 15, quadros: { seg: number; data: string }[] = [], l = momentos(duracao);
    // o iPhone só desenha depois de tocar uma vez
    await v.play().then(() => v.pause()).catch(() => undefined);
    const c = document.createElement('canvas'), r = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight, 1));
    c.width = Math.max(1, Math.round(v.videoWidth * r)); c.height = Math.max(1, Math.round(v.videoHeight * r));
    const x = c.getContext('2d')!;
    for (const [i, seg] of l.entries()) {
      const pronto = espera(v, 'seeked', 5000); v.currentTime = seg;
      try { await pronto; if (v.readyState < 2) await espera(v, 'loadeddata', 3000); x.drawImage(v, 0, 0, c.width, c.height); quadros.push({ seg, data: c.toDataURL('image/jpeg', 0.78).split(',')[1] }); } catch { /* pula este quadro */ }
      aoAndar?.((i + 1) / l.length);
    }
    if (!quadros.length || !v.videoWidth) throw new Error('video');
    return { quadros, duracao };
  } catch { throw new Error('Não consegui abrir este vídeo. Tente gravar a tela do celular ou mandar um print.'); }
  finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}

/** o som do vídeo, pronto para virar texto (até 90 segundos). Vazio se não tem som ou se o celular não aguenta. */
export async function somDoVideo(f: Blob): Promise<Float32Array> {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC || f.size > 60 * 1024 * 1024) return new Float32Array();
  const ac = new AC();
  try {
    const b = await ac.decodeAudioData(await f.arrayBuffer()), n = Math.min(b.length, b.sampleRate * 90), m = new Float32Array(n);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) m[i] += d[i] / b.numberOfChannels; }
    return b.sampleRate === TAXA ? m : reduzir(m, b.sampleRate);
  } catch { return new Float32Array(); } finally { void ac.close().catch(() => undefined); }
}
