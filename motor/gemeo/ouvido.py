"""O reconhecimento de fala, um só para todas as sessões deste computador: python -m gemeo.ouvido --porta 8611"""
from __future__ import annotations

import argparse
import asyncio
import hmac
import os
import time
from pathlib import Path

import numpy as np
import uvicorn
from dhs_speech.parakeet import Parakeet
from fastapi import FastAPI, HTTPException, Request


def servir(pasta: Path, nucleos: int, chave: str) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    modelo, vez = Parakeet(pasta, nucleos), asyncio.Lock()

    @app.get("/health")
    def saude():
        return {"ok": True}

    @app.post("/transcrever")
    async def transcrever(pedido: Request):
        """Som de 16 kHz, 16 bits. Nada é gravado."""
        if not hmac.compare_digest(pedido.headers.get("x-dhs-token", "").encode(), chave.encode()):
            raise HTTPException(401)
        som = np.frombuffer(await pedido.body(), "<i2").astype(np.float32) / 32768
        comeco = time.perf_counter()
        async with vez:
            texto = await asyncio.to_thread(modelo, som)
        return {"texto": texto, "ms": round((time.perf_counter() - comeco) * 1000)}

    return app


if __name__ == "__main__":
    leitor = argparse.ArgumentParser()
    leitor.add_argument("--modelo", type=Path, required=True)
    leitor.add_argument("--porta", type=int, required=True)
    leitor.add_argument("--nucleos", type=int, default=2)
    a = leitor.parse_args()
    uvicorn.run(servir(a.modelo, a.nucleos, os.environ["DHS_TOKEN"]), host="127.0.0.1", port=a.porta, log_level="warning")
