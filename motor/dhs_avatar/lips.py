"""Da voz para o rosto, em tempo real e sem placa de vídeo.

Uma rede pequena lê o som e diz, a cada 40 ms, quanto a boca está aberta e quão larga ou arredondada ela está
("i" estica, "u" arredonda, "p" fecha). São duas medidas contínuas: a boca passa por todas as posições do caminho,
como a de uma pessoa, em vez de saltar entre imagens. A cabeça e as sobrancelhas acompanham a força da voz.
Quem desenha é `mouths.py`, uma única vez, quando o rosto é criado. A rede foi treinada por `train_lips.py`.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import numpy as np

from . import manners

SAMPLE_RATE = 24_000
FPS = 25
FRAME = SAMPLE_RATE // FPS
HOP = 240  # 10 ms
WINDOW = 720  # 30 ms
MELS = 48
BEFORE, AFTER = 14, 12  # contexto de cada quadro, em passos de 10 ms
PAUSE = 5.5  # quão abaixo da fala (em log de energia, ~24 dB) o som conta como pausa
# Abertura: 0 é a boca em descanso, 1 um "á" bem dito, negativo os lábios apertados de "p" e "m".
# Largura: 0 é o descanso, -1 o bico de "u", 1 o "i" esticado.
OPEN, WIDE = (-0.3, 1.2), (-1.25, 1.0)
ARTICULATION = 1.35  # a rede acerta o som e encolhe o movimento, como toda média; aqui ele volta ao tamanho da fala
RELAXED = -0.12  # quem fala solta um pouco os cantos: sem isso, o sorriso da gravação ficaria preso na fala inteira
# Numa conversa a boca quase nunca chega ao "á" inteiro nem ao bico fechado: perto destes limites ela vai cedendo.
WIDEST, ROUNDEST = 0.95, 0.85
CORDIAL = 0.2  # o rosto de quem conversa de boa vontade, sem chegar a sorrir
STEPS = 63  # cada medida viaja como um número de 0 a 63
WEIGHTS = Path(__file__).with_name("lips.npz")


def ease(value: float, limit: float) -> float:
    """Igual ao valor até metade do limite; daí em diante se aproxima dele sem nunca passar."""
    half = limit / 2
    return value if value <= half else half + half * float(np.tanh((value - half) / half))


def encode(opening: float, width: float) -> int:
    parts = ((min(max(v, low), high) - low) / (high - low) for v, (low, high) in ((opening, OPEN), (width, WIDE)))
    first, second = (round(p * STEPS) for p in parts)
    return first * (STEPS + 1) + second


def decode(code: int) -> tuple[float, float]:
    first, second = divmod(code, STEPS + 1)
    return OPEN[0] + first / STEPS * (OPEN[1] - OPEN[0]), WIDE[0] + second / STEPS * (WIDE[1] - WIDE[0])


@lru_cache(1)
def _filters() -> np.ndarray:
    mel = lambda f: 2595 * np.log10(1 + f / 700)  # noqa: E731
    edges = 700 * (10 ** (np.linspace(mel(60), mel(8000), MELS + 2) / 2595) - 1)
    bins = np.fft.rfftfreq(1024, 1 / SAMPLE_RATE)
    up = (bins[None] - edges[:-2, None]) / (edges[1:-1] - edges[:-2])[:, None]
    down = (edges[2:, None] - bins[None]) / (edges[2:] - edges[1:-1])[:, None]
    return np.clip(np.minimum(up, down), 0, None).T.astype(np.float32)


def spectrum(audio: np.ndarray) -> np.ndarray:
    """[passos de 10 ms, MELS]. Cada passo é centrado em `HOP * i + WINDOW / 2`."""
    count = max(0, 1 + (len(audio) - WINDOW) // HOP)
    if not count:
        return np.zeros((0, MELS), np.float32)
    blocks = np.lib.stride_tricks.sliding_window_view(audio, WINDOW)[::HOP][:count]
    power = np.abs(np.fft.rfft(blocks * np.hanning(WINDOW), 1024)) ** 2
    return np.log(power.astype(np.float32) @ _filters() + 1e-5)


class LipReader:
    def __init__(self, path: Path = WEIGHTS):
        with np.load(path) as data:
            part = lambda name: data[name].astype(np.float32)  # noqa: E731
            self.layers = [(part(f"w{i}"), part(f"b{i}")) for i in range(int(data["layers"]))]
            self.mean, self.scale = data["mean"], data["scale"]
        self.rest = encode(0, 0)  # boca em descanso

    def shape(self, windows: np.ndarray) -> np.ndarray:
        """[quadros, 2]: abertura e largura."""
        x = (windows - self.mean) / self.scale
        for index, (weight, bias) in enumerate(self.layers):
            x = x @ weight + bias
            if index + 1 < len(self.layers):
                x = np.maximum(x, 0.1 * x)
        return x

    def start(self, head: Head | None = None) -> LipStream:
        """`head`: o movimento da cabeça de uma frase continua na seguinte."""
        return LipStream(self, head)


class LipStream:
    """Recebe o som de uma frase aos pedaços e devolve as bocas dos quadros já decididos.

    `heads` acompanha as bocas: para cada quadro, os números de `manners.FIELDS`."""

    def __init__(self, reader: LipReader, head: Head | None = None):
        self.reader = reader
        self.done = 0  # quadros já devolvidos
        self.began: float | None = None  # em que segundo da resposta esta frase começa
        self.heads: list[list[int]] = []  # os gestos dos últimos quadros devolvidos
        self._received = 0
        self._mouth = np.zeros(2)
        self._head = head or Head()
        self._loudest = -4.0  # a fala mais forte até agora; o começo vale para uma voz bem baixa
        # Silêncio antes do começo, na conta exata para o quadro 0 ter contexto.
        self._audio = np.zeros(BEFORE * HOP + WINDOW // 2, np.float32)
        self._mels = np.zeros((0, MELS), np.float32)

    def feed(self, audio: np.ndarray) -> list[int]:
        self._received += len(audio)
        return self._decide(audio, self.done + 10**9)

    def finish(self) -> list[int]:
        """O fim da frase, completado com silêncio."""
        total = -(-self._received // FRAME)
        return self._decide(np.zeros((AFTER + 5) * HOP + WINDOW, np.float32), total)

    def _decide(self, audio: np.ndarray, limit: int) -> list[int]:
        self.heads = []
        self._audio = np.concatenate([self._audio, audio])
        fresh = spectrum(self._audio)
        self._audio = self._audio[len(fresh) * HOP :]
        self._mels = np.concatenate([self._mels, fresh])
        step = FRAME // HOP
        size = BEFORE + AFTER
        count = min((len(self._mels) - size) // step + 1, limit - self.done)
        if count <= 0:
            return []
        windows = np.stack([self._mels[i * step : i * step + size] for i in range(count)]).reshape(count, -1)
        self._mels = self._mels[count * step :]
        self.done += count
        chosen = []
        # Em volta do instante mostrado: uma consoante muda (p, t, k) é curta demais para contar como pausa.
        near = windows.reshape(count, size, MELS)[:, BEFORE - 5 : BEFORE + 8].mean(2).max(1)
        for (opening, width), loud in zip(self.reader.shape(windows).astype(float), near.astype(float), strict=True):
            self._loudest = max(self._loudest - 0.004, loud)
            strength = min(1.0, max(0.0, 1 + (loud - self._loudest) / PAUSE))  # 0 na pausa, 1 na sílaba mais forte
            if strength:
                # Quem fala mais forte abre mais a boca; os lábios que se fecham não dependem disso.
                if opening > 0:
                    opening = ease(opening * ARTICULATION * (0.72 + 0.4 * strength), WIDEST)
                width = 0.75 * width if width > 0 else 0.95 * width
                width += RELAXED * min(1.0, 2 * strength)
                target = np.array([opening, max(width, -ease(-width, ROUNDEST))])
            else:
                target = np.zeros(2)
            # Um "p" depois de um "a" fecha por inteiro; abrir e mudar de largura levam dois ou três quadros, como na pessoa.
            step_size = np.abs(target - self._mouth)
            closing = target[0] < self._mouth[0]
            self._mouth = self._mouth + (target - self._mouth) * np.clip(
                0.45 + step_size * [2.5 if closing else 0.6, 0.5], 0, [1.0 if closing else 0.72, 0.65]
            )
            chosen.append(encode(*self._mouth))
            self.heads.append(self._head.next(strength))
        return chosen


class Head:
    """O corpo acompanha a fala: a cabeça desce na sílaba forte e muda de inclinação de uma frase para a outra.

    Os olhos também: piscam no fim da frase e, de vez em quando, desviam ao começar uma ideia e voltam para a pessoa.
    Tudo sai da força da voz, quadro a quadro; nada é sorteado."""

    BLINKS, WANDERS = 3 * FPS, 10 * FPS  # quadros, no mínimo, entre um e outro

    def __init__(self):
        self.fast = self.slow = 0.0
        self.quiet = 8  # quadros de pausa até agora
        self.phrase = 0
        self.pose, self.speed = np.zeros(4), np.zeros(4)
        self.mood = CORDIAL  # de -1, preocupado, a 1, sorrindo: vem do sentido do que é dito
        self.brow = 0.0  # a testa que vai com a frase: no alto na surpresa e na pergunta, franzida no assunto sério
        self.away_in = 0  # daqui a quantas frases ele olha para o lado, pensando; 0 é nunca
        self.smile = 0.0
        self.eyes: list[int] = []  # o que os olhos vão fazer nos próximos quadros
        self.glance = 0.0  # para onde a cabeça acompanha o olhar
        self.blinked = 0
        self.wandered = -10**6  # o primeiro desvio pode vir logo
        self.frame = 0

    def _new_phrase(self) -> None:
        self.phrase += 1
        thinking = self.away_in == 1
        self.away_in = max(0, self.away_in - 1)
        wander = self.phrase % 3 == 0 and self.frame - self.wandered > self.WANDERS
        if thinking or wander:
            right = self.phrase % 2 == 0
            self.wandered = self.blinked = self.frame
            self.glance = 0.18 if right else -0.18
            self.eyes = [manners.RIGHT if right else manners.LEFT] * (18 if thinking else 13) + list(manners.BLINK)

    def next(self, strength: float) -> list[int]:
        self.frame += 1
        if strength < 0.25:
            self.quiet += 1
            if self.quiet == 3 and not self.eyes and self.frame - self.blinked > self.BLINKS:
                self.eyes, self.blinked = list(manners.BLINK), self.frame
        else:
            if self.quiet >= 5:
                self._new_phrase()
            self.quiet = 0
        self.fast += (strength - self.fast) * 0.35
        self.slow += (strength - self.slow) * 0.06
        beat = max(0.0, self.fast - self.slow)  # uma sílaba que se destaca do que vinha sendo dito
        talking = min(1.0, self.slow * 1.6)
        side = 1 if self.phrase % 2 else -1
        turn = (1, -0.4, -1, 0.5)[self.phrase % 4]
        # Quem explica muda a testa de uma ideia para a outra: levanta ao apresentar, fecha um pouco ao detalhar.
        brow = self.brow or (0.06, 0.2, -0.16, 0.12)[self.phrase % 4]
        lift = min(0.34, 0.8 * max(0.0, beat - 0.16) + brow * talking)
        target = np.array([1.1 * beat - 0.15 * talking, 0.5 * side * talking, 0.45 * turn * talking, lift])
        eye = self.eyes.pop(0) if self.eyes else 0
        if eye >= manners.LEFT and eye != manners.SMILING:
            target[2] += self.glance
        # Molas: a cabeça tem peso, e a sobrancelha quase nenhum.
        force, brake = np.array([0.1, 0.012, 0.015, 0.12]), np.array([0.62, 0.22, 0.24, 0.7])
        self.speed += force * (target - self.pose) - brake * self.speed
        self.pose = np.clip(self.pose + self.speed, -1, 1)
        self.smile += (self.mood - self.smile) * 0.06
        return [*(round(100 * v) for v in self.pose), round(100 * self.smile), eye]
