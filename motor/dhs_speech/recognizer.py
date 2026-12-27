"""Fala → texto. `SpeechRecognizer` é a interface; `WhisperCpp` é a implementação padrão."""
from __future__ import annotations

import asyncio
import io
import logging
import os
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import httpx
import numpy as np
import soundfile

from .parakeet import Parakeet, available, works

log = logging.getLogger("dhs.speech")
SAMPLE_RATE = 16_000

# Frases que o Whisper inventa quando recebe silêncio ou ruído (vêm de legendas de vídeos).
_PHANTOMS = re.compile(
    r"^(legendas? (pela|por|da) .*|amara\.org.*|.*comunidade amara.*|obrigad[oa] por assistir.*|"
    r"inscreva-se no canal.*|transcri(ção|to) .* por .*|tchau[.!]*|\W*)$",
    re.I,
)


@dataclass
class Transcript:
    text: str
    milliseconds: int
    no_speech: float = 0.0


class SpeechRecognizer(Protocol):
    async def transcribe(self, audio: np.ndarray, prompt: str = "", quick: bool = False) -> Transcript: ...

    async def healthy(self) -> bool: ...


class WhisperCpp:
    def __init__(
        self, base_url: str, language: str = "pt", models: tuple[str, str] | None = None, live: Path | None = None,
        start: Callable[[], Awaitable[object]] | None = None,
    ):  # fmt: skip
        """`models`: caminhos do modelo preciso (gravações) e do rápido (conversa), quando são diferentes.

        `live`: pasta do Parakeet, que cuida de tudo quando está instalado. `start` liga o whisper.cpp, que só entra
        em computadores onde o Parakeet não roda.
        """
        self._start = start
        self._live_folder = live if live and available(live) else None
        self.live: Parakeet | None = None
        self.language = language
        self.models = models
        self._loaded = models[0] if models else None  # o servidor abre com o preciso
        self._http = httpx.AsyncClient(base_url=base_url, timeout=180, trust_env=False)

    def open_live(self, lean: bool = False) -> None:
        """Leva um a dois segundos; o estúdio chama ao abrir, fora do caminho da conversa."""
        if self._live_folder and not self.live:
            try:
                if not works(self._live_folder):
                    raise RuntimeError("este processador não executa o Parakeet")
                self.live = Parakeet(self._live_folder, max(2, min(4, (os.cpu_count() or 4) // 2)), lean)
            except Exception:  # noqa: BLE001 - o Whisper cuida da conversa
                log.exception("o reconhecimento rápido não abriu; usando o Whisper")
                self._live_folder = None

    async def healthy(self) -> bool:
        if self.live:
            return True
        try:
            return (await self._http.get("/", timeout=2)).status_code < 500
        except httpx.HTTPError:
            return False

    async def _send(self, path: str, **request) -> httpx.Response:
        try:
            return await self._http.post(path, **request)
        except httpx.ConnectError:
            if self.models:
                self._loaded = self.models[0]  # o servidor caiu; ao reabrir, volta com o preciso
            raise

    async def use(self, quick: bool) -> None:
        """Troca o modelo do servidor. O rápido abre em menos de um décimo de segundo."""
        if not self.models or self._loaded == self.models[quick]:
            return
        response = await self._send("/load", files={"model": (None, self.models[quick])})
        response.raise_for_status()
        self._loaded = self.models[quick]

    async def transcribe(self, audio: np.ndarray, prompt: str = "", quick: bool = False) -> Transcript:
        """`audio`: float32, mono, 16 kHz. `quick` troca um pouco de precisão por velocidade (conversa)."""
        started = time.perf_counter()
        if self.live:
            text = await asyncio.to_thread(self.live, audio)
            return Transcript(text, round((time.perf_counter() - started) * 1000))
        if self._start:
            await self._start()
        await self.use(quick)
        if len(audio) < SAMPLE_RATE:  # o Whisper erra com menos de 1 s
            audio = np.pad(audio, (0, SAMPLE_RATE - len(audio)))
        buffer = io.BytesIO()
        soundfile.write(buffer, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        # O Whisper sempre processa 30 s (1500 posições). Na conversa, limitamos ao tamanho da fala.
        context = min(1500, max(512, int(len(audio) / SAMPLE_RATE * 50) + 256)) if quick else 1500
        response = await self._send(
            "/inference",
            files={"file": ("fala.wav", buffer.getvalue(), "audio/wav")},
            data={
                "language": self.language,
                "response_format": "verbose_json",
                "temperature": "0.0",
                "audio_ctx": str(context),
                **({"prompt": prompt} if prompt else {}),
            },
        )
        response.raise_for_status()
        data = response.json()
        segments = data.get("segments") or []
        text = re.sub(r"\s+", " ", "".join(s.get("text", "") for s in segments) or data.get("text", "")).strip()
        no_speech = max((s.get("no_speech_prob", 0.0) for s in segments), default=0.0)
        if _PHANTOMS.match(text) and (no_speech > 0.3 or len(audio) < SAMPLE_RATE * 2.5 or "amara" in text.lower()):
            text = ""
        text = re.sub(r"\[[^\]]*\]|\([^)]*(música|risos|aplausos|silêncio)[^)]*\)", "", text, flags=re.I).strip()
        return Transcript(text, round((time.perf_counter() - started) * 1000), no_speech)
