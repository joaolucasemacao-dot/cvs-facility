"""Vozes prontas: de ninguém, muito leves, para as personagens. A voz clonada continua no outro motor.

Modelo: Supertonic 2 (OpenRAIL-M: uso comercial permitido, com as proibições de uso da licença, que vai junto dos pesos).
Num processador de 4 núcleos cada segundo de fala leva perto de um décimo de segundo para ficar pronto.
"""
from __future__ import annotations

import json
import re
import threading
import unicodedata
import zlib
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

from .params import SAMPLE_RATE

VOICES = ("F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5")
FILE = "pronta.json"  # em voice/refs, no lugar da gravação da pessoa
SOURCE, CHUNK, CHANNELS = 44_100, 512 * 6, 24 * 6
PACE = 1.05
LOUDNESS = 0.11
MOST, FEWEST = 8, 5  # passos de refino: mais que isso não se ouve; numa máquina cheia são menos
FIRST = 60  # letras: uma primeira frase maior que isto sai em duas partes, na vírgula, para a voz começar antes
SOFT = re.compile(r"\b(infelizmente|sinto muito|lamento|poxa|que pena|falec\w+|perd[ae]\w*|grave)\b", re.I)
_SPELL = (
    (re.compile("[\U0001f000-\U0001faff\u2600-\u27bf]"), ""), (re.compile("[–—‑]"), "-"), (re.compile("[“”]"), '"'),
    (re.compile("[‘’´`]"), "'"), (re.compile(r"[_\[\]|/#*]"), " "), (re.compile(r" ([,.!?;:])"), r"\1"), (re.compile(r"\s+"), " "),
)  # fmt: skip


def available(model: Path) -> bool:
    return all((model / name).exists() for name in ("onnx/vocoder.onnx", "onnx/vector_estimator.onnx", "voice_styles/F1.json"))


def parts(sentence: str) -> list[str]:
    """Começar a falar cedo sem quebrar a melodia: só corta onde quem fala também respira."""
    if len(sentence) <= FIRST:
        return [sentence]
    cuts = [m.end() for m in re.finditer(r"[,;:]\s", sentence) if 24 <= m.end() <= FIRST and len(sentence) - m.end() >= 24]
    return [sentence[: cuts[-1]].strip(), sentence[cuts[-1] :].strip()] if cuts else [sentence]


def tidy(audio: np.ndarray, end: float = 0.09) -> np.ndarray:
    """Sem o silêncio das pontas, no volume de sempre, com entrada e saída suaves."""
    block = SAMPLE_RATE // 100
    level = np.sqrt((audio[: len(audio) // block * block].reshape(-1, block) ** 2).mean(1))
    if not len(level) or level.max() < 1e-4:
        return audio[:0]
    loud = np.flatnonzero(level > 0.03 * level.max())
    voiced = level[level > 0.1 * level.max()]
    out = audio[max(0, loud[0] - 3) * block : (loud[-1] + 1) * block + int(end * SAMPLE_RATE)].copy()
    out *= min(LOUDNESS / np.sqrt((voiced**2).mean()), 0.95 / np.abs(out).max())
    fade = min(len(out) // 2, block)
    out[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
    out[-3 * fade :] *= np.linspace(1, 0, len(out[-3 * fade :]), dtype=np.float32)
    return out


class ReadyVoices:
    def __init__(self, model: Path, threads: int = 2):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")

        def load(name: str) -> ort.InferenceSession:
            path = str(model / "onnx" / f"{name}.onnx")
            try:
                return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])
            except RuntimeError:  # a voz clonada, no mesmo processo, já dividiu os núcleos entre todos
                options.use_per_session_threads = False
                return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])

        self._nets = {name: load(name) for name in ("duration_predictor", "text_encoder", "vector_estimator", "vocoder")}
        self._letters = json.loads((model / "onnx" / "unicode_indexer.json").read_text())
        self._model, self._styles = model, {}
        self.rtf: float | None = None

    def _style(self, voice: str) -> tuple[np.ndarray, np.ndarray]:
        if voice not in VOICES:
            raise ValueError("voz pronta desconhecida")
        if voice not in self._styles:
            data = json.loads((self._model / "voice_styles" / f"{voice}.json").read_text())
            self._styles[voice] = tuple(
                np.array(data[k]["data"], np.float32).reshape(data[k]["dims"]) for k in ("style_ttl", "style_dp")
            )
        return self._styles[voice]

    def _ids(self, text: str) -> np.ndarray:
        text = unicodedata.normalize("NFKD", text)
        for find, put in _SPELL:
            text = find.sub(put, text)
        text = text.strip()
        whole = f"<pt>{text if text[-1:] and text[-1] in '.!?;:,…)' else text + '.'}</pt>"
        ids = [self._letters[ord(c)] for c in whole if ord(c) < len(self._letters)]
        return np.array([[i for i in ids if i >= 0]], np.int64)

    def say(self, text: str, voice: str, speed: float = 1.0, cancel: threading.Event | None = None, hurry: bool = False) -> np.ndarray:
        """Uma frase em 24 kHz. O mesmo texto sai igual toda vez; textos diferentes têm melodias diferentes."""
        ids, (timbre, pace) = self._ids(text), self._style(voice)
        mask = np.ones((1, 1, ids.shape[1]), np.float32)
        run = lambda net, **feeds: self._nets[net].run(None, feeds)[0]  # noqa: E731
        slow = (0.95 if SOFT.search(text) else 1.0) * (0.97 if len(text.split()) < 4 else 1.0)
        seconds = float(run("duration_predictor", text_ids=ids, style_dp=pace, text_mask=mask)[0]) / (PACE * speed * slow)
        words = run("text_encoder", text_ids=ids, style_ttl=timbre, text_mask=mask)
        length = int(np.ceil(seconds * SOURCE / CHUNK))
        latent = np.random.default_rng(zlib.crc32(text.encode())).standard_normal((1, CHANNELS, length)).astype(np.float32)
        whole, steps = np.ones((1, 1, length), np.float32), FEWEST if hurry or (self.rtf or 0) > 0.3 else MOST
        for step in range(steps):
            if cancel and cancel.is_set():
                return np.zeros(0, np.float32)
            latent = run(
                "vector_estimator", noisy_latent=latent, text_emb=words, style_ttl=timbre, text_mask=mask, latent_mask=whole,
                current_step=np.array([step], np.float32), total_step=np.array([steps], np.float32),
            )  # fmt: skip
        sound = run("vocoder", latent=latent).ravel()[: int(seconds * SOURCE)]
        return tidy(resample_poly(sound, 80, 147).astype(np.float32), 0.03 if text.endswith(",") else 0.09)
