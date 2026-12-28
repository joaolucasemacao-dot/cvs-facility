"""A pessoa numa camada e o fundo noutra: ela se move inteira, e atrás dela nada entorta.

Na criação, uma rede (MODNet, Apache-2.0) separa a pessoa do fundo em cada quadro da gravação, fio por fio do cabelo. O
fundo é montado de tudo o que apareceu atrás dela ao longo dos segundos; o pedaço que ela nunca descobriu é completado
pelo que está em volta. Ao vivo não há rede: a pessoa é desenhada por cima do fundo parado.

Cada quadro do trecho passa a ter a altura e meia: em cima a pessoa, com a cor dela continuada para fora do contorno
(nada do fundo antigo vai junto na borda), e embaixo, à esquerda, o recorte em meia resolução.
"""
from __future__ import annotations

import itertools
from collections.abc import Iterable, Iterator
from pathlib import Path

import cv2
import numpy as np

TALL = 512  # altura em que a rede olha a imagem
STEADY = 0.9  # quanto do recorte vem do próprio quadro; o resto, dos vizinhos, tira o tremor da borda


class Cutter:
    def __init__(self, model: Path, threads: int = 0):
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        self.net = onnxruntime.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])

    def __call__(self, image: np.ndarray) -> np.ndarray:
        """0 a 1: quanto de cada ponto é a pessoa."""
        height, width = image.shape[:2]
        zoom = TALL / min(height, width)
        size = [max(32, round(side * zoom / 32) * 32) for side in (width, height)]
        small = cv2.resize(image, size, interpolation=cv2.INTER_AREA)[..., ::-1].astype(np.float32) / 127.5 - 1
        alpha = self.net.run(None, {"input": small.transpose(2, 0, 1)[None]})[0][0, 0]
        alpha = cv2.resize(alpha, (width, height), interpolation=cv2.INTER_LINEAR)
        return only_person(np.clip((alpha - 0.04) / 0.92, 0, 1))


def only_person(alpha: np.ndarray) -> np.ndarray:
    """Fica o maior pedaço inteiro; uma cadeira ou um quadro na parede não vão junto."""
    count, label, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.1).astype(np.uint8))
    if count < 3:
        return alpha
    biggest = 1 + int(stats[1:, cv2.CC_STAT_AREA].argmax())
    near = cv2.dilate((label == biggest).astype(np.uint8), np.ones((9, 9), np.uint8))
    return alpha * near


def soft(image: np.ndarray, radius: int) -> np.ndarray:
    return cv2.blur(image, (radius, radius), borderType=cv2.BORDER_REPLICATE)


def pure(image: np.ndarray, alpha: np.ndarray, reach: int) -> tuple[np.ndarray, np.ndarray]:
    """A cor da pessoa e a do fundo em cada ponto da borda, onde a câmera viu as duas misturadas."""
    mixed, a = image.astype(np.float32), alpha[..., None]
    front = back = mixed
    for radius in (reach, max(3, reach // 12)):
        weight = soft(alpha, radius)[..., None]
        near_front = soft(front * a, radius) / (weight + 1e-4)
        near_back = soft(back * (1 - a), radius) / (1 - weight + 1e-4)
        front = np.clip(near_front + a * (mixed - a * near_front - (1 - a) * near_back), 0, 255)
        back = near_back
    return front, back


def spread(image: np.ndarray, known: np.ndarray) -> np.ndarray:
    """Completa o que falta com o que está em volta: de longe para perto, sem emenda."""
    weight = known.astype(np.float32)
    levels = [(image.astype(np.float32) * weight[..., None], weight)]
    while min(levels[-1][1].shape) > 2:
        color, weight = levels[-1]
        size = tuple(max(1, (side + 1) // 2) for side in weight.shape[::-1])
        levels.append(tuple(cv2.resize(part, size, interpolation=cv2.INTER_AREA) for part in (color, weight)))
    color, weight = levels[-1]
    filled = color / np.maximum(weight, 1e-4)[..., None]
    for color, weight in levels[-2::-1]:
        size = weight.shape[::-1]
        below = cv2.resize(filled, size, interpolation=cv2.INTER_CUBIC)
        part = np.clip(weight, 0, 1)[..., None]
        filled = color + below * (1 - part)
    return filled


class Backdrop:
    """O fundo sem a pessoa, juntado quadro a quadro."""

    def __init__(self, shape: tuple[int, int]):
        self.color, self.seen = np.zeros((*shape, 3), np.float32), np.zeros(shape, np.float32)

    def add(self, image: np.ndarray, alpha: np.ndarray) -> None:
        free = 1 - cv2.dilate((alpha > 0.015).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(np.float32)
        self.color += image * free[..., None]
        self.seen += free

    def finish(self) -> np.ndarray:
        known = self.seen > 2
        average = self.color / np.maximum(self.seen, 1)[..., None]
        if known.any() and not known.all():
            # Janelas, mesas e postes continuam em linha reta atrás dela, em vez de virar uma mancha.
            size = tuple(max(16, round(side * TALL * 0.7 / min(known.shape))) for side in known.shape[::-1])
            small = cv2.resize(np.round(average).astype(np.uint8), size, interpolation=cv2.INTER_AREA)
            hole = cv2.resize(1 - known.astype(np.float32), size, interpolation=cv2.INTER_AREA) > 0
            small = cv2.inpaint(small, cv2.dilate(hole.astype(np.uint8), np.ones((3, 3), np.uint8)), 3, cv2.INPAINT_NS)
            behind = cv2.resize(small, known.shape[::-1], interpolation=cv2.INTER_CUBIC)
            average = np.where(known[..., None], average, behind)
        whole = average
        # Na emenda entre o que foi visto e o que foi completado, uma passagem macia.
        edge = cv2.GaussianBlur(cv2.erode(known.astype(np.float32), np.ones((5, 5), np.uint8)), (0, 0), 3)[..., None]
        whole = whole * edge + cv2.GaussianBlur(whole, (0, 0), 2) * (1 - edge)
        return np.round(np.clip(whole, 0, 255)).astype(np.uint8)


def pack(image: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """O quadro de altura e meia que vai no vídeo."""
    height, width = alpha.shape
    front, _ = pure(image, alpha, max(5, height // 12))
    front = np.where((alpha > 0.02)[..., None], front, spread(front, alpha > 0.02))  # a cor da borda continua para fora
    page = np.zeros((height * 3 // 2, width, 3), np.uint8)
    page[:height] = np.round(front)
    small = cv2.resize(alpha, (width // 2, height // 2), interpolation=cv2.INTER_AREA)
    page[height:, : width // 2] = np.round(255 * small)[..., None]
    return page


def separate(cutter: Cutter, frames: Iterable[np.ndarray], backdrop: Backdrop) -> Iterator[np.ndarray]:
    """Os quadros seguidos de um trecho, já com altura e meia, um de cada vez: um trecho inteiro aberto não cabe em
    computador de pouca memória. Vai juntando o fundo em `backdrop`."""
    before = here = None
    for frame in itertools.chain(frames, [None]):
        after = None
        if frame is not None:
            after = (frame, cutter(frame))
            backdrop.add(*after)
        if here:
            image, alpha = here
            around = ((before or here)[1] + (after or here)[1]) / 2
            yield pack(image, STEADY * alpha + (1 - STEADY) * around)
        before, here = here, after
