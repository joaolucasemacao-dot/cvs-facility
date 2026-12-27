"""O cérebro no llama.cpp, que vem dentro do estúdio: o mesmo modelo que rodava no Ollama, com menos peso.

O arquivo do modelo é lido direto do disco. Mais da metade dele é uma tabela de palavras da qual cada resposta usa
poucas linhas, então ela não precisa ocupar a memória.
"""
from __future__ import annotations

import hashlib
import json
from collections.abc import AsyncIterator, Awaitable, Callable

import httpx

from .base import BrainError, GenerationOptions
from .ollama import gemma_prompt


def qwen_prompt(messages: list[dict]) -> str:
    """Formato do Qwen3 com o raciocínio desligado: pensar em voz baixa atrasaria a fala."""
    text = "".join(f"<|im_start|>{m['role']}\n{m['content'].strip()}<|im_end|>\n" for m in messages)
    if messages and messages[-1]["role"] == "assistant":
        return text.removesuffix("<|im_end|>\n")
    return text + "<|im_start|>assistant\n<think>\n\n</think>\n\n"


FORMATS = {
    "gemma": (gemma_prompt, ["<turn|>", "<|turn>", "<|channel>"]),
    "qwen": (qwen_prompt, ["<|im_end|>", "<|im_start|>", "<think>"]),
}


class LlamaBrain:
    resumable = True  # continua uma resposta parada no meio, sem refazer o que já leu
    gpu = False

    def __init__(
        self,
        base_url: str,
        model: str,
        key: str = "",
        start: Callable[[], Awaitable[None]] | None = None,
        stop: Callable[[], Awaitable[None]] | None = None,
    ):
        """`start` e `stop` ligam e desligam o processo do modelo: é assim que a memória dele volta para o computador."""
        self.model = model
        self._format, self._stop_words = FORMATS["gemma" if model.startswith("gemma") else "qwen"]
        self._start, self._stop = start, stop
        self.slot: int | None = None  # a vaga desta conversa: ninguém tira a personalidade já lida de lá
        self.spare: int | None = None  # onde ficam os textos longos à parte, como a ata
        self.keep = ""  # começo do nome do arquivo em que a personalidade lida fica guardada
        self._system = ""
        self._http = httpx.AsyncClient(
            base_url=base_url,
            headers={"Authorization": f"Bearer {key}"} if key else {},
            timeout=httpx.Timeout(180, connect=3),
            trust_env=False,
        )

    async def stream(self, messages: list[dict], options: GenerationOptions) -> AsyncIterator[str]:
        body = {
            "prompt": self._format(messages),
            "stream": True,
            "cache_prompt": True,
            "n_predict": options.max_tokens,
            "temperature": options.temperature,
            "repeat_penalty": options.repeat_penalty,
            "top_p": 0.9,
            "stop": self._stop_words,
            **({"json_schema": options.schema} if options.schema else {}),
        }
        if self.slot is not None:
            mine = messages[0]["content"] == self._system
            body["id_slot"] = self.slot if mine or self.spare is None else self.spare
        try:
            async with self._http.stream("POST", "/completion", json=body) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:300]
                    raise BrainError(f"o cérebro respondeu {response.status_code}: {detail}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = json.loads(line.removeprefix("data:"))
                    if error := data.get("error"):
                        raise BrainError(str(error.get("message", error) if isinstance(error, dict) else error))
                    if piece := data.get("content"):
                        yield piece
                    if data.get("stop"):
                        return
        except httpx.HTTPError as error:
            raise BrainError(f"o cérebro não respondeu ({type(error).__name__})") from error

    async def status(self) -> dict:
        try:
            ok = (await self._http.get("/health", timeout=3)).status_code == 200
        except httpx.HTTPError:
            ok = False
        return {"online": ok, "model": self.model, "installed": True}

    async def warm_up(self, messages: list[dict]) -> None:
        """Abre o modelo, se estiver fechado, e já lê a personalidade, para a 1ª resposta não esperar por isso."""
        if self._start:
            await self._start()
        known, self._system = self._system == messages[0]["content"], messages[0]["content"]
        name = f"{self.keep}-{hashlib.sha256((self.model + self._system).encode()).hexdigest()[:24]}.bin"
        stored = not known and self.slot is not None and self.keep and await self._slot("restore", name)
        async for _ in self.stream(messages, GenerationOptions(max_tokens=1)):
            pass
        if not known and not stored and self.slot is not None and self.keep:
            await self._slot("save", name)

    async def _slot(self, action: str, name: str) -> bool:
        """Ler a personalidade leva de 10 a 30 s sem placa de vídeo; trazer a leitura pronta do disco, menos de 1 s."""
        try:
            reply = await self._http.post(f"/slots/{self.slot}", params={"action": action}, json={"filename": name})
            return reply.status_code == 200 and reply.json().get("n_restored" if action == "restore" else "n_saved", 0) > 0
        except (httpx.HTTPError, ValueError):
            return False

    async def release(self) -> None:
        if self._stop:
            await self._stop()
