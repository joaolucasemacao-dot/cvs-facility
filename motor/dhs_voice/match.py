"""Afina a voz clonada pela original: tom, entonação, ritmo e cor do som.

O modelo copia o timbre, mas sorteia a melodia de cada frase, e às vezes ela sai mais aguda ou mais agitada do que a
pessoa fala. Aqui medimos a gravação e algumas falas de teste, ficamos com o ajuste que mais se parece e corrigimos
o que sobrou de diferença na cor do som e no ritmo. Nada sai do computador, e nada é treinado.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .stretch import TimeStretcher

RATE = 24_000
EDGES = np.geomspace(120, 9_000, 25)
TAPS = 255


@dataclass
class Sound:
    pitch: float  # Hz, no meio da fala
    spread: float  # semitons: quanto a melodia sobe e desce
    bands: np.ndarray  # dB por faixa, sem o volume
    pace: float  # letras por segundo de fala


def pitch_track(audio: np.ndarray) -> np.ndarray:
    """Tom, em Hz, de cada instante com voz."""
    size, step, low, high = 1_200, 360, RATE // 350, RATE // 65
    starts = np.arange(0, len(audio) - size, step)
    if not len(starts):
        return np.empty(0)
    frames = audio[starts[:, None] + np.arange(size)]
    frames = frames - frames.mean(1, keepdims=True)
    power = (frames**2).mean(1)
    frames = frames[power > 0.02 * np.percentile(power, 95)]
    spectrum = np.fft.rfft(frames, 2 * size)
    same = np.fft.irfft(np.abs(spectrum) ** 2)[:, :high]
    best = low + same[:, low:high].argmax(1)
    voiced = same[np.arange(len(same)), best] > 0.45 * same[:, 0]
    return RATE / best[voiced]


def color(audio: np.ndarray) -> np.ndarray:
    size = 1_024
    starts = np.arange(0, max(1, len(audio) - size), size // 2)
    frames = np.pad(audio, (0, size))[starts[:, None] + np.arange(size)] * np.hanning(size)
    power = (np.abs(np.fft.rfft(frames)) ** 2).mean(0)
    freqs = np.fft.rfftfreq(size, 1 / RATE)
    bands = [
        10 * np.log10(power[(freqs >= a) & (freqs < max(b, a + 24))].mean() + 1e-9)
        for a, b in zip(EDGES[:-1], EDGES[1:], strict=True)
    ]  # fmt: skip
    return np.array(bands) - np.mean(bands)


def speech_seconds(audio: np.ndarray) -> float:
    step = RATE // 50
    level = np.sqrt((audio[: len(audio) // step * step].reshape(-1, step) ** 2).mean(1))
    return float((level > 0.08 * np.percentile(level, 95)).sum() / 50)


def listen(pieces: list[tuple[np.ndarray, str]]) -> Sound:
    audio = np.concatenate([a for a, _ in pieces])
    pitch = pitch_track(audio)
    middle = float(np.median(pitch)) if len(pitch) > 10 else 0.0
    letters = sum(sum(c.isalnum() for c in text) for _, text in pieces)
    spread = float(np.std(np.clip(12 * np.log2(pitch / middle), -12, 12))) if middle else 0.0
    return Sound(middle, spread, color(audio), letters / max(0.2, sum(speech_seconds(a) for a, _ in pieces)))


def difference(clone: Sound, person: Sound) -> float:
    """Distância entre duas falas: 0 é igual. Um semitom de tom errado pesa mais do que o resto."""
    tone = abs(12 * np.log2(clone.pitch / person.pitch)) if clone.pitch and person.pitch else 0.0
    return float(
        tone
        + 0.5 * abs(clone.spread - person.spread)
        + 0.3 * np.abs(clone.bands - person.bands).mean()
        + 2.0 * abs(np.log(clone.pace / person.pace))
    )


def equalizer(clone: Sound, person: Sound) -> list[float]:
    """dB a somar em cada faixa. Suave e limitado: corrige a cor, não inventa som."""
    gain = person.bands - clone.bands
    gain = np.convolve(np.pad(gain, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")
    return [round(float(g), 2) for g in np.clip(gain * 0.8, -5, 5)]


class ToneFilter:
    """Aplica o equalizador em blocos, sem emenda. Atrasa o som em 5 milissegundos."""

    def __init__(self, gains: list[float]):
        freqs = np.fft.rfftfreq(1_024, 1 / RATE)
        centers = np.sqrt(EDGES[:-1] * EDGES[1:])
        curve = 10 ** (np.interp(np.log(freqs + 1), np.log(centers + 1), gains) / 20)
        impulse = np.roll(np.fft.irfft(curve), TAPS // 2)[:TAPS] * np.hanning(TAPS + 2)[1:-1]
        self.kernel = impulse.astype(np.float32)
        self.tail = np.zeros(TAPS - 1, np.float32)

    def feed(self, block: np.ndarray) -> np.ndarray:
        if not len(block):
            return block
        joined = np.concatenate([self.tail, block])
        self.tail = joined[-(TAPS - 1) :]
        size = 1 << int(np.ceil(np.log2(len(joined) + TAPS)))
        out = np.fft.irfft(np.fft.rfft(joined, size) * np.fft.rfft(self.kernel, size), size)
        return out[TAPS - 1 : len(joined)].astype(np.float32)


class PitchGuide:
    """Quanto a voz gerada está fora do tom da pessoa, em semitons, acompanhado durante a fala.

    Começa pelo desvio medido na criação da voz e dá cada vez mais peso ao que está sendo dito agora. A melodia dentro da
    frase não muda: só a altura em torno da qual ela sobe e desce."""

    PRIOR = 25  # instantes com voz (cerca de meio segundo) que o desvio conhecido vale
    MOST = 3.5

    def __init__(self, target: float, usual: float = 0.0):
        self.target, self.usual = target, usual
        self.heard = np.empty(0)

    def listen(self, block: np.ndarray) -> None:
        if len(pitch := pitch_track(block)):
            away = 12 * np.log2(pitch / self.target)
            self.heard = np.concatenate([self.heard, away[np.abs(away) < 9]])[-400:]

    @property
    def shift(self) -> float:
        n = len(self.heard)
        now = float(np.median(self.heard)) if n else 0.0
        away = (self.usual * self.PRIOR + now * n) / (self.PRIOR + n)
        return float(np.clip(-0.9 * away, -self.MOST, self.MOST))


class PitchShifter:
    """Sobe ou desce o tom sem mexer no timbre. O som sai mais longo ou mais curto; `ratio` diz quanto, para o ritmo compensar."""

    SIZE, HOP, HALF = 1_024, 256, 8

    def __init__(self, guide: PitchGuide):
        self.guide = guide
        self.ratio = 1.0
        self.source = np.zeros(self.HALF, np.float32)
        self.at = 0.0  # posição de leitura, a partir do começo útil de `source`
        self.window = np.sqrt(np.hanning(self.SIZE + 1)[:-1])
        self.pending = np.zeros(self.SIZE - self.HOP, np.float32)
        self.sum = np.zeros(self.SIZE)
        self.skip = self.SIZE - self.HOP

    def feed(self, block: np.ndarray) -> np.ndarray:
        if len(block) > 1_200:
            self.guide.listen(block)
        goal = 2 ** (self.guide.shift / 12)
        step = 2 ** (3 * len(block) / RATE / 12)  # muda devagar: ninguém escuta a correção entrando
        self.ratio = goal if self.skip else float(np.clip(goal, self.ratio / step, self.ratio * step))
        return self._timbre(self._resample(block))

    def flush(self) -> np.ndarray:
        return self._timbre(self._resample(np.zeros(self.HALF, np.float32)), last=True)

    def _resample(self, block: np.ndarray) -> np.ndarray:
        self.source = np.concatenate([self.source, block])
        room = len(self.source) - 2 * self.HALF
        count = max(0, int(np.ceil((room - self.at) / self.ratio)))
        if not count:
            return np.empty(0, np.float32)
        places = self.at + self.ratio * np.arange(count)
        whole = places.astype(np.int64)
        offsets = np.arange(1 - self.HALF, self.HALF + 1)
        away = (places - whole)[:, None] - offsets
        weights = np.sinc(away) * np.cos(np.pi * away / (2 * self.HALF + 1)) ** 2
        out = (self.source[(whole + self.HALF)[:, None] + offsets] * weights).sum(1)
        after = self.at + self.ratio * count
        used = int(after)
        self.source, self.at = self.source[used:], after - used
        return out.astype(np.float32)

    def _timbre(self, audio: np.ndarray, last: bool = False) -> np.ndarray:
        """Devolve a cada frequência a força que ela tinha antes da mudança de tom."""
        if last:
            audio = np.concatenate([audio, np.zeros(self.SIZE, np.float32)])
        self.pending = np.concatenate([self.pending, audio])
        out, freqs = [], np.arange(self.SIZE // 2 + 1)
        while len(self.pending) >= self.SIZE:
            spectrum = np.fft.rfft(self.pending[: self.SIZE] * self.window)
            cepstrum = np.fft.irfft(np.log(np.abs(spectrum) + 1e-5))
            cepstrum[40:-39] = 0
            shape = np.fft.rfft(cepstrum).real
            gain = np.exp(np.clip(np.interp(freqs * self.ratio, freqs, shape) - shape, -1.4, 1.4))
            self.sum += np.fft.irfft(spectrum * gain) * self.window / 2
            out.append(self.sum[: self.HOP].astype(np.float32))
            self.sum = np.concatenate([self.sum[self.HOP :], np.zeros(self.HOP)])
            self.pending = self.pending[self.HOP :]
        joined = np.concatenate(out) if out else np.empty(0, np.float32)
        cut = min(self.skip, len(joined))
        self.skip -= cut
        return joined[cut:]


class Shaper:
    """O caminho do som entre o motor e quem ouve: tom, cor e ritmo da pessoa."""

    def __init__(self, speed: float, guide: PitchGuide | None = None, gains: list[float] | None = None):
        self.speed = speed
        self.shifter = PitchShifter(guide) if guide else None
        self.tone = ToneFilter(gains) if gains else None
        self.stretcher = TimeStretcher(speed, varies=guide is not None)

    def feed(self, block: np.ndarray) -> np.ndarray:
        if self.shifter:
            block = self.shifter.feed(block)
        return self._finish(block)

    def _finish(self, block: np.ndarray) -> np.ndarray:
        if self.tone:
            block = self.tone.feed(block)
        if self.shifter:
            self.stretcher.speed = float(np.clip(self.speed / self.shifter.ratio, 0.5, 2))
        return self.stretcher.feed(block)

    def flush(self) -> np.ndarray:
        rest = self._finish(self.shifter.flush()) if self.shifter else np.empty(0, np.float32)
        return np.concatenate([rest, self.stretcher.flush()])
