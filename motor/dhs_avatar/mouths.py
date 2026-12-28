"""Prepara o rosto para conversar ao vivo em qualquer computador.

Tudo sai da gravação da pessoa: são alguns segundos dela, com as piscadas e os movimentos de verdade, separados do fundo.
A boca é redesenhada uma única vez, aqui, em todo o caminho entre fechada e aberta, entre o bico do "u" e o "i" que mostra os
dentes, mais o lábio preso do "f", e para mais de uma posição da cabeça. Na conversa ela percorre esse caminho de forma
contínua: posições vizinhas diferem em um ou dois pontos da imagem.
Gera em `face/live/`:
  falando.mp4                um trecho da gravação, em vai e vem, sem emenda visível, com o recorte da pessoa embaixo
  backdrop.webp              o fundo sem a pessoa (`layers.py`)
  mouths.webp                o caminho da boca numa folha só, com a borda transparente
  expressions.png            como a pele anda e escurece em cada expressão do rosto inteiro (`expressions.py`)
  eyes.webp                  as pálpebras e o olhar, para piscar e desviar os olhos na hora certa
  live.json                  onde encaixar a boca em cada quadro

  python -m dhs_avatar.mouths --face-dir profiles/<id>/face
"""
from __future__ import annotations

import argparse
import itertools
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from dhs_capture.media import run_ffmpeg, tool

from . import expressions, layers, manners
from .lips import FPS, OPEN, WIDE
from .portrait import Face, Portrait

VERSION = 5
# Posições desenhadas pela rede (medidas de `lips.py`). Entre elas o caminho é completado pelo próprio movimento dos pontos.
OPENS = (OPEN[0], 0.0, 0.15, 0.35, 0.62, OPEN[1])
WIDES = (WIDE[0], -0.45, 0.0, 0.5, WIDE[1])
# A última fileira é a do "f" e do "v": o lábio de baixo preso nos dentes de cima.
SHAPES = [(opening, width, 0.0) for opening in OPENS for width in WIDES] + [(0.04, width, 1.0) for width in WIDES]
REST = SHAPES.index((0.0, 0.0, 0.0))
WIDE_OPEN = 0.09  # distância entre os lábios em um "á" bem dito, em alturas de rosto
LONGEST, SHORTEST = 10 * FPS, 5 * FPS // 2
VIEWS = 3  # posições da cabeça em que a boca é desenhada
COLUMNS = 9
CUTTING = 0.13  # a parte do andamento que é separar a pessoa do fundo ...
DRAWING = (0.25, 0.7)  # ... e a de desenhar: onde começa e quanto toma
# Os olhos desenhados, na ordem de `manners.EYES`: pálpebra, direção e o aperto de quem sorri.
GAZES = {
    manners.FALLING: {"shut": 0.35}, manners.ALMOST: {"shut": 0.66}, manners.SHUT: {"shut": 0.95},
    # Longe o bastante para se notar que ele pensa, e não a ponto de olhar de rabo de olho.
    manners.LEFT: {"right": -0.6}, manners.RIGHT: {"right": 0.6},
    manners.UP_LEFT: {"right": -0.5, "up": 0.7}, manners.UP_RIGHT: {"right": 0.5, "up": 0.7},
    manners.LOW: {"right": -0.3, "up": -1}, manners.SMILING: {"shut": 0.12, "smiling": 1},
}  # fmt: skip
LOOK = 2  # muda quando os olhos são desenhados de outro jeito: os rostos prontos ganham os novos
EYE_GAP = 0.049  # distância entre as pálpebras de um olho comum aberto, em alturas de rosto
PRESSED = 0.9  # grossura dos lábios, em relação à de costume, abaixo da qual a pessoa está apertando a boca
TURNED = 0.03  # desvio dos pontos firmes, em alturas de rosto: cerca de 15 graus
MODELS = Path(os.environ.get("GEMEO_MODELOS") or Path(__file__).resolve().parents[1] / "modelos") / "avatar" / "retrato"
CUTTER = MODELS.parent / "recorte" / "model.onnx"
# Pontos que acompanham a cabeça e quase não mexem quando a boca abre.
STEADY = [168, 6, 197, 195, 5, 4, 1, 2, 98, 327, 50, 280, 205, 425, 123, 352, 93, 323, 132, 361, 58, 288, 172, 397]
EYE_RINGS = (
    [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
)
JAW = [93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323]


def report(**data) -> None:
    print(json.dumps(data, ensure_ascii=False), file=sys.__stdout__, flush=True)


def tell(progress: float, detail: str) -> None:
    report(stage="bocas", progress=progress, detail=detail)


# ── os trechos da gravação ──────────────────────────────────────────────


@dataclass
class Movement:
    """O que o rosto faz em cada quadro, em alturas de rosto."""

    shape: np.ndarray  # [n, pontos, 2]: posição dos pontos firmes sem o lugar e o tamanho
    turned: np.ndarray  # quanto a cabeça girou em relação à pose mais comum
    opening: np.ndarray
    smile: np.ndarray
    lips: np.ndarray  # grossura dos lábios em relação à de costume: cai quando a pessoa os aperta
    place: np.ndarray  # [n, 2]


def movement(points: np.ndarray) -> Movement:
    steady = points[:, STEADY].astype(np.float64)
    size = np.linalg.norm(points[:, 10] - points[:, 152], axis=1)
    center = steady.mean(1, keepdims=True)
    shape = (steady - center) / size[:, None, None]
    turned = np.sqrt(((shape - np.median(shape, 0)) ** 2).sum(-1).mean(-1))
    opening = np.linalg.norm(points[:, 13] - points[:, 14], axis=1) / size
    smile = np.linalg.norm(points[:, 61] - points[:, 291], axis=1) / np.linalg.norm(points[:, 234] - points[:, 454], axis=1)
    lips = sum(np.linalg.norm(points[:, a] - points[:, b], axis=1) for a, b in ((0, 13), (14, 17))) / size
    return Movement(shape, turned, opening, smile, lips / max(1e-6, np.median(lips)), center[:, 0] / size.mean())


def runs(good: np.ndarray, shortest: int = SHORTEST, longest: int = LONGEST) -> list[tuple[int, int]]:
    """Trechos seguidos em que `good` vale, quebrados em pedaços de no máximo `longest`."""
    edges = np.flatnonzero(np.diff(np.concatenate([[False], good, [False]]).astype(int)))
    found = []
    for start, stop in zip(edges[::2], edges[1::2], strict=True):
        step = max(1, (longest - shortest) // 4)
        found += [(int(s), int(min(s + longest, stop))) for s in range(start, max(start + 1, stop - shortest + 1), step)]
    return [(a, b) for a, b in found if b - a >= shortest]


def choose_clip(points: np.ndarray, speaking: np.ndarray, script: dict | None = None) -> tuple[int, int]:
    """O trecho de boca fechada, sem apertar, e cabeça em movimento, para a boca nova entrar limpa.

    `script` diz em que segundos do escaneamento cada coisa foi pedida; o resto da gravação é a reserva."""
    m = movement(points)
    quiet = ~speaking & (m.turned < TURNED)
    rest = np.percentile(m.opening[quiet] if quiet.any() else m.opening, 20) + 0.015
    usual = np.median(m.smile)

    def lively(a: int, b: int) -> float:
        """Movimento por segundo, até o ponto em que passaria a parecer agitação."""
        moved = np.abs(np.diff(m.place[a:b], axis=0)).sum() + np.abs(np.diff(m.shape[a:b], axis=0)).sum(-1).mean(-1).sum()
        return min(1.0, moved / (b - a) * FPS / 0.15)

    def score(run: tuple[int, int]) -> float:
        a, b = run
        smiling = float(np.clip((m.smile[a:b].mean() - usual) / (0.08 * usual), 0, 1))
        return (b - a) / LONGEST + 0.6 * lively(a, b) - 0.4 * smiling

    good = quiet & (m.opening < rest) & (m.lips > PRESSED)
    start, stop = (script or {}).get("falando", (0, 0))
    inside = np.zeros(len(points), bool)
    inside[round(start * FPS) : round(stop * FPS)] = True
    found = runs(good & inside) or runs(good)  # se a pessoa não seguiu o roteiro, a gravação toda
    return max(found, key=score) if found else calmest(m, min(len(points), LONGEST))


def calmest(m: Movement, length: int) -> tuple[int, int]:
    """Sem nenhum trecho calado: a janela em que a boca abre menos e a cabeça menos gira."""
    cost = m.turned + 0.5 * m.opening
    total = np.convolve(cost, np.ones(length), "valid")
    start = int(total.argmin())
    return start, start + length


def choose_views(m: Movement, frames: np.ndarray, count: int = VIEWS) -> list[int]:
    """Quadros de boca fechada que melhor representam as posições de cabeça do trecho."""
    pose = m.shape[frames].reshape(len(frames), -1)
    usable = m.opening[frames] <= np.percentile(m.opening[frames], 40)
    away = lambda a, b: np.sqrt(((a - b) ** 2).reshape(len(a), -1, 2).sum(-1).mean(-1))  # noqa: E731
    candidates = np.flatnonzero(usable)
    first = candidates[away(pose[candidates], pose.mean(0)).argmin()]
    chosen, near = [first], away(pose, pose[first])
    while len(chosen) < count:
        # O próximo é o que mais ajuda o conjunto todo, e não o quadro mais extremo.
        gains = [np.maximum(0, near - away(pose, pose[c])).mean() for c in candidates]
        if max(gains) < 0.0012:
            break
        chosen.append(candidates[int(np.argmax(gains))])
        near = np.minimum(near, away(pose, pose[chosen[-1]]))
    return [int(frames[c]) for c in chosen]


def fit(source: np.ndarray, target: np.ndarray) -> np.ndarray:
    """Transformação afim [2, 3] que leva os pontos da boca de base aos do quadro."""
    ones = np.concatenate([source, np.ones((len(source), 1))], 1)
    return np.linalg.lstsq(ones, target, rcond=None)[0].T


def place(points: np.ndarray, order: list[int], views: list[int]) -> list[list[float]]:
    """Para cada quadro: a posição de cabeça a usar e a transformação de cada uma. Só troca quando compensa."""
    out, current = [], 0
    for index in order:
        target = points[index, STEADY]
        fits, errors = [], []
        for view in views:
            matrix = fit(points[view, STEADY], target)
            moved = points[view, STEADY] @ matrix[:, :2].T + matrix[:, 2]
            fits.append(matrix)
            errors.append(np.sqrt(((moved - target) ** 2).sum(-1).mean()))
        best = int(np.argmin(errors))
        if errors[best] < 0.8 * errors[current] or not out:
            current = best
        out.append([current, *np.round(np.stack(fits), 5).ravel().tolist()])
    return out


def there_and_back(start: int, stop: int) -> list[int]:
    return [*range(start, stop), *range(stop - 2, start, -1)]


# ── as bocas ────────────────────────────────────────────────────────────


def mouth_mask(points: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    """0 a 1: da base do nariz até abaixo do queixo, com borda larga e macia."""
    size = np.linalg.norm(points[10] - points[152])
    down = (points[152] - points[10]) / size
    outline = points[JAW].astype(np.float64)
    center = outline.mean(0)
    outline = center + (outline - center) * 0.9
    # Quando a boca abre, o queixo desce: a máscara acompanha até onde ele chega.
    along = (outline - center) @ down
    outline += np.clip(along, 0, None)[:, None] * 0.55 * down
    nose = points[2] - 0.01 * size * down
    keep = (outline - nose) @ down > 0
    polygon = np.vstack([outline[keep], nose])
    mask = np.zeros(shape, np.uint8)
    cv2.fillPoly(mask, [cv2.convexHull(np.round(polygon).astype(np.int32))], 255)
    return cv2.GaussianBlur(mask, (0, 0), 0.028 * size).astype(np.float32) / 255


def same_light(images: list[np.ndarray], rest: int, original: np.ndarray) -> list[np.ndarray]:
    """Iguala cor e luz das bocas desenhadas às da gravação naquele ponto do rosto."""
    soft = lambda image: cv2.GaussianBlur(image.astype(np.float32), (0, 0), 14)  # noqa: E731
    change = soft(original) - soft(images[rest])
    return [np.clip(image + change, 0, 255).astype(np.uint8) for image in images]


def cut_out(crops: list[np.ndarray], matrix: np.ndarray, mask: np.ndarray) -> tuple[np.ndarray, tuple[int, int]]:
    """Leva os recortes de 512 pontos ao tamanho do quadro. Devolve BGRA e o canto onde entram."""
    ys, xs = np.nonzero(mask > 0.01)
    left, top, right, bottom = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    back = cv2.invertAffineTransform(matrix)
    back[:, 2] -= [left, top]
    alpha = (mask[top:bottom, left:right] * 255).round().astype(np.uint8)
    size = (int(right - left), int(bottom - top))
    images = [np.dstack([cv2.warpAffine(crop, back, size, flags=cv2.INTER_CUBIC), alpha]) for crop in crops]
    return np.stack(images), (int(left), int(top))


def sheet(images: np.ndarray, columns: int = COLUMNS) -> np.ndarray:
    count, height, width, channels = images.shape
    rows = -(-count // columns)
    page = np.zeros((rows * height, columns * width, channels), np.uint8)
    for index, image in enumerate(images):
        y, x = index // columns * height, index % columns * width
        page[y : y + height, x : x + width] = image
    return page


def halfway(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """A posição no meio do caminho: cada ponto anda metade, em vez de uma imagem aparecer por cima da outra."""
    gray = [cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) for image in (a, b)]
    finder = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    ys, xs = np.mgrid[: a.shape[0], : a.shape[1]].astype(np.float32)
    moved = []
    for image, flow in ((a, finder.calc(*gray, None)), (b, finder.calc(*gray[::-1], None))):
        flow = cv2.GaussianBlur(flow, (0, 0), 2) / 2
        moved.append(cv2.remap(image, xs - flow[..., 0], ys - flow[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE))
    return cv2.addWeighted(moved[0], 0.5, moved[1], 0.5, 0)


def finer(values: tuple[float, ...]) -> list[float]:
    """As posições desenhadas e a do meio de cada par."""
    return [round(v, 4) for a, b in itertools.pairwise(values) for v in (a, (a + b) / 2)] + [values[-1]]


def whole_path(crops: list[np.ndarray]) -> list[np.ndarray]:
    """Das posições desenhadas para o caminho todo: linhas de `finer(OPENS)`, colunas de `finer(WIDES)`, e a fileira do "f"."""

    def fill(line: list[np.ndarray]) -> list[np.ndarray]:
        return [image for a, b in itertools.pairwise(line) for image in (a, halfway(a, b))] + [line[-1]]

    wide = len(WIDES)
    rows = [fill(crops[i : i + wide]) for i in range(0, len(crops), wide)]
    *rows, bitten = rows
    columns = [fill(list(column)) for column in zip(*rows, strict=True)]
    return [column[n] for n in range(len(columns[0])) for column in columns] + bitten


def gap_of(crop: np.ndarray) -> float | None:
    """Distância entre os lábios, em alturas de rosto."""
    from . import landmarks

    points = landmarks.detect([crop])[0]
    return None if points is None else float(np.linalg.norm(points[13] - points[14]) / np.linalg.norm(points[10] - points[152]))


def reach(portrait: Portrait, face: Face) -> tuple[float, float]:
    """Quanto o queixo *desta* pessoa precisa descer: lábios grossos ou bem fechados demoram mais a se soltar, e o mesmo
    deslocamento abre muito uma boca grande e quase nada uma pequena."""
    low, high = 0.35, 0.85
    gaps = [gap_of(portrait.draw(face, face.with_mouth(opening, 0.0))) for opening in (low, high)]
    if None in gaps or gaps[1] - gaps[0] < 0.01:
        return 0.0, 1.0
    pace = (gaps[1] - gaps[0]) / (high - low)
    stuck = low - gaps[0] / pace  # a abertura em que os lábios começam a se separar
    return round(float(np.clip(stuck, 0, 0.35)), 3), round(float(np.clip(WIDE_OPEN / pace, 0.7, 1.5)), 3)


def measured(crops: list[np.ndarray]) -> list[float]:
    """Quanto cada linha do caminho abre de verdade a boca *desta* pessoa, na medida de `lips.py`.

    O mesmo deslocamento abre muito uma boca grande e quase nada uma pequena; com a medida, um "á" é um "á" em qualquer rosto."""
    from . import landmarks

    middle = finer(WIDES).index(0.0)
    knots = finer(OPENS)
    for row, points in enumerate(landmarks.detect(crops[middle :: len(finer(WIDES))][: len(knots)])):
        if knots[row] <= 0 or points is None:
            continue
        gap = np.linalg.norm(points[13] - points[14]) / np.linalg.norm(points[10] - points[152])
        knots[row] = round(float(np.clip(gap / WIDE_OPEN, 0.5 * knots[row], 1.5 * knots[row])), 4)
    for row in range(1, len(knots)):
        knots[row] = max(knots[row], round(knots[row - 1] + 0.02, 4))
    return knots


def draw(portrait: Portrait, frame: np.ndarray, points: np.ndarray, done, size: tuple[float, float] | None = None) -> tuple:
    face = portrait.read(frame, points)
    size = size or reach(portrait, face)
    crops = []
    for shape in SHAPES:
        crops.append(portrait.draw(face, face.with_mouth(*shape, size)))
        done()
    crops = whole_path(same_light(crops, REST, face.crop))
    return *cut_out(crops, face.matrix, mouth_mask(points, frame.shape[:2])), measured(crops), size


def eye_mask(points: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    """0 a 1: os dois olhos com as pálpebras, sem chegar à sobrancelha."""
    size = np.linalg.norm(points[10] - points[152])
    mask = np.zeros(shape, np.uint8)
    for ring in EYE_RINGS:
        outline = points[ring].astype(np.float64)
        low, high = outline.min(0), outline.max(0)
        center, reach = (low + high) / 2, (high - low) / 2 + [0.048 * size, 0.034 * size]  # os cílios passam do canto do olho
        cv2.ellipse(mask, np.round(center).astype(int).tolist(), np.round(reach).astype(int).tolist(), 0, 0, 360, 255, -1)
    return cv2.GaussianBlur(mask, (0, 0), 0.012 * size).astype(np.float32) / 255


def draw_eyes(portrait: Portrait, frame: np.ndarray, points: np.ndarray, done) -> tuple[np.ndarray, tuple[int, int]]:
    """Quem tem o olho mais aberto precisa descer mais a pálpebra para fechá-lo: a medida é a desta pessoa."""
    face = portrait.read(frame, points)
    size = np.linalg.norm(points[10] - points[152])
    gap = np.mean([np.linalg.norm(points[a] - points[b]) for a, b in ((159, 145), (386, 374))]) / size
    lid = float(np.clip(gap / EYE_GAP, 0.7, 1.4))
    crops = [portrait.draw(face, face.expression)]
    for eye in range(1, len(manners.EYES)):
        change = GAZES[eye]
        crops.append(portrait.draw(face, face.with_eyes(**{**change, "shut": lid * change.get("shut", 0)})))
        done()
    images, corner = cut_out(same_light(crops, 0, face.crop), face.matrix, eye_mask(points, frame.shape[:2]))
    return images[1:], corner


def head(points: np.ndarray) -> dict:
    """Onde ficam a cabeça, o pescoço e as sobrancelhas, para o rosto acompanhar a fala."""
    size = float(np.linalg.norm(points[10] - points[152]))
    down = (points[152] - points[10]) / size
    where = {
        "center": (points[10] + points[152]) / 2, "neck": points[152] + 0.3 * size * down, "nose": points[4],
        "brows": points[[105, 334]].mean(0), "mouth": points[[13, 14]].mean(0),
        "corners": points[[61, 291]],
    }  # fmt: skip
    return {"size": round(size, 1), **{name: np.round(place, 1).tolist() for name, place in where.items()}}


# ── arquivos ────────────────────────────────────────────────────────────


def write_clip(images: Iterable[np.ndarray], target: Path) -> None:
    images = iter(images)
    first = next(images)
    height, width = first.shape[:2]
    command = [
        tool("ffmpeg"), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}",
        "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "slow",
        "-crf", "22", "-pix_fmt", "yuv420p", "-g", "25", "-movflags", "+faststart",
        # Sem estas marcas o navegador adivinha as cores, e a pele do vídeo sai diferente da boca desenhada.
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", str(target),
    ]  # fmt: skip
    encoder = subprocess.Popen(command, stdin=subprocess.PIPE)
    for image in itertools.chain([first], images):
        encoder.stdin.write(image.tobytes())
    encoder.stdin.close()
    if encoder.wait():
        raise RuntimeError("o FFmpeg não conseguiu montar o vídeo do rosto")


def some_frames(video: Path, wanted: Iterable[int], size: tuple[int, int]) -> Iterator[np.ndarray]:
    """Os quadros pedidos, em ordem crescente, um de cada vez."""
    capture, wanted = cv2.VideoCapture(str(video)), set(wanted)
    try:
        for index in range(max(wanted) + 1):
            if not capture.grab():
                raise RuntimeError("o trecho gravado está incompleto")
            if index in wanted:
                yield cv2.resize(capture.retrieve()[1], size, interpolation=cv2.INTER_AREA)
    finally:
        capture.release()


def read_frames(video: Path, wanted: set[int], size: tuple[int, int]) -> dict[int, np.ndarray]:
    return dict(zip(sorted(wanted), some_frames(video, wanted, size), strict=True))


def when_speaking(video: Path, count: int) -> np.ndarray:
    """Quadros em que se ouve a pessoa falando."""
    import soundfile
    from dhs_speech.vad import speech_segments

    speaking = np.zeros(count, bool)
    with tempfile.TemporaryDirectory() as folder:
        sound = Path(folder) / "som.wav"
        try:
            run_ffmpeg("-i", str(video), "-vn", "-ac", "1", "-ar", "16000", str(sound))
            samples, _ = soundfile.read(sound, dtype="float32")
        except Exception:  # noqa: BLE001 - gravação sem som: a abertura da boca decide
            return speaking
    for start, stop in speech_segments(samples):
        speaking[max(0, int(start * FPS) - 3) : int(stop * FPS) + 4] = True
    return speaking


@dataclass
class Plan:
    """O que vai ser usado da gravação. Fica guardado: se o trabalho for interrompido, continua de onde parou."""

    video: str
    size: tuple[int, int]
    talk: tuple[int, int]
    views: list[int]
    points: np.ndarray

    @property
    def order(self) -> list[int]:
        return there_and_back(*self.talk)


def make_plan(face_dir: Path, tallest: int) -> Plan:
    from . import landmarks

    video, points = face_dir / "video.mp4", None
    looking = lambda p: tell(0.12 * p, "Procurando os seus melhores gestos na gravação")  # noqa: E731
    seen = None
    if video.exists():
        try:
            points, seen = landmarks.follow(video, looking)
        except ValueError:  # quase nenhum quadro com rosto: fica o trecho já conferido
            points = None
    if points is None:
        video = face_dir / "trecho.mp4"
        points = landmarks.track(video, looking)

    capture = cv2.VideoCapture(str(video))
    width, height = (int(capture.get(p)) for p in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT))
    capture.release()
    zoom = min(1.0, tallest / height)
    size = (round(width * zoom) // 2 * 2, round(height * zoom) // 2 * 2)
    points = points * [size[0] / width, size[1] / height]
    script = face_dir / "roteiro.json"
    script = json.loads(script.read_text(encoding="utf-8")) if script.exists() and video.name == "video.mp4" else None
    away = when_speaking(video, len(points))
    if seen is not None:
        away |= ~seen
    talk = choose_clip(points, away, script)
    return Plan(video.name, size, talk, choose_views(movement(points), np.arange(*talk)), points)


def load_plan(face_dir: Path, draft: Path, tallest: int) -> Plan:
    source = (face_dir / "video.mp4").stat() if (face_dir / "video.mp4").exists() else (face_dir / "trecho.mp4").stat()
    key = f"{VERSION}b-{source.st_size}"  # sem a data: o trabalho pausado continua em outra máquina
    path = draft / "plano.json"
    if path.exists():
        saved = json.loads(path.read_text(encoding="utf-8"))
        if saved.pop("key") == key:
            return Plan(**saved, points=np.load(draft / "pontos.npy"))
    shutil.rmtree(draft, ignore_errors=True)
    draft.mkdir(parents=True, exist_ok=True)
    plan = make_plan(face_dir, tallest)
    np.save(draft / "pontos.npy", plan.points)
    saved = {k: v for k, v in vars(plan).items() if k != "points"}
    path.write_text(json.dumps({"key": key, **saved}), encoding="utf-8")
    return plan


def split(video: Path, order: list[int], size: tuple[int, int], target: Path, done=lambda part: None) -> None:
    """Separa a pessoa do fundo no trecho, e grava em `target` o vídeo e o fundo."""
    cutter, behind = layers.Cutter(CUTTER), layers.Backdrop(size[::-1])
    wanted, page = sorted(set(order)), {}
    for index, image in zip(wanted, layers.separate(cutter, some_frames(video, wanted, size), behind), strict=True):
        page[index] = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 98])[1]
        done(len(page) / len(wanted))
    write_clip((cv2.imdecode(page[i], cv2.IMREAD_COLOR) for i in order), target / "parte.mp4")
    if not cv2.imwrite(str(target / "backdrop.webp"), behind.finish(), [cv2.IMWRITE_WEBP_QUALITY, 95]):
        raise RuntimeError("não consegui gravar o fundo")
    (target / "parte.mp4").replace(target / "falando.mp4")  # por último: com ele no lugar, está tudo pronto


def publish(
    face_dir: Path, draft: Path, plan: Plan, parts: list[tuple], eyes: tuple | None = None, moods: tuple | None = None
) -> None:
    high, wide = (max(images.shape[axis] for images, *_ in parts) for axis in (1, 2))
    images = np.concatenate([
        np.pad(p, ((0, 0), (0, high - p.shape[1]), (0, wide - p.shape[2]), (0, 0))) for p, *_ in parts
    ])  # fmt: skip
    building = face_dir / "live.parcial"
    shutil.rmtree(building, ignore_errors=True)
    building.mkdir(parents=True)
    if not cv2.imwrite(str(building / "mouths.webp"), sheet(images), [cv2.IMWRITE_WEBP_QUALITY, 86]):
        raise RuntimeError("não consegui gravar as imagens da boca")
    for name in ("falando.mp4", "backdrop.webp"):
        shutil.copyfile(draft / name, building / name)
    views = plan.views[: len(parts)]
    live = {
        "version": VERSION, "fps": FPS, "width": plan.size[0], "height": plan.size[1], "layers": True,
        "mouth": {"open": parts[0][2], "wide": finer(WIDES), "columns": COLUMNS, "width": wide, "height": high},
        "head": head(plan.points[plan.views[0]]),
        "at": [corner for _, corner, _ in parts],
        "clips": {"falando": {"frames": place(plan.points, plan.order, views)}},
    }  # fmt: skip
    if eyes:
        live["eyes"] = write_eyes(building, *eyes)
    if moods:
        live["expressions"] = write_moods(building, *moods)
    (building / "live.json").write_text(json.dumps(live), encoding="utf-8")
    replace_folder(building, face_dir / "live")


def write_eyes(folder: Path, images: np.ndarray, corner: tuple[int, int]) -> dict:
    if not cv2.imwrite(str(folder / "eyes.webp"), sheet(images, 3), [cv2.IMWRITE_WEBP_QUALITY, 92]):
        raise RuntimeError("não consegui gravar as imagens dos olhos")
    size = {"width": images.shape[2], "height": images.shape[1]}
    return {"look": LOOK, "columns": 3, **size, "count": len(images), "at": corner}


def write_moods(folder: Path, page: np.ndarray, where: dict) -> dict:
    if not cv2.imwrite(str(folder / "expressions.png"), page):  # sem perda: são medidas, e não uma foto
        raise RuntimeError("não consegui gravar as expressões do rosto")
    return where


def complete(live_dir: Path) -> bool:
    """Um rosto já pronto, feito antes das expressões, das camadas ou dos olhos de agora, só precisa deles: leva poucos minutos."""
    file = live_dir / "live.json"
    if not file.exists():
        return False
    live = json.loads(file.read_text(encoding="utf-8"))
    if live.get("version") != VERSION or not live.get("eyes"):
        return False

    def save() -> None:
        fresh = file.with_suffix(".novo")
        fresh.write_text(json.dumps(live), encoding="utf-8")
        fresh.replace(file)

    old_eyes = live["eyes"].get("look") != LOOK
    if old_eyes or not live.get("expressions"):
        from . import landmarks

        frames = live["clips"]["falando"]["frames"]
        still = min(range(len(frames) // 2 + 1), key=lambda i: np.abs(np.subtract(frames[i][1:7], [1, 0, 0, 0, 1, 0])).max())
        wide, high = live["width"], live["height"]
        tall = high * 3 // 2 if live.get("layers") else high  # embaixo da pessoa vem o recorte dela
        frame = read_frames(live_dir / "falando.mp4", {still}, (wide, tall))[still][:high]
        if (points := landmarks.detect([frame])[0]) is None:
            return False
        portrait = Portrait(MODELS)
        if old_eyes:
            live["eyes"] = write_eyes(live_dir, *draw_eyes(portrait, frame, points[:, :2], lambda: None))
        if not live.get("expressions"):
            live["expressions"] = write_moods(live_dir, *expressions.draw(portrait, frame, points[:, :2]))
        save()
    if not live.get("layers"):
        # Numa pasta nova, trocada de uma vez: vídeo novo com descrição antiga mostraria o recorte na tela.
        building = live_dir.with_name("live.parcial")
        shutil.rmtree(building, ignore_errors=True)
        shutil.copytree(live_dir, building)
        (building / "ouvindo.mp4").unlink(missing_ok=True)  # os rostos antigos tinham um segundo trecho
        order = there_and_back(0, len(live["clips"]["falando"]["frames"]) // 2 + 1)
        split(live_dir / "falando.mp4", order, (live["width"], live["height"]), building,
              lambda part: tell(0.1 + 0.85 * part, "Separando você do fundo"))  # fmt: skip
        live["clips"] = {"falando": {"frames": live["clips"]["falando"]["frames"]}}
        live.pop("reactions", None)
        live["layers"] = True
        (building / "live.json").write_text(json.dumps(live), encoding="utf-8")
        replace_folder(building, live_dir)
    return True


def replace_folder(new: Path, target: Path) -> None:
    """No Windows, uma pasta com arquivo aberto por outro programa não sai na hora: espera um pouco."""
    for attempt in range(20):
        try:
            if target.exists():
                shutil.rmtree(target)
            new.rename(target)
            return
        except OSError:
            if attempt == 19:
                raise
            time.sleep(0.5)


def prepare(face_dir: Path, tallest: int = 720, front_only: bool = False) -> None:
    """Com a primeira posição de cabeça já dá para conversar; as outras entram depois e só refinam."""
    draft = face_dir / "rascunho"
    if not draft.exists() and complete(face_dir / "live"):
        report(stage="concluido", progress=1.0, frames=1)
        return
    plan = load_plan(face_dir, draft, tallest)
    if front_only:
        plan.views = plan.views[:1]
    todo = [n for n in range(len(plan.views)) if not (draft / f"vista{n}.npz").exists()]
    if not (draft / "falando.mp4").exists():
        tell(DRAWING[0] - CUTTING, "Separando você do fundo")
        split(face_dir / plan.video, plan.order, plan.size, draft,
              lambda part: tell(DRAWING[0] - CUTTING * (1 - part), "Separando você do fundo"))  # fmt: skip

    def parts(count: int) -> list[tuple]:
        found = []
        for n in range(count):
            with np.load(draft / f"vista{n}.npz") as view:
                found.append((view["images"], tuple(map(int, view["corner"])), view["open"].tolist()))
        return found

    def eyes() -> tuple | None:
        if not (draft / "olhos.npz").exists():
            return None
        with np.load(draft / "olhos.npz") as saved:
            return saved["images"], tuple(map(int, saved["corner"]))

    def moods() -> tuple | None:
        if not (draft / "expressoes.npz").exists():
            return None
        with np.load(draft / "expressoes.npz") as saved:
            return saved["page"], json.loads(str(saved["where"]))

    if todo or not moods():
        tell(DRAWING[0] + DRAWING[1] * (len(plan.views) - len(todo)) / len(plan.views), "Carregando o desenhista da boca")
        portrait = Portrait(MODELS)

    def look() -> None:
        """Olhos e expressões entram depois da primeira posição da cabeça: já dá para conversar enquanto são desenhados."""
        tell(DRAWING[0] + DRAWING[1] / len(plan.views), "Desenhando as suas piscadas e as suas expressões")
        frame = read_frames(face_dir / plan.video, {plan.views[0]}, plan.size)[plan.views[0]]
        points = plan.points[plan.views[0]]
        if not eyes():
            images, corner = draw_eyes(portrait, frame, points, lambda: None)
            np.savez(draft / "parte.npz", images=images, corner=corner)
            (draft / "parte.npz").replace(draft / "olhos.npz")
        page, where = expressions.draw(portrait, frame, points)
        np.savez(draft / "parte.npz", page=page, where=json.dumps(where))
        (draft / "parte.npz").replace(draft / "expressoes.npz")

    for n in todo:
        if n and not moods():
            look()
            publish(face_dir, draft, plan, parts(n), eyes(), moods())
        moments = [time.monotonic()]

        ready = len(plan.views) - len(todo) + todo.index(n)  # a conta é do rosto inteiro, e não desta posição da cabeça

        def drawn(moments=moments, ready=ready) -> None:
            moments.append(time.monotonic())
            done, recent = len(moments) - 1, moments[-7:]
            # Só o ritmo de agora: no começo a voz também usa o processador, e a conta sairia pessimista.
            # Com a primeira posição da cabeça já dá para conversar; é esse tempo que interessa a quem espera.
            views = 1 if ready == 0 else len(plan.views) - ready
            left = (recent[-1] - recent[0]) / (len(recent) - 1) * (len(SHAPES) * views - done)
            what = "dá para testar em" if ready == 0 else "falta"
            wait = f", {what} cerca de {round(left / 60)} min" if left >= 90 and done >= 6 else ""
            tell(DRAWING[0] + DRAWING[1] * (ready + done / len(SHAPES)) / len(plan.views), f"Desenhando a sua boca falando{wait}")

        frame = read_frames(face_dir / plan.video, {plan.views[n]}, plan.size)[plan.views[n]]
        size = None  # a medida da pessoa sai da primeira posição e vale para as outras
        if n:
            with np.load(draft / "vista0.npz") as first:
                size = tuple(first["reach"].tolist())
        images, corner, opening, size = draw(portrait, frame, plan.points[plan.views[n]], drawn, size)
        np.savez(draft / "parte.npz", images=images, corner=corner, open=opening, reach=size)
        (draft / "parte.npz").replace(draft / f"vista{n}.npz")
        if n == 0 and len(plan.views) > 1:
            publish(face_dir, draft, plan, parts(1))
            report(stage="conversa", frames=len(plan.order))
    if not moods():
        look()
    tell(0.95, "Montando o rosto da conversa")
    publish(face_dir, draft, plan, parts(len(plan.views)), eyes(), moods())
    shutil.rmtree(draft, ignore_errors=True)
    report(stage="concluido", progress=1.0, frames=len(plan.order))


def be_gentle() -> None:
    """A voz e a conversa passam na frente: o desenho usa o que sobra do processador."""
    try:
        if os.name == "nt":
            import ctypes

            kernel = ctypes.windll.kernel32
            kernel.GetCurrentProcess.restype = ctypes.c_void_p
            kernel.SetPriorityClass(ctypes.c_void_p(kernel.GetCurrentProcess()), 0x4000)  # abaixo do normal
        else:
            os.nice(10)
    except OSError:
        pass


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--face-dir", type=Path, required=True)
    parser.add_argument("--so-frente", action="store_true", help="pouca memória: só a primeira posição de cabeça")
    args = parser.parse_args()
    sys.stdout = sys.stderr
    be_gentle()
    try:
        os.chdir(args.face_dir)  # o OpenCV não grava em pastas com acento no Windows
        prepare(Path("."), front_only=args.so_frente)
        return 0
    except Exception as error:  # noqa: BLE001 - vira status "falha" na interface
        import traceback

        traceback.print_exc()
        report(stage="falha", error=str(error))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
