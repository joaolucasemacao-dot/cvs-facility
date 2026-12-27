"""Quem está falando numa reunião.

O modelo de voz descreve timbres para imitá-los, não para separar pessoas: duas vozes quaisquer saem 95% parecidas. `timbres.npz`
guarda quanto a descrição muda de uma frase para outra da mesma pessoa, medido em 23 leitores brasileiros e portugueses do
Multilingual LibriSpeech (CC BY 4.0). Descontado isso, sobra o que distingue uma pessoa da outra. São só estatísticas: não há voz
de ninguém no arquivo. Em 20 leitores que não entraram na conta, 3 segundos de fala erram 2,4% das comparações, contra 4,3% antes.
"""
from functools import cache
from pathlib import Path

import numpy as np

SAME, SAME_RAW = 0.27, 0.96


@cache
def _calibration() -> tuple[np.ndarray, np.ndarray]:
    with np.load(Path(__file__).with_name("timbres.npz")) as file:
        return file["mean"], file["less"].astype(np.float32)


def distinct(timbre: np.ndarray) -> tuple[np.ndarray, float]:
    """O que distingue essa pessoa das outras, e a semelhança a partir da qual duas falas são da mesma pessoa."""
    mean, less = _calibration()
    if len(timbre) != len(mean):
        return timbre, SAME_RAW  # voz maior, da placa NVIDIA: sem calibração própria
    apart = timbre - mean
    apart = apart - less @ (less.T @ apart)
    return apart / (np.linalg.norm(apart) + 1e-9), SAME
