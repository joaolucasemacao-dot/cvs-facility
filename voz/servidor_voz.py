"""Serviço de voz da CVS Facility — Kokoro-82M (hexgrad), em CPU, sem custo por áudio.

Rotas:
  GET  /saude          → situação (modelo carregado?, quantas vozes)
  GET  /vozes          → vozes REALMENTE presentes no arquivo de vozes instalado
  POST /falar          → {texto, voz, velocidade} → áudio WAV (24 kHz, mono)

A voz pode ser uma voz do modelo ("pm_alex") ou uma mistura de vozes reais ("pm_alex*0.8+pm_santa*0.2").
O modelo só é carregado no primeiro pedido, fica na memória para reaproveitar e é liberado após um tempo parado.

Iniciar:  python servidor_voz.py         (ou iniciar-voz.bat no Windows)
Variáveis (opcionais): VOZ_PORTA (8880), VOZ_HOST (127.0.0.1), VOZ_TOKEN, VOZ_ORIGENS, VOZ_LIBERAR_MIN (15),
VOZ_CACHE_MB (200), VOZ_MODELOS (pasta dos modelos).
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import os
import re
import threading
import time
import wave
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from baixar_modelos import ARQ_MODELO, ARQ_VOZES, garantir_modelos
from texto_ptbr import dividir, normalizar

AQUI = Path(__file__).parent
TOKEN = os.environ.get("VOZ_TOKEN", "").strip()
LIBERAR_APOS = float(os.environ.get("VOZ_LIBERAR_MIN", "15")) * 60
CACHE = Path(os.environ.get("VOZ_CACHE", AQUI / "cache"))
CACHE_MB = float(os.environ.get("VOZ_CACHE_MB", "200"))
TAXA = 24000
PAUSA_TRECHOS = 0.32  # segundos de silêncio entre trechos longos
TRECHO = int(os.environ.get("VOZ_TRECHO", "160"))  # caracteres por trecho (menor = menos memória)

IDIOMAS = {"a": "inglês (EUA)", "b": "inglês (Reino Unido)", "e": "espanhol", "f": "francês", "h": "hindi",
           "i": "italiano", "j": "japonês", "p": "português (Brasil)", "z": "chinês"}


class _Motor:
    """Carrega o Kokoro só quando precisa e reaproveita; um áudio por vez (memória baixa)."""

    def __init__(self) -> None:
        self._k = None
        self._uso = 0.0
        self._trava = threading.Lock()

    @property
    def carregado(self) -> bool:
        return self._k is not None

    def _obter(self):
        if self._k is None:
            import onnxruntime as ort
            from kokoro_onnx import Kokoro  # importa só quando for usar

            garantir_modelos()
            # medido: trechos curtos (TRECHO) mantêm o pico perto de 425 MB; até 4 núcleos dão fala ~4x mais rápida que o tempo real
            opcoes = ort.SessionOptions()
            opcoes.intra_op_num_threads = int(os.environ.get("VOZ_THREADS", "0")) or min(4, os.cpu_count() or 2)
            sessao = ort.InferenceSession(str(ARQ_MODELO), sess_options=opcoes, providers=["CPUExecutionProvider"])
            self._k = Kokoro.from_session(sessao, str(ARQ_VOZES))
        self._uso = time.time()
        return self._k

    def liberar_se_parado(self) -> None:
        if self._k is not None and time.time() - self._uso > LIBERAR_APOS and self._trava.acquire(blocking=False):
            try:
                self._k = None
            finally:
                self._trava.release()

    def gerar(self, trechos: list[str], estilo, velocidade: float) -> np.ndarray:
        with self._trava:
            k = self._obter()
            partes: list[np.ndarray] = []
            silencio = np.zeros(int(TAXA * PAUSA_TRECHOS), dtype=np.float32)
            for i, trecho in enumerate(trechos):
                audio, _ = k.create(trecho, voice=estilo, speed=velocidade, lang="pt-br", sentence_pause=0.3, clause_pause=0.12)
                partes.append(audio.astype(np.float32))
                if i < len(trechos) - 1:
                    partes.append(silencio)
            self._uso = time.time()
            return np.concatenate(partes) if partes else np.zeros(1, dtype=np.float32)


motor = _Motor()
_vozes_cache: dict[str, np.ndarray] | None = None


def _vozes() -> dict[str, np.ndarray]:
    global _vozes_cache
    if _vozes_cache is None:
        garantir_modelos()
        with np.load(ARQ_VOZES) as z:
            _vozes_cache = {k: z[k] for k in z.files}
    return _vozes_cache


def estilo_da_voz(spec: str):
    """'pm_alex' ou 'pm_alex*0.7+pm_santa*0.3' → id (str) ou estilo misturado (array). Só aceita vozes que existem."""
    vozes = _vozes()
    partes = [p.strip() for p in spec.split("+") if p.strip()]
    if not partes or len(partes) > 4:
        raise HTTPException(400, "Voz inválida.")
    pesos: list[tuple[str, float]] = []
    for p in partes:
        m = re.fullmatch(r"([a-z]{2}_[a-z0-9]+)(?:\*(\d*\.?\d+))?", p)
        if not m or m.group(1) not in vozes:
            raise HTTPException(400, f"A voz '{p}' não existe no modelo instalado.")
        pesos.append((m.group(1), float(m.group(2) or 1)))
    if len(pesos) == 1:
        return pesos[0][0]
    total = sum(w for _, w in pesos)
    if total <= 0:
        raise HTTPException(400, "Pesos da mistura inválidos.")
    return sum(vozes[n] * (w / total) for n, w in pesos).astype(np.float32)


def _wav(audio: np.ndarray, volume: float = 0.92) -> bytes:
    pico = float(np.abs(audio).max() or 1)
    sinal = audio * (volume / pico) if pico > volume else audio  # normaliza sem estourar
    # 15 ms de entrada/saída suave: sem estalos no começo e no fim
    n = min(int(TAXA * 0.015), len(sinal) // 2)
    if n:
        rampa = np.linspace(0, 1, n, dtype=np.float32)
        sinal = sinal.copy()
        sinal[:n] *= rampa
        sinal[-n:] *= rampa[::-1]
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TAXA)
        w.writeframes((np.clip(sinal, -1, 1) * 32767).astype(np.int16).tobytes())
    return buf.getvalue()


def _limpar_cache() -> None:
    arquivos = sorted(CACHE.glob("*.wav"), key=lambda p: p.stat().st_mtime)
    total = sum(p.stat().st_size for p in arquivos)
    while arquivos and total > CACHE_MB * 1024 * 1024:
        p = arquivos.pop(0)
        total -= p.stat().st_size
        p.unlink(missing_ok=True)


@asynccontextmanager
async def ciclo(_: FastAPI):
    CACHE.mkdir(parents=True, exist_ok=True)

    async def vigia():  # libera a memória do modelo depois de um tempo parado
        while True:
            await asyncio.sleep(60)
            motor.liberar_se_parado()

    tarefa = asyncio.create_task(vigia())
    yield
    tarefa.cancel()


app = FastAPI(title="CVS Facility — Voz (Kokoro)", lifespan=ciclo)
origens = [o.strip() for o in os.environ.get("VOZ_ORIGENS", "*").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origens, allow_methods=["GET", "POST"], allow_headers=["*"], expose_headers=["X-Cache", "X-Duracao"])


@app.middleware("http")
async def autenticar(request: Request, call_next):
    if TOKEN and request.method != "OPTIONS" and request.url.path != "/saude":
        enviado = request.headers.get("authorization", "").removeprefix("Bearer ").strip() or request.headers.get("x-voz-token", "")
        if not hashlib.sha256(enviado.encode()).digest() == hashlib.sha256(TOKEN.encode()).digest():
            return JSONResponse({"erro": "Token do serviço de voz inválido."}, status_code=401)
    return await call_next(request)


class Pedido(BaseModel):
    texto: str = Field(min_length=1, max_length=6000)
    voz: str = Field(default="pm_alex", max_length=120)
    velocidade: float = Field(default=1.0, ge=0.7, le=1.4)


@app.get("/saude")
def saude():
    return {"ok": True, "servico": "cvs-voz", "motor": "Kokoro-82M (ONNX, CPU)", "modelo_carregado": motor.carregado,
            "modelo_instalado": ARQ_MODELO.exists() and ARQ_VOZES.exists()}


@app.get("/vozes")
def vozes():
    lista = []
    for vid in sorted(_vozes()):
        lista.append({"id": vid, "idioma": IDIOMAS.get(vid[0], vid[0]), "genero": "feminina" if vid[1] == "f" else "masculina" if vid[1] == "m" else "?",
                      "portugues": vid.startswith("p")})
    return {"vozes": lista}


@app.post("/falar")
async def falar(p: Pedido):
    texto = normalizar(p.texto)
    if not re.search(r"\w", texto):
        raise HTTPException(400, "Não há texto para falar.")
    chave = hashlib.sha256(f"{texto}|{p.voz}|{p.velocidade:.2f}".encode()).hexdigest()[:32]
    arq = CACHE / f"{chave}.wav"
    if arq.exists():
        arq.touch()
        return Response(arq.read_bytes(), media_type="audio/wav", headers={"X-Cache": "hit", "Cache-Control": "private, max-age=86400"})
    estilo = estilo_da_voz(p.voz)
    trechos = dividir(texto, TRECHO)
    t0 = time.time()
    audio = await asyncio.to_thread(motor.gerar, trechos, estilo, p.velocidade)  # não trava o servidor
    dados = _wav(audio)
    try:
        arq.write_bytes(dados)
        _limpar_cache()
    except OSError:
        pass
    return Response(dados, media_type="audio/wav", headers={"X-Cache": "miss", "X-Duracao": f"{time.time() - t0:.2f}", "Cache-Control": "private, max-age=86400"})


if __name__ == "__main__":
    import uvicorn

    porta = int(os.environ.get("VOZ_PORTA") or os.environ.get("PORT") or 8880)
    host = os.environ.get("VOZ_HOST", "127.0.0.1")
    print(f"Serviço de voz da CVS Facility em http://{host}:{porta}  (Ctrl+C para encerrar)")
    try:
        garantir_modelos()  # baixa na primeira vez, antes de atender
    except Exception as e:  # noqa: BLE001
        print(f"Aviso: não consegui baixar os modelos agora ({e}). Vou tentar de novo no primeiro pedido.")
    uvicorn.run(app, host=host, port=porta, log_level="warning")
