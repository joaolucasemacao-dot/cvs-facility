"""Detecção de fala com o Silero VAD (modelo ONNX oficial, sem PyTorch)."""
from __future__ import annotations

import os
from collections import deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import onnxruntime

SAMPLE_RATE = 16_000
WINDOW = 512  # 32 ms: único tamanho aceito pelo modelo a 16 kHz
CONTEXT = 64
MODEL = Path(os.environ.get("GEMEO_MODELOS") or Path(__file__).resolve().parents[1] / "modelos") / "asr" / "vez" / "silero_vad.onnx"

_session: onnxruntime.InferenceSession | None = None


def _shared_session() -> onnxruntime.InferenceSession:
    global _session
    if _session is None:
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = options.inter_op_num_threads = 1
        _session = onnxruntime.InferenceSession(str(MODEL), options, providers=["CPUExecutionProvider"])
    return _session


class SileroVad:
    """Probabilidade de fala para cada janela de 32 ms. Uma instância por fluxo de áudio."""

    def __init__(self) -> None:
        self._session = _shared_session()
        self.reset()

    def reset(self) -> None:
        self._state = np.zeros((2, 1, 128), np.float32)
        self._context = np.zeros(CONTEXT, np.float32)

    def __call__(self, window: np.ndarray) -> float:
        audio = np.concatenate([self._context, window])[None]
        out, self._state = self._session.run(
            None, {"input": audio, "state": self._state, "sr": np.array(SAMPLE_RATE, np.int64)}
        )
        self._context = window[-CONTEXT:]
        return float(out[0, 0])


def speech_segments(
    audio: np.ndarray, threshold: float = 0.5, min_silence: float = 0.35, min_speech: float = 0.25, pad: float = 0.1
) -> list[tuple[float, float]]:
    """Trechos com fala, em segundos."""
    vad = SileroVad()
    step = WINDOW / SAMPLE_RATE
    segments: list[list[float]] = []
    start = last_voice = None
    usable = len(audio) // WINDOW * WINDOW
    for index in range(0, usable, WINDOW):
        now = index / SAMPLE_RATE
        prob = vad(audio[index : index + WINDOW].astype(np.float32))
        if prob >= threshold or (start is not None and prob >= threshold - 0.15):
            start = now if start is None else start
            last_voice = now + step
        elif start is not None and now - last_voice >= min_silence:
            segments.append([start, last_voice])
            start = None
    if start is not None:
        segments.append([start, last_voice])
    total = len(audio) / SAMPLE_RATE
    return [(max(0.0, a - pad), min(total, b + pad)) for a, b in segments if b - a >= min_speech]


@dataclass
class TurnEvent:
    kind: str  # "start" | "pause" | "resume" | "end"
    audio: np.ndarray | None = None
    silence: float = 0.0  # quanto silêncio já passou quando o evento saiu


class TurnDetector:
    """Transforma áudio contínuo do microfone em falas completas.

    Enquanto o clone fala (`clone_speaking`), exige uma voz mais firme e mais longa para
    interromper: evita que o eco das caixas de som corte a resposta.

    `pause` avisa que a pessoa talvez tenha terminado, bem antes de `end`: quem ouve já pode ir
    preparando a resposta. Se ela continuar a frase, vem `resume` e o preparo é descartado.
    """

    def __init__(
        self,
        threshold: float = 0.5,
        min_speech: float = 0.16,
        end_silence: float = 0.65,
        pause: float = 0.2,
        pre_roll: float = 0.35,
        barge_in_threshold: float = 0.75,
        barge_in_speech: float = 0.32,
        max_turn: float = 45.0,
    ):
        self.threshold = threshold
        self.min_speech = min_speech
        self.end_silence = end_silence
        self.pause = pause
        self.barge_in_threshold = barge_in_threshold
        self.barge_in_speech = barge_in_speech
        self.max_turn = max_turn
        self.clone_speaking = False
        self._vad = SileroVad()
        self._pre_roll: deque[np.ndarray] = deque(maxlen=max(1, int(pre_roll * SAMPLE_RATE / WINDOW)))
        self._buffer = np.empty(0, np.float32)
        self.reset()

    def reset(self) -> None:
        self._vad.reset()
        self._pre_roll.clear()
        self._buffer = np.empty(0, np.float32)
        self._speech: list[np.ndarray] = []
        self._voiced = 0.0
        self._silence = 0.0
        self._paused = False
        self.active = False
        self.probability = 0.0
        self.wait = self.end_silence  # quem ouve pode esperar menos ou mais nesta pausa

    @property
    def current_audio(self) -> np.ndarray:
        """Fala em andamento, para transcrição parcial."""
        return np.concatenate(self._speech) if self._speech else np.empty(0, np.float32)

    def feed(self, samples: np.ndarray) -> list[TurnEvent]:
        self._buffer = np.concatenate([self._buffer, samples.astype(np.float32)])
        events: list[TurnEvent] = []
        while len(self._buffer) >= WINDOW:
            window, self._buffer = self._buffer[:WINDOW], self._buffer[WINDOW:]
            if event := self._step(window):
                events.append(event)
        return events

    def _step(self, window: np.ndarray) -> TurnEvent | None:
        step = WINDOW / SAMPLE_RATE
        self.probability = prob = self._vad(window)
        guarded = self.clone_speaking and not self.active
        threshold = self.barge_in_threshold if guarded else self.threshold
        needed = self.barge_in_speech if guarded else self.min_speech

        if not self.active:
            self._pre_roll.append(window)
            if prob >= threshold:
                self._speech.append(window)
                self._voiced += step
                if self._voiced >= needed:
                    # A pré-gravação já contém as janelas de `_speech`.
                    lead = list(self._pre_roll)
                    self._speech = lead if len(lead) >= len(self._speech) else self._speech
                    self.active = True
                    self._silence = 0.0
                    return TurnEvent("start")
            elif self._voiced and prob < threshold - 0.2:
                self._speech.clear()
                self._voiced = 0.0
            return None

        self._speech.append(window)
        self._silence = 0.0 if prob >= self.threshold - 0.15 else self._silence + step
        length = len(self._speech) * step
        if self._silence >= self.wait or length >= self.max_turn:
            audio, silence = self.current_audio, self._silence
            self.wait = self.end_silence
            self._speech = []
            self._voiced = self._silence = 0.0
            self._pre_roll.clear()
            self.active = self._paused = False
            return TurnEvent("end", audio, silence)
        if self._paused and prob >= self.threshold:
            self._paused = False
            self.wait = self.end_silence
            return TurnEvent("resume")
        if not self._paused and self._silence >= self.pause:
            self._paused = True
            return TurnEvent("pause", self.current_audio)
        return None
