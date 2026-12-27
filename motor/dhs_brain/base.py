"""Interface do cérebro conversacional. Novos modelos locais só precisam implementar `Brain`."""
from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Protocol


@dataclass
class GenerationOptions:
    max_tokens: int = 220
    temperature: float = 0.7
    repeat_penalty: float = 1.12
    schema: dict | None = None  # obriga a resposta a ser um JSON neste formato


class BrainError(RuntimeError):
    """O modelo de linguagem não está disponível."""


class Brain(Protocol):
    model: str

    def stream(self, messages: list[dict], options: GenerationOptions) -> AsyncIterator[str]: ...

    async def status(self) -> dict: ...

    async def warm_up(self, messages: list[dict]) -> None: ...

    async def release(self) -> None:
        """Sai da memória até a próxima pergunta."""
