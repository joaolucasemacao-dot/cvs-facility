"""O clone com o rosto gerado: cada pedaço de vídeo nasce do som que vai tocar junto com ele.

O gerador entrega 24 ou 28 quadros por vez, então aqui há uma fila curta de instantes prontos (som + imagem + avisos). O relógio
só toca a fila; a sincronia já vem de nascença. Três cuidados fazem a conversa parecer viva:

- **Emenda.** Quando a resposta chega (ou a pessoa interrompe) e ainda há silêncio pronto, ele não toca até o fim: a fila é cortada
  no instante em que o pedaço novo fica pronto, e o gerador continua dos últimos quadros mostrados. Sem salto e sem espera à toa.
- **Interrupção.** O som para em 40 ms; o rosto termina o gesto em silêncio e volta a escutar.
- **Escuta.** Calado, ele também é gerado: respira, pisca, muda o olhar. Não há vídeo repetido.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import math
import os
import time
from collections import deque
from pathlib import Path

import cv2
import numpy as np
from scipy.signal import resample_poly

from .palco import ADIANTADO, AMOSTRAS, PASSO, TAXA, Palco

log = logging.getLogger("gemeo.gerado")
OUVE = 16_000
CONTEXTO = 8 * OUVE
CURTO = AMOSTRAS * OUVE // TAXA  # 40 ms no som que o gerador escuta
ALTURA = int(os.environ.get("GEMEO_ROSTO_ALTURA") or 720)


class Gerador:
    """A linha com o processo que tem a placa de vídeo."""

    def __init__(self, url: str, chave: str):
        self.url, self.chave = url, chave
        self.ws = None
        self.novos = self.emenda = 0
        self.versao = ""

    async def abrir(self, retrato: bytes, semente: int = 42) -> None:
        from websockets.asyncio.client import connect

        self.ws = await connect(
            self.url.replace("http", "ws", 1) + "/pessoa", additional_headers={"x-dhs-token": self.chave},
            max_size=64 << 20, compression=None, proxy=None, ping_interval=None,
        )  # fmt: skip
        await self.ws.send(json.dumps({"semente": semente}))
        await self.ws.send(retrato)
        dados = json.loads(await self.ws.recv())
        self.novos, self.emenda, self.versao = dados["novos"], dados["emenda"], dados["versao"]

    async def pedaco(self, som: np.ndarray, antes: np.ndarray | None) -> np.ndarray:
        await self.ws.send(som.astype("<i2").tobytes() + (antes.tobytes() if antes is not None else b""))
        dados = np.frombuffer(await self.ws.recv(), np.uint8)
        return dados.reshape(self.novos, 512, 512, 3)

    async def fechar(self) -> None:
        if self.ws:
            await self.ws.close()


class RostoGerado:
    """O que o palco precisa saber do rosto."""

    largura = altura = 512
    centro, fps = 0.5, 25

    def __init__(self, retrato: Path, gerador: Gerador, boca: np.ndarray | None = None):
        self.retrato, self.gerador, self.boca = retrato, gerador, boca

    def gesticular(self, _quadros) -> None:
        """Os gestos nascem do som; não há boneco para comandar."""


class Instante:
    __slots__ = ("aviso", "fala", "imagem", "ouvido", "som")

    def __init__(self, som: np.ndarray | None, aviso: list, ouvido: np.ndarray, imagem: np.ndarray):
        self.som, self.aviso, self.ouvido, self.imagem = som, aviso, ouvido, imagem
        self.fala = som is not None


def regiao_da_boca(retrato: Path) -> np.ndarray | None:
    """Onde a boca pode estar durante a conversa, em 512 × 512: o lugar dela no retrato, com folga para a cabeça se mexer."""
    from dhs_capture.face import create_landmarker

    imagem = cv2.imread(str(retrato))
    leitor, mp = create_landmarker()
    try:
        achado = leitor.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(imagem, cv2.COLOR_BGR2RGB)))
    finally:
        leitor.close()
    if not achado.face_landmarks:
        return None
    p = np.array([(m.x * 512, m.y * 512) for m in achado.face_landmarks[0]], np.float32)
    rosto = float(np.linalg.norm(p[10] - p[152]))
    (x, y), y0 = (p[61] + p[291]) / 2, p[1][1]  # nunca acima da ponta do nariz: olho azul continua azul
    lugar = np.zeros((512, 512), np.float32)
    cv2.ellipse(lugar, (int(x), int(y)), (int(rosto * 0.36), int(rosto * 0.24)), 0, 0, 360, 1.0, -1)
    lugar[: max(0, int(y0 - rosto * 0.06))] = 0
    return cv2.GaussianBlur(lugar, (0, 0), rosto * 0.02)


def esmalte(imagem: np.ndarray, boca: np.ndarray, quanto: float = 0.7) -> np.ndarray:
    """O dente do gerador sai branco de papel: aqui ganha a cor de dente (marfim claro) e menos brilho, por inteiro e com o mesmo
    desenho. A região inclui pele, então só conta o que é claro e sem cor; a borda junto do lábio, onde a cor dele escorre, entra por
    estar encostada no dente. YCrCb."""
    luz, verm, azul = (imagem[..., k].astype(np.float32) for k in range(3))
    certo = np.clip((141 - verm) / 8, 0, 1) * np.clip((azul - 115) / 5, 0, 1) * np.clip((luz - 45) / 40, 0, 1)
    borda = cv2.dilate(cv2.erode(certo, np.ones((3, 3), np.uint8)), np.ones((7, 7), np.uint8)) * np.clip((luz - 140) / 30, 0, 1)
    dente = boca * cv2.GaussianBlur(np.maximum(certo, borda), (0, 0), 0.8) * quanto
    brilho = luz * 0.9 - 0.22 * np.maximum(luz - 165, 0)
    for k, (era, fica) in enumerate(((luz, brilho), (verm, 128 + 0.055 * luz), (azul, 128 - 0.066 * luz))):
        imagem[..., k] = np.clip(np.rint(era + (fica - era) * dente), 0, 255).astype(np.uint8)
    return imagem


def nitido(rgb: np.ndarray, altura: int, boca: np.ndarray | None = None) -> np.ndarray:
    """De 512 para a altura da sala, em BGR. O vídeo guarda a cor em meia resolução: ampliar antes salva o contorno dos dentes e
    dos lábios. O realce é pequeno e só na luz, para não criar halo na pele."""
    imagem = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    if boca is not None:  # dentro da boca o gerador às vezes pinta o dente de azul; dente, língua e lábio nunca são frios
        for canal, morno in ((1, np.maximum(imagem[..., 1], 129)), (2, np.minimum(imagem[..., 2], 125))):
            cor = imagem[..., canal].astype(np.float32)
            imagem[..., canal] = np.rint(cor + (morno - cor) * boca).astype(np.uint8)
        imagem = esmalte(imagem, boca)
    if altura != imagem.shape[0]:
        imagem = cv2.resize(imagem, (altura, altura), interpolation=cv2.INTER_CUBIC)
    luz = imagem[..., 0]
    imagem[..., 0] = cv2.addWeighted(luz, 1.45, cv2.GaussianBlur(luz, (0, 0), 1.3 * altura / 720), -0.45, 0)
    return cv2.cvtColor(imagem, cv2.COLOR_YCrCb2BGR)


class PalcoGerado(Palco):
    bitrate = 2_800_000  # dentes e cílios são os primeiros a sumir quando falta banda

    def __init__(self, rosto: RostoGerado, ao_tocar):
        super().__init__(rosto, ao_tocar)
        from livekit import rtc

        self.altura = self.largura = ALTURA
        self.video = rtc.VideoSource(ALTURA, ALTURA)
        self.selo("Clone de IA")
        self.fila: deque[Instante] = deque()
        self.passado: deque[Instante] = deque(maxlen=16)
        self.ouvido = np.zeros(CONTEXTO, np.int16)  # os últimos 8 s que já tocaram
        self.custo = 0.5  # segundos para um pedaço ficar pronto, medido aqui
        self.cortar = False  # o que está pronto já não serve: começar outro pedaço o quanto antes
        self.vez = 0  # muda a cada interrupção
        self.continua = True  # o próximo pedaço segue o último que saiu do gerador
        self._resto = np.zeros(AMOSTRAS, np.int16)
        self._acorda = asyncio.Event()
        self.medidas |= {"pedaco_ms": 0.0, "parado_s": 0.0, "emendas": 0, "descartados": 0, "religou": 0}

    # ── o que a conversa manda ──────────────────────────────────────────

    def tratar(self, dado: dict) -> None:
        super().tratar(dado)
        if dado.get("type") == "flush":
            self.vez += 1
            for n, item in enumerate(self.fila):
                if item.fala:
                    item.som = (item.som * np.linspace(1, 0, AMOSTRAS)).astype(np.int16) if n == 0 else None
                item.aviso = []
            self.cortar = True
            self._acorda.set()
        elif dado.get("type") == "murmur" and self.som.aparte:  # um "entendi" atrasado parece resposta fora de hora
            self.cortar = True
            self._acorda.set()

    async def send_bytes(self, dados: bytes) -> None:
        calado = not self._tem_som()
        await super().send_bytes(dados)
        if calado and self._tem_som():
            self.cortar = True
            self._acorda.set()

    def _tem_som(self) -> bool:
        return any(not isinstance(item, tuple) for item in self.som.itens)

    # ── fabricar ────────────────────────────────────────────────────────

    def _falta(self) -> bool:
        return self.cortar or len(self.fila) * PASSO <= self.custo * 1.25 + 2 * PASSO

    def _onde_cortar(self) -> int:
        """Quantos instantes prontos ainda tocam: os que cabem no tempo de fazer os próximos, e nunca menos que a fala já pronta."""
        falando = max((n + 1 for n, item in enumerate(self.fila) if item.fala and item.som is not None or item.aviso), default=0)
        return max(falando, math.ceil(self.custo / PASSO) + 1)

    def _colher(self, quantos: int) -> list[tuple]:
        """Os próximos instantes de som, com os avisos no lugar, e o mesmo som como o gerador escuta."""
        partes, onda = [], [self._resto]
        for _ in range(quantos):
            som, aviso = self.som.puxar()
            if som is None and (aparte := self.som.murmurio()):
                som = aparte[0].astype(np.int16)
            partes.append((som, aviso))
            onda.append(som if som is not None else np.zeros(AMOSTRAS, np.int16))
        ouvido = resample_poly(np.concatenate(onda).astype(np.float32), 2, 3)[CURTO:]
        self._resto = onda[-1]
        ouvido = np.clip(ouvido, -32768, 32767).astype(np.int16).reshape(quantos, CURTO)
        return [(som, aviso, o) for (som, aviso), o in zip(partes, ouvido, strict=True)]

    async def _fabricar(self) -> None:
        g = self.rosto.gerador
        # O primeiro pedaço sai do retrato parado: nasce borrado e com um solavanco. Ninguém o vê.
        comeco = time.perf_counter()
        await self._pedir(np.zeros(CONTEXTO, np.int16), None)
        self.custo = time.perf_counter() - comeco
        while True:
            while not self._falta():
                self._acorda.clear()
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._acorda.wait(), PASSO)
            if self.cortar:
                self.cortar = False
                fica = self._onde_cortar()
                if len(self.fila) > fica:
                    while len(self.fila) > fica:
                        self.fila.pop()
                    self.continua = False
                    self._resto = np.zeros(AMOSTRAS, np.int16)
                    self.medidas["emendas"] += 1
            prontos = list(self.fila)
            antes = None
            if not self.continua:
                vistos = [i.imagem for i in [*self.passado, *prontos] if i.imagem is not None][-g.emenda :]
                antes = np.stack(vistos) if len(vistos) == g.emenda else None
            vez, partes = self.vez, self._colher(g.novos)
            contexto = np.concatenate([self.ouvido, *(i.ouvido for i in prontos), *(p[2] for p in partes)])[-CONTEXTO:]
            comeco = time.perf_counter()
            quadros = await self._pedir(contexto, antes)
            gasto = time.perf_counter() - comeco
            self.custo += (gasto - self.custo) * (0.5 if gasto > self.custo else 0.15)
            self.medidas["pedaco_ms"] = round(self.custo * 1000, 1)
            if vez != self.vez and any(p[0] is not None for p in partes):
                self.continua = False  # interrompido enquanto este pedaço nascia: ele diria o que não deve mais ser dito
                self.medidas["descartados"] += 1
                continue
            self.continua = True
            self.fila.extend(Instante(*p, q) for p, q in zip(partes, quadros, strict=True))

    async def _pedir(self, contexto: np.ndarray, antes: np.ndarray | None) -> np.ndarray:
        """Um pedaço. Se o gerador cair, o rosto espera parado no último quadro, volta dele e a conversa segue; não recomeça."""
        g = self.rosto.gerador
        for tentativa in range(6):
            try:
                return await g.pedaco(contexto, antes)
            except Exception as erro:  # noqa: BLE001 - qualquer queda da linha se resolve do mesmo jeito
                if tentativa == 5:
                    raise
                log.warning("o gerador caiu (%s); religando", type(erro).__name__)
                self.medidas["religou"] += 1
                await asyncio.sleep(min(4, 0.3 * 2**tentativa))
                with contextlib.suppress(Exception):
                    await g.fechar()
                with contextlib.suppress(Exception):
                    await g.abrir(await asyncio.to_thread(self.rosto.retrato.read_bytes))
                vistos = [i.imagem for i in [*self.passado, *self.fila] if i.imagem is not None][-g.emenda :]
                antes = np.stack(vistos) if len(vistos) == g.emenda else None
        raise AssertionError

    # ── tocar ───────────────────────────────────────────────────────────

    async def _relogio(self) -> None:
        self._quem = deque(maxlen=int(50 / PASSO))
        fabrica = asyncio.create_task(self._fabricar())
        vazio, atual = np.zeros(AMOSTRAS, np.int16), None
        imagens: deque = deque([None] * ADIANTADO)  # o som espera um pouco no envio; a imagem espera igual
        for _ in range(ADIANTADO):
            await self._tocar(vazio)
        proximo = janela = time.perf_counter()
        contados = 0
        try:
            while True:
                if fabrica.done():
                    fabrica.result()
                item = self.fila.popleft() if self.fila else None
                if item:
                    self.passado.append(item)
                    self.ouvido = np.concatenate([self.ouvido[CURTO:], item.ouvido])
                    atual = item.imagem
                    for marca in item.aviso:
                        await self._marca(marca)
                elif atual is not None:
                    self.medidas["parado_s"] = round(self.medidas["parado_s"] + PASSO, 2)  # o gerador não acompanhou, e isto aparece
                await self._tocar(item.som if item and item.som is not None else vazio)
                imagens.append(atual if item else None)
                imagem = imagens.popleft()
                if imagem is not None and time.perf_counter() - proximo < PASSO:
                    comeco = time.perf_counter()
                    self.video.capture_frame(await asyncio.to_thread(self._pintar, imagem))
                    self.medidas["desenho_ms"] += ((time.perf_counter() - comeco) * 1000 - self.medidas["desenho_ms"]) * 0.05
                    contados += 1
                    self.medidas["quadros"] += 1
                elif imagem is not None:
                    self.medidas["atrasados"] += 1
                if self.ao_ouvir:
                    await self.ao_ouvir(self._misturar())
                agora = time.perf_counter()
                if agora - janela >= 2:
                    self.medidas["fps"] = round(contados / (agora - janela), 1)
                    janela, contados = agora, 0
                proximo += PASSO
                if proximo < agora - 1:
                    proximo = agora
                await asyncio.sleep(max(0, proximo - time.perf_counter()))
        finally:
            fabrica.cancel()
            await self.rosto.gerador.fechar()

    def _pintar(self, rgb: np.ndarray):
        return self._quadro_de(nitido(rgb, self.altura, self.rosto.boca))
