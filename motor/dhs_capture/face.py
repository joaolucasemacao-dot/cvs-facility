"""Leitura do rosto: quantas pessoas, posição, pose, luz e nitidez."""
from __future__ import annotations

import os
import importlib.util
import sys
import threading
import types
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

MODELS = Path(os.environ.get("GEMEO_MODELOS") or Path(__file__).resolve().parents[1] / "modelos") / "capture"


@dataclass
class FaceReading:
    faces: int
    box: tuple[float, float, float, float] | None = None  # x, y, largura, altura (0..1)
    yaw: float = 0.0
    pitch: float = 0.0
    roll: float = 0.0
    mouth_open: float = 0.0
    mouth: tuple[float, ...] = ()  # todos os movimentos da boca, para saber se a pessoa está falando
    smile: float = 0.0
    blink: float = 0.0
    brightness: float = 0.0
    side_light: float = 0.0
    sharpness: float = 0.0
    score: int = 0
    hints: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return asdict(self)


def _without_drawing() -> None:
    """O MediaPipe importa o Matplotlib só para desenhar pontos na tela, o que o estúdio não faz. Sem ele, 100 MB a menos."""
    if "matplotlib" not in sys.modules and importlib.util.find_spec("matplotlib") is None:
        for name in ("matplotlib", "matplotlib.pyplot"):
            sys.modules.setdefault(name, types.ModuleType(name))


def create_landmarker(video: bool = False, faces: int = 1):
    _without_drawing()
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    options = vision.FaceLandmarkerOptions(
        # Lido em memória: o MediaPipe falha com caminhos acentuados no Windows.
        base_options=BaseOptions(model_asset_buffer=(MODELS / "face_landmarker.task").read_bytes()),
        running_mode=vision.RunningMode.VIDEO if video else vision.RunningMode.IMAGE,
        num_faces=faces,
        output_face_blendshapes=True,
        output_facial_transformation_matrixes=True,
    )
    return vision.FaceLandmarker.create_from_options(options), mp


class FaceAnalyzer:
    """YuNet conta as pessoas; MediaPipe mede a pose e as expressões."""

    def __init__(self) -> None:
        model = np.fromfile(MODELS / "face_detection_yunet_2023mar.onnx", np.uint8)
        self._yunet = cv2.FaceDetectorYN.create("onnx", model, np.empty(0, np.uint8), (320, 320), 0.75)
        self._landmarker, self._mp = create_landmarker()
        self._lock = threading.Lock()

    def close(self) -> None:
        self._landmarker.close()

    def count_faces(self, frame: np.ndarray) -> list[np.ndarray]:
        height, width = frame.shape[:2]
        scale = 480 / max(height, width)
        small = cv2.resize(frame, None, fx=scale, fy=scale) if scale < 1 else frame
        self._yunet.setInputSize((small.shape[1], small.shape[0]))
        _, faces = self._yunet.detect(small)
        if faces is None:
            return []
        ratio = 1 / scale if scale < 1 else 1.0
        boxes = [face[:4] * ratio for face in faces]
        biggest = max(box[2] * box[3] for box in boxes)
        # Rostos minúsculos ao fundo (quadros, fotos) não contam como outra pessoa.
        return [box for box in boxes if box[2] * box[3] > biggest * 0.12]

    def read(self, frame: np.ndarray) -> FaceReading:
        with self._lock:
            boxes = self.count_faces(frame)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            result = self._landmarker.detect(self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb))
        reading = FaceReading(faces=len(boxes))
        if not boxes or not result.face_landmarks:
            reading.faces = 0 if not boxes else reading.faces
            reading.hints.append("Nenhum rosto encontrado. Fique de frente para a câmera.")
            return reading

        height, width = frame.shape[:2]
        points = np.array([(p.x, p.y) for p in result.face_landmarks[0]])
        (x0, y0), (x1, y1) = points.min(0), points.max(0)
        reading.box = (float(x0), float(y0), float(x1 - x0), float(y1 - y0))

        matrix = result.facial_transformation_matrixes[0]
        reading.yaw = float(np.degrees(np.arctan2(matrix[0, 2], matrix[2, 2])))
        reading.pitch = float(np.degrees(np.arcsin(np.clip(-matrix[1, 2], -1, 1))))
        reading.roll = float(np.degrees(np.arctan2(matrix[1, 0], matrix[1, 1])))

        shapes = {s.category_name: s.score for s in result.face_blendshapes[0]}
        reading.mouth_open = float(shapes.get("jawOpen", 0))
        reading.mouth = tuple(float(v) for k, v in sorted(shapes.items()) if k.startswith(("mouth", "jaw")) and "Smile" not in k)
        reading.smile = float((shapes.get("mouthSmileLeft", 0) + shapes.get("mouthSmileRight", 0)) / 2)
        reading.blink = float((shapes.get("eyeBlinkLeft", 0) + shapes.get("eyeBlinkRight", 0)) / 2)

        left, top = max(0, int(x0 * width)), max(0, int(y0 * height))
        crop = frame[top : int(y1 * height), left : int(x1 * width)]
        if crop.size:
            gray = cv2.cvtColor(cv2.resize(crop, (256, 256)), cv2.COLOR_BGR2GRAY)
            reading.brightness = float(gray.mean())
            reading.side_light = float(abs(gray[:, :128].mean() - gray[:, 128:].mean()))
            reading.sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        self._judge(reading)
        return reading

    @staticmethod
    def _judge(r: FaceReading) -> None:
        score = 100
        x, y, w, h = r.box
        checks = [
            (r.faces > 1, 60, "Mais de uma pessoa na imagem. Grave sozinho."),
            (h < 0.28, 30, "Chegue mais perto da câmera."),
            (h > 0.78, 25, "Afaste-se um pouco da câmera."),
            (abs(x + w / 2 - 0.5) > 0.14, 15, "Centralize o rosto na moldura."),
            (y < 0.03 or y + h > 0.97, 25, "O rosto está saindo do quadro."),
            (r.brightness < 60, 30, "Está escuro. Acenda uma luz à sua frente."),
            (r.brightness > 215, 25, "Há luz demais no rosto."),
            (r.side_light > 55, 15, "A luz está forte de um lado só."),
            (r.sharpness < 25, 20, "Imagem sem nitidez. Limpe a lente e fique parado."),
        ]
        for failed, cost, hint in checks:
            if failed:
                score -= cost
                r.hints.append(hint)
        r.score = max(0, score)
