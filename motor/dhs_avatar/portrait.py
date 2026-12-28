"""Redesenha o rosto da pessoa com outra posição de boca, nítido e na mesma luz.

Usa as redes do LivePortrait (MIT) na versão ONNX do Ditto (Apache-2.0). A foto de partida é sempre um quadro da
gravação: pele, barba, olhos e cabelo são os da pessoa. Só os pontos da boca e do queixo mudam.
"""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

SIZE = 512
JAW_DROP = 0.046  # quanto o queixo desce em um "á", nos pontos do rosto
MOUTH_OF_SMILE = (0.32, 1.0)  # abertura e largura da boca de quem sorri mostrando os dentes, nas medidas de `lips.py`
# Contorno que define o enquadramento: sobrancelhas, laterais e queixo.
OUTLINE = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 234, 93, 132, 58, 172, 136, 149, 152, 378, 365, 397, 288, 361, 323, 454]
EYES, MOUTH = [33, 133, 362, 263], [61, 291]
MODELS = {
    "look": "appearance_extractor.onnx",
    "motion": "motion_extractor.onnx",
    "stitch": "stitch_network.onnx",
    "warp": "warp_network_ori.onnx",
    "paint": "decoder.onnx",
}


def framing(points: np.ndarray, scale: float = 2.3, up: float = 0.125) -> np.ndarray:
    """Matriz [2, 3] do quadro inteiro para o recorte de 512 pontos, com o rosto em pé e centralizado."""
    eyes, mouth = points[EYES].mean(0), points[MOUTH].mean(0)
    down = (mouth - eyes) / np.linalg.norm(mouth - eyes)
    right = np.array([down[1], -down[0]])
    turn = np.stack([right, down])
    seen = points[OUTLINE] @ turn.T
    low, high = seen.min(0), seen.max(0)
    size = (high - low).max() * scale
    center = (low + high) / 2 - [0, up * size]
    zoom = SIZE / size
    return np.column_stack([turn * zoom, SIZE / 2 - center * zoom])


def degrees(bins: np.ndarray) -> float:
    weight = np.exp(bins - bins.max())
    return float((weight / weight.sum() * np.arange(66)).sum() * 3 - 97.5)


def rotation(pitch: float, yaw: float, roll: float) -> np.ndarray:
    x, y, z = np.radians([pitch, yaw, roll])
    turn_x = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    turn_y = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    turn_z = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
    return (turn_z @ turn_y @ turn_x).T


class Portrait:
    def __init__(self, folder: Path, threads: int = 0):
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        options.log_severity_level = 3
        options.enable_cpu_mem_arena = False  # devolve a memória entre uma imagem e outra
        gpu = [p for p in ("CUDAExecutionProvider",) if p in onnxruntime.get_available_providers()]
        for name, file in MODELS.items():
            session = onnxruntime.InferenceSession(str(folder / file), options, providers=[*gpu, "CPUExecutionProvider"])
            setattr(self, name, session)

    def read(self, frame: np.ndarray, points: np.ndarray) -> Face:
        matrix = framing(points)
        crop = cv2.warpAffine(frame, matrix, (SIZE, SIZE), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
        small = cv2.cvtColor(cv2.resize(crop, (256, 256), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
        image = (small.astype(np.float32) / 255).transpose(2, 0, 1)[None]
        pitch, yaw, roll, shift, expression, scale, keys = self.motion.run(None, {"image": image})
        return Face(
            crop, matrix, self.look.run(None, {"image": image})[0],
            np.array([degrees(pitch[0]), degrees(yaw[0]), degrees(roll[0])]),
            shift[0], expression.reshape(21, 3), float(scale.ravel()[0]), keys.reshape(21, 3),
        )  # fmt: skip

    def draw(self, face: Face, expression: np.ndarray) -> np.ndarray:
        """O recorte [512, 512, 3] BGR com outra expressão, na mesma posição de cabeça."""
        source, target = face.place(face.expression), face.place(expression)
        target = self.stitch.run(None, {"kp_source": source, "kp_driving": target})[0]
        volume = self.warp.run(None, {"feature_3d": face.look, "kp_source": source, "kp_driving": target})[0]
        image = self.paint.run(None, {"feature": volume})[0][0].transpose(1, 2, 0)
        return cv2.cvtColor((image.clip(0, 1) * 255).round().astype(np.uint8), cv2.COLOR_RGB2BGR)


class Face:
    def __init__(self, crop, matrix, look, angles, shift, expression, scale, keys):
        self.crop, self.matrix, self.look, self.angles = crop, matrix, look, angles
        self.shift, self.expression, self.scale, self.keys = shift, expression, scale, keys

    def place(self, expression: np.ndarray) -> np.ndarray:
        points = (self.keys @ rotation(*self.angles) + expression) * self.scale
        points[:, :2] += self.shift[:2]
        return points[None].astype(np.float32)

    def with_mouth(
        self, opening: float, width: float, bitten: float = 0.0, reach: tuple[float, float] = (0.0, 1.0)
    ) -> np.ndarray:
        """A mesma pessoa com a boca noutra posição, nas medidas de `lips.py`. O resto do rosto fica como está.

        Cada parte da boca anda por si, como na fala: o queixo (19), o lábio de baixo (17), o de cima (20), os cantos (14) e
        as bochechas (3 e 7). No "i" o lábio de baixo desce e mostra os dentes; no "u" os dois vão para a frente em bico; no
        "f" o de baixo entra por trás dos dentes de cima (`bitten`).
        `reach` é a medida desta pessoa: quanto o queixo desce antes de os lábios se soltarem, e o ritmo daí em diante."""
        expression = self.expression.copy()
        slack, pull = reach
        spread, pucker, wide = max(0.0, width), max(0.0, -width), max(0.0, opening)
        parted = min(1.0, wide / 0.3)  # quanto os lábios já se soltaram um do outro
        drop = slack * min(1.0, wide / 0.1) + pull * wide
        jaw = JAW_DROP * drop * (1 - 0.25 * min(1.0, pucker)) + 0.018 * min(0.0, opening)
        expression[19] += [0, jaw, 0.1 * jaw]
        teeth = 0.01 * parted * (0.35 + 0.65 * spread) * (1 - min(1.0, pucker))
        expression[17] += [0, teeth - 0.004 * wide, -0.0135 * pucker]
        expression[20] += [0, -0.0045 * wide - 0.004 * spread * parted, 0.0085 * pucker * parted - 0.005 * spread]
        expression[14, 1] += 0.012 * pucker - 0.006 * spread
        expression[[3, 7], 1] -= 0.005 * pucker
        expression[17, 2] += 0.011 * bitten
        expression[20, 1] -= 0.006 * bitten
        expression[19, 1] += JAW_DROP * bitten * (0.1 + 0.5 * slack)
        return expression

    def with_eyes(self, shut: float = 0.0, right: float = 0.0, up: float = 0.0, smiling: float = 0.0) -> np.ndarray:
        """A mesma pessoa com os olhos noutra posição. `shut`: 1 fecha a pálpebra. `right` e `up`: para onde ela olha, de -1 a 1.

        Os pontos são os do LivePortrait: 11 e 15 as pálpebras de cima com a íris, 13 e 16 as de baixo."""
        expression = self.expression.copy()
        near, far = (0.007, 0.01) if right > 0 else (0.01, 0.007)
        expression[11] += [near * right, 0.0195 * shut - 0.005 * up, 0]
        expression[15] += [far * right, 0.0195 * shut - 0.005 * up, 0]
        lower = 0.0058 * shut + 0.0015 * up + 0.0028 * smiling
        expression[[13, 16], 1] -= lower
        return expression
