"""O clone dentro da sala: vídeo e voz saem juntos, quadro a quadro, por WebRTC (LiveKit).

Som e imagem nascem no mesmo relógio de 40 ms. A cada passo sai um quadro e o som daquele instante, com a boca que
corresponde a ele: a sincronia não depende da rede nem do aparelho de quem assiste.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import time
from collections import deque

import cv2
import numpy as np
from livekit import rtc

from .rosto import Rosto

log = logging.getLogger("gemeo.palco")
TAXA = 24_000
PASSO = 0.04
AMOSTRAS = 960  # 40 ms
ADIANTADO = 2  # passos de som guardados no envio: segura os soluços do processador
OUVIDO = 16_000


class Som:
    """O que ainda falta tocar, com as marcas de começo e fim de cada frase no lugar certo."""

    def __init__(self) -> None:
        self.turno = -1
        self.itens: deque = deque()
        self.tocado = 0  # amostras desta resposta que já saíram
        self.bocas: list[tuple[float, list[int], list]] = []
        self.aparte: tuple[np.ndarray, list[int]] | None = None  # sai na pausa da pessoa, fora da resposta
        self._dito = 0

    def murmurar(self, som: np.ndarray, bocas: list[int]) -> None:
        self.aparte, self._dito = (som, bocas), 0

    def murmurio(self) -> tuple[np.ndarray, tuple] | None:
        """40 ms do "entendi" e a boca dele, se houver um tocando."""
        if self.aparte is None:
            return None
        som, bocas = self.aparte
        pedaco = som[self._dito : self._dito + AMOSTRAS]
        boca = bocas[min(len(bocas) - 1, self._dito // AMOSTRAS)] if bocas else -1
        self._dito += AMOSTRAS
        if self._dito >= len(som):
            self.aparte = None
        return np.pad(pedaco, (0, AMOSTRAS - len(pedaco))), (boca, None, True)

    def limpar(self, turno: int) -> None:
        self.turno = turno
        self.itens.clear()
        self.bocas.clear()
        self.tocado = 0

    def novo_turno(self, turno: int) -> None:
        if turno > self.turno:
            self.limpar(turno)

    def boca(self) -> tuple[int, list[int] | None] | None:
        """A boca e o gesto da cabeça no som que está saindo agora."""
        agora = self.tocado / TAXA + PASSO / 2
        for comeco, ids, gestos in reversed(self.bocas):
            if agora >= comeco:
                indice = int((agora - comeco) / PASSO)
                return (ids[indice], gestos[indice] if indice < len(gestos) else None) if indice < len(ids) else None
        return None

    def puxar(self) -> tuple[np.ndarray | None, list[tuple]]:
        """40 ms de som, ou None quando não há nada; e as marcas atravessadas."""
        saida, cheio, marcas = np.zeros(AMOSTRAS, np.int16), 0, []
        while self.itens and cheio < AMOSTRAS:
            item = self.itens[0]
            if isinstance(item, tuple):
                if item[0] == "inicio" and len(self.itens) == 1:
                    break  # a frase só começa quando há som: antes disso, a pessoa ainda está esperando
                marcas.append(self.itens.popleft())
                continue
            parte = item[: AMOSTRAS - cheio]
            saida[cheio : cheio + len(parte)] = parte
            cheio += len(parte)
            if len(parte) == len(item):
                self.itens.popleft()
            else:
                self.itens[0] = item[len(parte) :]
        while self.itens and isinstance(self.itens[0], tuple) and self.itens[0][0] == "fim":
            marcas.append(self.itens.popleft())
        self.tocado += cheio
        return (saida if cheio else None), marcas


def _selo(altura: int, texto: str = "Clone de IA") -> tuple[np.ndarray, np.ndarray]:
    """O aviso que fica sempre na imagem: quem está ali é uma inteligência artificial."""
    a = max(22, altura // 24)
    fonte, escala = cv2.FONT_HERSHEY_SIMPLEX, a / 40
    (w, h), _ = cv2.getTextSize(texto, fonte, escala, 1)
    caixa = np.zeros((a, w + a, 3), np.uint8)
    cv2.putText(caixa, texto, (a // 2, (a + h) // 2), fonte, escala, (255, 255, 255), 1, cv2.LINE_AA)
    return caixa, np.full((a, w + a, 1), 0.55, np.float32)


class Palco:
    """Fala com a conversa como o navegador falava: recebe som, bocas e gestos e avisa o que já tocou."""

    bitrate = 1_800_000

    def __init__(self, rosto: Rosto, ao_tocar):
        self.rosto = rosto
        self.ao_tocar = ao_tocar  # corrotina que recebe {"type": "playing" | "drained", ...}
        self.som = Som()
        self.sala = rtc.Room()
        self.altura = min(720, rosto.altura)
        self.largura = round(rosto.largura * self.altura / rosto.altura / 2) * 2
        self.video = rtc.VideoSource(self.largura, self.altura)
        self.audio = rtc.AudioSource(TAXA, 1, queue_size_ms=(ADIANTADO + 6) * 40)
        self.ao_ver = None  # corrotina que recebe um quadro por segundo da câmera de quem conversa (None quando ela desliga)
        self.ao_ouvir = None  # corrotina que recebe o som da sala: 16 kHz, 16 bits
        self.mudou = asyncio.Event()  # alguém entrou ou saiu
        self.saiu_porque_quis = False  # a última pessoa apertou “sair” (ou fechou a página), em vez de a internet cair
        self.falas: dict[str, deque] = {}  # quem falou em cada passo, para saber de quem é a fala
        self._entrada: dict[str, bytearray] = {}
        self._leitores: dict[str, asyncio.Task] = {}
        self._bocas = deque([None] * ADIANTADO)
        self._tarefa: asyncio.Task | None = None
        self._selo = _selo(self.altura)
        self.medidas = {"fps": 0.0, "atrasados": 0, "quadros": 0, "desenho_ms": 0.0}
        self.pausado = False

    def selo(self, texto: str) -> None:
        self._selo = _selo(self.altura, texto)

    # ── sala ────────────────────────────────────────────────────────────

    async def entrar(self, url: str, chave: str) -> None:
        sala = self.sala
        sala.on("track_subscribed", self._nova_faixa)
        sala.on("track_unsubscribed", lambda faixa, pub, quem: self._sem_faixa(self._de(faixa, quem)))
        sala.on("participant_disconnected", self._foi_embora)
        for evento in ("participant_connected", "participant_disconnected", "disconnected", "reconnected"):
            sala.on(evento, lambda *_: self.mudou.set())
        await sala.connect(url, chave, rtc.RoomOptions(auto_subscribe=True, dynacast=True))
        voz = rtc.LocalAudioTrack.create_audio_track("voz", self.audio)
        rosto = rtc.LocalVideoTrack.create_video_track(f"rosto@{getattr(self.rosto, 'centro', 0.5)}", self.video)
        opcoes = rtc.TrackPublishOptions(
            source=rtc.TrackSource.SOURCE_CAMERA, simulcast=True, video_codec=rtc.VideoCodec.VP8, stream="clone",
            video_encoding=rtc.VideoEncoding(max_framerate=25, max_bitrate=self.bitrate),
        )  # fmt: skip
        await sala.local_participant.publish_track(
            voz, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE, stream="clone", dtx=False, red=True)
        )
        await sala.local_participant.publish_track(rosto, opcoes)
        self._tarefa = asyncio.create_task(self._relogio())

    def _foi_embora(self, quem) -> None:
        self.saiu_porque_quis = quem.disconnect_reason == rtc.DisconnectReason.CLIENT_INITIATED

    async def sair(self) -> None:
        if self._tarefa:
            self._tarefa.cancel()
            await asyncio.gather(self._tarefa, return_exceptions=True)
        for leitor in self._leitores.values():
            leitor.cancel()
        with contextlib.suppress(Exception):
            await asyncio.wait_for(self.sala.disconnect(), 5)
        with contextlib.suppress(Exception):
            await self.audio.aclose()

    @property
    def ligado(self) -> bool:
        return self.sala.isconnected()

    def pessoas(self) -> list[dict]:
        """Quem está na sala, sem contar o clone e quem só assiste."""
        lista = []
        for p in self.sala.remote_participants.values():
            papel = p.attributes.get("papel", "convidado")
            # Depois de uma queda, a conexão antiga do próprio clone ainda aparece por alguns segundos: ela não é ninguém.
            if papel not in ("observador", "clone"):
                lista.append({"id": p.identity, "nome": p.name or p.identity, "papel": papel})
        return lista

    def _nova_faixa(self, faixa, publicacao, quem) -> None:
        if faixa.kind == rtc.TrackKind.KIND_AUDIO and quem.attributes.get("papel") != "clone":
            self._sem_faixa(quem.identity)
            self._entrada[quem.identity] = bytearray()
            self._leitores[quem.identity] = asyncio.create_task(self._ler(quem.identity, faixa))
        elif faixa.kind == rtc.TrackKind.KIND_VIDEO and self.ao_ver and quem.attributes.get("papel") not in ("clone", "observador"):
            nome = self._de(faixa, quem)
            self._sem_faixa(nome)
            self._leitores[nome] = asyncio.create_task(self._olhar(faixa))

    @staticmethod
    def _de(faixa, quem) -> str:
        return quem.identity + ("/camera" if faixa.kind == rtc.TrackKind.KIND_VIDEO else "")

    async def _olhar(self, faixa) -> None:
        """Um quadro por segundo; os outros são descartados sem abrir."""
        video, ultimo = rtc.VideoStream(faixa, format=rtc.VideoBufferType.RGB24, capacity=1), 0.0
        try:
            async for evento in video:
                if time.monotonic() - ultimo < 1:
                    continue
                ultimo, q = time.monotonic(), evento.frame
                await self.ao_ver(cv2.cvtColor(np.frombuffer(q.data, np.uint8).reshape(q.height, q.width, 3), cv2.COLOR_RGB2BGR))
        finally:
            await self.ao_ver(None)
            await video.aclose()

    def _sem_faixa(self, quem: str) -> None:
        if leitor := self._leitores.pop(quem, None):
            leitor.cancel()
        self._entrada.pop(quem, None)

    async def _ler(self, quem: str, faixa) -> None:
        som = rtc.AudioStream(faixa, sample_rate=OUVIDO, num_channels=1, frame_size_ms=40)
        try:
            async for evento in som:
                entrada = self._entrada.get(quem)
                if entrada is None:
                    return
                entrada += bytes(evento.frame.data)
                if len(entrada) > OUVIDO * 2:  # um segundo parado: só o mais novo interessa
                    del entrada[: len(entrada) - OUVIDO // 5 * 2]
        finally:
            await som.aclose()

    def _misturar(self) -> bytes:
        """O som de todos, somado. Guarda quem estava falando mais alto."""
        tamanho, soma, forte = 1280, np.zeros(640, np.int32), ("", 0.0)
        for quem, entrada in self._entrada.items():
            pedaco = bytes(entrada[:tamanho])
            del entrada[:tamanho]
            if pedaco:
                x = np.frombuffer(pedaco[: len(pedaco) // 2 * 2], "<i2").astype(np.int32)
                soma[: len(x)] += x
                energia = float(np.sqrt((x.astype(np.float32) ** 2).mean()))
                forte = max(forte, (quem, energia), key=lambda f: f[1])
        self._quem.append(forte)
        return np.clip(soma, -32768, 32767).astype("<i2").tobytes()

    _quem: deque = None  # criado em _relogio

    def quem_falou(self, segundos: float) -> dict | None:
        """O participante que mais falou nos últimos segundos."""
        contas: dict[str, float] = {}
        for quem, energia in list(self._quem or ())[-max(1, int(segundos / PASSO)) :]:
            if energia > 150:
                contas[quem] = contas.get(quem, 0) + energia
        if not contas:
            return None
        dono = max(contas, key=contas.get)
        return next((p for p in self.pessoas() if p["id"] == dono), None)

    # ── relógio ─────────────────────────────────────────────────────────

    async def _relogio(self) -> None:
        self._quem = deque(maxlen=int(50 / PASSO))
        vazio, ultimo = np.zeros(AMOSTRAS, np.int16), None
        for _ in range(ADIANTADO):
            await self._tocar(vazio)
        proximo = time.perf_counter()
        janela, contados = proximo, 0
        while True:
            pedaco, marcas = self.som.puxar()
            # A boca que acompanha o som que está saindo agora, e não o que acabou de entrar na fila.
            boca = self.som.boca() if pedaco is not None else None
            if pedaco is None and (aparte := self.som.murmurio()):
                pedaco, boca = aparte
            self._bocas.append(boca)
            boca = self._bocas.popleft()
            for marca in marcas:
                await self._marca(marca)
            await self._tocar(vazio if pedaco is None else pedaco)
            atraso = time.perf_counter() - proximo
            if atraso < PASSO or ultimo is None:
                comeco = time.perf_counter()
                ultimo = await asyncio.to_thread(self._desenhar, boca)
                gasto = (time.perf_counter() - comeco) * 1000
                self.medidas["desenho_ms"] += (gasto - self.medidas["desenho_ms"]) * 0.05
                self.video.capture_frame(ultimo)
                contados += 1
                self.medidas["quadros"] += 1
            else:
                self.medidas["atrasados"] += 1  # o som nunca espera pela imagem
            if self.ao_ouvir:
                await self.ao_ouvir(self._misturar())
            agora = time.perf_counter()
            if agora - janela >= 2:
                self.medidas["fps"] = round(contados / (agora - janela), 1)
                janela, contados = agora, 0
            proximo += PASSO
            if proximo < agora - 1:
                proximo = agora  # a máquina parou por um instante: não tenta correr atrás
            await asyncio.sleep(max(0, proximo - time.perf_counter()))

    async def _tocar(self, pedaco: np.ndarray) -> None:
        await self.audio.capture_frame(rtc.AudioFrame(pedaco.tobytes(), TAXA, 1, AMOSTRAS))

    def _desenhar(self, boca: tuple | None) -> rtc.VideoFrame:
        imagem = self.rosto.quadro(*(boca or (None,)))
        if imagem.shape[0] != self.altura:
            imagem = cv2.resize(imagem, (self.largura, self.altura), interpolation=cv2.INTER_AREA)
        return self._quadro_de(imagem)

    def _quadro_de(self, imagem: np.ndarray) -> rtc.VideoFrame:
        """Põe o aviso de IA e entrega no formato da chamada."""
        selo, forca = self._selo
        a, w = selo.shape[:2]
        x = y = a // 2
        if self.largura == self.altura:  # no quadrado de estúdio os lados se dissolvem na tela: o aviso fica para dentro, sempre legível
            x = round(self.largura * 0.14)
        area = imagem[y : y + a, x : x + w]
        area[:] = (area * (1 - forca) + selo * np.maximum(forca, selo / 255)).clip(0, 255).astype(np.uint8)
        dados = cv2.cvtColor(imagem, cv2.COLOR_BGR2YUV_I420)
        return rtc.VideoFrame(self.largura, self.altura, rtc.VideoBufferType.I420, dados.tobytes())

    async def _marca(self, marca: tuple) -> None:
        tipo, turno, frase = marca
        if tipo == "inicio":
            await self.ao_tocar({"type": "playing", "id": frase, "turn": turno})
        elif tipo == "completo":
            await self.ao_tocar({"type": "drained", "turn": turno})

    # ── o que a conversa manda ──────────────────────────────────────────

    async def send_text(self, texto: str) -> None:
        self.tratar(json.loads(texto))

    async def send_bytes(self, dados: bytes) -> None:
        turno = int.from_bytes(dados[:4], "little")
        if turno >= self.som.turno and not self.pausado:
            self.som.novo_turno(turno)
            self.som.itens.append(np.frombuffer(dados[4:], "<i2"))

    def tratar(self, dado: dict) -> None:
        tipo, turno = dado.get("type"), dado.get("turn", -1)
        if tipo == "flush":
            self.som.limpar(turno)
        elif tipo == "gesture":
            self.rosto.gesticular(dado["frames"])
        elif tipo == "murmur" and not self.pausado:
            self.som.murmurar(np.frombuffer(base64.b64decode(dado["pcm"]), "<i2"), dado["ids"])
        elif tipo in ("mouth", "audio_begin", "audio_end", "audio_complete") and turno >= self.som.turno:
            self.som.novo_turno(turno)
            if tipo == "mouth":
                self.som.bocas.append((dado["at"], dado["ids"], dado.get("heads") or []))
            elif tipo == "audio_begin":
                self.som.itens.append(("inicio", turno, dado["id"]))
            elif tipo == "audio_complete":
                self.som.itens.append(("completo", turno, dado["last"]))
