"""Os motores pesados (voz, ouvido, cérebro), abertos uma vez por computador e divididos entre as sessões."""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import secrets
import subprocess
import sys
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import psutil
from dhs_brain.base import BrainError, GenerationOptions
from dhs_brain.llama import LlamaBrain
from dhs_speech.recognizer import Transcript

log = logging.getLogger("gemeo.motores")
MODELOS = Path(os.environ.get("GEMEO_MODELOS") or Path(__file__).resolve().parents[1] / "modelos")
PASTA = Path(__file__).resolve().parents[1]


def _junto() -> None:
    """No Linux, o filho fecha se quem o abriu cair: motor órfão segura a porta e a memória."""
    import ctypes
    import signal

    ctypes.CDLL("libc.so.6", use_errno=True).prctl(1, signal.SIGTERM)


def abrir_junto(comando: list[str], **opcoes) -> subprocess.Popen:
    return subprocess.Popen(comando, preexec_fn=_junto if sys.platform == "linux" else None, **opcoes)


def ceder(pid: int, quanto: int) -> None:
    """Quem passa na frente quando falta processador: voz (0), cérebro (1), ouvido (2), vídeo (5). Com o vídeo em 10, ele caía a 11 quadros por segundo.

    As linhas de trabalho do cérebro e da voz andam em passo: basta uma ficar esperando para todas esperarem. Com três vídeos
    na mesma máquina, ler 25 palavras levava 10 s e falar uma frase, 60 s. Um quadro a menos por segundo não se nota; um
    silêncio, sim. Baixar o vídeo, em vez de subir os outros, não pede permissão especial ao sistema nem ao contêiner.
    Chame logo ao abrir: vale para as linhas criadas depois."""
    with contextlib.suppress(psutil.Error, OSError, ValueError):
        if quanto and sys.platform != "win32":
            psutil.Process(pid).nice(quanto)


def cerebro_local() -> tuple[str, Path] | None:
    """O llama.cpp e o arquivo do modelo, se estiverem neste computador."""
    programa = os.environ.get("GEMEO_LLAMA") or str(MODELOS.parent / "bin" / "llama" / "llama-server")
    arquivo = os.environ.get("GEMEO_CEREBRO") or next(map(str, sorted((MODELOS / "llm").glob("*.gguf"))), "")
    return (programa, Path(arquivo)) if arquivo and Path(programa).exists() and Path(arquivo).exists() else None


@dataclass
class Motor:
    nome: str
    porta: int
    comando: list[str]
    ambiente: dict = field(default_factory=dict)
    processo: subprocess.Popen | None = None
    pronto: bool = False
    quedas: int = 0
    voltar_em: float = 0.0
    bom_desde: float = 0.0


def _portas(quantas: int) -> list[int]:
    """Portas livres de verdade: um trabalhador antigo que ainda está fechando não atrapalha o novo."""
    import socket

    abertas = [socket.socket() for _ in range(quantas)]
    for s in abertas:
        s.bind(("127.0.0.1", 0))
    portas = [s.getsockname()[1] for s in abertas]
    for s in abertas:
        s.close()
    return portas


class Motores:
    """Liga, vigia e religa. Quem usa são os processos das sessões, pelos endereços locais."""

    def __init__(self, perfis: Path, registros: Path, vagas: int, com_cerebro: bool = True):
        self.chave = secrets.token_hex(24)
        self.estados: Path | None = None  # personalidades já lidas pelo cérebro local
        self.registros, self.vagas = registros, vagas
        registros.mkdir(parents=True, exist_ok=True)
        nucleos = psutil.cpu_count() or 4
        porta_voz, porta_ouvido, porta_cerebro = _portas(3)
        voz = MODELOS / "voice" / os.environ.get("GEMEO_VOZ", "Qwen3-TTS-12Hz-0.6B-Base")
        self.lista = {
            "voz": Motor("voz", porta_voz, [
                sys.executable, "-m", "dhs_voice.server", "--model", str(voz), "--profiles", str(perfis), "--port", str(porta_voz),
                "--ready", str(MODELOS / "voice" / "supertonic-2"),
            ], {"DHS_VOICE_THREADS": str(max(1, nucleos - 1))}),
            "ouvido": Motor("ouvido", porta_ouvido, [
                sys.executable, "-m", "gemeo.ouvido", "--modelo", str(MODELOS / "asr" / "parakeet"), "--porta", str(porta_ouvido),
                "--nucleos", str(max(1, min(4, nucleos // 2))),
            ]),
        }  # fmt: skip
        if com_cerebro and (local := cerebro_local()):
            programa, arquivo = local
            self.estados = registros.parent / "estados"
            self.estados.mkdir(mode=0o700, exist_ok=True)
            # Metade dos núcleos: sozinho, o cérebro rende mais com 3 linhas em 4 núcleos; com vídeo e voz juntos, rende menos (6,6 contra 7,7 pedaços de palavra por segundo).
            self.lista["cerebro"] = Motor("cerebro", porta_cerebro, [
                programa, "-m", str(arquivo), "--host", "127.0.0.1", "--port", str(porta_cerebro), "-c", str(4096 * (vagas + 1)),
                "-np", str(vagas + 1), "--slot-save-path", str(self.estados), "-t", str(max(1, nucleos // 2 if vagas > 1 else nucleos - 1)), "--poll", "0", "--offline", "--no-ui", "--swa-full", "--cache-ram", "0",
            ], {"LLAMA_API_KEY": self.chave})  # fmt: skip
        self.gerador = (os.environ.get("GEMEO_ROSTO_URL") or "").rstrip("/")  # o rosto gerado fica na máquina com placa de vídeo
        self.gerador_chave = os.environ.get("GEMEO_ROSTO_CHAVE", "")
        self.gerador_info: dict = {}
        self.rostos = 0
        self._vigia: asyncio.Task | None = None
        self.http = httpx.AsyncClient(timeout=5, trust_env=False)

    def enderecos(self) -> dict:
        local = {nome: f"http://127.0.0.1:{m.porta}" for nome, m in self.lista.items()}
        modelo = "gemma"
        if "cerebro" in self.lista:
            nome = Path(self.lista["cerebro"].comando[2]).name.lower()
            modelo = os.environ.get("GEMEO_FORMATO") or ("qwen" if "qwen" in nome else "gemma")
        rosto = {"url": self.gerador, "chave": self.gerador_chave} if self.rostos else None
        return {**local, "chave": self.chave, "formato": modelo, "vagas": self.vagas, "rosto": rosto}

    async def olhar_gerador(self) -> None:
        """Quantos rostos gerados cabem ao mesmo tempo na placa. Zero: não há gerador, ou ele não acompanha uma conversa."""
        if not self.gerador:
            return
        try:
            resposta = await self.http.get(self.gerador + "/health", headers={"x-dhs-token": self.gerador_chave})
            resposta.raise_for_status()
            self.gerador_info = resposta.json()
        except (httpx.HTTPError, ValueError):
            self.gerador_info = {}
        ritmo = self.gerador_info.get("ritmo")
        self.rostos = int(0.95 / ritmo) if ritmo and self.gerador_info.get("ao_vivo") else 0

    def _abrir(self, motor: Motor) -> None:
        with (self.registros / f"{motor.nome}.log").open("ab") as registro:
            motor.processo = abrir_junto(
                motor.comando, stdout=registro, stderr=registro, stdin=subprocess.DEVNULL, cwd=PASTA,
                env={**os.environ, **motor.ambiente, "DHS_TOKEN": self.chave, "PYTHONUTF8": "1", "HF_HUB_OFFLINE": "1"},
            )  # fmt: skip
        ceder(motor.processo.pid, {"voz": 0, "cerebro": 1}.get(motor.nome, 2))
        motor.pronto, motor.bom_desde = False, 0.0

    async def ligar(self, espera: float = 240) -> None:
        for motor in self.lista.values():
            self._abrir(motor)
        limite = time.time() + espera
        while time.time() < limite and not all(m.pronto for m in self.lista.values()):
            await asyncio.sleep(0.5)
            await self._conferir()
        if faltam := [m.nome for m in self.lista.values() if not m.pronto]:
            raise RuntimeError(f"não abriram: {', '.join(faltam)} (veja {self.registros})")
        await self.olhar_gerador()
        self._vigia = asyncio.create_task(self._vigiar())

    async def _conferir(self) -> None:
        for motor in self.lista.values():
            if motor.processo and motor.processo.poll() is not None:
                motor.pronto = False
                if not motor.voltar_em:
                    motor.quedas += 1
                    espera = 0 if motor.quedas == 1 else min(60, 2**motor.quedas)
                    motor.voltar_em = time.time() + espera
                    log.warning("%s fechou (código %s); religando em %s s", motor.nome, motor.processo.returncode, espera)
                if time.time() >= motor.voltar_em:
                    motor.voltar_em = 0.0
                    self._abrir(motor)
                continue
            try:
                resposta = await self.http.get(
                    f"http://127.0.0.1:{motor.porta}/health", headers={"x-dhs-token": self.chave}
                )
                motor.pronto = resposta.status_code == 200
                motor.bom_desde = motor.bom_desde or time.time()
                if time.time() - motor.bom_desde > 300:
                    motor.quedas = 0
            except httpx.HTTPError:
                motor.pronto = False

    async def _vigiar(self) -> None:
        while True:
            await asyncio.sleep(2)
            await self._conferir()
            await self.olhar_gerador()

    @property
    def prontos(self) -> bool:
        return all(m.pronto for m in self.lista.values())

    @property
    def quebrado(self) -> str | None:
        """Um motor que cai sem parar: este computador não deve receber reunião nova."""
        return next((m.nome for m in self.lista.values() if m.quedas > 2 and not m.pronto), None)

    def guardados(self) -> list[str]:
        """De quais clones ainda há uma leitura no disco."""
        return sorted({a.name.rsplit("-", 1)[0] for a in self.estados.glob("*.bin")}) if self.estados else []

    def esquecer(self, clones: list[str] | None = None) -> None:
        """Apaga as leituras de clones excluídos e as que ninguém usa há uma semana."""
        for arquivo in self.estados.glob("*.bin") if self.estados else []:
            if arquivo.name.rsplit("-", 1)[0] in (clones or []) or time.time() - arquivo.stat().st_atime > 7 * 86400:
                arquivo.unlink(missing_ok=True)

    async def desligar(self) -> None:
        if self._vigia:
            self._vigia.cancel()
        for motor in self.lista.values():
            if motor.processo and motor.processo.poll() is None:
                motor.processo.terminate()
        for motor in self.lista.values():
            if motor.processo:
                with contextlib.suppress(subprocess.TimeoutExpired):
                    await asyncio.to_thread(motor.processo.wait, 8)
                if motor.processo.poll() is None:
                    motor.processo.kill()
        await self.http.aclose()


# ── do lado da sessão ───────────────────────────────────────────────────────


@dataclass
class _Servico:
    url: str
    info: dict = field(default_factory=dict)
    state: str = "pronto"


class Servicos:
    """O que a conversa enxerga dos motores."""

    def __init__(self, enderecos: dict, voz_pronta: bool = False):
        self.token, self.voz_pronta = enderecos["chave"], voz_pronta
        self.da_nuvem = False  # a voz não ocupa este computador
        self.services = {"voice": _Servico(enderecos["voz"]), "avatar": _Servico("http://127.0.0.1:9")}
        self.http = httpx.AsyncClient(headers={"x-dhs-token": self.token}, timeout=30, trust_env=False)

    def ready(self, nome: str) -> bool:
        return True

    async def recovered(self, nome: str, timeout: float = 120) -> bool:
        limite = time.time() + timeout
        while time.time() < limite:
            if await self.olhar():
                return True
            await asyncio.sleep(1)
        return False

    async def olhar(self) -> bool:
        """O ritmo da voz conta também quem mais está na fila dela."""
        try:
            info = (await self.http.get(self.services["voice"].url + "/health", timeout=3)).json()
        except (httpx.HTTPError, ValueError):
            return False
        if self.da_nuvem:
            self.services["voice"].info = {**info, "rtf": 0.15}
            return True
        ritmo = info.get("rtf_pronta") or 0.2 if self.voz_pronta else info.get("rtf")  # cada motor de voz tem o seu
        self.services["voice"].info = {**info, "rtf": ritmo and ritmo * (1 + max(0, info.get("fila", 0) - 1))}
        return True


class Ouvido:
    def __init__(self, url: str, chave: str):
        self.http = httpx.AsyncClient(base_url=url, headers={"x-dhs-token": chave}, timeout=60, trust_env=False)

    async def transcribe(self, audio, prompt: str = "", quick: bool = False) -> Transcript:
        pcm = (audio.clip(-1, 1) * 32767).astype("<i2").tobytes()
        resposta = await self.http.post("/transcrever", content=pcm)
        resposta.raise_for_status()
        dado = resposta.json()
        return Transcript(dado["texto"], dado["ms"])

    async def healthy(self) -> bool:
        return True


class CerebroDaEmpresa:
    """A inteligência que a empresa já usa na CVS. Só o texto da conversa sai daqui; a chave fica no servidor dela."""

    resumable = False
    gpu = True  # roda fora deste computador: não disputa o processador com a voz

    def __init__(self, url: str, chave: str, reserva: LlamaBrain | None = None):
        self.model = "empresa"
        self.url, self.reserva = url, reserva
        self.http = httpx.AsyncClient(headers={"Authorization": f"Bearer {chave}"}, timeout=httpx.Timeout(60, connect=5))

    async def stream(self, messages: list[dict], options: GenerationOptions) -> AsyncIterator[str]:
        corpo = {
            "mensagens": messages, "maximo": options.max_tokens, "temperatura": options.temperature, "formato": options.schema,
        }  # fmt: skip
        saiu = False
        try:
            async with self.http.stream("POST", self.url, json=corpo) as resposta:
                if resposta.status_code != 200:
                    raise BrainError(f"o cérebro da empresa respondeu {resposta.status_code}")
                async for linha in resposta.aiter_lines():
                    if not linha.startswith("data:"):
                        continue
                    dado = json.loads(linha[5:])
                    if dado.get("erro"):
                        raise BrainError(dado["erro"])
                    if texto := dado.get("t"):
                        saiu = True
                        yield texto
            return
        except (httpx.HTTPError, BrainError) as erro:
            if saiu or not self.reserva:
                raise BrainError(f"o cérebro da empresa não respondeu ({type(erro).__name__})") from erro
            log.warning("usando o cérebro local: %s", erro)
        async for pedaco in self.reserva.stream(messages, options):
            yield pedaco

    async def status(self) -> dict:
        return {"online": True, "model": self.model, "installed": True}

    async def warm_up(self, messages: list[dict]) -> None:
        """Nada a aquecer: cada chamada paga seria à toa."""

    async def release(self) -> None: ...


def abrir_cerebro(enderecos: dict, empresa: dict | None, vaga: int | None = None, clone: str = ""):
    local = LlamaBrain(enderecos["cerebro"], enderecos["formato"], enderecos["chave"]) if "cerebro" in enderecos else None
    if local and vaga is not None and vaga < enderecos["vagas"]:
        local.slot, local.spare, local.keep = vaga, enderecos["vagas"], clone
    if empresa:
        return CerebroDaEmpresa(empresa["url"], empresa["chave"], local)
    if not local:
        raise RuntimeError("nenhum cérebro disponível neste computador")
    return local
