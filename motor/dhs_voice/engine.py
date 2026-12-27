"""Clonagem de voz por referência com o Qwen3-TTS oficial, com áudio em streaming.

O pacote `qwen_tts` gera a fala inteira antes de devolver o áudio. Aqui usamos o mesmo modelo e
a mesma função `generate_voice_clone`, mas observamos os códigos de áudio quadro a quadro
(12,5 por segundo) e os decodificamos aos poucos. Nada do pacote oficial é alterado.
"""
from __future__ import annotations

import logging
import os
import queue
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import numpy as np
import torch

from . import fast_predictor, prompts
from .params import SAMPLE_RATE, Cancelled, SpeechParams  # noqa: F401 - SAMPLE_RATE faz parte deste módulo

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "vendor" / "Qwen3-TTS"))

log = logging.getLogger("dhs.voice")

LEFT_CONTEXT = 25  # quadros de contexto do decodificador oficial (chunked_decode)
FIRST_CHUNK = 4  # 320 ms: primeiro pedaço curto para a fala começar logo
NEXT_CHUNKS = (8, 12, 16)


def pick_device() -> tuple[str, torch.dtype]:
    if torch.cuda.is_available():
        return "cuda:0", torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    # Em CPU, bfloat16 só compensa com instruções dedicadas; sem elas fica mais lento que float32.
    if os.environ.get("DHS_CPU_COMPAT"):
        return "cpu", torch.float32
    fast_bf16 = getattr(torch.cpu, "_is_avx512_bf16_supported", lambda: False)()
    return "cpu", torch.bfloat16 if fast_bf16 else torch.float32


class QwenVoiceEngine:
    def __init__(self, model_dir: Path, device: str | None = None, dtype: torch.dtype | None = None):
        from qwen_tts import Qwen3TTSModel

        auto_device, auto_dtype = pick_device()
        self.device = device or auto_device
        self.dtype = dtype or auto_dtype
        self.model_name = Path(model_dir).name
        started = time.perf_counter()
        self.model = Qwen3TTSModel.from_pretrained(
            str(model_dir), device_map=self.device, dtype=self.dtype, attn_implementation="sdpa"
        )
        fast_predictor.install(self.model.model.talker)
        self._decoder = self.model.model.speech_tokenizer.model.decoder
        self._eos = self.model.model.config.talker_config.codec_eos_token_id
        self._lock = threading.Lock()
        self.load_seconds = time.perf_counter() - started
        log.info("%s carregado em %s/%s (%.1f s)", self.model_name, self.device, self.dtype, self.load_seconds)

    # ── identidade vocal ────────────────────────────────────────────────

    def build_prompt(self, audio: np.ndarray, sample_rate: int, text: str):
        with self._lock:
            return self.model.create_voice_clone_prompt(ref_audio=(audio, sample_rate), ref_text=text)[0]

    def speaker_embedding(self, audio: np.ndarray, sample_rate: int) -> np.ndarray:
        with self._lock:
            item = self.model.create_voice_clone_prompt(ref_audio=(audio, sample_rate), x_vector_only_mode=True)[0]
        vector = item.ref_spk_embedding.float().cpu().numpy().ravel()
        return vector / (np.linalg.norm(vector) + 1e-9)

    @staticmethod
    def save_prompt(item, path: Path) -> None:
        prompts.save(path, item.ref_spk_embedding.float().cpu().numpy(), item.ref_code.cpu().numpy(), item.ref_text)

    def load_prompt(self, path: Path, timbre_only: bool = False):
        from qwen_tts import VoiceClonePromptItem

        speaker, codes, text = prompts.load(path)
        return VoiceClonePromptItem(
            ref_code=None if timbre_only else torch.from_numpy(codes).to(self.device),
            ref_spk_embedding=torch.from_numpy(np.array(speaker)).to(self.device, self.dtype),
            x_vector_only_mode=timbre_only,
            icl_mode=not timbre_only,
            ref_text=None if timbre_only else text,
        )

    # ── fala ────────────────────────────────────────────────────────────

    def stream(
        self, text: str, prompt, params: SpeechParams, cancel: threading.Event | None = None
    ) -> Iterator[np.ndarray]:
        """Gera `text` com a voz do `prompt`, entregando blocos de áudio float32 a 24 kHz."""
        cancel = cancel or threading.Event()
        closed = threading.Event()  # só desta frase; `cancel` pertence a quem chamou e vale para a fala toda
        frames: queue.Queue = queue.Queue()

        def observe(_module, _args, output):
            if cancel.is_set() or closed.is_set():
                raise Cancelled
            codes = output.hidden_states[1]
            if codes is not None and int(codes[0, 0]) != self._eos:
                frames.put(codes[0].detach().clone())

        def run():
            handle = self.model.model.talker.register_forward_hook(observe)
            try:
                # O decodificador do pacote roda no fim da geração; como já decodificamos aos poucos,
                # chamamos direto o modelo oficial, com as mesmas entradas de `generate_voice_clone`.
                self._generate_codes(text, prompt, params)
                frames.put(None)
            except Cancelled:
                frames.put(None)
            except Exception as error:  # noqa: BLE001 - repassado a quem consome
                frames.put(error)
            finally:
                handle.remove()

        with self._lock:
            worker = threading.Thread(target=run, name="qwen-tts", daemon=True)
            worker.start()
            try:
                yield from self._decode(frames, prompt, cancel)
            finally:
                closed.set()
                worker.join()

    @torch.inference_mode()
    def _generate_codes(self, text: str, prompt, params: SpeechParams) -> None:
        wrapper = self.model
        ref_ids = None
        if prompt.ref_text:
            ref_ids = [wrapper._tokenize_texts([wrapper._build_ref_text(prompt.ref_text)])[0]]
        wrapper.model.generate(
            input_ids=wrapper._tokenize_texts([wrapper._build_assistant_text(text)]),
            ref_ids=ref_ids,
            voice_clone_prompt=wrapper._prompt_items_to_voice_clone_prompt([prompt]),
            languages=[params.language],
            non_streaming_mode=False,
            **wrapper._merge_generate_kwargs(**params.generate_kwargs(text)),
        )

    def _decode(self, frames: queue.Queue, prompt, cancel: threading.Event) -> Iterator[np.ndarray]:
        context = [] if prompt.ref_code is None else list(prompt.ref_code[-LEFT_CONTEXT:])
        pending: list[torch.Tensor] = []
        sizes = iter(NEXT_CHUNKS)
        target = FIRST_CHUNK
        finished = False
        while not finished:
            item = frames.get()
            if isinstance(item, Exception):
                raise item
            if item is None:
                finished = True
            else:
                pending.append(item)
            if cancel.is_set():
                return
            if pending and (finished or len(pending) >= target):
                yield self._decode_chunk(context, pending)
                context = (context + pending)[-LEFT_CONTEXT:]
                pending = []
                target = next(sizes, NEXT_CHUNKS[-1])

    @torch.inference_mode()
    def _decode_chunk(self, context: list[torch.Tensor], pending: list[torch.Tensor]) -> np.ndarray:
        device = next(self._decoder.parameters()).device
        codes = torch.stack([*context, *pending]).to(device).T.unsqueeze(0)
        wav = self._decoder(codes)[0, 0, len(context) * self._decoder.total_upsample :]
        return wav.float().cpu().numpy()

    def warm_up(self, prompt) -> None:
        for _ in self.stream("Oi.", prompt, SpeechParams()):
            pass
