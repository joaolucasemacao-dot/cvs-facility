"""A pessoa terminou de falar ou só respirou? Junta a entonação (Smart Turn v3), o silêncio e as últimas palavras.

O Smart Turn (Daily/Pipecat, BSD-2) ouve os últimos 8 segundos e diz a chance de a fala ter terminado. O cálculo do
espectrograma segue o do Whisper, que é a entrada do modelo, só com NumPy.
"""
from __future__ import annotations

import logging
import re
import time
from pathlib import Path

import numpy as np
import onnxruntime

from .trial import runs

RATE = 16_000
SECONDS = 8
FFT, HOP, MELS = 400, 160, 80

# Segundos de silêncio antes de responder. Medido em fala lida: as pausas entre duas frases completas da mesma pessoa
# vão de 0,25 a 0,6 s, e nelas a entonação também é de fim. Menos que 0,5 s cortaria quem só respirou.
QUICK, NORMAL, ASKED, STORY, PATIENT = 0.5, 0.65, 0.8, 1.3, 1.5
log = logging.getLogger("dhs.vez")


def _filters() -> np.ndarray:
    """Bancos mel na escala de Slaney, iguais aos do Whisper."""

    def to_mel(hz):
        return np.where(hz < 1000, hz * 3 / 200, 15 + np.log(np.maximum(hz, 1e-9) / 1000) * 27 / np.log(6.4))

    def to_hz(mel):
        return np.where(mel < 15, mel * 200 / 3, 1000 * np.exp((mel - 15) * np.log(6.4) / 27))

    bins = np.linspace(0, RATE / 2, FFT // 2 + 1)
    edges = to_hz(np.linspace(to_mel(np.array(0.0)), to_mel(np.array(RATE / 2)), MELS + 2))
    up = (bins[:, None] - edges[:-2]) / (edges[1:-1] - edges[:-2])
    down = (edges[2:] - bins[:, None]) / (edges[2:] - edges[1:-1])
    return np.maximum(0, np.minimum(up, down)) * 2 / (edges[2:] - edges[:-2])


class SmartTurn:
    def __init__(self, model: Path, threads: int = 1):
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self._session = onnxruntime.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
        self._filters = _filters()
        self._window = np.hanning(FFT + 1)[:-1]

    def features(self, audio: np.ndarray) -> np.ndarray:
        size = SECONDS * RATE
        audio = audio[-size:].astype(np.float64)
        audio = np.pad(audio, (size - len(audio), 0))
        audio = (audio - audio.mean()) / np.sqrt(audio.var() + 1e-7)
        padded = np.pad(audio, FFT // 2, mode="reflect")
        frames = np.lib.stride_tricks.sliding_window_view(padded, FFT)[::HOP][:-1]
        power = np.abs(np.fft.rfft(frames * self._window)) ** 2
        mel = np.log10(np.maximum(power @ self._filters, 1e-10))
        return ((np.maximum(mel, mel.max() - 8) + 4) / 4).T.astype(np.float32)

    def __call__(self, audio: np.ndarray) -> float:
        """Chance (0 a 1) de a pessoa ter terminado a vez dela."""
        return float(self._session.run(None, {"input_features": self.features(audio)[None]})[0].reshape(-1)[0])


def trial(model: str) -> None:
    SmartTurn(Path(model))(np.random.default_rng(0).normal(0, 0.05, 2 * RATE).astype(np.float32))
    print("funciona", flush=True)


def load(model: Path) -> SmartTurn | None:
    """Sem o modelo, a conversa continua funcionando com o silêncio e as palavras."""
    if not model.exists():
        return None
    if not runs("dhs_speech.turn", model, model.parent):
        log.warning("este processador não executa o modelo da vez de falar; valem as palavras e o silêncio")
        return None
    try:
        started = time.perf_counter()
        turn = SmartTurn(model)
        turn(np.zeros(RATE, np.float32))
        log.info("vez de falar: pronta em %.0f ms", (time.perf_counter() - started) * 1000)
        return turn
    except Exception as error:  # noqa: BLE001 - peça opcional
        log.warning("vez de falar indisponível: %s", error)
        return None


# Palavras em que ninguém termina uma frase em português: depois delas vem mais coisa.
_HANGING = re.compile(
    r"(?:^|\s)(?:e|ou|mas|porque|por\s?que|pois|que|se|quando|como|onde|para|pra|pro|de|do|da|dos|das|em|no|na|nos|nas|com|sem|"
    r"por|pelo|pela|um|uma|o|os|as|ao|à|meu|minha|seu|sua|então|tipo|assim|né que|é que|hum|hã|ahn|é+|ééé*|a gente|eu)"
    r"[\s,.…-]*$",
    re.I,
)
# "Por quê?", "Como?", "Onde?": sozinhas ou com interrogação são perguntas completas.
_WHOLE = re.compile(r"\?\s*$")
_ASKED = re.compile(r"(?:[^\s.!?]+[\s,]+){3,}[^\s.!?]+\s*\?\s*$")  # uma pergunta de quatro palavras ou mais
# "Deixa eu te contar o que aconteceu": quem avisa que vai contar algo ainda não contou.
_STORY = re.compile(
    r"\b(?:deix[ae]|vou|queria|quero|preciso)(?: eu)?(?: te| lhe| vos)? (?:contar|explicar|falar|dizer)\b"
    r"|\b(?:[ée]|foi|aconteceu) o seguinte\b|\bolha s[óo]\b|\b(?:escuta|ouve|adivinha) (?:s[óo]|essa|isso|o que)\b",
    re.I,
)


def hanging(text: str) -> bool:
    """A transcrição parou no meio de uma ideia."""
    text = text.strip()
    if not text or _WHOLE.search(text):
        return False
    return text.endswith(("…", "...", ",")) or bool(_HANGING.search(text))


def telling(text: str) -> bool:
    """A pessoa está no meio de uma história: pausa entre as frases não é a vez do outro. Uma pergunta é."""
    return bool(_STORY.search(text)) and not _WHOLE.search(text)


def patience(finished: float | None, text: str | None, normal: float = NORMAL) -> float:
    """Quanto silêncio esperar antes de responder.

    `finished`: chance de a fala ter terminado, pela entonação (None sem o modelo). `text`: o que já foi transcrito.
    """
    if text is not None and hanging(text):
        return max(PATIENT, normal)
    if text is not None and telling(text):
        return max(STORY, normal)
    if finished is None:
        return normal
    if text is not None and _ASKED.search(text):
        return min(QUICK if finished >= 0.8 else ASKED, normal + 0.15)  # a pergunta está inteira, mesmo com a voz no ar
    if finished >= 0.8:
        return min(QUICK, normal)
    if finished >= 0.5:
        return normal
    return max(PATIENT if finished < 0.2 else 1.1, normal)
