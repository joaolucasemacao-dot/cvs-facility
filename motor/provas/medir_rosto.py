"""Mede num vídeo aquilo que o olho reclama: boca borrada, olho parado, tranco, corpo morto e fala fora de hora.

    python -m provas.medir_rosto video.mp4 [outro.mp4 ...] [--esquerda 0.5]     (--esquerda: só a parte de lá da imagem)

Números iguais não provam que ficou bonito; números ruins provam que não ficou. Um quadro só não serve: tudo é medido no tempo.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
from dhs_capture.face import create_landmarker

BOCA = [61, 291, 0, 17]
LABIOS = [78, 308, 13, 14]
OLHOS = ([33, 133, 159, 145], [362, 263, 386, 374])
OMBROS = 0.86  # altura da imagem em que se vê o ombro


def som(video: Path, quadros: int) -> np.ndarray:
    bruto = subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
    x = np.frombuffer(bruto, np.int16).astype(np.float32)[: quadros * 640]
    x = np.pad(x, (0, quadros * 640 - len(x))).reshape(quadros, 640)
    return np.sqrt((x**2).mean(1))


def nitidez(imagem: np.ndarray, pontos: np.ndarray, folga: float) -> float:
    """Detalhe por área, com a região sempre no mesmo tamanho para comparar vídeos de resoluções diferentes."""
    (x0, y0), (x1, y1) = pontos.min(0), pontos.max(0)
    l = (x1 - x0) * folga
    x0, x1, y0, y1 = int(x0 - l), int(x1 + l), int(y0 - l), int(y1 + l)
    corte = imagem[max(0, y0) : y1, max(0, x0) : x1]
    if min(corte.shape[:2]) < 8:
        return float("nan")
    cinza = cv2.cvtColor(cv2.resize(corte, (128, round(128 * corte.shape[0] / corte.shape[1])), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(cinza, cv2.CV_32F).std())


def medir(video: Path, esquerda: float = 1.0) -> dict:
    leitor, mp = create_landmarker(video=True)
    captura, linhas, anterior = cv2.VideoCapture(str(video)), [], None
    fps = captura.get(cv2.CAP_PROP_FPS) or 25
    while True:
        ok, q = captura.read()
        if not ok:
            break
        q = q[:, : int(q.shape[1] * esquerda)]
        r = leitor.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(q, cv2.COLOR_BGR2RGB)), int(len(linhas) * 1000 / fps))
        cinza = cv2.resize(cv2.cvtColor(q, cv2.COLOR_BGR2GRAY), (256, round(256 * q.shape[0] / q.shape[1])), interpolation=cv2.INTER_AREA)
        if not r.face_landmarks:
            linhas.append(None)
            anterior = cinza
            continue
        p = np.array([(m.x * q.shape[1], m.y * q.shape[0]) for m in r.face_landmarks[0]], np.float32)
        f = {s.category_name: s.score for s in r.face_blendshapes[0]}
        m = r.facial_transformation_matrixes[0]
        face = float(np.linalg.norm(p[10] - p[152]))
        a = int(cinza.shape[0] * OMBROS)
        linhas.append({
            "boca": nitidez(q, p[BOCA], 0.05), "olhos": np.nanmean([nitidez(q, p[o], 0.25) for o in OLHOS]),
            "abre": float(np.linalg.norm(p[13] - p[14]) / face), "pisca": (f["eyeBlinkLeft"] + f["eyeBlinkRight"]) / 2,
            "olhar": (f["eyeLookOutLeft"] - f["eyeLookInLeft"], f["eyeLookUpLeft"] - f["eyeLookDownLeft"]),
            "testa": f["browInnerUp"] + (f["browOuterUpLeft"] + f["browOuterUpRight"]) / 2 - (f["browDownLeft"] + f["browDownRight"]) / 2,
            "sorri": (f["mouthSmileLeft"] + f["mouthSmileRight"]) / 2,
            "gira": np.degrees([np.arctan2(m[0, 2], m[2, 2]), np.arcsin(np.clip(-m[1, 2], -1, 1)), np.arctan2(m[1, 0], m[1, 1])]),
            "nariz": p[1] / face,
            "corpo": float(np.abs(cinza[a:].astype(np.float32) - anterior[a:]).mean()) if anterior is not None else 0.0,
        })  # fmt: skip
        anterior = cinza
    captura.release()
    leitor.close()
    bons = [x for x in linhas if x]
    coluna = lambda nome: np.array([x[nome] for x in bons])  # noqa: E731
    abre, pisca, gira, nariz = coluna("abre"), coluna("pisca"), coluna("gira"), coluna("nariz")
    fechado = pisca > 0.5
    piscadas = int((np.diff(fechado.astype(int)) == 1).sum())
    volume = som(video, len(linhas))[[n for n, x in enumerate(linhas) if x]]
    fala = volume > 250
    atraso, junto = None, None
    if fala.sum() > 50:
        a, v = (abre - abre.mean()) / (abre.std() + 1e-9), np.log1p(volume)
        v = (v - v.mean()) / (v.std() + 1e-9)
        contas = {d: float(np.mean(a[max(0, d) : len(a) + min(0, d)] * v[max(0, -d) : len(v) + min(0, -d)])) for d in range(-10, 11)}
        melhor = max(contas, key=contas.get)
        atraso, junto = round(melhor * 1000 / fps), round(contas[melhor], 2)
    arranque = np.linalg.norm(np.diff(nariz, 2, axis=0), axis=1) * 1000  # aceleração, em milésimos de rosto
    aberta = abre > 0.03
    return {
        "quadros": len(linhas), "sem_rosto": len(linhas) - len(bons), "segundos": round(len(linhas) / fps, 1),
        "nitidez_da_boca_aberta": round(float(np.nanmedian(coluna("boca")[aberta])), 1) if aberta.any() else None,
        "nitidez_dos_olhos": round(float(np.nanmedian(coluna("olhos")[~fechado])), 1),
        "piscadas_por_minuto": round(piscadas * 60 * fps / len(linhas), 1),
        "olhar_variacao": round(float(coluna("olhar").std(0).mean()), 3), "testa_variacao": round(float(coluna("testa").std()), 3),
        "sorriso_variacao": round(float(coluna("sorri").std()), 3), "cabeca_graus": round(float(np.ptp(gira, axis=0).mean()), 1),
        "corpo_movimento": round(float(coluna("corpo").mean()), 2), "tranco_p99": round(float(np.percentile(arranque, 99)), 1),
        "boca_atras_do_som_ms": atraso, "boca_junto_do_som": junto,
    }  # fmt: skip


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("videos", nargs="+", type=Path)
    a.add_argument("--esquerda", type=float, default=1.0)
    o = a.parse_args()
    print(json.dumps({v.name: medir(v, o.esquerda) for v in o.videos}, ensure_ascii=False, indent=1))
