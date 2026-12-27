"""Um participante de teste: entra na sala como qualquer pessoa, fala por um arquivo de som e mede o que recebe do clone.

Serve para provar a reunião de ponta a ponta: tudo o que ele mede chegou pela rede, depois de comprimido e transmitido.
"""
from __future__ import annotations

import asyncio
import time
from collections import deque
from pathlib import Path

import cv2
import numpy as np
import soundfile
from livekit import rtc

TAXA = 48_000


class Participante:
    def __init__(self, nome: str = "", guardar: Path | None = None):
        self.nome, self.guardar = nome, guardar
        self.sala = rtc.Room()
        self.som = rtc.AudioSource(TAXA, 1, queue_size_ms=200)
        self.fila: deque[np.ndarray] = deque()
        self.ouvido: list[tuple[float, float]] = []  # (instante, volume) do clone, a cada 20 ms
        self.gravado: list[np.ndarray] = []
        self.quadros: list[float] = []
        self.imagens: list[np.ndarray] = []
        self.tamanho, self.tamanhos = (0, 0), []
        self.terminou_fala = 0.0
        self._tarefas: list[asyncio.Task] = []
        self.video = None

    async def entrar(self, url: str, token: str, com_video: bool = True) -> None:
        self._com_video = com_video
        self.sala.on("track_subscribed", self._faixa)
        await self.sala.connect(url, token)
        faixa = rtc.LocalAudioTrack.create_audio_track("microfone", self.som)
        await self.sala.local_participant.publish_track(
            faixa, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
        )
        self._tarefas.append(asyncio.create_task(self._falar()))

    def _faixa(self, faixa, publicacao, quem) -> None:
        if faixa.kind == rtc.TrackKind.KIND_AUDIO:
            self._tarefas.append(asyncio.create_task(self._ouvir(faixa)))
        elif self._com_video:
            self._tarefas.append(asyncio.create_task(self._ver(faixa)))

    async def _falar(self) -> None:
        silencio, proximo, falando = np.zeros(TAXA // 50, np.int16), time.perf_counter(), False
        while True:
            pedaco = silencio
            if self.fila:
                bloco = self.fila.popleft()
                pedaco = np.pad(bloco, (0, len(silencio) - len(bloco)))
                falando = True
            elif falando:
                falando, self.terminou_fala = False, time.perf_counter()
            await self.som.capture_frame(rtc.AudioFrame(pedaco.tobytes(), TAXA, 1, len(pedaco)))
            proximo += 0.02
            await asyncio.sleep(max(0, proximo - time.perf_counter()))

    async def dizer(self, arquivo: str | Path) -> None:
        """Fala o arquivo no microfone e volta quando terminar."""
        som, taxa = soundfile.read(arquivo, dtype="float32", always_2d=True)
        som = som.mean(1)
        som = np.interp(np.arange(0, len(som), taxa / TAXA), np.arange(len(som)), som)
        som = (som.clip(-1, 1) * 32767).astype(np.int16)
        self.terminou_fala = 0.0
        self.fila.extend(som[i : i + TAXA // 50] for i in range(0, len(som), TAXA // 50))
        while not self.terminou_fala:
            await asyncio.sleep(0.01)

    async def _ouvir(self, faixa) -> None:
        async for evento in rtc.AudioStream(faixa, sample_rate=24_000, num_channels=1, frame_size_ms=20):
            x = np.frombuffer(evento.frame.data, np.int16)
            self.ouvido.append((time.perf_counter(), float(np.sqrt((x.astype(np.float32) ** 2).mean()))))
            if self.guardar:
                self.gravado.append(x.copy())

    async def _ver(self, faixa) -> None:
        async for evento in rtc.VideoStream(faixa, format=rtc.VideoBufferType.I420):
            quadro = evento.frame
            self.quadros.append(time.perf_counter())
            if self.tamanho != (quadro.width, quadro.height):
                self.tamanho = (quadro.width, quadro.height)
                self.tamanhos.append((time.perf_counter(), *self.tamanho))
            if self.guardar and self.video is None:
                self._tela = (round(720 * quadro.width / quadro.height / 2) * 2, 720)
                self.video = cv2.VideoWriter(
                    str(self.guardar) + ".avi", cv2.VideoWriter_fourcc(*"MJPG"), 25, self._tela
                )
            if self.video:
                dado, altura, largura = np.frombuffer(quadro.data, np.uint8), quadro.height, quadro.width
                if largura % 2 or altura % 2:  # a rede às vezes manda um tamanho ímpar; as cores têm metade, arredondada para cima
                    claro, meia = largura * altura, ((altura + 1) // 2, (largura + 1) // 2)
                    cor = dado[claro : claro + 2 * meia[0] * meia[1]].reshape(2, *meia)[:, : altura // 2, : largura // 2]
                    par = dado[:claro].reshape(altura, largura)[: altura // 2 * 2, : largura // 2 * 2]
                    dado, (altura, largura) = np.concatenate([par.ravel(), cor.ravel()]), par.shape
                imagem = cv2.cvtColor(dado[: altura * largura * 3 // 2].reshape(altura * 3 // 2, largura), cv2.COLOR_YUV2BGR_I420)
                if imagem.shape[1::-1] != self._tela:
                    imagem = cv2.resize(imagem, self._tela, interpolation=cv2.INTER_CUBIC)
                self.video.write(imagem)

    async def esperar_voz(self, espera: float = 60, desde: float | None = None) -> float | None:
        """Segundos entre o fim da minha fala e o primeiro som do clone."""
        desde = desde or self.terminou_fala
        limite = time.perf_counter() + espera
        while time.perf_counter() < limite:
            for quando, volume in reversed(self.ouvido):
                if quando < desde:
                    break
                if volume > 250:
                    primeiro = next(q for q, v in self.ouvido if q >= desde and v > 250)
                    return primeiro - desde
            await asyncio.sleep(0.02)
        return None

    async def esperar_silencio(self, quieto: float = 1.5, espera: float = 90) -> None:
        limite = time.perf_counter() + espera
        while time.perf_counter() < limite:
            recentes = [v for q, v in self.ouvido[-int(quieto * 50) :]]
            if recentes and max(recentes) < 150:
                return
            await asyncio.sleep(0.05)

    def fps(self, segundos: float = 10) -> float:
        agora = time.perf_counter()
        return sum(q > agora - segundos for q in self.quadros) / segundos

    def buracos(self) -> int:
        """Quantas vezes a imagem parou por mais de 250 ms."""
        return int((np.diff(self.quadros) > 0.25).sum()) if len(self.quadros) > 1 else 0

    def silencios(self, desde: float, menor: float = 0.35) -> list[float]:
        """Os silêncios no meio da resposta do clone, em segundos: é o que a pessoa sente como engasgo."""
        voz = [q for q, v in self.ouvido if q >= desde and v > 250]
        return [round(b - a, 1) for a, b in zip(voz, voz[1:]) if b - a > menor]

    async def sair(self) -> None:
        for tarefa in self._tarefas:
            tarefa.cancel()
        await self.sala.disconnect()
        if self.video:
            self.video.release()
        if self.guardar and self.gravado:
            soundfile.write(str(self.guardar) + ".wav", np.concatenate(self.gravado), 24_000)
            # A hora em que cada som e cada imagem chegou: sem ela não dá para medir a sincronia da boca.
            np.savez(str(self.guardar) + ".horas.npz", som=[q for q, _ in self.ouvido], imagem=self.quadros)
