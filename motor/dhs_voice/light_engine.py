"""O mesmo Qwen3-TTS, preparado para processador comum.

`light_export.py` converte os pesos oficiais uma única vez. Aqui repetimos, passo a passo, a geração
do pacote oficial (`generate_voice_clone` em modo contínuo), com três diferenças de execução:
os pesos ocupam 8 ou 4 bits, nada de PyTorch roda durante a fala, e o decodificador de som guarda o
fim de cada camada, então nenhum trecho é calculado duas vezes.
`tests/test_engines.py` compara o resultado com o do pacote oficial.
"""
from __future__ import annotations

import gc
import json
import logging
import os
import threading
import time
from collections import deque
from collections.abc import Iterator
from concurrent.futures import Future, ThreadPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import onnxruntime as ort

from . import prompts
from .params import Cancelled, SpeechParams
from .reader import Reader, resample, share_cores
from .words import Words

log = logging.getLogger("dhs.voice")
FIRST_CHUNK = 2  # 160 ms
NEXT_CHUNKS = (3, 4, 6, 8)
CODES = 16
AUDIO_CODES = 2048
READER_IDLE = 60  # segundos: depois disso, as partes que só servem para criar a voz saem da memória
CAPACITY = 1024  # quadros de referência + fala: cerca de 80 segundos


@dataclass
class LightPrompt:
    speaker: np.ndarray
    codes: np.ndarray | None  # [quadros, 16]
    text: str | None
    ambience: tuple | None = None  # estado do decodificador no fim da gravação


def _session(path: Path, lean: bool = False) -> ort.InferenceSession:
    """`lean`: usa os pesos direto do disco, sem a cópia arrumada para o processador. Economiza memória."""
    options = ort.SessionOptions()
    # As três partes trabalham uma de cada vez: com uma só equipe de núcleos, nenhuma atrapalha a outra.
    options.use_per_session_threads = False
    options.add_session_config_entry("session.dynamic_block_base", "4")  # núcleos de velocidades diferentes
    if lean:
        options.add_session_config_entry("session.disable_prepacking", "1")
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


class _Transformer:
    """Transformador com memória dos passos anteriores, escrita sempre no mesmo lugar."""

    def __init__(self, path: Path, layers: int, capacity: int, heads: int):
        self.session = _session(path)
        self.capacity = capacity
        self.memory = [np.zeros((1, 8, capacity, 128), np.float32) for _ in range(2 * layers)]
        names = [f"{kind}{i}" for i in range(layers) for kind in "kv"]
        self.heads = [_session(path.with_name(f"{path.stem}_{i}.onnx")) for i in range(heads)]
        self.binding = self.session.io_binding()
        for name, block in zip(names, self.memory, strict=True):
            value = ort.OrtValue.ortvalue_from_numpy(block)
            self.binding.bind_ortvalue_input(f"p{name}", value)
            self.binding.bind_ortvalue_output(f"n{name}", value)
        self.binding.bind_output("h", "cpu")
        self.reset()

    def reset(self) -> None:
        self.length = 0

    def __call__(self, x: np.ndarray, head: int) -> tuple[np.ndarray, np.ndarray]:
        self.length += len(x)
        if self.length > self.capacity:
            raise ValueError("frase longa demais para a memória da voz")
        binding = self.binding
        binding.bind_cpu_input("x", np.ascontiguousarray(x[None], np.float32))
        binding.bind_cpu_input("seqlens_k", np.array([self.length - 1], np.int32))
        binding.bind_cpu_input("total", np.array([self.length], np.int32))
        self.session.run_with_iobinding(binding)
        hidden = binding.get_outputs()[-1].numpy()
        return hidden, self.heads[head].run(None, {"h": hidden})[0][0]


class _Decoder:
    """Transforma códigos em som, um pedaço por vez."""

    def __init__(self, path: Path):
        self.session = _session(path, lean=os.environ.get("DHS_ECO") == "1")
        states = [i for i in self.session.get_inputs() if i.name not in ("codes", "pos")]
        self.names = [i.name for i in states]
        self.empty = [np.zeros(i.shape, np.float32) for i in states]
        self.reset()

    def reset(self) -> None:
        self.state, self.position = self.empty, 0

    def __call__(self, codes: np.ndarray) -> np.ndarray:
        feeds = dict(zip(self.names, self.state, strict=True))
        feeds["codes"], feeds["pos"] = codes.T.astype(np.int64), np.array(self.position, np.int64)
        audio, *self.state = self.session.run(None, feeds)
        self.position += len(codes)
        return audio


def _sample(logits: np.ndarray, rng, temperature: float, top_k: int, top_p: float) -> int:
    if temperature <= 0:
        return int(logits.argmax())
    top_k = min(top_k or len(logits), len(logits))
    index = np.argpartition(-logits, top_k - 1)[:top_k]
    index = index[np.argsort(-logits[index])]
    scores = logits[index].astype(np.float64) / temperature
    probs = np.exp(scores - scores[0])
    total = np.cumsum(probs / probs.sum())
    if top_p < 1:
        total = total[: int(np.searchsorted(total, top_p)) + 1]
    return int(index[min(np.searchsorted(total, rng.random() * total[-1], side="right"), len(total) - 1)])


class LightVoiceEngine:
    device = "cpu"

    def __init__(self, model_dir: Path, threads: int | None = None, seed: int | None = None):
        started = time.perf_counter()
        self.model_dir = Path(model_dir)
        folder = self.model_dir / "leve"
        self.meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        self.model_name = self.model_dir.name
        self.dtype = f"int{self.meta['bits']}"
        cores = share_cores(threads)
        self.talker = _Transformer(folder / "talker.onnx", self.meta["talker_layers"], CAPACITY, 1)
        self.predictor = _Transformer(folder / "predictor.onnx", self.meta["predictor_layers"], CODES, CODES - 1)
        self.decoder = _Decoder(folder / "decoder.onnx")
        with np.load(folder / "tables.npz") as tables:
            self.code_tables = [tables[f"c{i}"] for i in range(CODES)]  # 16 bits: vira 32 só a linha usada
            self.projection = [(tables[f"weight{i}"], tables[f"bias{i}"]) for i in (1, 2)]
            self.word_scales = tables["words"]
        self._sounds = ThreadPoolExecutor(1, "som")
        self.words = np.load(folder / "words.npy", mmap_mode="r")  # só as linhas usadas saem do disco
        self.tokenizer = Words(self.model_dir)
        self.rng = np.random.default_rng(seed)
        self._known: tuple | None = None
        self._open_reader: Reader | None = None
        self._release: threading.Timer | None = None
        self._reading = threading.Lock()
        self._lock = threading.Lock()
        self.load_seconds = time.perf_counter() - started
        log.info("%s leve (%s, %d núcleos) em %.1f s", self.model_name, self.dtype, cores, self.load_seconds)

    # ── identidade vocal ────────────────────────────────────────────────

    def _reader(self) -> Reader:
        if self._release:
            self._release.cancel()
        if self._open_reader is None:
            self._open_reader = Reader(self.model_dir / "leve")
        self._release = threading.Timer(READER_IDLE, self.release_reader)
        self._release.daemon = True
        self._release.start()
        return self._open_reader

    def release_reader(self) -> None:
        with self._reading:
            self._open_reader = None
        gc.collect()

    def build_prompt(self, audio: np.ndarray, sample_rate: int, text: str) -> LightPrompt:
        with self._reading:
            reader, audio = self._reader(), resample(audio, sample_rate)
            return LightPrompt(reader.timbre(audio), reader.codes(audio), text)

    def speaker_embedding(self, audio: np.ndarray, sample_rate: int) -> np.ndarray:
        with self._reading:
            vector = self._reader().timbre(resample(audio, sample_rate))
        return vector / (np.linalg.norm(vector) + 1e-9)

    @staticmethod
    def save_prompt(prompt: LightPrompt, path: Path) -> None:
        prompts.save(path, prompt.speaker, prompt.codes, prompt.text)

    @staticmethod
    def load_prompt(path: Path, timbre_only: bool = False) -> LightPrompt:
        speaker, codes, text = prompts.load(path)
        return LightPrompt(speaker, None, None) if timbre_only else LightPrompt(speaker, codes, text)

    # ── fala ────────────────────────────────────────────────────────────

    def _text(self, text: str) -> np.ndarray:
        ids = self.tokenizer(text) if isinstance(text, str) else text
        scales = self.word_scales[ids]
        x = (self.words[ids].reshape(len(ids), scales.shape[1], -1) * scales).reshape(len(ids), -1)
        (inner, inner_bias), (outer, outer_bias) = self.projection
        x = x @ inner.T + inner_bias
        return (x / (1 + np.exp(-x))) @ outer.T + outer_bias

    def _sum(self, frames: np.ndarray) -> np.ndarray:
        return sum(self.code_tables[i][frames[:, i]].astype(np.float32) for i in range(CODES))

    def _request(self, text: str, prompt: LightPrompt, language: str) -> tuple[np.ndarray, np.ndarray, int]:
        """Mesma montagem de `generate` + `generate_icl_prompt` (non_streaming_mode=False).

        Devolve a entrada, o texto que segue junto com a fala e quantos passos do começo são iguais em toda frase."""
        special, table = self.meta["special"], self.code_tables[0].astype(np.float32)
        begin, end, pad = self._text([special["tts_bos"], special["tts_eos"], special["tts_pad"]])[:, None]
        target = self._text(text)
        head = [special["think"], special["think_bos"], self.meta["languages"][language.lower()], special["think_eos"]]
        prefix = np.concatenate([table[head], prompt.speaker[None], table[[special["codec_pad"]]]])
        prefix = prefix + np.concatenate([np.repeat(pad, len(prefix) - 1, 0), begin])
        role = self._text("<|im_start|>assistant\n")
        start = table[[special["codec_bos"]]]
        if prompt.codes is None:
            first, rest = target[:1] + start, target[1:]
            return np.concatenate([role, prefix, first]), np.concatenate([rest, end, pad]), len(role) + len(prefix)
        reference = self._text(prompt.text)
        words = np.concatenate([reference, target, end])
        codes = np.concatenate([start, self._sum(prompt.codes)])
        if len(words) > len(codes):
            words, rest = words[: len(codes)], words[len(codes) :]
        else:
            words, rest = np.concatenate([words, np.repeat(pad, len(codes) - len(words), 0)]), pad
        same = len(role) + len(prefix) + min(len(reference), len(codes))
        return np.concatenate([role, prefix, words + codes]), np.concatenate([rest, pad]), same

    def _frames(self, text: str, prompt: LightPrompt, params: SpeechParams, stopped) -> Iterator[np.ndarray]:
        options = params.generate_kwargs(text)
        sampled = options["do_sample"]
        temperature = options["temperature"] if sampled else 0
        inner = options["subtalker_temperature"] if options["subtalker_dosample"] else 0
        end = self.meta["special"]["codec_eos"]
        x, trailing, same = self._request(text, prompt, params.language)
        # O começo (instruções + gravação de referência) continua na memória da frase anterior.
        known = (id(prompt), params.language)
        self.talker.length = same if self._known == known else 0
        self._known = None  # só volta a valer se a leitura abaixo terminar
        hidden, logits = self.talker(x[self.talker.length :], 0)
        self._known = known
        seen = np.zeros(len(logits), bool)
        blocked = np.arange(len(logits)) >= AUDIO_CODES
        blocked[end] = False
        for step in range(options["max_new_tokens"]):
            if stopped():
                raise Cancelled
            scores = logits.copy()
            chosen = scores[seen]
            penalty = options["repetition_penalty"]
            scores[seen] = np.where(chosen < 0, chosen * penalty, chosen / penalty)
            scores[blocked] = -np.inf
            if step < 2:
                scores[end] = -np.inf
            code = _sample(scores, self.rng, temperature, options["top_k"], options["top_p"])
            if code == end:
                return
            seen[code] = True
            frame = np.empty(CODES, np.int64)
            frame[0] = code
            self.predictor.reset()
            total = self.code_tables[0][code].astype(np.float32)
            entry = np.stack([hidden[0], total])
            for i in range(1, CODES):
                _, inner_logits = self.predictor(entry, i - 1)
                frame[i] = _sample(inner_logits, self.rng, inner, options["subtalker_top_k"], options["subtalker_top_p"])
                entry = self.code_tables[i][frame[i]][None].astype(np.float32)
                total = total + entry[0]
            yield frame
            hidden, logits = self.talker((total + trailing[min(step, len(trailing) - 1)])[None], 0)

    def stream(
        self, text: str, prompt: LightPrompt, params: SpeechParams, cancel: threading.Event | None = None
    ) -> Iterator[np.ndarray]:
        """Gera `text` com a voz do `prompt`, entregando blocos de áudio float32 a 24 kHz."""
        cancel = cancel or threading.Event()
        with self._lock:
            self._start_decoder(prompt)
            pending: list[np.ndarray] = []
            sounds: deque[Future] = deque()  # o som sai em paralelo, na ordem, enquanto a fala continua
            sizes = iter(NEXT_CHUNKS)
            target = FIRST_CHUNK
            try:
                for frame in self._frames(text, prompt, params, cancel.is_set):
                    pending.append(frame)
                    if len(pending) >= target:
                        sounds.append(self._sounds.submit(self.decoder, np.stack(pending)))
                        pending = []
                        if target == FIRST_CHUNK:
                            yield sounds.popleft().result()  # o primeiro som não espera mais nada
                        target = next(sizes, NEXT_CHUNKS[-1])
                    while sounds and sounds[0].done():
                        yield sounds.popleft().result()
                if pending:
                    sounds.append(self._sounds.submit(self.decoder, np.stack(pending)))
                while sounds:
                    yield sounds.popleft().result()
            except Cancelled:
                return
            finally:
                wait(sounds)  # a próxima frase só começa com o decodificador livre

    def _start_decoder(self, prompt: LightPrompt) -> None:
        """O som começa no mesmo ambiente da gravação de referência, calculado uma vez por voz."""
        self.decoder.reset()
        if prompt.codes is None:
            return
        if prompt.ambience is None:
            self.decoder(prompt.codes[-self.meta["context"] :])
            prompt.ambience = (self.decoder.state, self.decoder.position)
        self.decoder.state, self.decoder.position = prompt.ambience

    def check(self) -> None:
        """Passa uma vez por todas as contas, sem a voz de ninguém."""
        nobody = LightPrompt(np.zeros(self.code_tables[0].shape[1], np.float32), None, None)
        next(self.stream("Oi.", nobody, SpeechParams()), None)

    def warm_up(self, prompt) -> None:
        for _ in self.stream("Oi.", prompt, SpeechParams()):
            pass

