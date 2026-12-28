"""O jeito de quem conversa: acenar enquanto o outro fala, sorrir, estranhar, desviar o olhar para pensar e voltar.

Tudo aqui é resposta a alguma coisa que aconteceu na conversa: uma pausa de quem fala, o que foi dito, a vez que muda.
Nada é sorteado. Um gesto é uma lista de quadros (25 por segundo); quem desenha só os segue, e o último quadro fica
até o próximo gesto. Os números de um quadro, de -100 a 100, são os de `FIELDS`; os olhos são um índice de `EYES`.
"""
from __future__ import annotations

import numpy as np

FPS = 25
# `smile` negativo é preocupação; `brow` positivo é a sobrancelha no alto, e negativo a testa de quem presta atenção.
FIELDS = ("down", "tilt", "turn", "brow", "smile", "eyes")
# Os olhos desenhados por `mouths.py` a partir do rosto da pessoa. 0 é o olhar da própria gravação.
EYES = ("gravacao", "caindo", "quase", "fechado", "esquerda", "direita", "cima_esquerda", "cima_direita", "baixo", "sorrindo")
FALLING, ALMOST, SHUT, LEFT, RIGHT, UP_LEFT, UP_RIGHT, LOW, SMILING = range(1, len(EYES))

BLINK = (FALLING, SHUT, SHUT, ALMOST, FALLING)
LONG_BLINK = (FALLING, ALMOST, SHUT, SHUT, SHUT, SHUT, ALMOST, FALLING)  # a piscada demorada de quem dá ênfase


def curve(length: int, **points: list[tuple[float, float]]) -> list[list[int]]:
    """Quadros de um gesto. Cada campo é uma lista de (segundo, valor), ligada por curvas macias."""
    at = np.arange(length) / FPS
    out = np.zeros((length, len(FIELDS)))
    for name, knots in points.items():
        times, values = np.array(knots, float).T
        right = np.clip(np.searchsorted(times, at, "right"), 1, len(times) - 1)
        left = right - 1
        part = np.clip((at - times[left]) / np.maximum(1e-6, times[right] - times[left]), 0, 1)
        part = part * part * (3 - 2 * part)
        out[:, FIELDS.index(name)] = values[left] + (values[right] - values[left]) * part
    return np.round(out.clip(-100, 100)).astype(int).tolist()


def look(frames: list[list[int]], second: float, eyes: tuple[int, ...] | int, seconds: float = 0.0) -> list[list[int]]:
    """Põe os olhos num gesto: uma sequência, ou um olhar que dura alguns segundos."""
    start = round(second * FPS)
    sequence = eyes if isinstance(eyes, tuple) else (eyes,) * round(seconds * FPS)
    for frame, eye in zip(frames[start:], sequence, strict=False):
        frame[-1] = eye
    return frames


def attention(side: int, surprised: bool = False) -> list[list[int]]:
    """A pessoa começou a falar: a sobrancelha sobe um instante e a cabeça se inclina para ouvir."""
    brow = 70 if surprised else 38
    back = -45 if surprised else 0
    return curve(30, brow=[(0, 0), (0.2, brow), (0.5, brow), (1.1, -8)], down=[(0, 0), (0.24, back), (1.1, 14)],
                 tilt=[(0, 0), (1.1, 34 * side)])  # fmt: skip


def nod(times: int, deep: float, side: int, blink: bool = False) -> list[list[int]]:
    """Um aceno de "sim": a primeira descida é a maior, como em todo mundo."""
    beat = 0.36
    down = [(0, 14)]
    for i in range(times):
        down += [(beat * (i + 0.5), 14 + deep * 0.68**i), (beat * (i + 1), 4)]
    end = beat * times + 0.3
    lean = [(0, 34 * side), (end, 34 * side)]
    frames = curve(round(end * FPS) + 1, down=[*down, (end, 14)], tilt=lean, brow=[(0, 6), (beat, -22), (end, -10)])
    return look(frames, 0.04, LONG_BLINK if deep > 85 else BLINK) if blink else frames


def smile(side: int, size: float = 90) -> list[list[int]]:
    """Sobe rápido, demora a ir embora, e chega aos olhos."""
    frames = curve(70, smile=[(0, 0), (0.45, size), (1.7, size), (2.75, 14)],
                   tilt=[(0, 34 * side), (0.6, 60 * side), (2.7, 34 * side)], brow=[(0, 6), (0.35, 26), (1.2, 6)],
                   down=[(0, 14), (0.4, 34), (0.9, 14)])  # fmt: skip
    return look(frames, 0.3, SMILING, 1.4)


def concern(side: int) -> list[list[int]]:
    """Algo ruim foi contado: o sorriso some, o meio da testa sobe e a cabeça cai um pouco para o lado."""
    frames = curve(75, smile=[(0, 0), (0.5, -100), (2.2, -95), (2.95, -30)],
                   tilt=[(0, 34 * side), (0.7, 75 * side), (2.9, 50 * side)], down=[(0, 14), (0.6, 42), (2.9, 24)])  # fmt: skip
    return look(frames, 0.45, LONG_BLINK)


def surprise(side: int) -> list[list[int]]:
    return curve(38, brow=[(0, 6), (0.16, 100), (1.0, 90), (1.45, 8)], down=[(0, 14), (0.16, -55), (0.8, -20), (1.45, 14)],
                 tilt=[(0, 34 * side), (1.45, 34 * side)])  # fmt: skip


def ponder(side: int) -> list[list[int]]:
    """Antes de responder: o olhar sobe para o lado, procura, e volta para a pessoa."""
    frames = curve(48, turn=[(0, 0), (0.3, 55 * side), (1.2, 55 * side), (1.8, 0)],
                   tilt=[(0, 34 * side), (0.4, -40 * side), (1.8, -14 * side)], down=[(0, 14), (0.35, -28), (1.8, 0)],
                   brow=[(0, 0), (0.35, -48), (1.1, -40), (1.6, 0)])  # fmt: skip
    look(frames, 0.1, UP_RIGHT if side > 0 else UP_LEFT, 1.15)
    return look(frames, 1.25, BLINK)


def ask(side: int) -> list[list[int]]:
    """Ele perguntou e agora espera: sobrancelha no alto, cabeça de lado."""
    return curve(40, brow=[(0, 0), (0.25, 62), (1.0, 50), (1.55, 16)], tilt=[(0, 0), (0.5, 62 * side), (1.55, 48 * side)],
                 down=[(0, 0), (0.4, 18), (1.55, 12)])  # fmt: skip


def rest(side: int) -> list[list[int]]:
    """A conversa parou: volta ao lugar, sem pressa."""
    return curve(25, tilt=[(0, 20 * side), (0.95, 0)], down=[(0, 10), (0.95, 0)])


class Listener:
    """Decide o gesto de quem escuta. O tempo é o da própria escuta, em segundos de som recebido.

    Uma pessoa que ouve acena umas poucas vezes por minuto, quase sempre nas pausas de quem fala, e só de vez em quando
    diz "aham". Aqui é igual: o tamanho do aceno depende de quanto a pessoa falou desde o último."""

    BETWEEN = 1.9  # segundos entre dois acenos
    LONG = 4.2  # falou isto sem parar: ele acena mesmo sem pausa, quando a voz baixa
    MURMUR = 3.2  # segundos de fala até o primeiro "aham" ...
    AGAIN = 9.0  # ... e entre um e outro

    def __init__(self) -> None:
        self.now = 0.0
        self.side = 1
        self.nodded = self.murmured = -1e9
        self.since = 0.0  # começo da fala da pessoa
        self.speaking = False
        self.said: str | None = None  # o último sentimento mostrado nesta fala
        self._fast = self._slow = 0.0

    def start(self, interrupted: bool = False) -> list[list[int]]:
        self.speaking, self.since, self.said = True, self.now, None
        self.side = -self.side
        self.nodded = self.now
        return attention(self.side, interrupted)

    def hear(self, samples: np.ndarray, rate: int = 16_000) -> list[list[int]] | None:
        """O som de quem fala, em pedaços. Acena quando a voz baixa no meio de uma fala longa."""
        self.now += len(samples) / rate
        if not self.speaking or not len(samples):
            return None
        level = float(np.sqrt((samples**2).mean()))
        part = min(1.0, len(samples) / rate / 0.12)
        self._fast += (level - self._fast) * part
        self._slow += (level - self._slow) * part * 0.1
        dip = self._fast < 0.45 * self._slow
        return self._nod() if dip and self.now - max(self.nodded, self.since) > self.LONG else None

    def pause(self) -> list[list[int]] | None:
        """Uma pausa de quem fala: é onde quem ouve de verdade acena."""
        long_enough = self.now - self.since > 1.1 and self.now - self.nodded > self.BETWEEN
        return self._nod() if self.speaking and long_enough else None

    def _nod(self) -> list[list[int]]:
        waited = self.now - max(self.nodded, self.since)
        self.nodded = self.now
        if waited < 3:
            return nod(1, 62, self.side)
        if waited < 6:
            return nod(2, 72, self.side, blink=True)
        return nod(3, 92, self.side, blink=True)

    def may_murmur(self) -> bool:
        """Chegou a hora de um "aham"? Só quem chama sabe se a pessoa vai continuar falando."""
        ready = self.speaking and self.now - self.since > self.MURMUR and self.now - self.murmured > self.AGAIN
        if ready:
            self.murmured = self.now
        return ready

    def feel(self, mood: str | None) -> list[list[int]] | None:
        """O que a pessoa disse até aqui muda o rosto de quem ouve, uma vez para cada sentimento."""
        if mood is None or mood == self.said:
            return None
        self.said, self.nodded = mood, self.now
        return {"alegre": smile, "pesado": concern, "surpresa": surprise}[mood](self.side)

    def end(self) -> None:
        self.speaking = False
