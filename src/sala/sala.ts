// A sala de vídeo do lado de quem assiste. O aparelho só mostra vídeo, toca som e manda o microfone: rosto, voz e
// inteligência ficam no servidor. Este arquivo só é baixado quando alguém abre uma conversa.
import { AudioPresets, ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets, VideoQuality, type LocalTrackPublication, type Participant, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from 'livekit-client';

export interface Entrada { url: string; token: string }
export type Estado = 'conectando' | 'ligada' | 'voltando' | 'caiu' | 'encerrada';
export interface Pessoa { id: string; nome: string; clone: boolean; eu: boolean; falando: boolean; camera: boolean; mudo: boolean }
export interface Medidas { fps: number; largura: number; altura: number; perdidos: number; kbps: number; atraso: number; travou: number; qualidade: string }

export interface Opcoes {
  /** pedida de novo a cada tentativa de voltar */
  entrada: () => Promise<Entrada>;
  /** onde o clone aparece; a voz dele sai do mesmo elemento, para a boca e o som andarem juntos */
  video: HTMLVideoElement;
  estado: (e: Estado, motivo?: string) => void;
  pessoas?: (l: Pessoa[]) => void;
  /** o navegador segurou o som até a pessoa tocar na tela */
  somPreso?: (preso: boolean) => void;
  /** vídeo de outra pessoa da sala (null quando ela desliga a câmera) */
  camera?: (id: string, nome: string, elemento: HTMLVideoElement | null) => void;
}

export interface Sala {
  sair(): Promise<void>;
  microfone(ligado: boolean): Promise<void>;
  camera(ligada: boolean): Promise<void>;
  /** o som da aba da reunião externa, no lugar do microfone */
  somDaAba(faixa: MediaStreamTrack): Promise<void>;
  liberarSom(): Promise<void>;
  medidas(): Promise<Medidas | null>;
  /** 0 a 1: volume de quem está falando aqui, para a pessoa ver que está sendo ouvida */
  volume(): number;
}

const ehClone = (p: Participant) => p.attributes.papel === 'clone' || p.identity.startsWith('clone-');

export async function entrar(o: Opcoes): Promise<Sala> {
  let sala: Room | null = null, saiu = false, tentativa = 0, micLigado = false, camLigada = false, aba: MediaStreamTrack | null = null, relogio = 0;
  let doClone: RemoteTrackPublication | null = null, teto = VideoQuality.HIGH;
  const sons = new Map<string, HTMLMediaElement>();
  let antes = { em: 0, bytes: 0, quadros: 0, perdidos: 0, travou: 0 }, ruins = 0, bons = 0;

  const contar = () => {
    if (!sala || !o.pessoas) return;
    const todos: Participant[] = [sala.localParticipant, ...sala.remoteParticipants.values()];
    o.pessoas(todos.filter((p) => p.attributes.papel !== 'observador').map((p) => ({ id: p.identity, nome: p.name || p.identity, clone: ehClone(p), eu: p === sala!.localParticipant, falando: p.isSpeaking, camera: p.isCameraEnabled, mudo: !p.isMicrophoneEnabled })));
  };
  const chegou = (t: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (ehClone(p)) {
      if (t.kind === Track.Kind.Video) { doClone = pub; pub.setVideoQuality(teto); }
      t.attach(o.video);
    } else if (t.kind === Track.Kind.Audio) sons.set(pub.trackSid, t.attach());
    else o.camera?.(p.identity, p.name || '', t.attach() as HTMLVideoElement);
    contar();
  };
  const foi = (t: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (ehClone(p)) { t.detach(o.video); if (pub === doClone) doClone = null; } else { t.detach().forEach((e) => e.remove()); sons.delete(pub.trackSid); if (t.kind === Track.Kind.Video) o.camera?.(p.identity, p.name || '', null); }
    contar();
  };

  async function publicar() {
    if (!sala) return;
    if (aba) {
      if (aba.readyState === 'live') await sala.localParticipant.publishTrack(aba, { source: Track.Source.Microphone, audioPreset: AudioPresets.speech, dtx: true, red: true, stopMicTrackOnMute: false });
    } else if (micLigado) await sala.localParticipant.setMicrophoneEnabled(true);
    if (camLigada) await sala.localParticipant.setCameraEnabled(true);
  }

  async function ligar(): Promise<void> {
    const e = await o.entrada();
    if (saiu) return;
    const s = new Room({
      adaptiveStream: { pixelDensity: 'screen' }, // o vídeo vem no tamanho em que aparece na tela
      dynacast: true, disconnectOnPageLeave: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      videoCaptureDefaults: { resolution: VideoPresets.h360.resolution },
      publishDefaults: { audioPreset: AudioPresets.speech, dtx: true, red: true, simulcast: false, videoEncoding: { maxBitrate: 350_000, maxFramerate: 15 } },
    });
    s.on(RoomEvent.TrackSubscribed, chegou).on(RoomEvent.TrackUnsubscribed, foi)
      .on(RoomEvent.ParticipantConnected, contar).on(RoomEvent.ParticipantDisconnected, contar).on(RoomEvent.ActiveSpeakersChanged, contar)
      .on(RoomEvent.TrackMuted, contar).on(RoomEvent.TrackUnmuted, contar)
      .on(RoomEvent.LocalTrackPublished, (_p: LocalTrackPublication) => contar()).on(RoomEvent.LocalTrackUnpublished, () => contar())
      .on(RoomEvent.AudioPlaybackStatusChanged, () => o.somPreso?.(!s.canPlaybackAudio))
      .on(RoomEvent.SignalReconnecting, () => o.estado('voltando')).on(RoomEvent.Reconnecting, () => o.estado('voltando')).on(RoomEvent.Reconnected, () => { o.estado('ligada'); contar(); })
      .on(RoomEvent.Disconnected, (motivo) => {
        if (saiu || sala !== s) return;
        sala = null; doClone = null;
        sons.forEach((x) => x.remove()); sons.clear();
        if (motivo === DisconnectReason.ROOM_DELETED || motivo === DisconnectReason.PARTICIPANT_REMOVED || motivo === DisconnectReason.ROOM_CLOSED) { saiu = true; o.estado('encerrada'); return; }
        void voltar();
      });
    await s.connect(e.url, e.token, { autoSubscribe: true, maxRetries: 2 });
    if (saiu) { await s.disconnect(); return; }
    sala = s; tentativa = 0;
    o.estado('ligada'); o.somPreso?.(!s.canPlaybackAudio);
    await publicar();
    contar();
  }
  /** a conexão caiu de vez: tenta de novo, cada vez esperando um pouco mais */
  async function voltar(): Promise<void> {
    while (!saiu) {
      o.estado('voltando');
      await new Promise((ok) => setTimeout(ok, Math.min(8000, 500 * 2 ** tentativa++)));
      if (saiu) return;
      if (tentativa > 12) { o.estado('caiu', 'Não consegui voltar para a sala. Confira a internet.'); return; }
      try { await ligar(); return; } catch (e) { if (/encerr|termin|não existe/i.test((e as Error).message)) { saiu = true; o.estado('encerrada'); return; } }
    }
  }

  async function medidas(): Promise<Medidas | null> {
    const faixa = doClone?.track, agora = performance.now();
    const rel = await (faixa as unknown as { getRTCStatsReport?: () => Promise<RTCStatsReport | undefined> } | undefined)?.getRTCStatsReport?.();
    if (!rel) return null;
    let v: (RTCInboundRtpStreamStats & { totalFreezesDuration?: number }) | null = null, atraso = 0;
    rel.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'video') v = x; if (x.type === 'candidate-pair' && x.nominated) atraso = Math.round((x.currentRoundTripTime ?? 0) * 1000); });
    const s = v as (RTCInboundRtpStreamStats & { totalFreezesDuration?: number }) | null;
    if (!s) return null;
    const seg = (agora - antes.em) / 1000, novo = { em: agora, bytes: s.bytesReceived ?? 0, quadros: s.framesDecoded ?? 0, perdidos: s.framesDropped ?? 0, travou: s.totalFreezesDuration ?? 0 };
    const m = antes.em ? {
      fps: Math.round(Math.max(0, novo.quadros - novo.perdidos - antes.quadros + antes.perdidos) / seg), largura: s.frameWidth ?? 0, altura: s.frameHeight ?? 0,
      perdidos: Math.max(0, novo.perdidos - antes.perdidos), kbps: Math.max(0, Math.round((novo.bytes - antes.bytes) * 8 / 1000 / seg)), atraso, travou: Math.round((novo.travou - antes.travou) * 10) / 10,
      qualidade: teto === VideoQuality.HIGH ? 'máxima' : teto === VideoQuality.MEDIUM ? 'média' : 'econômica',
    } : null;
    antes = novo;
    return m;
  }
  /** O aparelho não está dando conta de mostrar? Pede uma versão mais leve do mesmo vídeo; quando sobra folga, volta. */
  async function cuidar() {
    if (document.hidden) { antes.em = 0; return; }
    const m = await medidas().catch(() => null);
    if (!m || !doClone) return;
    ultima = m;
    const sofrendo = m.perdidos > 0.2 * 25 * 3 || (m.travou > 0.8 && m.kbps > 60);
    if (sofrendo) { bons = 0; if (++ruins >= 2 && teto !== VideoQuality.LOW) { teto = teto === VideoQuality.HIGH ? VideoQuality.MEDIUM : VideoQuality.LOW; doClone.setVideoQuality(teto); ruins = 0; } }
    else { ruins = 0; if (++bons >= 20 && teto !== VideoQuality.HIGH) { teto = teto === VideoQuality.LOW ? VideoQuality.MEDIUM : VideoQuality.HIGH; doClone.setVideoQuality(teto); bons = 0; } }
  }
  let ultima: Medidas | null = null;
  /** O programa de vídeo leva uns 10 s para notar que a rede sumiu. A pessoa nota na hora: a imagem parou. */
  let vistos = -1, parado = 0;
  function vigiar() {
    if (document.hidden || !doClone || sala?.state !== ConnectionState.Connected) { vistos = -1; parado = 0; return; }
    const n = o.video.getVideoPlaybackQuality?.().totalVideoFrames ?? -1;
    if (n < 0 || n !== vistos) { if (parado >= 2) o.estado('ligada'); parado = 0; vistos = n; } else if (++parado === 2) o.estado('voltando');
  }

  o.estado('conectando');
  const naRede = () => { if (!sala && !saiu) tentativa = 0; };
  window.addEventListener('online', naRede);
  let tique = 0;
  relogio = window.setInterval(() => { vigiar(); if (++tique % 3 === 0) void cuidar(); }, 1000);
  try { await ligar(); } catch (e) { clearInterval(relogio); window.removeEventListener('online', naRede); saiu = true; throw e; }

  return {
    async sair() { saiu = true; clearInterval(relogio); window.removeEventListener('online', naRede); aba?.stop(); sons.forEach((x) => x.remove()); sons.clear(); await sala?.disconnect(); sala = null; },
    async microfone(l) { micLigado = l; if (sala?.state === ConnectionState.Connected) await sala.localParticipant.setMicrophoneEnabled(l); contar(); },
    async camera(l) { camLigada = l; const p = await sala?.localParticipant.setCameraEnabled(l); o.camera?.('eu', 'Você', l && p?.track ? p.track.attach() as HTMLVideoElement : null); contar(); },
    async somDaAba(f) { aba = f; await publicar(); },
    async liberarSom() { await sala?.startAudio(); await o.video.play().catch(() => undefined); },
    medidas: async () => ultima,
    volume: () => sala?.localParticipant.audioLevel ?? 0,
  };
}
