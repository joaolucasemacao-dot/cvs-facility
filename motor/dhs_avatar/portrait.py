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
# Como o rosto de gente se mexe quando fala, em milésimos: o que cada ponto faz quando a boca abre, quando abre muito, e quando os
# lábios esticam ou arredondam. Medido em `train_mouth.py` no movimento que o Ditto aprendeu de pessoas reais falando, e não
# desenhado à mão: o lábio de cima sobe, os cantos e as bochechas acompanham o queixo, e o "u" arredonda sem virar beijo.
MOVING = [3, 6, 7, 12, 14, 17, 19, 20]
# fmt: off
LEARNED = np.array([
    [(10, -4.7, 0), (-1.9, -0.5, -0.1), (-10, -4.7, 0), (0, -0.2, 0.1), (0, -2, -0.2), (0, 0.5, -5.8), (0, 46, 0), (0, -9.6, -8.6)],  # abrir
    [(-4.7, 1.6, 0), (1.3, 0.3, 0), (4.7, 1.6, 0), (0, 0.2, 0), (0, -2.1, 0), (0, -1.9, 4.2), (0, 0, 0), (0, 3.3, 1.7)],  # abrir muito
    [(-0.5, -0.8, 0), (0.1, -0.1, 0), (0.5, -0.8, 0), (0, 0, 0), (0, -2.6, 0), (0, 0.5, 1.6), (0, 0, 0), (0, -2.5, -3.3)],  # a largura
    [(-0.5, 1.5, 0), (0, 0.2, 0), (0.5, 1.5, 0), (0, -0.1, 0), (0, -0.5, 0), (0, -1, 0.2), (0, 0, 0), (0, -1.8, 0.7)],  # a largura da boca aberta
]) / 1000
# fmt: on
POUT = 0.0065  # quanto os lábios avançam num "u", além do que a média mostra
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
        """A mesma pessoa com a boca noutra posição, nas medidas de `lips.py`.

        O rosto inteiro acompanha, como em `LEARNED`. No "f" o lábio de baixo entra por trás dos dentes de cima (`bitten`).
        `reach` é a medida desta pessoa: quanto o queixo desce antes de os lábios se soltarem, e o ritmo daí em diante."""
        expression = self.expression.copy()
        slack, pull = reach
        wide = max(0.0, opening)
        drop = slack * min(1.0, wide / 0.1) + pull * wide
        round_or_wide, pucker = 0.5 * width * (1 - 0.6 * bitten), max(0.0, -width) * (1 - bitten)
        parts = [drop, drop * drop, round_or_wide, round_or_wide * drop]
        expression[MOVING] += np.tensordot(parts, LEARNED, 1)
        # A média de muitas falas apaga a ponta do "u": os lábios vêm um pouco mais para a frente, e o queixo desce menos.
        expression[17, 2] -= POUT * pucker
        expression[20, 2] += 0.6 * POUT * pucker * min(1.0, wide / 0.3)
        expression[14, 1] += 0.9 * POUT * pucker
        expression[19, 1] -= 0.2 * JAW_DROP * drop * pucker
        expression[19, 1] += 0.018 * min(0.0, opening) + JAW_DROP * bitten * (0.05 + 0.5 * slack)
        expression[17, 2] += 0.011 * bitten
        expression[20, 1] -= 0.006 * bitten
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
