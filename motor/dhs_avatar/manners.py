"""O jeito de quem conversa: acenar enquanto o outro fala, sorrir, estranhar, desviar o olhar para pensar e voltar.

Tudo aqui é resposta a alguma coisa que aconteceu na conversa: uma pausa de quem fala, o que foi dito, a vez que muda.
Nada é sorteado, e nada é grande: numa conversa de trabalho o rosto quase não sai do lugar. Um gesto
é uma lista de quadros (25 por segundo); quem desenha só os segue, e o último quadro fica até o próximo gesto. Os números
de um quadro, de -100 a 100, são os de `FIELDS`; os olhos são um índice de `EYES`.
"""
from __future__ import annotations

import numpy as np

FPS = 25
# `smile` negativo é preocupação; `brow` positivo é a sobrancelha no alto, e negativo a testa de quem presta atenção.
FIELDS = ("down", "tilt", "turn", "brow", "smile", "eyes")
# Os olhos desenhados por `mouths.py` a partir do rosto da pessoa. 0 é o olhar da própria gravação.
EYES = ("gravacao", "caindo", "quase", "fechado", "esquerda", "direita", "cima_esquerda", "cima_direita", "baixo", "sorrindo")
FALLING, ALMOST, SHUT, LEFT, RIGHT, UP_LEFT, UP_RIGHT, LOW, SMILING = range(1, len(EYES))

BLINK = (FALLING, SHUT, ALMOST, FALLING)
LEAN = 20  # quanto a cabeça pende para o lado ao ouvir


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


def slow_blink(frames: list[list[int]], second: float) -> list[list[int]]:
    """A piscada demorada de quem está levando a sério o que ouve."""
    return look(frames, second, (FALLING, ALMOST, SHUT, SHUT, SHUT, ALMOST, FALLING))


# O rosto de quem ouve de boa vontade (sorriso, testa), e o que fica nele enquanto o assunto dura.
FACE = (10, 0)
HELD = {
    "alegre": (30, 4), "pesado": (-40, -14), "surpresa": (12, 10), "pergunta": (8, 14), "hesita": (18, 4),
    "animado": (20, 9), "abatido": (-10, -8),
}  # fmt: skip


def attention(side: int, surprised: bool = False) -> list[list[int]]:
    """A pessoa começou a falar: a cabeça se inclina um pouco para ouvir."""
    brow = 26 if surprised else 14
    return curve(40, brow=[(0, 0), (0.4, brow), (0.9, brow), (1.55, 0)], down=[(0, 0), (1.3, 10)],
                 smile=[(0, 0), (1.4, FACE[0])], tilt=[(0, 0), (1.55, LEAN * side)])  # fmt: skip


def nod(times: int, deep: float, side: int, blink: bool = False, face: tuple[int, int] = FACE) -> list[list[int]]:
    """Um aceno de "sim", sem pressa: a primeira descida é a maior, como em todo mundo. O rosto continua no assunto."""
    beat = 0.68
    down = [(0, 10)]
    for i in range(times):
        down += [(beat * (i + 0.45), 10 + deep * 0.6**i), (beat * (i + 1), 8)]
    end = beat * times + 0.4
    lean = [(0, LEAN * side), (end, LEAN * side)]
    frames = curve(round(end * FPS) + 1, down=[*down, (end, 10)], tilt=lean, smile=[(0, face[0]), (end, face[0])],
                   brow=[(0, face[1]), (end, face[1])])  # fmt: skip
    return look(frames, 0.1, BLINK) if blink else frames


def smile(side: int, size: float = 54) -> list[list[int]]:
    """Um sorriso que nasce devagar e fica, menor, enquanto o assunto é bom."""
    after, brow = HELD["alegre"]
    return curve(95, smile=[(0, FACE[0]), (0.8, size), (2.2, size), (3.75, after)], brow=[(0, 0), (0.7, 12), (2.6, brow)],
                 tilt=[(0, LEAN * side), (1.0, 1.5 * LEAN * side), (3.7, LEAN * side)],
                 down=[(0, 10), (0.9, 18), (2.4, 10)])  # fmt: skip


def concern(side: int) -> list[list[int]]:
    """Algo ruim foi contado: o sorriso some, a testa aperta de leve e a cabeça se aproxima. Fica assim enquanto dura."""
    after, brow = HELD["pesado"]
    frames = curve(100, smile=[(0, 0), (0.9, -56), (2.8, -50), (3.95, after)], brow=[(0, 0), (1.1, brow), (3.95, brow)],
                   down=[(0, 10), (1.1, 26), (3.95, 18)],
                   tilt=[(0, LEAN * side), (1.2, 1.6 * LEAN * side), (3.95, 1.3 * LEAN * side)])  # fmt: skip
    return slow_blink(frames, 1.0)


def surprise(side: int) -> list[list[int]]:
    after, brow = HELD["surpresa"]
    return curve(48, brow=[(0, 0), (0.35, 40), (1.0, 34), (1.9, brow)], down=[(0, 10), (0.4, -12), (1.9, 10)],
                 smile=[(0, FACE[0]), (1.9, after)], tilt=[(0, LEAN * side), (1.9, LEAN * side)])  # fmt: skip


def curious(side: int) -> list[list[int]]:
    """Veio uma pergunta: a sobrancelha sobe um pouco e a cabeça pende mais, como quem quer entender bem."""
    after, brow = HELD["pergunta"]
    return curve(45, brow=[(0, 0), (0.5, 24), (1.75, brow)], smile=[(0, FACE[0]), (1.0, after)],
                 down=[(0, 10), (0.7, 16), (1.75, 12)],
                 tilt=[(0, LEAN * side), (0.9, 1.6 * LEAN * side), (1.75, 1.4 * LEAN * side)])  # fmt: skip


def stress(side: int, face: tuple[int, int] = FACE) -> list[list[int]]:
    """Um número, um "o mais importante": a sobrancelha marca e a cabeça confirma, curto."""
    warm, brow = face
    return curve(38, brow=[(0, brow), (0.28, brow + 24), (0.7, brow + 16), (1.45, brow)], smile=[(0, warm), (1.45, warm)],
                 down=[(0, 10), (0.25, 4), (0.62, 30), (1.1, 9), (1.45, 10)],
                 tilt=[(0, LEAN * side), (1.45, LEAN * side)])  # fmt: skip


def lively(side: int) -> list[list[int]]:
    """A voz da pessoa ficou mais viva: o rosto se abre e a cabeça chega um pouco para a frente."""
    after, brow = HELD["animado"]
    return curve(45, brow=[(0, 0), (0.5, 24), (1.75, brow)], smile=[(0, FACE[0]), (0.9, 28), (1.75, after)],
                 down=[(0, 10), (0.7, 20), (1.75, 14)],
                 tilt=[(0, LEAN * side), (0.9, 1.3 * LEAN * side), (1.75, 1.1 * LEAN * side)])  # fmt: skip


def soften(side: int) -> list[list[int]]:
    """A voz da pessoa baixou: o sorriso sai e a atenção fica mais quieta. Não é tristeza, é cuidado."""
    after, brow = HELD["abatido"]
    frames = curve(60, smile=[(0, FACE[0]), (1.2, -14), (2.35, after)], brow=[(0, 0), (1.0, -12), (2.35, brow)],
                   down=[(0, 10), (1.2, 22), (2.35, 16)],
                   tilt=[(0, LEAN * side), (1.3, 1.5 * LEAN * side), (2.35, 1.3 * LEAN * side)])  # fmt: skip
    return slow_blink(frames, 0.9)


def patient(side: int) -> list[list[int]]:
    """A pessoa procura a palavra: ele espera, com o rosto aberto, sem apressar."""
    after, brow = HELD["hesita"]
    return curve(50, smile=[(0, FACE[0]), (1.1, 24), (1.95, after)], brow=[(0, 0), (0.8, 12), (1.95, brow)],
                 down=[(0, 10), (1.95, 12)],
                 tilt=[(0, LEAN * side), (1.2, 1.3 * LEAN * side), (1.95, 1.2 * LEAN * side)])  # fmt: skip


def ponder(side: int, face: tuple[int, int] = FACE) -> list[list[int]]:
    """Antes de responder: o olhar vai um instante para o lado, aperta de leve e volta para a pessoa."""
    frames = curve(48, turn=[(0, 0), (0.5, 16 * side), (1.1, 16 * side), (1.9, 0)], tilt=[(0, LEAN * side), (1.9, 0)],
                   down=[(0, 10), (0.6, 14), (1.9, 0)], brow=[(0, 0), (0.5, -18), (1.1, -16), (1.8, 0)],
                   smile=[(0, face[0]), (1.9, face[0])])  # fmt: skip
    look(frames, 0.08, (FALLING, *(RIGHT if side > 0 else LEFT,) * 20))
    return look(frames, 0.92, BLINK)


def ask(side: int, face: tuple[int, int] = FACE) -> list[list[int]]:
    """Ele perguntou e agora espera: sobrancelha um pouco no alto, cabeça de lado."""
    return curve(48, brow=[(0, 0), (0.5, 24), (1.2, 18), (1.9, 5)], smile=[(0, face[0]), (0.8, face[0] + 10), (1.9, face[0] + 4)],
                 tilt=[(0, 0), (0.9, 1.5 * LEAN * side), (1.9, 1.2 * LEAN * side)],
                 down=[(0, 0), (0.8, 12), (1.9, 10)])  # fmt: skip


def rest(side: int, face: tuple[int, int] = FACE) -> list[list[int]]:
    """A conversa parou: volta ao lugar, sem pressa."""
    return curve(35, tilt=[(0, LEAN * side), (1.35, 0)], down=[(0, 10), (1.35, 0)], smile=[(0, face[0]), (1.35, FACE[0])])


class Listener:
    """Decide o gesto de quem escuta. O tempo é o da própria escuta, em segundos de som recebido.

    O rosto acompanha o que está sendo dito, trecho a trecho, e fica no assunto enquanto ele dura. O aceno vem nas pausas de
    quem fala, uma hora curto, outra mais fundo, e o tamanho dele depende de quanto a pessoa falou desde o último."""

    BETWEEN = 4.0  # segundos entre dois acenos
    LONG = 5.0  # falou isto sem parar: ele acena mesmo sem pausa, quando a voz baixa
    MURMUR = 6.0  # segundos de fala até o primeiro "entendi" ...
    AGAIN = 14.0  # ... e entre um e outro
    CALM = 1.8  # segundos, no mínimo, entre duas mudanças de expressão
    SAME = 7.0  # e até o mesmo sentimento voltar a mexer o rosto
    LASTS = 9.0  # sem nada novo, o rosto volta a ser só atento
    TAIL = 12  # palavras do fim em que se procura algo novo

    def __init__(self) -> None:
        self.now = 0.0
        self.side = 1
        self.nodded = self.murmured = self.felt = -1e9
        self.nods = 0
        self.since = 0.0  # começo da fala da pessoa
        self.speaking = False
        self.said: str | None = None  # o último sentimento mostrado nesta fala
        self.read = self.count = 0  # palavras que já mexeram o rosto, e quantas chegaram
        self._fast = self._slow = 0.0

    def start(self, interrupted: bool = False) -> list[list[int]]:
        self.speaking, self.since = True, self.now
        self.renew()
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

    @property
    def face(self) -> tuple[int, int]:
        return HELD.get(self.said, FACE) if self.now - self.felt < self.LASTS else FACE

    def _nod(self) -> list[list[int]]:
        waited = self.now - max(self.nodded, self.since)
        self.nodded = self.now
        self.nods += 1
        if waited > 9:
            return nod(2, 38, self.side, True, self.face)
        return nod(1, 34 if self.nods % 2 else 20, self.side, False, self.face)

    def may_murmur(self) -> bool:
        """Chegou a hora de um "entendi"? Só quem chama sabe se a pessoa vai continuar falando."""
        ready = self.speaking and self.now - self.since > self.MURMUR and self.now - self.murmured > self.AGAIN
        if ready:
            self.murmured = self.now
        return ready

    def renew(self) -> None:
        """Começa outra fala: nada do que ela disse mexeu o rosto ainda."""
        self.said, self.felt, self.read, self.count = None, -1e9, 0, 0

    def news(self, text: str) -> str:
        """O fim do que a pessoa disse até aqui, sem o que já mexeu o rosto."""
        words = text.split()
        self.count = len(words)
        self.read = min(self.read, self.count)  # o reconhecimento às vezes volta atrás
        return " ".join(words[max(self.read, self.count - self.TAIL) :])

    def feel(self, mood: str | None) -> list[list[int]] | None:
        """O que apareceu no trecho novo (`news`) muda o rosto de quem ouve. Uma expressão não atropela a outra."""
        waited = self.now - self.felt
        if mood is None or (waited < self.CALM and not (mood == "pesado" != self.said)):
            return None
        self.read = self.count
        if waited < self.SAME and mood == self.said:
            return None
        self.felt = self.nodded = self.now
        if mood == "enfase":  # marca o ponto sem sair do assunto
            return stress(self.side, HELD.get(self.said, FACE))
        self.said = mood
        acts = {"alegre": smile, "pesado": concern, "surpresa": surprise, "pergunta": curious, "hesita": patient}
        return acts[mood](self.side)

    def tone(self, kind: str | None) -> list[list[int]] | None:
        """O jeito de falar mudou. O que foi dito em palavras vale mais: o tom só mexe o rosto quando elas não mexeram."""
        if kind is None or not self.speaking or kind == self.said or self.now - self.felt < self.SAME:
            return None
        self.said, self.felt, self.nodded = kind, self.now, self.now
        return lively(self.side) if kind == "animado" else soften(self.side)

    def end(self) -> None:
        self.speaking = False
