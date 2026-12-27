"""Muda a velocidade da fala sem mudar o tom (WSOLA), em streaming.

O Qwen3-TTS Base não tem controle de velocidade; este ajuste é feito no áudio já gerado.
"""
from __future__ import annotations

import numpy as np


class TimeStretcher:
    def __init__(self, speed: float, sample_rate: int = 24_000, varies: bool = False):
        self.speed = float(np.clip(speed, 0.6, 1.6))
        self.idle = not varies and abs(self.speed - 1) < 0.01
        self.frame = int(sample_rate * 0.04) // 2 * 2
        self.hop = self.frame // 2
        self.search = int(sample_rate * 0.010)
        self.window = np.hanning(self.frame + 1)[:-1].astype(np.float32)
        self._input = np.zeros(self.search, np.float32)  # margem para a busca à esquerda
        self._position = float(self.search)
        self._overlap: np.ndarray | None = None
        self._expected: np.ndarray | None = None

    def feed(self, block: np.ndarray) -> np.ndarray:
        if self.idle:
            return block
        self._input = np.concatenate([self._input, block])
        out = []
        while int(self._position) + self.search + self.frame + self.hop <= len(self._input):
            out.append(self._next_frame())
        drop = int(self._position) - self.search
        if drop > 0:
            self._input = self._input[drop:]
            self._position -= drop
        return np.concatenate(out) if out else np.empty(0, np.float32)

    def flush(self) -> np.ndarray:
        if self.idle:
            return np.empty(0, np.float32)
        tail = self.feed(np.zeros(self.search + self.frame + self.hop, np.float32))
        return tail if self._overlap is None else np.concatenate([tail, self._overlap])

    def _next_frame(self) -> np.ndarray:
        start = int(self._position)
        if self._expected is not None:
            region = self._input[start - self.search : start + self.search + self.hop]
            score = np.correlate(region, self._expected, "valid")
            energy = np.convolve(region**2, np.ones(self.hop, np.float32), "valid")
            start += int(np.argmax(score / np.sqrt(energy + 1e-6))) - self.search
        frame = self._input[start : start + self.frame] * self.window
        head = frame[: self.hop] + (self._overlap if self._overlap is not None else 0)
        self._overlap = frame[self.hop :].copy()
        self._expected = self._input[start + self.hop : start + self.frame].copy()
        self._position += self.hop * self.speed
        return head
