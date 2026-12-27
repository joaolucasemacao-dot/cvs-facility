"""Prova de um modelo em um processo à parte.

Um processador que não aceita alguma instrução derruba o programa inteiro, sem chance de tratar o erro. Por isso a primeira
vez de cada modelo roda separada do estúdio."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import onnxruntime as ort


def runs(module: str, model: Path, folder: Path) -> bool:
    """`module.trial(model)` terminou bem? O resultado fica em `folder`, enquanto a biblioteca for a mesma."""
    note = folder / f"testado-{ort.__version__}.txt"
    if note.exists():
        return note.read_text(encoding="utf-8") == "ok"
    source = str(Path(__file__).parents[1])
    code = f"import sys; sys.path.insert(0, sys.argv[1]); from {module} import trial; trial(sys.argv[2])"
    try:
        done = subprocess.run(
            [sys.executable, "-c", code, source, str(model)],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=120,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )  # fmt: skip
    except subprocess.TimeoutExpired:
        return False
    ok = done.returncode == 0 and b"funciona" in done.stdout
    note.write_text("ok" if ok else "falhou", encoding="utf-8")
    return ok
