"""Reconhecimento rápido para a conversa: Parakeet TDT 0.6B v3 (NVIDIA, CC BY 4.0) em ONNX, no processador.

Acerta mais que o Whisper base em frases curtas e responde antes dele. As gravações continuam com o whisper.cpp.
"""
from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import onnxruntime as ort

from .trial import runs

ORIGINAL = "encoder-model.int8.onnx"
FILES = ("encoder.onnx", "decoder_joint-model.int8.onnx", "nemo128.onnx", "vocab.txt")
SAMPLE_RATE = 16_000
MAX_PER_STEP = 8  # palavras-pedaço no mesmo instante; passar disso é repetição


def available(folder: Path) -> bool:
    names = (*FILES[1:], ORIGINAL if (folder / ORIGINAL).exists() else FILES[0])
    return all((folder / name).exists() for name in names)


def prepare(folder: Path) -> None:
    """Separa os pesos do desenho do modelo: o motor passa a lê-los direto do disco e usa 370 MB a menos de memória."""
    original = folder / ORIGINAL
    if not original.exists():
        return
    import onnx

    model = onnx.load(str(original))
    # O desenho é o último a ser gravado: se faltar luz no meio, a próxima vez refaz.
    (folder / "encoder.bin").unlink(missing_ok=True)
    onnx.save_model(
        model, str(folder / "encoder.parcial"), save_as_external_data=True, location="encoder.bin", size_threshold=4096
    )
    (folder / "encoder.parcial").replace(folder / FILES[0])
    original.unlink()


def works(folder: Path) -> bool:
    prepare(folder)
    return runs("dhs_speech.parakeet", folder, folder)


def trial(folder: str) -> None:
    noise = np.random.default_rng(0).normal(0, 0.05, 2 * SAMPLE_RATE)
    Parakeet(Path(folder), 2)(noise)
    print("funciona", flush=True)


class Parakeet:
    def __init__(self, folder: Path, threads: int, lean: bool = False):
        prepare(folder)

        def open_model(name: str, count: int) -> ort.InferenceSession:
            options = ort.SessionOptions()
            options.intra_op_num_threads, options.inter_op_num_threads = count, 1
            # Terminada a conta, os núcleos ficam livres na hora para o cérebro e a voz.
            options.add_session_config_entry("session.intra_op.allow_spinning", "0")
            if lean:  # 530 MB a menos na memória, 0,15 s a mais por frase
                options.add_session_config_entry("session.disable_prepacking", "1")
            return ort.InferenceSession(str(folder / name), options, providers=["CPUExecutionProvider"])

        self.encoder, self.decoder = open_model(FILES[0], threads), open_model(FILES[1], 1)
        self.features = open_model(FILES[2], 1)
        lines = (folder / FILES[3]).read_text(encoding="utf-8").splitlines()
        self.words = [line.rsplit(" ", 1)[0] for line in lines]
        self.blank = self.words.index("<blk>")

    def __call__(self, audio: np.ndarray) -> str:
        """`audio`: float32, mono, 16 kHz."""
        audio = np.pad(audio.astype(np.float32), (SAMPLE_RATE // 5, SAMPLE_RATE // 2))
        mels, length = self.features.run(None, {"waveforms": audio[None], "waveforms_lens": np.array([len(audio)])})
        sound, length = self.encoder.run(None, {"audio_signal": mels, "length": length})
        state = [np.zeros((2, 1, 640), np.float32)] * 2
        written, last, at, here = [], self.blank, 0, 0
        while at < int(length[0]):
            scores, _, *following = self.decoder.run(
                None,
                {
                    "encoder_outputs": sound[:, :, at : at + 1],
                    "targets": np.array([[last]], np.int32),
                    "target_length": np.array([1], np.int32),
                    "input_states_1": state[0],
                    "input_states_2": state[1],
                },
            )
            scores = scores.ravel()
            word = int(scores[: self.blank + 1].argmax())
            step = int(scores[self.blank + 1 :].argmax())  # quantos instantes avançar
            if word != self.blank:
                written.append(self.words[word])
                last, state = word, following
                here += 1
            if step == 0 and (word == self.blank or here >= MAX_PER_STEP):
                step = 1
            if step:
                at, here = at + step, 0
        return re.sub(r"\s+", " ", "".join(w for w in written if not w.startswith("<")).replace("▁", " ")).strip()
