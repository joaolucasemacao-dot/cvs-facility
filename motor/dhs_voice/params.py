"""Ajustes de fala comuns aos dois motores."""
from __future__ import annotations

from dataclasses import dataclass

SAMPLE_RATE = 24_000


class Cancelled(Exception):
    """Geração interrompida de propósito (o usuário começou a falar)."""


@dataclass
class SpeechParams:
    temperature: float = 0.9
    top_p: float = 1.0
    top_k: int = 50
    prosody_temperature: float = 0.9
    language: str = "Portuguese"

    def generate_kwargs(self, text: str) -> dict:
        # ~12,5 quadros/s; a fala mais lenta plausível fica perto de 6 caracteres por segundo.
        limit = max(60, int(len(text) / 6 * 12.5) + 50)
        return {
            "do_sample": True,
            "temperature": self.temperature,
            "top_p": self.top_p,
            "top_k": self.top_k,
            "subtalker_dosample": True,
            "subtalker_temperature": self.prosody_temperature,
            "subtalker_top_p": self.top_p,
            "subtalker_top_k": self.top_k,
            "repetition_penalty": 1.05,
            "max_new_tokens": min(limit, 2048),
        }
