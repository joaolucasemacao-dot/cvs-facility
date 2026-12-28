"""Como a pessoa está falando, e não o que ela diz: mais viva ou mais para baixo do que o normal DELA.

Mede a altura da voz, o volume e a velocidade e compara com o que a própria pessoa fez até ali na conversa. Não adivinha
emoção: sem fala anterior para comparar, ou com um sinal só, não diz nada. O navegador nivela o volume do microfone, por
isso ele sozinho nunca basta. Só NumPy; um segundo de som custa menos de 3 ms.
"""
from __future__ import annotations

from collections import deque

import numpy as np

RATE = 16_000
FRAME, HOP = 640, 320  # 40 ms, de 20 em 20
LOW, HIGH = 75, 420  # Hz: da voz mais grave à mais aguda
RECENT = 110  # quadros com voz (uns 2 s) que valem como "agora"
BEFORE = 160  # e quantos são precisos antes deles para saber o normal da pessoa


class Tone:
    def __init__(self) -> None:
        self._rest = np.zeros(0, np.float32)
        self._window = np.hanning(FRAME)
        self._floor = 1e-3  # o ruído da sala
        self._frames: deque[tuple[float, float]] = deque(maxlen=3000)  # (semitons, dB) de cada quadro com voz: um minuto de fala
        self._level: deque[float] = deque(maxlen=RECENT * 2)  # todos os quadros, para contar as sílabas
        self._rates: deque[float] = deque(maxlen=40)

    def feed(self, samples: np.ndarray) -> None:
        data = np.concatenate([self._rest, samples])
        count = max(0, (len(data) - FRAME) // HOP + 1)
        if not count:
            self._rest = data
            return
        frames = np.lib.stride_tricks.sliding_window_view(data, FRAME)[::HOP][:count]
        self._rest = data[count * HOP :].copy()
        level = np.sqrt((frames**2).mean(1)) + 1e-6
        for value in level:
            self._floor = min(self._floor * 1.005, max(1e-4, float(value))) if value < self._floor * 3 else self._floor * 1.0005
        self._level.extend(level.tolist())
        loud = level > max(0.004, 4 * self._floor)
        if not loud.any():
            return
        spectrum = np.fft.rfft(frames[loud] * self._window, 2 * FRAME)
        same = np.fft.irfft(np.abs(spectrum) ** 2)[:, : RATE // LOW + 1]
        same /= same[:, :1] + 1e-9
        shape = np.fft.irfft(np.abs(np.fft.rfft(self._window, 2 * FRAME)) ** 2)[: same.shape[1]]
        same = same / (shape / shape[0] + 1e-3)  # a janela encolhe os atrasos longos
        first = RATE // HIGH
        lag = same[:, first:].argmax(1) + first
        clear = same[np.arange(len(lag)), lag] > 0.55
        for step, volume in zip(lag[clear], level[loud][clear], strict=True):
            self._frames.append((12 * float(np.log2(RATE / step / 100)), 20 * float(np.log10(volume))))

    def _rate(self) -> float:
        """Sílabas por segundo de fala: os picos de volume do último trecho."""
        level = np.array(self._level)
        if len(level) < 60:
            return 0.0
        smooth = np.convolve(level, np.ones(4) / 4, "same")
        top = np.percentile(smooth, 90)
        peaks = (smooth[1:-1] > smooth[:-2]) & (smooth[1:-1] >= smooth[2:]) & (smooth[1:-1] > 0.25 * top)
        talking = (smooth > 0.12 * top).sum() * HOP / RATE
        return float(peaks.sum() / talking) if talking > 0.8 else 0.0

    def read(self) -> str | None:
        """`animado`, `abatido` ou nada, no trecho que acabou de ser dito."""
        frames = np.array(self._frames)
        if len(frames) < RECENT + BEFORE:
            return None
        now, before = frames[-RECENT:], frames[:-RECENT]
        height = float(np.median(now[:, 0]) - np.median(before[:, 0]))
        volume = float(np.median(now[:, 1]) - np.median(before[:, 1]))
        rate, usual = self._rate(), float(np.median(self._rates)) if len(self._rates) >= 3 else 0.0
        if rate:
            self._rates.append(rate)
        speed = rate / usual if rate and usual else 1.0
        up = (height > 1.8) + (height > 3.5) + (volume > 4) + (speed > 1.25)
        down = (height < -1.5) + (height < -3) + (volume < -4) + (speed < 0.78)
        if up >= 2 and not down:
            return "animado"
        return "abatido" if down >= 2 and not up else None
