"""Pontos do rosto do vídeo inteiro, suavizados no tempo, e máscara da região da boca.

O LiveTalking usa dois conjuntos de pesos com restrição de uso comercial nos dados de treino:
o preditor de 68 pontos do dlib (iBUG 300-W) e o BiSeNet (CelebAMask-HQ). Aqui os dois são
substituídos pelo MediaPipe Face Landmarker (Apache-2.0).
"""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from dhs_capture.face import create_landmarker
from scipy.ndimage import gaussian_filter1d

# MediaPipe (478 pontos) → convenção de 68 pontos usada pelo MuseTalk.
CHIN = [127, 234, 93, 132, 58, 172, 136, 149, 152, 378, 365, 397, 288, 361, 323, 454, 356]
POINTS_68 = {
    "chin": CHIN,
    "left_eyebrow": [70, 63, 105, 66, 107],
    "right_eyebrow": [336, 296, 334, 293, 300],
    "nose_bridge": [168, 197, 5, 4],
    "nose_tip": [75, 97, 2, 326, 305],
    "left_eye": [33, 160, 158, 133, 153, 144],
    "right_eye": [362, 385, 387, 263, 373, 380],
    "top_lip": [61, 39, 37, 0, 267, 269, 291, 405, 314, 17, 84, 181],
    "bottom_lip": [78, 82, 13, 312, 308, 317, 14, 87],
}
# Contorno do rosto da altura das orelhas até o queixo, fechado pela base do nariz.
JAW_OUTLINE = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454]


def track(video: Path, on_progress=lambda _: None) -> np.ndarray:
    """Devolve [quadros, 478, 2] em pixels. Falha se o rosto sumir por mais de meio segundo."""
    points, seen = follow(video, on_progress)
    gaps = np.diff([-1, *np.flatnonzero(seen), len(seen)])
    if gaps.max() > 13:
        raise ValueError("o rosto some por mais de meio segundo no trecho escolhido; grave novamente")
    return points


def follow(video: Path, on_progress=lambda _: None) -> tuple[np.ndarray, np.ndarray]:
    """Pontos de todos os quadros e em quais deles o rosto foi visto de verdade; os outros são estimados."""
    landmarker, mp = create_landmarker(video=True)
    capture = cv2.VideoCapture(str(video))
    total = max(1, int(capture.get(cv2.CAP_PROP_FRAME_COUNT)))
    frames: list[np.ndarray | None] = []
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            result = landmarker.detect_for_video(image, len(frames) * 40)
            height, width = frame.shape[:2]
            if result.face_landmarks:
                frames.append(np.array([(p.x * width, p.y * height) for p in result.face_landmarks[0]], np.float32))
            else:
                frames.append(None)
            on_progress(len(frames) / total)
    finally:
        capture.release()
        landmarker.close()

    if not frames:
        raise ValueError("o trecho escolhido não tem imagens")
    known = [i for i, f in enumerate(frames) if f is not None]
    if not known:
        raise ValueError("nenhum rosto foi encontrado no trecho escolhido")
    if len(known) < len(frames) / 3:
        raise ValueError("o rosto quase não aparece no vídeo; grave novamente")

    stacked = np.stack([frames[i] for i in known])
    full = np.empty((len(frames), *stacked.shape[1:]), np.float32)
    for point in range(stacked.shape[1]):
        for axis in range(2):
            full[:, point, axis] = np.interp(np.arange(len(frames)), known, stacked[:, point, axis])
    # Tira o tremor de um quadro para o outro sem atrasar o movimento.
    seen = np.isin(np.arange(len(frames)), known)
    return gaussian_filter1d(full, sigma=1.2, axis=0, mode="nearest"), seen


def detect(images: list[np.ndarray]) -> list[np.ndarray | None]:
    """Pontos [478, 2] de cada imagem solta, ou None onde nenhum rosto foi visto."""
    landmarker, mp = create_landmarker(video=False)
    found = []
    try:
        for image in images:
            result = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB)))
            size = [image.shape[1], image.shape[0]]
            seen = result.face_landmarks
            found.append(np.array([(p.x, p.y) for p in seen[0]], np.float32) * size if seen else None)
    finally:
        landmarker.close()
    return found


def as_face_recognition(points: np.ndarray) -> dict[str, list[tuple[float, float]]]:
    """Mesmo formato que `face_recognition.face_landmarks` devolve."""
    return {name: [tuple(map(float, points[i])) for i in index] for name, index in POINTS_68.items()}


def jaw_mask(points: np.ndarray, size: tuple[int, int], margin: float = 0.0) -> np.ndarray:
    """Máscara 0/255 da parte inferior do rosto (bochechas, boca e queixo), sem o nariz."""
    width, height = size
    outline = points[JAW_OUTLINE].copy()
    center = outline.mean(0)
    outline = center + (outline - center) * (1 + margin)
    mask = np.zeros((height, width), np.uint8)
    cv2.fillPoly(mask, [np.round(outline).astype(np.int32)], 255)
    # O nariz é da gravação original: preservá-lo mantém a identidade.
    nose = points[  # fmt: skip
        [168, 193, 122, 196, 236, 198, 209, 49, 48, 64, 98, 97, 2, 326, 327, 294, 278, 279, 429, 420, 456, 419, 351, 417]]
    cv2.fillPoly(mask, [np.round(nose).astype(np.int32)], 0)
    return mask
