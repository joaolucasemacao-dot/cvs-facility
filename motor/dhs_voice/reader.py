"""Lê a gravação da pessoa e tira dela o timbre e os códigos da voz, com os modelos oficiais em ONNX."""
from __future__ import annotations

import os
from functools import cached_property
from math import gcd
from pathlib import Path

import numpy as np
import onnxruntime as ort

from .cores import busy_cores

RATE = 24_000
FRAME = 1_920  # amostras por quadro de códigos: 80 ms
FFT, HOP, MELS = 1_024, 256, 128


def _mel_filters() -> np.ndarray:
    """Filtros mel na escala de Slaney, como o `librosa.filters.mel` que o pacote oficial usa."""
    edge, step = 1000.0, np.log(6.4) / 27

    def to_hz(mel):
        return np.where(mel < 15, mel * 200 / 3, edge * np.exp(step * (mel - 15)))

    top = 15 + np.log(RATE / 2 / edge) / step
    points = to_hz(np.linspace(0, top, MELS + 2))
    bins = np.linspace(0, RATE / 2, FFT // 2 + 1)
    ramps = points[:, None] - bins
    width = np.diff(points)[:, None]
    filters = np.maximum(0, np.minimum(-ramps[:-2] / width[:-1], ramps[2:] / width[1:]))
    return (filters * (2 / (points[2:] - points[:-2]))[:, None]).astype(np.float32)


def mels(audio: np.ndarray) -> np.ndarray:
    pad = (FFT - HOP) // 2
    audio = np.pad(audio, pad, "reflect")
    window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(audio, FFT)[::HOP] * window
    spectrum = np.fft.rfft(frames).astype(np.complex64)
    size = np.sqrt(spectrum.real**2 + spectrum.imag**2 + 1e-9)
    return np.log(np.maximum(size @ _mel_filters().T, 1e-5)).astype(np.float32)


def resample(audio: np.ndarray, rate: int) -> np.ndarray:
    if rate == RATE:
        return audio.astype(np.float32)
    from scipy.signal import resample_poly

    common = gcd(rate, RATE)
    return resample_poly(audio, RATE // common, rate // common).astype(np.float32)


_shared = 0  # quantos núcleos, depois de montada


def share_cores(count: int | None = None) -> int:
    """Uma única equipe de núcleos para todas as partes da voz. Só pode ser montada uma vez por programa."""
    global _shared
    if not _shared:
        count = count or int(os.environ.get("DHS_VOICE_THREADS", "0")) or busy_cores()
        ort.set_global_thread_pool_sizes(count, 1)
        _shared = count
    return _shared


class Reader:
    """Fica na memória só enquanto a voz é criada."""

    def __init__(self, folder: Path):
        share_cores()
        options = ort.SessionOptions()
        options.use_per_session_threads = False
        options.enable_cpu_mem_arena = False  # devolve a memória ao terminar
        self._open = lambda name: ort.InferenceSession(str(folder / name), options, providers=["CPUExecutionProvider"])
        self._folder = folder
        self.speaker = self._open("speaker.onnx")

    @cached_property
    def sound(self) -> ort.InferenceSession:
        """Só para criar a voz: reconhecer quem fala numa reunião não precisa desta parte, que é a mais pesada."""
        return self._open("reader.onnx")

    @cached_property
    def tables(self) -> tuple[np.ndarray, np.ndarray]:
        with np.load(self._folder / "books.npz") as books:
            return books["books"], books["projections"]

    def timbre(self, audio: np.ndarray) -> np.ndarray:
        """`audio`: mono, 24 kHz."""
        return self.speaker.run(None, {"mels": mels(audio)[None]})[0][0]

    def codes(self, audio: np.ndarray) -> np.ndarray:
        frames = -(-len(audio) // FRAME)
        sound = self.sound.run(None, {"audio": np.pad(audio, (0, frames * FRAME - len(audio)))})[0]
        tables, projections = self.tables
        found = np.empty((len(sound), len(tables)), np.int64)
        for group, books in ((0, range(1)), (1, range(1, len(tables)))):
            rest = sound @ projections[group].T
            for i in books:
                book = tables[i]
                found[:, i] = ((book**2).sum(1) - 2 * rest @ book.T).argmin(1)
                rest = rest - book[found[:, i]]
        return found[:frames]
