"""A voz que vem da nuvem (Cartesia ou ElevenLabs), pelo servidor da empresa: a chave do fornecedor nunca chega aqui.

A conversa não percebe a diferença: pede uma frase e recebe o som aos pedaços. Se a nuvem falhar antes do primeiro som, a
voz deste computador fala no lugar e fica até o fim, para a pessoa não ouvir duas vozes se alternando."""
from __future__ import annotations

import hashlib
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from dhs.voice import VoiceStudio

log = logging.getLogger("gemeo.nuvem")
EMOCAO = {"alegre": "animada", "pesado": "acolhedora", "surpresa": "curiosa"}  # o que muda no tom com o sentido da frase


class VozDaNuvem(VoiceStudio):
    def __init__(self, loja, servicos, ouvido, endereco: dict, qual: dict, sessao: str):
        super().__init__(loja, servicos, ouvido)
        self.endereco, self.qual, self.sessao = endereco, qual, sessao
        self.http = httpx.AsyncClient(headers={"Authorization": f"Bearer {endereco['chave']}"}, timeout=httpx.Timeout(20, connect=4))
        self.viva = servicos.da_nuvem = True

    def pasta(self, raiz: Path) -> Path:
        """Os começos de resposta gravados com esta voz, para não pagar por eles de novo."""
        return raiz / f"nuvem-{hashlib.sha256(json.dumps(self.qual, sort_keys=True).encode()).hexdigest()[:16]}"

    def request_body(self, text: str, options: dict, request_id: str | None = None) -> dict:
        corpo = super().request_body(text, options, request_id)
        return {**corpo, "nuvem": self.qual} if self.viva else corpo

    @asynccontextmanager
    async def stream(self, body: dict, timeout: float = 180):
        if self.viva:
            pedido = {"text": body["text"], "voz": self.qual, "sessao": self.sessao, "emocao": EMOCAO.get(body.get("mood"))}
            canal = self.http.stream("POST", self.endereco["url"], json=pedido)
            try:
                resposta = await canal.__aenter__()
            except httpx.HTTPError as erro:
                self._desistir(type(erro).__name__)
            else:
                try:
                    if resposta.status_code == 200:
                        yield resposta
                        return
                finally:
                    await canal.__aexit__(None, None, None)
                self._desistir(str(resposta.status_code))
        async with super().stream(body, timeout) as resposta:
            yield resposta

    def _desistir(self, motivo: str) -> None:
        log.warning("a voz da nuvem não respondeu (%s): sigo com a voz deste computador", motivo)
        self.viva = self.services.da_nuvem = False
