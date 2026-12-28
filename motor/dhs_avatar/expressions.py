"""As expressões do rosto inteiro: sorriso largo, surpresa, preocupação e atenção, feitas do rosto da própria pessoa.

Na criação, a rede desenha a pessoa com cada expressão e aqui se mede como cada ponto da pele andou e onde nasceu
sombra ou dobra. Ao vivo não há rede nenhuma: o rosto da gravação é deslocado por esse mapa, com a força que o momento
pede. Por isso a expressão cresce e some aos poucos, se mistura com outra, vale em qualquer posição da cabeça e
continua enquanto a boca fala.
"""
from __future__ import annotations

import cv2
import numpy as np

from .portrait import MOUTH_OF_SMILE

LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
EYE_RINGS = (
    [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
)
# A ordem dos mapas na folha. Os dois primeiros números de um gesto que os usam são `smile` e `brow` de `manners.py`:
# sorriso positivo, sobrancelha positiva, sorriso negativo, sobrancelha negativa.
NAMES = ("sorriso", "surpresa", "preocupacao", "atencao")
SIDE = 192  # pontos de cada mapa
AREA = 0.85  # metade do lado do mapa, em alturas de rosto
REACH = 0.1  # maior deslocamento que cabe no mapa, em alturas de rosto
# Entre o desenho e o movimento medido a expressão perde um pouco de força; estes números a devolvem.
GAIN = {"sorriso": 1.0, "surpresa": 1.05, "preocupacao": 1.35, "atencao": 1.2}
SHADE = 0.4  # maior mudança de luz
# Os pontos do LivePortrait: 1 e 2 a testa e as sobrancelhas, 3 e 7 as bochechas, 11 e 15 as pálpebras de cima,
# 13 e 16 as de baixo, 14 os cantos da boca, 17 e 20 os lábios. (ponto, eixo, quanto)
RECIPES = {
    "sorriso": [(14, 1, -0.03), (20, 1, -0.008), (17, 1, 0.006), (3, 1, -0.007), (7, 1, -0.007), (13, 1, -0.0045),
                (16, 1, -0.0045), (2, 1, -0.005)],
    "surpresa": [(2, 1, -0.019), (1, 1, 0.01), (11, 1, -0.006), (15, 1, -0.006)],
    "preocupacao": [(1, 0, 0.024), (1, 1, 0.006), (14, 1, 0.014), (13, 1, -0.002), (16, 1, -0.002)],
    "atencao": [(2, 1, 0.014), (1, 1, -0.004), (13, 1, -0.0035), (16, 1, -0.0035)],
}  # fmt: skip


def change(expression: np.ndarray, name: str) -> np.ndarray:
    out = expression.copy()
    for point, axis, much in RECIPES[name]:
        out[point, axis] += much
    return out


def guess(after: np.ndarray, before: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    """O caminho aproximado de volta, pelos pontos do rosto: numa sobrancelha que sobe muito, só a imagem engana."""
    ys, xs = np.mgrid[: shape[0] : 8, : shape[1] : 8].astype(np.float32)
    grid = np.stack([xs, ys], -1).reshape(-1, 2)
    reach = 0.035 * np.linalg.norm(after[10] - after[152])
    square = ((grid[:, None] - after[None]) ** 2).sum(-1)
    weight = np.exp(-square / (2 * reach**2)) + 1e-9
    path = weight @ (before - after) / weight.sum(1, keepdims=True)
    path *= np.clip(weight.sum(1, keepdims=True), 0, 1)  # longe do rosto nada anda
    return cv2.resize(path.reshape(*xs.shape, 2).astype(np.float32), shape[::-1], interpolation=cv2.INTER_CUBIC)


def bring(image: np.ndarray, path: np.ndarray) -> np.ndarray:
    ys, xs = np.mgrid[: image.shape[0], : image.shape[1]].astype(np.float32)
    return cv2.remap(image, xs + path[..., 0], ys + path[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def measure(before: np.ndarray, after: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Para cada ponto da imagem com expressão: quanto ele andou desde a imagem parada, e quanto a luz mudou ali."""
    from . import landmarks

    points = [found[:, :2] if found is not None else None for found in landmarks.detect([after, before])]
    gray = [cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) for image in (after, before)]
    path = np.zeros((*gray[0].shape, 2), np.float32)
    if all(p is not None for p in points):
        path = guess(*points, gray[0].shape)
    finder = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    finder.setFinestScale(0)
    rest = finder.calc(gray[0], bring(gray[1], path), None)
    rest = cv2.GaussianBlur(rest, (0, 0), 4)
    path = cv2.GaussianBlur(rest + bring(path, rest), (0, 0), 2)
    soft = [cv2.GaussianBlur(image.astype(np.float32), (0, 0), 2.5) + 20 for image in (gray[0], bring(gray[1], path))]
    light = np.minimum(soft[0] / soft[1] - 1, 0.03)  # dobra escurece; clarear demais uma dobra mudaria a cor dela
    if points[0] is not None:  # dentes, lábios e olhos já são desenhados à parte: aqui entra só a luz da pele
        inside = np.zeros(gray[0].shape, np.uint8)
        for ring in (LIPS, *EYE_RINGS):
            cv2.fillPoly(inside, [cv2.convexHull(np.round(points[0][ring]).astype(np.int32))], 255)
        inside = cv2.GaussianBlur(cv2.dilate(inside, np.ones((9, 9), np.uint8)), (0, 0), 4)
        light *= 1 - inside.astype(np.float32) / 255
    return -path, light


def draw(portrait, frame: np.ndarray, points: np.ndarray, done=lambda: None) -> tuple[np.ndarray, dict]:
    """A folha com os mapas lado a lado: vermelho e verde são o caminho para o lado e para baixo; azul, a luz."""
    face = portrait.read(frame, points)
    # Quem sorri de verdade mostra os dentes: eles vêm da folha de bocas, e o mapa leva essa boca até a do sorriso.
    smiling = face.with_mouth(0.15, 0.5)
    still = portrait.draw(face, face.expression)
    size = float(np.linalg.norm(points[10] - points[152]))
    center = (points[10] + points[152]) / 2
    corner = center - AREA * size
    step = 2 * AREA * size / SIDE
    ys, xs = np.mgrid[:SIDE, :SIDE].astype(np.float32)
    place = np.stack([xs + 0.5, ys + 0.5], -1) * step + corner
    there = (place @ face.matrix[:, :2].T + face.matrix[:, 2]).astype(np.float32)
    back = np.linalg.inv(face.matrix[:, :2])
    down = (points[152] - points[10]) / size
    away = place - center
    far = np.hypot(away @ [down[1], -down[0]] / 0.6, away @ down / 0.66) / size
    keep = np.clip((1.12 - far) / 0.32, 0, 1)
    keep = keep * keep * (3 - 2 * keep)
    cells = []
    for name in NAMES:
        smile = name == "sorriso"
        before = portrait.draw(face, face.with_mouth(*MOUTH_OF_SMILE)) if smile else still
        path, light = measure(before, portrait.draw(face, change(smiling if smile else face.expression, name)))
        path = cv2.remap(path, there, None, cv2.INTER_AREA) @ back.T / size * keep[..., None]
        light = cv2.remap(light, there, None, cv2.INTER_AREA) * keep
        cell = np.dstack([light / SHADE, path[..., 1] / REACH, path[..., 0] / REACH])  # BGR
        cells.append(np.round((cell * GAIN[name]).clip(-1, 1) * 127 + 128).astype(np.uint8))
        done()
    where = {"at": np.round(corner, 2).tolist(), "step": round(step, 4), "side": SIDE}
    return np.hstack(cells), {**where, "reach": round(REACH * size, 3), "shade": SHADE}
