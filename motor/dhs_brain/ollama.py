from __future__ import annotations

import contextlib
import json
from collections.abc import AsyncIterator

import httpx

from .base import BrainError, GenerationOptions

STAND_INS = ("gemma4:e2b", "qwen3:4b", "qwen3:1.7b")


def gemma_prompt(messages: list[dict]) -> str:
    """Formato de conversa do Gemma 4. Uma resposta pela metade no fim fica aberta, para o modelo continuar."""
    roles = {"assistant": "model"}
    text = "".join(f"<|turn>{roles.get(m['role'], m['role'])}\n{m['content'].strip()}<turn|>\n" for m in messages)
    if messages and messages[-1]["role"] == "assistant":
        return text.removesuffix("<turn|>\n")
    return text + "<|turn>model\n"


class OllamaBrain:
    resumable = True  # continua uma resposta parada no meio, sem refazer o que já leu

    def __init__(
        self, base_url: str, model: str, context: int = 4096, keep_alive: str = "30m", gpu: bool = True, threads: int = 0,
    ):  # fmt: skip
        self.use(model)
        self.context = context
        self.keep_alive = keep_alive
        self.gpu = gpu
        self.threads = threads  # 0: o Ollama escolhe
        self._http = httpx.AsyncClient(
            base_url=base_url, timeout=httpx.Timeout(180, connect=3), trust_env=False
        )

    def use(self, model: str) -> None:
        self.model = model
        self.gemma = model.startswith("gemma4")

    def _payload(self, messages: list[dict], options: GenerationOptions) -> dict:
        if self.gemma:
            # O formato automático do Ollama fecha a resposta pela metade em vez de continuá-la.
            request = {"prompt": gemma_prompt(messages), "raw": True}
        else:
            request = {"messages": messages, "think": False}  # o raciocínio do Qwen3 atrasaria a fala
        return {
            "model": self.model,
            **request,
            "stream": True,
            **({"format": options.schema} if options.schema else {}),
            "keep_alive": self.keep_alive,
            "options": {
                "num_ctx": self.context,
                "num_predict": options.max_tokens,
                "temperature": options.temperature,
                "repeat_penalty": options.repeat_penalty,
                "top_p": 0.9,
                **({"stop": ["<turn|>", "<|turn>", "<|channel>"]} if self.gemma else {}),
                **({} if self.gpu else {"num_gpu": 0}),
                **({"num_thread": self.threads} if self.threads else {}),
            },
        }

    async def stream(self, messages: list[dict], options: GenerationOptions) -> AsyncIterator[str]:
        path = "/api/generate" if self.gemma else "/api/chat"
        try:
            async with self._http.stream("POST", path, json=self._payload(messages, options)) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:300]
                    raise BrainError(f"Ollama respondeu {response.status_code}: {detail}")
                async for line in response.aiter_lines():
                    if not line:
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise BrainError(data["error"])
                    if piece := data.get("response", "") if self.gemma else data.get("message", {}).get("content", ""):
                        yield piece
                    if data.get("done"):
                        return
        except httpx.HTTPError as error:
            raise BrainError(f"Ollama não respondeu ({type(error).__name__})") from error

    async def status(self) -> dict:
        try:
            tags = (await self._http.get("/api/tags", timeout=3)).json()
        except (httpx.HTTPError, ValueError):
            return {"online": False, "model": self.model, "installed": False}
        names = {m["name"] for m in tags.get("models", [])}
        installed = self.model in names or f"{self.model}:latest" in names
        if not installed and (other := next((m for m in STAND_INS if m in names), None)):
            self.use(other)  # o instalador escolhe um destes quando o Ollama do computador é antigo
            installed = True
        return {"online": True, "model": self.model, "installed": installed}

    async def warm_up(self, messages: list[dict]) -> None:
        """Carrega o modelo e já deixa a personalidade no cache, para a 1ª resposta não esperar por isso."""
        async for _ in self.stream(messages, GenerationOptions(max_tokens=1)):
            pass

    async def release(self) -> None:
        """Sai da memória até a próxima pergunta."""
        with contextlib.suppress(httpx.HTTPError):
            await self._http.post("/api/generate", json={"model": self.model, "keep_alive": 0}, timeout=20)
