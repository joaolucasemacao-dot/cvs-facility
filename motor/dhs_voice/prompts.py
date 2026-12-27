"""O arquivo que guarda a voz da pessoa: timbre, códigos da gravação e o texto lido.

Hoje é um .npz. As vozes criadas por versões anteriores estão em .pt, o formato do PyTorch: lemos esse formato aqui,
sem o PyTorch, para ninguém precisar gravar de novo.
"""
from __future__ import annotations

import io
import pickle
import zipfile
from pathlib import Path

import numpy as np

SUFFIXES = (".npz", ".pt")


def find(folder: Path, style: str) -> Path | None:
    return next((path for suffix in SUFFIXES if (path := folder / (style + suffix)).exists()), None)


def styles(folder: Path) -> set[str]:
    return {path.stem for path in folder.glob("*") if path.suffix in SUFFIXES}


def save(path: Path, speaker: np.ndarray, codes: np.ndarray, text: str) -> None:
    buffer = io.BytesIO()
    np.savez(buffer, speaker=np.asarray(speaker, np.float32).ravel(), codes=np.asarray(codes, np.int16), text=np.array(text))
    path.write_bytes(buffer.getvalue())
    path.with_suffix(".pt").unlink(missing_ok=True)


def load(path: Path) -> tuple[np.ndarray, np.ndarray, str]:
    if path.suffix == ".pt":
        data = _read_torch(path)
        return data["ref_spk_embedding"].ravel(), data["ref_code"].astype(np.int64), data["ref_text"]
    with np.load(path, allow_pickle=False) as data:
        return data["speaker"], data["codes"].astype(np.int64), str(data["text"])


def _read_torch(path: Path) -> dict:
    kinds = {"FloatStorage": "<f4", "HalfStorage": "<f2", "LongStorage": "<i8", "IntStorage": "<i4", "ShortStorage": "<i2"}
    with zipfile.ZipFile(path) as archive:
        base = next(n for n in archive.namelist() if n.endswith("/data.pkl")).removesuffix("data.pkl")

        def tensor(storage, offset, size, stride, *_):
            view = np.lib.stride_tricks.as_strided(storage[offset:], size, [s * storage.itemsize for s in stride])
            return np.array(view)

        class Reader(pickle.Unpickler):
            """Só aceita o que um arquivo de voz contém; qualquer outra coisa é recusada, nunca executada."""

            def find_class(self, module, name):
                if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
                    return tensor
                if module == "torch" and name in kinds:
                    return kinds[name]
                if (module, name) == ("collections", "OrderedDict"):
                    return dict
                raise pickle.UnpicklingError(f"conteúdo inesperado: {module}.{name}")

            def persistent_load(self, reference):
                _, kind, key, *_ = reference
                return np.frombuffer(archive.read(f"{base}data/{key}"), kind)

        return Reader(io.BytesIO(archive.read(base + "data.pkl"))).load()
