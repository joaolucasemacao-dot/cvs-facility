"""Converte o Qwen3-TTS oficial para o formato leve usado em computadores sem placa NVIDIA.

Roda uma vez, no computador da pessoa, sobre os pesos oficiais já conferidos pelo instalador:

    python -m dhs_voice.light_export --model models/voice/Qwen3-TTS-12Hz-0.6B-Base

Nada é baixado e nada é treinado: os pesos são os mesmos, guardados com menos bits. Não usa PyTorch.
"""
from __future__ import annotations

import argparse
import gc
import json
import logging
import os
import shutil
from pathlib import Path

import numpy as np
from onnx import TensorProto, helper, numpy_helper

from .weights import Weights, fill, reader_books, save

log = logging.getLogger("dhs.voice.light")

VERSION = 3
BLOCK = 32
CONTEXT = 25
MAX_POSITIONS = 4096
OFFICIAL = ("model.safetensors", "speech_tokenizer/model.safetensors")


# ── transformadores ─────────────────────────────────────────────────────


def pack(weight: np.ndarray, bits: int) -> tuple[np.ndarray, np.ndarray]:
    """Divide cada linha em blocos de 32 números e guarda cada bloco com uma escala própria."""
    rows, columns = weight.shape
    blocks = -(-columns // BLOCK)
    padded = np.zeros((rows, blocks * BLOCK), np.float32)
    padded[:, :columns] = weight
    padded = padded.reshape(rows, blocks, BLOCK)
    peak = np.take_along_axis(padded, np.abs(padded).argmax(-1)[..., None], -1)[..., 0]
    half = 2 ** (bits - 1)
    scale = peak / -half
    inverse = np.divide(1, scale, out=np.zeros_like(scale), where=scale != 0)
    packed = np.clip(np.rint(padded * inverse[..., None]) + half, 0, 2 * half - 1).astype(np.uint8)
    if bits == 4:
        packed = packed[..., 0::2] | (packed[..., 1::2] << 4)
    return packed, scale.astype(np.float32)


class Graph:
    def __init__(self, weights, bits: int):
        self.weights, self.bits = weights, bits
        self.nodes, self.constants = [], []

    def constant(self, name: str, value: np.ndarray) -> str:
        self.constants.append(numpy_helper.from_array(value, name))
        return name

    def add(self, kind: str, inputs: list[str], output=None, domain: str = "", **attributes) -> str:
        outputs = output if isinstance(output, list) else [output or f"t{len(self.nodes)}"]
        self.nodes.append(helper.make_node(kind, inputs, outputs, f"n{len(self.nodes)}", domain=domain, **attributes))
        return outputs[0]

    def linear(self, x: str, name: str, output: str | None = None) -> str:
        weight = self.weights(name)
        packed, scale = pack(weight, self.bits)
        inputs = [x, self.constant(f"{name}.q", packed), self.constant(f"{name}.s", scale)]
        return self.add(
            "MatMulNBits", inputs, output, "com.microsoft",
            K=weight.shape[1], N=weight.shape[0], bits=self.bits, block_size=BLOCK, accuracy_level=4,
        )  # fmt: skip

    def norm(self, x: str, name: str) -> str:
        scale = self.constant(name, self.weights(name))
        return self.add("SimplifiedLayerNormalization", [x, scale], axis=-1, epsilon=1e-6, stash_type=1)


def transformer(weights, prefix: str, layers: int, heads: list[str], path: Path, bits: int, theta: float) -> None:
    """Qwen3: atenção com 16 cabeças (8 de memória) de 128, rotação de posição e MLP com porta SiLU.

    As posições do Qwen3-TTS têm três eixos, mas em fala os três são iguais: vale a rotação comum.
    """
    g = Graph(weights, bits)
    angles = np.outer(np.arange(MAX_POSITIONS), 1 / theta ** (np.arange(0, 128, 2) / 128))
    g.constant("cos", np.cos(angles).astype(np.float32))
    g.constant("sin", np.sin(angles).astype(np.float32))
    for name, shape in {"q4": [0, -1, 16, 128], "k4": [0, -1, 8, 128], "q3": [0, -1, 2048], "k3": [0, -1, 1024]}.items():
        g.constant(name, np.array(shape, np.int64))
    value = helper.make_tensor_value_info
    inputs = [
        value("x", TensorProto.FLOAT, [1, "S", 1024]),
        value("seqlens_k", TensorProto.INT32, [1]),
        value("total", TensorProto.INT32, [1]),
    ]
    memory = []
    x = "x"
    for i in range(layers):
        layer = f"{prefix}layers.{i}."
        attention = layer + "self_attn."
        h = g.norm(x, layer + "input_layernorm.weight")
        query = g.add("Reshape", [g.linear(h, attention + "q_proj.weight"), "q4"])
        query = g.add("Reshape", [g.norm(query, attention + "q_norm.weight"), "q3"])
        key = g.add("Reshape", [g.linear(h, attention + "k_proj.weight"), "k4"])
        key = g.add("Reshape", [g.norm(key, attention + "k_norm.weight"), "k3"])
        values = g.linear(h, attention + "v_proj.weight")
        for kind in "kv":
            inputs.append(value(f"p{kind}{i}", TensorProto.FLOAT, [1, 8, "P", 128]))
            memory.append(value(f"n{kind}{i}", TensorProto.FLOAT, [1, 8, "T", 128]))
        attended = g.add(
            "GroupQueryAttention", [query, key, values, f"pk{i}", f"pv{i}", "seqlens_k", "total", "cos", "sin"],
            [f"a{i}", f"nk{i}", f"nv{i}"], "com.microsoft",
            num_heads=16, kv_num_heads=8, do_rotary=1, rotary_interleaved=0,
        )  # fmt: skip
        x = g.add("Add", [x, g.linear(attended, attention + "o_proj.weight")])
        h = g.norm(x, layer + "post_attention_layernorm.weight")
        gate = g.linear(h, layer + "mlp.gate_proj.weight")
        gate = g.add("Mul", [gate, g.add("Sigmoid", [gate])])
        wide = g.add("Mul", [gate, g.linear(h, layer + "mlp.up_proj.weight")])
        x = g.add("Add", [x, g.linear(wide, layer + "mlp.down_proj.weight")])
    last = g.add("Gather", [x, g.constant("last", np.array(-1, np.int64))], axis=1)
    g.add("Identity", [g.norm(last, prefix + "norm.weight")], "h")
    _save(g, inputs, [value("h", TensorProto.FLOAT, [1, 1024]), *memory], path)
    # Cada saída fica em um arquivo próprio: junto do resto, o motor calcularia as 15 em todo passo para usar uma.
    for i, name in enumerate(heads):
        head = Graph(weights, bits)
        head.linear("h", name, "l")
        result = value("l", TensorProto.FLOAT, [1, None])
        _save(head, [value("h", TensorProto.FLOAT, [1, 1024])], [result], path.with_name(f"{path.stem}_{i}.onnx"))


def _save(g: Graph, inputs: list, outputs: list, path: Path) -> None:
    graph = helper.make_graph(g.nodes, "qwen3", inputs, outputs, g.constants)
    opsets = [helper.make_opsetid("", 18), helper.make_opsetid("com.microsoft", 1)]
    save(helper.make_model(graph, opset_imports=opsets, ir_version=9), path)


# ── conversão completa ──────────────────────────────────────────────────


def ready(model_dir: Path) -> bool:
    try:
        return json.loads((model_dir / "leve" / "meta.json").read_text(encoding="utf-8"))["version"] == VERSION
    except (OSError, ValueError, KeyError):
        return False


def pack_words(table: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """A tabela de palavras em 8 bits, com uma escala para cada 128 números: um quarto do tamanho."""
    rows, columns = table.shape
    packed = np.empty((rows, columns), np.int8)
    scales = np.empty((rows, columns // 128, 1), np.float32)
    for start in range(0, rows, 8192):  # aos poucos, para não ocupar a memória
        part = (table[start : start + 8192].astype(np.uint32) << 16).view(np.float32).reshape(-1, columns // 128, 128)
        scale = np.maximum(np.abs(part).max(-1, keepdims=True), 1e-12) / 127
        packed[start : start + 8192] = np.rint(part / scale).astype(np.int8).reshape(-1, columns)
        scales[start : start + 8192] = scale
    return packed, scales


def export(model_dir: Path, bits: int = 4) -> Path:
    config = json.loads((model_dir / "config.json").read_text(encoding="utf-8"))
    talker, inner = config["talker_config"], config["talker_config"]["code_predictor_config"]
    if (talker["hidden_size"], inner["hidden_size"], talker["head_dim"]) != (1024, 1024, 128):
        raise SystemExit("Só o Qwen3-TTS 0.6B tem versão leve.")
    folder = model_dir / "leve.parcial"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    weights, sound = (Weights(model_dir / name) for name in OFFICIAL)
    predictor = "talker.code_predictor."
    predictor_heads = [f"{predictor}lm_head.{i}.weight" for i in range(15)]
    parts = (
        ("1/4 preditor de timbre", "predictor", predictor + "model.", inner, predictor_heads),
        ("2/4 motor da fala", "talker", "talker.model.", talker, ["talker.codec_head.weight"]),
    )
    for label, name, prefix, sizes, heads in parts:
        log.info(label)
        path = folder / f"{name}.onnx"
        transformer(weights, prefix, sizes["num_hidden_layers"], heads, path, bits, sizes["rope_theta"])
    gc.collect()
    log.info("3/4 tabelas")
    names = ["talker.model.codec_embedding.weight"]
    names += [f"{predictor}model.codec_embedding.{i}.weight" for i in range(15)]
    tables = {f"c{i}": weights(name).astype(np.float16) for i, name in enumerate(names)}
    for i in (1, 2):
        for part in ("weight", "bias"):
            tables[f"{part}{i}"] = weights(f"talker.text_projection.linear_fc{i}.{part}")
    words, scales = pack_words(weights.raw("talker.model.text_embedding.weight"))
    np.save(folder / "words.npy", words)
    np.savez(folder / "tables.npz", words=scales, **tables)
    np.savez(folder / "books.npz", **reader_books(sound))
    del words
    gc.collect()
    log.info("4/4 som")
    for name, source in (("decoder", sound), ("reader", sound), ("speaker", weights)):
        fill(name, source, folder / f"{name}.onnx")
        gc.collect()
    special = {
        "think": talker["codec_think_id"], "think_bos": talker["codec_think_bos_id"],
        "think_eos": talker["codec_think_eos_id"], "codec_pad": talker["codec_pad_id"],
        "codec_bos": talker["codec_bos_id"], "codec_eos": talker["codec_eos_token_id"],
        "tts_bos": config["tts_bos_token_id"], "tts_eos": config["tts_eos_token_id"],
        "tts_pad": config["tts_pad_token_id"],
    }  # fmt: skip
    meta = {
        "version": VERSION, "bits": bits, "context": CONTEXT, "special": special,
        "languages": talker["codec_language_id"], "talker_layers": talker["num_hidden_layers"],
        "predictor_layers": inner["num_hidden_layers"],
    }  # fmt: skip
    (folder / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    final = model_dir / "leve"
    shutil.rmtree(final, ignore_errors=True)
    os.replace(folder, final)
    return final


def discard_official(model_dir: Path) -> None:
    """Apaga os pesos originais, que a voz leve não usa mais: 2,5 GB a menos no disco."""
    if ready(model_dir):
        for name in OFFICIAL:
            (model_dir / name).unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--bits", type=int, choices=(4, 8), default=4)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--clean", action="store_true", help="apaga os pesos originais depois de converter")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if ready(args.model) and not args.force:
        log.info("A voz leve já está pronta.")
    else:
        log.info("Pronto: %s", export(args.model, args.bits))
    if args.clean:
        discard_official(args.model)


if __name__ == "__main__":
    main()
