"""O computador que faz o trabalho pesado: rosto, voz, ouvido e cérebro.

Pergunta ao Motor de Reuniões o que fazer, abre um processo por sessão e conta quanto ainda cabe. Vários trabalhadores
podem rodar ao mesmo tempo, em máquinas diferentes. Uso: python -m gemeo.trabalhador
"""
from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import platform
import secrets
import shutil
import signal
import sys
import tarfile
import tempfile
import time
from pathlib import Path

import httpx
import psutil
from dhs_voice.ready import FILE as VOZ_PRONTA
from dhs_voice.ready import VOICES

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None

from .conferir import Conferente
from .motores import PASTA, Motores, abrir_junto, ceder

log = logging.getLogger("gemeo.trabalhador")
FALA = 0.22  # parte do tempo em que um clone fala numa reunião: o que pesa na fila da voz
ESTIMADO = {"voz_ritmo": 1.7, "video_nucleos": 0.55, "sessao_mb": 900}  # até haver medida desta máquina


def vagas_de(nucleos: int, livre_gb: float, m: dict) -> dict:
    """Quantas reuniões cabem, e quantas cabem com resposta rápida. O menor dos limites manda.

    Sem placa de vídeo, cada vídeo a mais tira processador da voz, e ela fica mais lenta para todos."""
    ritmo, video, memoria = (m.get(k) or v for k, v in ESTIMADO.items())
    linhas = max(1, nucleos - 1)  # os núcleos que a voz usa quando tem todos

    def cabe(n: int, folga: float) -> bool:
        sobra = 1 if m.get("voz_na_placa") else min(1.0, (nucleos - (n - 1) * video) / linhas)  # o ritmo já é com um vídeo
        return sobra > 0 and FALA * n * ritmo / sobra <= folga

    ate = lambda folga: next((n - 1 for n in range(1, 65) if not cabe(n, folga)), 64)  # noqa: E731
    limites = {
        "voz": max(1, ate(0.9)),  # nunca zero: sem reunião não haveria medida nova, e um dia ruim fecharia a máquina para sempre
        "processador": 0.75 * nucleos / video,
        "memória": max(0.0, livre_gb - 1) * 1000 / memoria,
    }
    qual = min(limites, key=limites.get)
    vagas = max(0, int(limites[qual]))
    return {"vagas": vagas, "limite": qual, "confortavel": max(1, min(vagas, ate(0.5)))}


def sozinho(arquivo: Path, espera: float = 45):
    """Um servidor por pasta: dois apagariam os arquivos abertos um do outro. Ao reiniciar, espera o anterior sair."""
    trava = arquivo.open("w")
    if fcntl is None:
        return trava
    limite = time.monotonic() + espera
    while True:
        try:
            fcntl.flock(trava, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return trava
        except OSError:
            if time.monotonic() > limite:
                raise SystemExit(f"Já existe um servidor de clones usando {arquivo.parent}. Feche o outro ou use outra pasta (GEMEO_DADOS).") from None
            time.sleep(0.5)


def usar_voz_pronta(pasta: Path, voz: str) -> None:
    """Troca a voz do pacote por uma das prontas: nada da voz do corpo fica nesta pasta."""
    if voz not in VOICES:
        raise RuntimeError("voz pronta desconhecida")
    shutil.rmtree(pasta / "voice", ignore_errors=True)
    (pasta / "voice" / "refs").mkdir(parents=True)
    (pasta / "voice" / "refs" / VOZ_PRONTA).write_text(json.dumps({"voz": voz}), encoding="utf-8")
    ficha = json.loads((pasta / "profile.json").read_text(encoding="utf-8"))
    ficha["voice"] = {**ficha["voice"], "status": "concluido", "takes": [], "clone": {"created_at": 0, "model": "supertonic-2", "pronta": voz}}
    (pasta / "profile.json").write_text(json.dumps(ficha), encoding="utf-8")


class Trabalhador:
    def __init__(self) -> None:
        self.url = os.environ.get("MOTOR_URL", "http://127.0.0.1:8790").rstrip("/")
        dados = Path(os.environ.get("GEMEO_DADOS") or PASTA / "dados")
        dados.mkdir(parents=True, exist_ok=True)
        self.trava = sozinho(dados / "trava")
        # O rosto e a voz abertos só existem aqui, enquanto há sessão. O que sobrou de uma queda é apagado ao abrir.
        for velha in dados.glob("aberto-*"):
            shutil.rmtree(velha, ignore_errors=True)
        self.pasta = Path(tempfile.mkdtemp(prefix="aberto-", dir=dados))
        self.perfis = self.pasta / "perfis"
        self.perfis.mkdir(mode=0o700)
        self.registros = dados / "registros"
        self.guardado = dados / "medidas.json"
        # O começo do nome é da máquina e o fim é desta vez: ao reiniciar, ela não conta em dobro.
        marca = dados / "maquina"
        if not marca.exists():
            marca.write_text(secrets.token_hex(8))
        maquina = hashlib.sha256(f"{platform.node()}|{marca.read_text()}".encode()).hexdigest()[:12]
        self.id = os.environ.get("GEMEO_ID") or f"t-{maquina}-{secrets.token_hex(4)}"
        self.nome = os.environ.get("GEMEO_NOME") or platform.node()[:40] or "servidor"
        self.http = httpx.AsyncClient(
            base_url=f"{self.url}/motor", headers={"Authorization": f"Bearer {os.environ['TRABALHADOR_CHAVE']}"},
            timeout=httpx.Timeout(40, connect=5), trust_env=not self.url.startswith("http://127."),
        )  # fmt: skip
        self.sessoes: dict[str, dict] = {}
        self.saindo = asyncio.Event()
        try:
            self.medido = json.loads(self.guardado.read_text())
        except (OSError, ValueError):
            self.medido = {}
        self.motores = Motores(
            self.perfis, self.registros, max(4, int(os.environ.get("GEMEO_VAGAS") or 0))
        )
        self.conferente: Conferente | None = None
        self.livre_antes = psutil.virtual_memory().available / 1e9
        self.tarefas: set[asyncio.Task] = set()
        self.ligado = False

    # ── quanto cabe ─────────────────────────────────────────────────────

    def capacidade(self) -> dict:
        nucleos = psutil.cpu_count() or 4
        em_uso = sum(s["mb"] for s in self.sessoes.values()) / 1000
        livre = psutil.virtual_memory().available / 1e9 + em_uso
        conta = vagas_de(nucleos, livre, {**self.medido, "voz_na_placa": bool(placa())})
        if (rostos := self.motores.rostos) and rostos < conta["vagas"]:
            conta |= {"vagas": rostos, "limite": "placa de vídeo do rosto", "confortavel": min(rostos, conta["confortavel"])}
        if fixo := os.environ.get("GEMEO_VAGAS"):
            conta |= {"vagas": int(fixo), "limite": "definido por quem instalou"}
        if not self.ligado or self.motores.quebrado:
            conta |= {"vagas": 0, "limite": f"o motor “{self.motores.quebrado}” não abre" if self.ligado else "ainda ligando"}
        return {
            "vagas": conta["vagas"],
            "medido": {
                **{k: round(self.medido.get(k) or v, 2) for k, v in ESTIMADO.items()}, "estimado": not self.medido.get("voz_ritmo"),
                "nucleos": nucleos, "memoria_gb": round(psutil.virtual_memory().total / 1e9, 1), "placa": placa(),
                "rosto": self.rosto(),
                "limite": conta["limite"], "confortavel": conta["confortavel"], "carga": round(psutil.cpu_percent()),
                "memoria_livre_gb": round(psutil.virtual_memory().available / 1e9, 1),
            },
        }  # fmt: skip

    def rosto(self) -> dict:
        """Qual rosto este servidor usa, e por quê: aparece no painel em vez de ficar escondido."""
        m, info = self.motores, self.motores.gerador_info
        if m.rostos:
            return {"tipo": "gerado", "versao": info["versao"], "ritmo": info["ritmo"], "cabem": m.rostos}
        motivo = "sem placa de vídeo ligada (GEMEO_ROSTO_URL)" if not m.gerador else "o gerador não respondeu" if not info else "o gerador é lento demais para conversar ao vivo"
        return {"tipo": "simples", "motivo": motivo}

    async def medir(self) -> None:
        """O custo de verdade, tirado das próprias reuniões."""
        mudou = False
        with contextlib.suppress(httpx.HTTPError, ValueError):
            voz = (await self.motores.http.get(
                self.motores.enderecos()["voz"] + "/health", headers={"x-dhs-token": self.motores.chave}
            )).json()  # fmt: skip
            # Com várias falas ao mesmo tempo o ritmo piora; o custo da máquina se mede com uma só.
            if voz.get("rtf") and len(self.sessoes) <= 1:
                self.medido["voz_ritmo"], mudou = voz["rtf"], True
        for sessao in self.sessoes.values():
            if not sessao["ps"]:
                continue  # ainda baixando o clone: o processo não abriu
            with contextlib.suppress(psutil.Error):
                uso, sessao["mb"] = sessao["ps"].cpu_percent(), sessao["ps"].memory_info().rss / 1e6
                if sessao["tipo"] != "criacao" and time.time() - sessao["desde"] > 30 and uso:
                    # Vale a reunião com gente assistindo: sala vazia gasta menos, e a média enganaria a conta das vagas.
                    antes = self.medido.get("video_nucleos") or 0
                    self.medido["video_nucleos"] = max(0.98 * antes + 0.02 * uso / 100, min(uso / 100, 0.8 * antes + 0.2 * uso / 100 if antes else uso / 100))
                    self.medido["sessao_mb"] = max(500, 0.9 * (self.medido.get("sessao_mb") or sessao["mb"]) + 0.1 * sessao["mb"])
                    mudou = True
        if mudou:
            self.guardado.write_text(json.dumps(self.medido))

    # ── conversa com o motor ────────────────────────────────────────────

    async def pulsar(self) -> None:
        """Sem este sinal, o motor dá a máquina por desligada: nenhuma falha pode encerrar o laço."""
        while True:
            try:
                await self.medir()
            except Exception:  # noqa: BLE001
                log.exception("falha ao medir")
            await self.avisar()
            await asyncio.sleep(4)

    async def avisar(self) -> None:
        try:
            corpo = {"id": self.id, "nome": self.nome, "sessoes": list(self.sessoes), "saindo": self.saindo.is_set(), "guardados": self.motores.guardados(), **self.capacidade()}
            resposta = await self.http.post("/trabalhadores/pulso", json=corpo, timeout=8)
            if resposta.status_code == 401:
                log.error("o motor recusou a chave deste trabalhador")
            elif resposta.is_success:
                for sessao in resposta.json()["largar"]:
                    self.fechar(sessao)
                self.motores.esquecer(resposta.json().get("apagados"))
        except httpx.HTTPError:
            pass  # o motor está fora do ar; tenta de novo
        except Exception:  # noqa: BLE001
            log.exception("falha ao dar sinal")

    async def ouvir(self) -> None:
        depois = 0
        while True:
            try:
                resposta = await self.http.get(f"/trabalhadores/{self.id}/ordens", params={"depois": depois, "espera": 20})
                resposta.raise_for_status()
                for ordem in resposta.json()["ordens"]:
                    depois = max(depois, ordem["n"])
                    self.fazer(self.cumprir(ordem["dado"]))
            except httpx.HTTPError:
                await asyncio.sleep(1)
            except Exception:  # noqa: BLE001
                log.exception("falha ao ouvir o motor")
                await asyncio.sleep(1)

    def fazer(self, trabalho) -> None:
        tarefa = asyncio.create_task(trabalho)
        self.tarefas.add(tarefa)
        tarefa.add_done_callback(self.tarefas.discard)

    async def cumprir(self, dado: dict) -> None:
        if dado["type"] == "assumir":
            await self.abrir(dado["trabalho"])
        elif dado["type"] == "conferir":
            await self.conferir(dado)

    async def baixar(self, caminho: str, chave: str, destino: Path) -> bool:
        async with self.http.stream("GET", caminho, headers={"Authorization": f"Bearer {chave}"}) as resposta:
            if resposta.status_code == 404:
                return False
            resposta.raise_for_status()
            with destino.open("wb") as arquivo:
                async for parte in resposta.aiter_bytes():
                    arquivo.write(parte)
        return True

    # ── sessões ─────────────────────────────────────────────────────────

    async def abrir(self, trabalho: dict) -> None:
        sessao, clone = trabalho["id"], trabalho["clone"]
        perfil = trabalho.get("perfil") or f"{clone['id']}-v{trabalho['versao']}" if trabalho["tipo"] != "criacao" else f"{clone['id']}-novo"
        registro = {"perfil": perfil, "tipo": trabalho["tipo"], "desde": time.time(), "mb": 0, "processo": None, "ps": None}
        ocupadas = {s["vaga"] for s in self.sessoes.values()}
        registro["vaga"] = next(n for n in range(len(ocupadas) + 1) if n not in ocupadas)
        self.sessoes[sessao] = registro
        pasta = self.pasta / f"s-{sessao}"
        try:
            pasta.mkdir(mode=0o700)
            if trabalho["tipo"] != "criacao":
                await self._perfil(sessao, trabalho["chave"], perfil, bool(trabalho.get("voz_separada")), trabalho.get("voz_pronta"))
                for doc in trabalho.get("documentos") or []:
                    await self.baixar(f"/sessoes/{sessao}/arquivo/doc-{doc['id']}", trabalho["chave"], pasta / f"doc-{doc['id']}")
            if sessao not in self.sessoes:
                return
            arquivo = pasta / "trabalho.json"
            arquivo.touch(mode=0o600)
            arquivo.write_text(json.dumps({
                **trabalho, "motor": self.url, "perfis": str(self.perfis), "perfil": perfil, "pasta": str(pasta), "guardados": str(self.guardado.parent / "prontas"),
                "vaga": registro["vaga"],
                "motores": self.motores.enderecos(), "gerador_custo": self.motores.gerador_info.get("tempo", {}).get("pedaco"),
            }), encoding="utf-8")  # fmt: skip
            modulo = "gemeo.criacao" if trabalho["tipo"] == "criacao" else "gemeo.sessao"
            with (self.registros / f"sessao-{sessao}.log").open("ab") as saida:
                ambiente = {k: v for k, v in os.environ.items() if k != "TRABALHADOR_CHAVE"}
                registro["processo"] = abrir_junto(
                    [sys.executable, "-m", modulo, str(arquivo)], stdout=saida, stderr=saida, cwd=PASTA,
                    env={**ambiente, "PYTHONUTF8": "1", "HF_HUB_OFFLINE": "1", "OMP_NUM_THREADS": "1"},
                )  # fmt: skip
            ceder(registro["processo"].pid, 5)
            registro["ps"] = psutil.Process(registro["processo"].pid)
            registro["ps"].cpu_percent()
            codigo = await asyncio.to_thread(registro["processo"].wait)
            log.info("sessão %s terminou (código %s)", sessao, codigo)
        except Exception:  # noqa: BLE001 - o motor nota pelo pulso que esta sessão não existe e tenta de novo
            log.exception("não consegui abrir a sessão %s", sessao)
        finally:
            self.sessoes.pop(sessao, None)
            shutil.rmtree(pasta, ignore_errors=True)
            if not any(s["perfil"] == perfil for s in self.sessoes.values()):
                shutil.rmtree(self.perfis / perfil, ignore_errors=True)
                with contextlib.suppress(httpx.HTTPError):
                    await self.motores.http.post(
                        self.motores.enderecos()["voz"] + "/forget", headers={"x-dhs-token": self.motores.chave}
                    )

    async def _perfil(self, sessao: str, chave: str, perfil: str, voz_separada: bool = False, voz_pronta: str | None = None) -> None:
        """Rosto e voz do clone, abertos numa pasta que só vale enquanto houver sessão dele.
        `voz_separada`: uma personagem com o rosto de um corpo e a voz de outro. `voz_pronta`: uma voz de ninguém."""
        destino = self.perfis / perfil
        if (destino / "profile.json").exists():
            return
        with tempfile.TemporaryDirectory(dir=self.pasta) as provisoria:
            async def buscar(nome: str) -> Path:
                pacote, aberto = Path(provisoria) / f"{nome}.tar", Path(provisoria) / nome
                if not await self.baixar(f"/sessoes/{sessao}/arquivo/{nome}", chave, pacote):
                    raise RuntimeError("o clone não tem rosto e voz guardados")
                with tarfile.open(pacote) as tar:
                    tar.extractall(aberto, filter="data")
                return aberto

            aberto = await buscar("pacote")
            if voz_separada:
                rosto, aberto = aberto, await buscar("pacote-voz")
                shutil.rmtree(aberto / "face", ignore_errors=True)
                (rosto / "face").rename(aberto / "face")
            if voz_pronta:
                usar_voz_pronta(aberto, voz_pronta)
            if not destino.exists():
                aberto.rename(destino)

    def fechar(self, sessao: str) -> None:
        registro = self.sessoes.get(sessao)
        if registro and registro["processo"] and registro["processo"].poll() is None:
            registro["processo"].terminate()

    # ── trabalhos curtos do cadastro ────────────────────────────────────

    async def conferir(self, d: dict) -> None:
        with tempfile.TemporaryDirectory(dir=self.pasta) as provisoria:
            arquivo = Path(provisoria) / "entrada"
            try:
                if not await self.baixar(f"/conferencias/{d['id']}", d["chave"], arquivo):
                    return
                self.conferente = self.conferente or Conferente(self.motores.enderecos())
                resultado = await self.conferente.olhar(arquivo, d)
            except Exception as erro:  # noqa: BLE001 - a pessoa vê a mensagem e grava de novo
                log.exception("falha ao conferir")
                resultado = {"ok": False, "dicas": [f"Não consegui ler esta gravação. Grave de novo. ({type(erro).__name__})"]}
            for _ in range(5):
                with contextlib.suppress(httpx.HTTPError):
                    await self.http.post(f"/conferencias/{d['id']}", json=resultado, headers={"Authorization": f"Bearer {d['chave']}"})
                    return
                await asyncio.sleep(1)

    # ── vida ────────────────────────────────────────────────────────────

    async def rodar(self) -> None:
        for sinal in (signal.SIGTERM, signal.SIGINT):
            with contextlib.suppress(NotImplementedError):
                asyncio.get_running_loop().add_signal_handler(sinal, self.saindo.set)
        pulso = asyncio.create_task(self.pulsar())  # já aparece, com zero vagas, enquanto carrega
        try:
            await self.motores.ligar()
            self.ligado = True
            await self.avisar()
            log.info("pronto: %s", self.capacidade())
            ouvinte = asyncio.create_task(self.ouvir())
            await self.saindo.wait()
            ouvinte.cancel()
            await self.avisar()  # nada novo vem para cá
            for sessao in list(self.sessoes):
                self.fechar(sessao)
            limite = time.time() + 15
            while self.sessoes and time.time() < limite:
                await asyncio.sleep(0.2)
        finally:
            pulso.cancel()
            await self.avisar()  # sem isto, o motor esperaria 30 s para passar as reuniões a outro
            await self.motores.desligar()
            shutil.rmtree(self.pasta, ignore_errors=True)


_placa: list = []


def placa() -> str | None:
    if not _placa:
        nome = None
        with contextlib.suppress(Exception):
            import torch

            nome = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
        _placa.append(nome)
    return _placa[0]


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(Trabalhador().rodar())


if __name__ == "__main__":
    main()
