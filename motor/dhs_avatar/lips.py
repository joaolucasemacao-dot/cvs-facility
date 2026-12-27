"""Da voz para a boca, em tempo real e sem placa de vídeo.

O MuseTalk desenha uma boca nova por quadro, e isso só é rápido em placa de vídeo. Aqui ele trabalha uma única
vez, quando o rosto é criado: desenha a boca da própria pessoa em cada uma das posições de `lips.npz`
(ver `mouths.py`). Na conversa, uma rede pequena lê o som e diz qual dessas posições mostrar a cada 40 ms.
A rede foi treinada por `train_lips.py` para imitar o que o MuseTalk faria com o mesmo som.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import numpy as np

SAMPLE_RATE = 24_000
FPS = 25
FRAME = SAMPLE_RATE // FPS
HOP = 240  # 10 ms
WINDOW = 720  # 30 ms
MELS = 48
BEFORE, AFTER = 14, 12  # contexto de cada quadro, em passos de 10 ms
STICKINESS = 0.5  # quanto custa trocar de boca: evita tremedeira
PAUSE = 5.5  # quão abaixo da fala (em log de energia, ~24 dB) o som conta como pausa
WEIGHTS = Path(__file__).with_name("lips.npz")


@lru_cache(1)
def _filters() -> np.ndarray:
    mel = lambda f: 2595 * np.log10(1 + f / 700)  # noqa: E731
    edges = 700 * (10 ** (np.linspace(mel(60), mel(8000), MELS + 2) / 2595) - 1)
    bins = np.fft.rfftfreq(1024, 1 / SAMPLE_RATE)
    up = (bins[None] - edges[:-2, None]) / (edges[1:-1] - edges[:-2])[:, None]
    down = (edges[2:, None] - bins[None]) / (edges[2:] - edges[1:-1])[:, None]
    return np.clip(np.minimum(up, down), 0, None).T.astype(np.float32)


def spectrum(audio: np.ndarray) -> np.ndarray:
    """[passos de 10 ms, MELS]. Cada passo é centrado em `HOP * i + WINDOW / 2`."""
    count = max(0, 1 + (len(audio) - WINDOW) // HOP)
    if not count:
        return np.zeros((0, MELS), np.float32)
    blocks = np.lib.stride_tricks.sliding_window_view(audio, WINDOW)[::HOP][:count]
    power = np.abs(np.fft.rfft(blocks * np.hanning(WINDOW), 1024)) ** 2
    return np.log(power.astype(np.float32) @ _filters() + 1e-5)


class LipReader:
    def __init__(self, path: Path = WEIGHTS):
        with np.load(path) as data:
            part = lambda name: data[name].astype(np.float32)  # noqa: E731
            self.layers = [(part(f"w{i}"), part(f"b{i}")) for i in range(int(data["layers"]))]
            self.mean, self.scale = data["mean"], data["scale"]
            self.poses = data["poses"].astype(np.float32)  # posição de cada boca no espaço das bocas
            self.rest = int(data["rest"])  # boca fechada

    def pose(self, windows: np.ndarray) -> np.ndarray:
        x = (windows - self.mean) / self.scale
        for index, (weight, bias) in enumerate(self.layers):
            x = x @ weight + bias
            if index + 1 < len(self.layers):
                x = np.maximum(x, 0.1 * x)
        return x

    def start(self) -> LipStream:
        return LipStream(self)


class LipStream:
    """Recebe o som de uma frase aos pedaços e devolve as bocas dos quadros já decididos."""

    def __init__(self, reader: LipReader):
        self.reader = reader
        self.done = 0  # quadros já devolvidos
        self.began: float | None = None  # em que segundo da resposta esta frase começa
        self._received = 0
        self._mouth = reader.rest
        self._loudest = -4.0  # a fala mais forte até agora; o começo vale para uma voz bem baixa
        # Silêncio antes do começo, na conta exata para o quadro 0 ter contexto.
        self._audio = np.zeros(BEFORE * HOP + WINDOW // 2, np.float32)
        self._mels = np.zeros((0, MELS), np.float32)

    def feed(self, audio: np.ndarray) -> list[int]:
        self._received += len(audio)
        return self._decide(audio, self.done + 10**9)

    def finish(self) -> list[int]:
        """O fim da frase, completado com silêncio."""
        total = -(-self._received // FRAME)
        return self._decide(np.zeros((AFTER + 5) * HOP + WINDOW, np.float32), total)

    def _decide(self, audio: np.ndarray, limit: int) -> list[int]:
        self._audio = np.concatenate([self._audio, audio])
        fresh = spectrum(self._audio)
        self._audio = self._audio[len(fresh) * HOP :]
        self._mels = np.concatenate([self._mels, fresh])
        step = FRAME // HOP
        size = BEFORE + AFTER
        count = min((len(self._mels) - size) // step + 1, limit - self.done)
        if count <= 0:
            return []
        windows = np.stack([self._mels[i * step : i * step + size] for i in range(count)]).reshape(count, -1)
        self._mels = self._mels[count * step :]
        self.done += count
        poses, chosen = self.reader.poses, []
        # Em volta do instante mostrado: uma consoante muda (p, t, k) é curta demais para contar como pausa.
        near = windows.reshape(count, size, MELS)[:, BEFORE - 5 : BEFORE + 8].mean(2).max(1)
        for pose, loud in zip(self.reader.pose(windows), near, strict=True):
            self._loudest = max(self._loudest, float(loud))
            if loud < self._loudest - PAUSE:
                self._mouth = self.reader.rest
                chosen.append(self._mouth)
                continue
            cost = ((poses - pose) ** 2).sum(1) + STICKINESS * ((poses - poses[self._mouth]) ** 2).sum(1)
            self._mouth = int(cost.argmin())
            chosen.append(self._mouth)
        return chosen
