// Nuance Live no navegador, pelo SDK oficial (@nuancelabs/js-sdk). Só é baixado quando alguém abre uma conversa desse motor.
// O passe vem do servidor da CVS, vale 60 segundos e abre uma conversa só; a chave nunca chega aqui. Por enquanto, só inglês.
import { ApiError, GuestLimitError, JoinTimeoutError, MaintenanceError, MediaAccessError, PolicyCurfewError, WebRTCUnavailableError, createNuanceConversation, type ConversationEvent } from '@nuancelabs/js-sdk';
import { Escuta, type Avisos } from './escuta';
import type { Ligacao } from './ligacao';
import type { Estado } from './sala';

export interface OpcoesNuance {
  passe: () => Promise<string>;
  video: HTMLVideoElement;
  estado: (e: Estado, motivo?: string) => void;
  /** o que foi dito; o mesmo `id` volta quando o texto cresce ou é corrigido */
  fala: (f: { id: string; clone: boolean; texto: string }) => void;
  apareceu: () => void;
  camera: (e: HTMLVideoElement | null) => void;
  aviso: (texto: string | null) => void;
  fila?: (posicao: number) => void;
  medir?: Avisos;
}

const FIM: Record<string, string> = {
  'time-limit': 'O tempo máximo da conversa acabou.', 'policy-violation': 'A Nuance encerrou a conversa por causa das regras de uso dela.', 'age-check': 'A Nuance encerrou: a câmera mostrou só pessoas que parecem menores de idade.',
  refused: 'A Nuance não aceitou abrir a conversa.', 'connection-lost': 'A conexão com a Nuance caiu.', ended: 'A conversa terminou.',
};
export function emPortugues(e: unknown): string {
  if (e instanceof MediaAccessError) return e.reason === 'permission-denied' ? 'O navegador não liberou o microfone. Toque em “Permitir” e tente de novo.' : e.reason === 'device-not-found' ? 'Não encontrei microfone neste aparelho.' : e.reason === 'device-in-use' ? 'O microfone está sendo usado por outro programa.' : 'Não consegui abrir o microfone.';
  if (e instanceof JoinTimeoutError) return 'A Nuance demorou demais para abrir a conversa. Confira a internet e tente de novo.';
  if (e instanceof MaintenanceError) return 'A Nuance está em manutenção agora.';
  if (e instanceof PolicyCurfewError) return 'A Nuance suspendeu novas conversas desta conta por um tempo.';
  if (e instanceof WebRTCUnavailableError) return 'Este navegador não faz chamadas de vídeo. Atualize-o ou use outro.';
  if (e instanceof GuestLimitError || (e instanceof ApiError && e.status === 429)) return 'O limite de conversas ou os créditos da Nuance acabaram por agora.';
  if (e instanceof ApiError) return `A Nuance recusou a conversa (${e.code ?? e.status}).`;
  return /[ãçéõáíúê]/.test((e as Error)?.message ?? '') ? (e as Error).message : 'Não consegui abrir a conversa com a Nuance. Confira a internet.';
}

export async function entrarNaNuance(o: OpcoesNuance): Promise<Ligacao> {
  const som = document.createElement('audio'), minha = document.createElement('video');
  som.autoplay = true; minha.autoplay = true; minha.muted = true; minha.playsInline = true;
  const escuta = new Escuta({ ...o.medir, semSom: undefined });
  let saiu = false, atraso = 0, rede = 'good', quadros = { em: 0, n: 0, perdidos: 0 }, cam = false;
  const c = createNuanceConversation({ token: o.passe, visitorId: false, mediaDevices: { cameraEnabled: false }, startOn: 'first-frame' });

  const faixas = () => {
    if (c.state !== 'connected') return;
    c.avatar.videoTrack?.attach(o.video); c.avatar.audioTrack?.attach(som);
    escuta.por('outro', c.avatar.audioTrack?.mediaStreamTrack ?? null); escuta.por('eu', c.user.audioTrack?.mediaStreamTrack ?? null);
  };
  const aoMudar = (e: ConversationEvent) => {
    if (e.type === 'state-changed') { if (e.state === 'connected') { o.estado('ligada'); faixas(); } }
    else if (e.type === 'tracks-changed' || e.type === 'microphone-changed') faixas();
    else if (e.type === 'avatar-presented') { faixas(); o.apareceu(); void c.sendInterfaceEvent({ type: 'response.create' }).catch(() => undefined); } // ela não fala primeiro sem este pedido
    else if (e.type === 'camera-changed') { cam = c.state === 'connected' && c.user.isVideoEnabled; if (cam) c.user.videoTrack?.attach(minha); o.camera(cam ? minha : null); }
    else if (e.type === 'media-failed') o.aviso(e.error.device === 'camera' ? 'A câmera não abriu.' : emPortugues(e.error));
    else if (e.type === 'mic-silent-changed') o.aviso(e.silent ? 'Não chega som nenhum do seu microfone. Veja se ele não está no mudo.' : null);
    else if (e.type === 'network-changed') { rede = e.quality; o.estado(e.quality === 'lost' ? 'voltando' : 'ligada'); }
    else if (e.type === 'round-trip') atraso = Math.round(e.rttMs);
    else if (e.type === 'queue-changed') o.fila?.(e.position);
    else if (e.type === 'time-remaining' && e.secondsRemaining <= 60) o.aviso(`A conversa termina em ${Math.round(e.secondsRemaining)} segundos.`);
    else if (e.type === 'session-ended' && !saiu) { saiu = true; const motivo = e.error ? emPortugues(e.error) : FIM[e.reason] ?? FIM.ended; o.estado(e.reason === 'refused' || e.reason === 'connection-lost' ? 'caiu' : 'encerrada', motivo); }
  };
  // a transcrição chega aos pedaços; uma correção troca a frase que já estava na tela
  let vez = 0; const abertas = { eu: { id: 'n0', texto: '' }, ela: { id: 'n1', texto: '' } }, porEvento = new Map<string, string>();
  const texto = (v: unknown) => (typeof v === 'string' ? v : '');
  const aoOuvir = (e: Record<string, unknown>) => {
    const t = texto(e.type);
    if (t === 'session.input_transcript.delta' || t === 'session.output_transcript.delta') {
      const clone = t.includes('output'), f = clone ? abertas.ela : abertas.eu;
      if (!f.texto) f.id = `n${++vez}`;
      f.texto += texto(e.delta); o.fala({ id: f.id, clone, texto: f.texto });
    } else if (t === 'session.input_transcript.done') {
      const pronto = texto(e.transcript) || texto(e.text) || abertas.eu.texto, trocada = porEvento.get(texto(e.replaces_event_id)), id = trocada ?? (abertas.eu.texto ? abertas.eu.id : `n${++vez}`);
      if (pronto) o.fala({ id, clone: false, texto: pronto });
      if (texto(e.event_id)) porEvento.set(texto(e.event_id), id);
      if (!trocada) abertas.eu = { id: '', texto: '' };
    } else if (t === 'session.output_audio.done') abertas.ela = { id: '', texto: '' };
  };
  c.onChange(aoMudar); c.onInterfaceEvent(aoOuvir);
  o.estado('conectando');
  try { await c.connect(); } catch (e) { saiu = true; escuta.parar(); throw new Error(emPortugues(e), { cause: e }); }
  faixas();

  return {
    async sair() { saiu = true; escuta.parar(); som.srcObject = null; await c.disconnect().catch(() => undefined); },
    async microfone(l) { escuta.ligado = l; if (l) await c.user.unmuteAudio(); else await c.user.muteAudio(); faixas(); },
    async camera(l) { if (l) await c.user.enableVideo(); else await c.user.disableVideo(); cam = l; if (l) c.user.videoTrack?.attach(minha); o.camera(l ? minha : null); },
    async liberarSom() { escuta.acordar(); await Promise.all([som.play(), o.video.play()]).catch(() => undefined); },
    calar() { if (!escuta.eleFala) return; escuta.apertou(); som.muted = true; const ate = performance.now() + 4000, t = setInterval(() => { if (!escuta.eleFala || performance.now() > ate) { clearInterval(t); som.muted = false; } }, 60); },
    /** o corte e, em seguida, a vez de quem interrompeu: ela só volta quando a pessoa falar */
    async interromper() { await c.sendInterfaceEvent({ type: 'session.output_audio.interrupt' }); await c.sendInterfaceEvent({ type: 'session.floor.hold', ends_on_speech: true }); },
    async escrever(t) { await c.append('instructions', `The person typed this instead of saying it. Answer it out loud now: ${t.slice(0, 1800)}`); o.fala({ id: `n${++vez}`, clone: false, texto: t }); },
    async microfones() { const l = await navigator.mediaDevices.enumerateDevices(), em = c.user.microphoneId; return l.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d) => ({ id: d.deviceId, nome: d.label || 'Microfone', usado: d.deviceId === em })); },
    async trocarMicrofone(id) { await c.user.setMicrophone(id); faixas(); },
    tratamento() { const s = c.user.audioTrack?.mediaStreamTrack?.getSettings(); return s ? { eco: !!s.echoCancellation, ruido: !!s.noiseSuppression, volume: !!s.autoGainControl } : null; },
    async medidas() {
      const q = o.video.getVideoPlaybackQuality?.(), agora = performance.now();
      if (!q || saiu) return null;
      const antes = quadros; quadros = { em: agora, n: q.totalVideoFrames, perdidos: q.droppedVideoFrames };
      if (!antes.em) return null;
      return { fps: Math.max(0, Math.round((quadros.n - quadros.perdidos - antes.n + antes.perdidos) * 1000 / (agora - antes.em))), largura: o.video.videoWidth, altura: o.video.videoHeight, perdidos: quadros.perdidos - antes.perdidos, atraso, qualidade: rede === 'good' ? 'boa' : 'fraca' };
    },
    altura(v) { som.volume = v; },
    volume: () => escuta.meu * 3,
  };
}
