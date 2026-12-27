"""Lê os pesos oficiais (.safetensors) e preenche os moldes da voz leve, só com NumPy."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

MOLDS = Path(__file__).resolve().parents[1] / "moldes"
TYPES = {"F32": np.dtype("<f4"), "F16": np.dtype("<f2"), "BF16": np.dtype("<u2"), "I64": np.dtype("<i8")}

# Contas que o conversor do PyTorch faz com um peso antes de guardá-lo. A receita de cada molde usa estes nomes.
RECIPES = {
    "igual": lambda w: w,
    "virado": lambda w: w.T if w.ndim == 2 else None,
    "exp": lambda w: np.exp(w) if w.ndim == 1 else None,
    "inverso": lambda w: 1 / (np.exp(w) + np.float32(1e-9)) if w.ndim == 1 else None,
}


class Weights:
    """Um arquivo .safetensors aberto direto do disco: só o que é pedido vai para a memória."""

    def __init__(self, path: Path):
        with open(path, "rb") as file:
            size = int.from_bytes(file.read(8), "little")
            self._index = json.loads(file.read(size))
        self._index.pop("__metadata__", None)
        self._data = np.memmap(path, np.uint8, "r", offset=8 + size)

    def names(self) -> list[str]:
        return list(self._index)

    def shape(self, name: str) -> tuple[int, ...]:
        return tuple(self._index[name]["shape"])

    def raw(self, name: str) -> np.ndarray:
        """Como está no arquivo. BF16 aparece como uint16: é a metade de cima de um float32."""
        entry = self._index[name]
        begin, end = entry["data_offsets"]
        return self._data[begin:end].view(TYPES[entry["dtype"]]).reshape(entry["shape"])

    def __call__(self, name: str) -> np.ndarray:
        value = self.raw(name)
        if self._index[name]["dtype"] == "BF16":
            return (value.astype(np.uint32) << 16).view(np.float32)
        return np.array(value, np.float32)


def code_tables(weights: Weights, prefix: str) -> list[np.ndarray]:
    """Os 16 dicionários de som do decodificador, já na medida em que ele os usa."""
    tables = []
    for group, layers in (("rvq_first", 1), ("rvq_rest", 15)):
        project = weights(f"{prefix}{group}.output_proj.weight")[:, :, 0]
        for i in range(layers):
            book = f"{prefix}{group}.vq.layers.{i}._codebook."
            usage = np.maximum(weights(book + "cluster_usage"), np.float32(1e-5))
            tables.append(weights(book + "embedding_sum") / usage[:, None] @ project.T)
    return tables


def reader_books(weights: Weights) -> dict[str, np.ndarray]:
    """O que transforma a gravação da pessoa em códigos: 16 dicionários e a projeção de cada grupo."""
    books, projections = [], []
    for group, layers in (("semantic", 1), ("acoustic", 15)):
        prefix = f"encoder.quantizer.{group}_residual_vector_quantizer."
        projections.append(weights(prefix + "input_proj.weight")[:, :, 0])
        for i in range(layers):
            book = f"{prefix}layers.{i}.codebook."
            usage = np.maximum(weights(book + "cluster_usage"), np.float32(1e-5))
            books.append(weights(book + "embed_sum") / usage[:, None])
    return {"books": np.stack(books), "projections": np.stack(projections)}


def save(model, path: Path) -> None:
    """Os pesos ficam ao lado, em um .bin: o motor os lê direto do disco, sem uma cópia a mais na memória."""
    import onnx

    onnx.save_model(
        model, str(path), save_as_external_data=True, all_tensors_to_one_file=True,
        location=f"{path.stem}.bin", size_threshold=4096, convert_attribute=False,
    )  # fmt: skip


def fill(name: str, weights: Weights, path: Path) -> None:
    """Molde + pesos oficiais = modelo pronto para usar."""
    import onnx
    from onnx import numpy_helper

    model = onnx.load(str(MOLDS / f"{name}.onnx"))
    recipes = json.loads(next(p.value for p in model.metadata_props if p.key == "receita"))
    tables = None
    for tensor in model.graph.initializer:
        if tensor.name not in recipes:
            continue
        source, recipe = recipes[tensor.name]
        if recipe.startswith("tabela"):
            tables = code_tables(weights, source) if tables is None else tables
            value = tables[int(recipe.split()[1])]
        else:
            value = RECIPES[recipe](weights(source))
        value = np.ascontiguousarray(value, np.float32).reshape(tuple(tensor.dims))
        tensor.CopyFrom(numpy_helper.from_array(value, tensor.name))
    save(model, path)
