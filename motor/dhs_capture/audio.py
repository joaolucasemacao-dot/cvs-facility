"""Qualidade da gravação de voz e escolha do melhor trecho de referência."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field

import numpy as np

REF_MIN, REF_MAX = 4.0, 14.0


def db(value: float) -> float:
    return float(20 * np.log10(max(value, 1e-6)))


@dataclass
class AudioReport:
    duration: float
    speech_seconds: float
    level_db: float
    peak_db: float
    noise_db: float
    snr_db: float
    clipping: float
    score: int
    status: str  # ok | aviso | falha
    hints: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {k: round(v, 2) if isinstance(v, float) else v for k, v in asdict(self).items()}


def analyze(audio: np.ndarray, rate: int, speech: list[tuple[float, float]]) -> AudioReport:
    """`speech`: trechos com fala, em segundos (do Silero VAD)."""
    frame = max(1, int(rate * 0.03))
    usable = len(audio) // frame * frame
    energy = np.sqrt((audio[:usable].reshape(-1, frame) ** 2).mean(1)) if usable else np.zeros(1)
    centers = (np.arange(len(energy)) + 0.5) * frame / rate
    voiced = np.zeros(len(energy), bool)
    for start, end in speech:
        voiced |= (centers >= start) & (centers <= end)
    duration = len(audio) / rate
    spoken = float(sum(b - a for a, b in speech))
    level = db(np.sqrt((energy[voiced] ** 2).mean())) if voiced.any() else -120.0
    # Ruído: pausas entre as falas; se quase não houver pausa, os instantes mais baixos.
    quiet = energy[~voiced] if (~voiced).sum() > 5 else np.sort(energy)[: max(1, len(energy) // 10)]
    noise = db(float(np.median(quiet)))
    peak = float(np.abs(audio).max()) if len(audio) else 0.0
    clipping = float((np.abs(audio) > 0.995).mean()) if len(audio) else 0.0
    snr = level - noise

    score, hints, failed = 100, [], False
    if spoken < 2.0:
        failed, score = True, 0
        hints.append("Quase não há fala nesta gravação. Grave novamente.")
    elif spoken < REF_MIN:
        score -= 25
        hints.append("Fala curta. Leia o texto inteiro para melhorar o resultado.")
    if not failed:
        if level < -38:
            score -= 30
            hints.append("Volume baixo. Fale mais perto do microfone.")
        if clipping > 0.0005:
            score -= 30
            hints.append("O som estourou. Afaste um pouco o microfone ou reduza o volume de entrada.")
        if snr < 12:
            score -= 45
            hints.append("Muito ruído no ambiente. Desligue ventilador e TV e feche a janela.")
        elif snr < 22:
            score -= 18
            hints.append("Há algum ruído de fundo.")
    score = max(0, score)
    status = "falha" if failed or score < 40 else "aviso" if score < 80 else "ok"
    return AudioReport(duration, spoken, level, db(peak), noise, snr, clipping, score, status, hints)


def best_excerpt(speech: list[tuple[float, float]], duration: float) -> tuple[float, float]:
    """Trecho contínuo de 4 a 14 s que começa e termina em pausa, com o máximo de fala."""
    if not speech:
        return 0.0, min(duration, REF_MAX)
    best, best_value = None, -1.0
    for i in range(len(speech)):
        for j in range(i, len(speech)):
            start, end = speech[i][0], speech[j][1]
            if end - start > REF_MAX and j > i:
                break
            spoken = sum(b - a for a, b in speech[i : j + 1])
            if spoken > best_value:
                best, best_value = (start, min(end, start + REF_MAX)), spoken
    start, end = best
    return max(0.0, start - 0.05), min(duration, end + 0.12)


def prepare_reference(audio: np.ndarray, rate: int, start: float, end: float) -> np.ndarray:
    """Recorta, remove o nível contínuo e ajusta o volume. Não altera o timbre."""
    piece = audio[int(start * rate) : int(end * rate)].astype(np.float32)
    piece = piece - piece.mean()
    peak = float(np.abs(piece).max()) or 1.0
    piece = piece * min(0.8 / peak, 10.0)
    fade = min(len(piece) // 2, int(rate * 0.01))
    if fade:
        ramp = np.linspace(0, 1, fade, dtype=np.float32)
        piece[:fade] *= ramp
        piece[-fade:] *= ramp[::-1]
    return np.concatenate([piece, np.zeros(int(rate * 0.2), np.float32)])
