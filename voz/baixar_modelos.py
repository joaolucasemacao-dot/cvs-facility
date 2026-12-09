"""Baixa o modelo Kokoro-82M (exportação ONNX oficial, quantizada para CPU) e as vozes oficiais.

Fonte: Hugging Face — hexgrad/Kokoro-82M (vozes) e onnx-community/Kokoro-82M-v1.0-ONNX (modelo ONNX).
Roda sozinho na primeira inicialização do serviço; pode ser chamado à mão: python baixar_modelos.py
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request
from pathlib import Path

import numpy as np

REPO_ONNX = "onnx-community/Kokoro-82M-v1.0-ONNX"
MODELO = "onnx/model_quantized.onnx"  # ~92 MB, roda bem em CPU
PASTA = Path(os.environ.get("VOZ_MODELOS", Path(__file__).parent / "modelos"))
ARQ_MODELO = PASTA / "kokoro-v1.0-q8.onnx"
ARQ_VOZES = PASTA / "vozes-v1.0.npz"


def _baixar(url: str, destino: Path) -> None:
    tmp = destino.with_suffix(destino.suffix + ".parcial")
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        feito = 0
        while chunk := r.read(1 << 20):
            f.write(chunk)
            feito += len(chunk)
            if total and (feito // (1 << 20)) % 10 == 0:
                print(f"  {destino.name}: {feito * 100 // total}%", flush=True)
    tmp.replace(destino)


def lista_vozes() -> list[str]:
    with urllib.request.urlopen(f"https://huggingface.co/api/models/{REPO_ONNX}", timeout=60) as r:
        info = json.load(r)
    return sorted(s["rfilename"][7:-4] for s in info["siblings"] if s["rfilename"].startswith("voices/") and s["rfilename"].endswith(".bin"))


def garantir_modelos() -> tuple[Path, Path]:
    """Baixa o que faltar e devolve (modelo, vozes)."""
    PASTA.mkdir(parents=True, exist_ok=True)
    if not ARQ_MODELO.exists():
        print("Baixando o modelo Kokoro-82M (uma vez só)…")
        _baixar(f"https://huggingface.co/{REPO_ONNX}/resolve/main/{MODELO}", ARQ_MODELO)
    if not ARQ_VOZES.exists():
        print("Baixando as vozes oficiais do Kokoro…")
        vozes: dict[str, np.ndarray] = {}
        for nome in lista_vozes():
            with urllib.request.urlopen(f"https://huggingface.co/{REPO_ONNX}/resolve/main/voices/{nome}.bin", timeout=60) as r:
                dados = np.frombuffer(r.read(), dtype=np.float32)
            vozes[nome] = dados.reshape(-1, 1, 256)  # uma linha de estilo por quantidade de fonemas
        print(f"  {len(vozes)} vozes")
        tmp = ARQ_VOZES.with_name(ARQ_VOZES.stem + ".parcial.npz")
        np.savez(tmp, **vozes)
        tmp.replace(ARQ_VOZES)
    return ARQ_MODELO, ARQ_VOZES


if __name__ == "__main__":
    try:
        m, v = garantir_modelos()
        print(f"Pronto: {m} e {v}")
    except Exception as e:  # noqa: BLE001
        print(f"Não consegui baixar os modelos: {e}", file=sys.stderr)
        sys.exit(1)
