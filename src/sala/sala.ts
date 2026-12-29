// A sala de vídeo do lado de quem assiste. O aparelho só mostra vídeo, toca som e manda o microfone: rosto, voz e
// inteligência ficam no servidor. Este arquivo só é baixado quando alguém abre uma conversa.
import { Escuta, type Avisos } from './escuta';
import { AudioPresets, ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets, VideoQuality, type LocalTrackPublication, type Participant, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from 'livekit-client';

export interface Entrada { url: string; token: string }
export type Estado = 'conectando' | 'ligada' | 'voltando' | 'caiu' | 'encerrada';
export interface Pessoa { id: string; nome: string; clone: boolean; eu: boolean; falando: boolean; camera: boolean; mudo: boolean }
export interface Medidas { fps: number; largura: number; altura: number; perdidos: number; kbps: number; atraso: number; travou: number; qualidade: string;
  /** do som: o que se perdeu na rede (%), o que o aparelho teve de inventar para tapar buraco (%) e a variação da chegada (ms) */
  perda: number; tapado: number; variacao: number;
  /** quanto a imagem está depois do som, em ms (negativo: antes); null quando o navegador não informa */
  sincronia: number | null }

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
  /** quem fala, tempo de resposta e de interrupção, medidos aqui */
  medir?: Avisos;
  /** problema no microfone, em palavras; null quando volta */
  aviso?: (texto: string | null) => void;
}

export interface Sala {
  sair(): Promise<void>;
  microfone(ligado: boolean): Promise<void>;
  camera(ligada: boolean): Promise<void>;
  /** o som da aba da reunião externa, no lugar do microfone */
  somDaAba(faixa: MediaStreamTrack): Promise<void>;
  liberarSom(): Promise<void>;
  medidas(): Promise<Medidas | null>;
  /** corta o som do clone aqui, na hora, até ele parar de falar */
  calar(): void;
  microfones(): Promise<{ id: string; nome: string; usado: boolean }[]>;
  trocarMicrofone(id: string): Promise<void>;
  /** o que o navegador ligou de verdade no microfone */
  tratamento(): { eco: boolean; ruido: boolean; volume: boolean } | null;
  /** só na área de testes: derruba a conexão de propósito e mede a volta, em ms */
  derrubar(): Promise<number>;
  /** 0 a 1: altura da voz do clone neste aparelho */
  altura(v: number): void;
  /** 0 a 1: volume de quem está falando aqui, para a pessoa ver que está sendo ouvida */
  volume(): number;
}

const ehClone = (p: Participant) => p.attributes.papel === 'clone' || p.identity.startsWith('clone-');

export async function entrar(o: Opcoes): Promise<Sala> {
  let sala: Room | null = null, saiu = false, tentativa = 0, micLigado = false, camLigada = false, aba: MediaStreamTrack | null = null, relogio = 0;
  let doClone: RemoteTrackPublication | null = null, teto = VideoQuality.HIGH;
  const sons = new Map<string, HTMLMediaElement>();
  const escuta = new Escuta({ ...o.medir, semSom: (sem) => o.aviso?.(sem ? 'Não chega som nenhum do seu microfone. Veja se ele não está no mudo ou escolha outro em Ajustes.' : null) });
  let somDele: RemoteTrackPublication | null = null, somAntes = { recebidos: 0, perdidos: 0, amostras: 0, tapadas: 0, espera: 0, tocadas: 0, esperaV: 0, vistos: 0, abrir: 0 };
  let antes = { em: 0, bytes: 0, quadros: 0, perdidos: 0, travou: 0 }, ruins = 0, bons = 0;

  // a tela em pé corta os lados do vídeo: corta em volta do rosto, esteja ele onde estiver
  let centro = 0.5;
  const enquadrar = () => {
    const v = o.video, largo = v.videoWidth / (v.videoHeight || 1), caixa = v.clientWidth / (v.clientHeight || 1);
    if (!largo || !caixa) return;
    const estudio = Math.abs(largo - 1) < 0.02; v.classList.toggle('estudio', estudio); // o rosto gerado vem num quadrado de fundo escuro, que se dissolve na tela
    const visto = Math.min(1, caixa / largo), sobra = 1 - visto;
    let corte = Math.min(sobra, Math.max(0, centro - visto / 2)); // quanto sai pela esquerda, com o rosto no meio
    // o selo de IA fica nos primeiros 20% da imagem: aparece inteiro, ou não aparece (a tela tem o próprio aviso), mas nunca cortado; no estúdio ele já vem para dentro
    if (!estudio && corte > 0 && corte < 0.2) { if (centro / visto < 0.66) corte = 0; else if (sobra >= 0.2 && (centro - 0.2) / visto > 0.34) corte = 0.2; }
    const x = sobra > 0.001 ? corte / sobra : 0.5;
    v.style.objectPosition = `${(x * 100).toFixed(1)}% 30%`;
  };
  const olho = new ResizeObserver(enquadrar); olho.observe(o.video); o.video.addEventListener('resize', enquadrar);

  const contar = () => {
    if (!sala || !o.pessoas) return;
    const todos: Participant[] = [sala.localParticipant, ...sala.remoteParticipants.values()];
    o.pessoas(todos.filter((p) => p.attributes.papel !== 'observador').map((p) => ({ id: p.identity, nome: p.name || p.identity, clone: ehClone(p), eu: p === sala!.localParticipant, falando: p.isSpeaking, camera: p.isCameraEnabled, mudo: !p.isMicrophoneEnabled })));
  };
  const chegou = (t: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (ehClone(p)) {
      if (t.kind === Track.Kind.Video) { centro = Number(pub.trackName.split('@')[1]) || 0.5; doClone = pub; pub.setVideoQuality(teto); } else { somDele = pub; escuta.por('outro', t.mediaStreamTrack); }
      t.attach(o.video);
    } else if (t.kind === Track.Kind.Audio) sons.set(pub.trackSid, t.attach());
    else o.camera?.(p.identity, p.name || '', t.attach() as HTMLVideoElement);
    contar();
  };
  const foi = (t: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (ehClone(p)) { t.detach(o.video); if (pub === doClone) doClone = null; if (pub === somDele) { somDele = null; escuta.por('outro', null); } } else { t.detach().forEach((e) => e.remove()); sons.delete(pub.trackSid); if (t.kind === Track.Kind.Video) o.camera?.(p.identity, p.name || '', null); }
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
        sala = null; doClone = null; somDele = null;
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
    const ler = (t: unknown) => (t as { getRTCStatsReport?: () => Promise<RTCStatsReport | undefined> } | undefined)?.getRTCStatsReport?.().catch(() => undefined);
    const [rel, relSom] = await Promise.all([ler(faixa), ler(somDele?.track)]);
    if (!rel) return null;
    let v: (RTCInboundRtpStreamStats & { totalFreezesDuration?: number }) | null = null, atraso = 0;
    rel.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'video') v = x; if (x.type === 'candidate-pair' && x.nominated) atraso = Math.round((x.currentRoundTripTime ?? 0) * 1000); });
    const s = v as (RTCInboundRtpStreamStats & { totalFreezesDuration?: number }) | null;
    if (!s) return null;
    let som: RTCInboundRtpStreamStats | null = null;
    relSom?.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'audio') som = x; });
    const a = som as RTCInboundRtpStreamStats | null, agoraSom = {
      recebidos: a?.packetsReceived ?? 0, perdidos: a?.packetsLost ?? 0, amostras: a?.totalSamplesReceived ?? 0, tapadas: Math.max(0, (a?.concealedSamples ?? 0) - (a?.silentConcealedSamples ?? 0)),
      espera: a?.jitterBufferDelay ?? 0, tocadas: a?.jitterBufferEmittedCount ?? 0, esperaV: s.jitterBufferDelay ?? 0, vistos: s.jitterBufferEmittedCount ?? 0, abrir: (s.totalDecodeTime ?? 0),
    };
    // o servidor manda o som e a imagem do mesmo instante juntos: a diferença nasce no quanto cada um espera neste aparelho antes de sair
    const nTocadas = agoraSom.tocadas - somAntes.tocadas, nVistos = agoraSom.vistos - somAntes.vistos;
    const sincronia = somAntes.tocadas > 0 && nTocadas > 0 && nVistos > 0 ? Math.round(((agoraSom.esperaV - somAntes.esperaV + agoraSom.abrir - somAntes.abrir) / nVistos - (agoraSom.espera - somAntes.espera) / nTocadas) * 1000) : null;
    const parte = (x: number, y: number) => (y > 0 ? Math.max(0, Math.round((x / y) * 1000) / 10) : 0), pacotes = agoraSom.recebidos + agoraSom.perdidos - somAntes.recebidos - somAntes.perdidos;
    const doSom = { perda: parte(agoraSom.perdidos - somAntes.perdidos, pacotes), tapado: parte(agoraSom.tapadas - somAntes.tapadas, agoraSom.amostras - somAntes.amostras), variacao: Math.round((a?.jitter ?? 0) * 1000), sincronia };
    somAntes = agoraSom;
    const seg = (agora - antes.em) / 1000, novo = { em: agora, bytes: s.bytesReceived ?? 0, quadros: s.framesDecoded ?? 0, perdidos: s.framesDropped ?? 0, travou: s.totalFreezesDuration ?? 0 };
    const m = antes.em ? {
      fps: Math.round(Math.max(0, novo.quadros - novo.perdidos - antes.quadros + antes.perdidos) / seg), largura: s.frameWidth ?? 0, altura: s.frameHeight ?? 0,
      perdidos: Math.max(0, novo.perdidos - antes.perdidos), kbps: Math.max(0, Math.round((novo.bytes - antes.bytes) * 8 / 1000 / seg)), atraso, travou: Math.round((novo.travou - antes.travou) * 10) / 10,
      qualidade: teto === VideoQuality.HIGH ? 'máxima' : teto === VideoQuality.MEDIUM ? 'média' : 'econômica', ...doSom,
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
  /** o microfone pode ser trocado ou arrancado no meio: o medidor segue o que está em uso */
  let quebrado = false;
  function conferirMicrofone() {
    const faixa = sala?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
    escuta.ligado = micLigado && !!faixa; escuta.por('eu', faixa);
    const agora = micLigado && !!faixa && faixa.readyState === 'ended';
    if (agora !== quebrado) { quebrado = agora; o.aviso?.(agora ? 'O microfone foi desconectado. Ligue de novo ou escolha outro em Ajustes.' : null); }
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
  relogio = window.setInterval(() => { vigiar(); conferirMicrofone(); if (++tique % 3 === 0) void cuidar(); }, 1000);
  try { await ligar(); } catch (e) { clearInterval(relogio); window.removeEventListener('online', naRede); saiu = true; escuta.parar(); throw e; }

  return {
    async sair() { saiu = true; clearInterval(relogio); olho.disconnect(); o.video.removeEventListener('resize', enquadrar); escuta.parar(); window.removeEventListener('online', naRede); aba?.stop(); sons.forEach((x) => x.remove()); sons.clear(); await sala?.disconnect(); sala = null; },
    async microfone(l) { micLigado = l; if (sala?.state === ConnectionState.Connected) await sala.localParticipant.setMicrophoneEnabled(l); conferirMicrofone(); contar(); },
    async camera(l) { camLigada = l; const p = await sala?.localParticipant.setCameraEnabled(l); o.camera?.('eu', 'Você', l && p?.track ? p.track.attach() as HTMLVideoElement : null); contar(); },
    async somDaAba(f) { aba = f; await publicar(); },
    async liberarSom() { escuta.acordar(); await sala?.startAudio(); await o.video.play().catch(() => undefined); },
    medidas: async () => ultima,
    calar() {
      if (!escuta.eleFala) return;
      escuta.apertou(); o.video.muted = true;
      const ate = performance.now() + 4000, t = setInterval(() => { if (!escuta.eleFala || performance.now() > ate) { clearInterval(t); o.video.muted = false; } }, 60);
    },
    async microfones() { const l = await Room.getLocalDevices('audioinput', false), em = sala?.getActiveDevice('audioinput') ?? 'default'; return l.filter((d) => d.deviceId).map((d) => ({ id: d.deviceId, nome: d.label || 'Microfone', usado: d.deviceId === em })); },
    async trocarMicrofone(id) { await sala?.switchActiveDevice('audioinput', id); conferirMicrofone(); },
    tratamento() { const c = sala?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack.getSettings(); return c ? { eco: !!c.echoCancellation, ruido: !!c.noiseSuppression, volume: !!c.autoGainControl } : null; },
    async derrubar() {
      const s = sala;
      if (!s) throw new Error('A sala não está ligada.');
      const comecou = performance.now(), voltou = new Promise<void>((ok, erro) => { s.once(RoomEvent.Reconnected, () => ok()); setTimeout(() => erro(new Error('Não voltou em 20 segundos.')), 20_000); });
      await s.simulateScenario('full-reconnect'); await voltou;
      const n = () => o.video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0, antesDaVolta = n();
      while (n() <= antesDaVolta && performance.now() - comecou < 25_000) await new Promise((ok) => setTimeout(ok, 40)); // só vale quando a imagem anda de novo
      return Math.round(performance.now() - comecou);
    },
    altura(v) { o.video.volume = v; },
    volume: () => escuta.meu * 3 || (sala?.localParticipant.audioLevel ?? 0),
  };
}
