"""Cria o clone a partir das gravações: um rosto e uma voz, só daquela pessoa.

Roda num processo próprio. Se uma reunião precisar do computador, guarda o que já fez, sai da frente e continua depois.
Uso: python -m gemeo.criacao trabalho.json
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import signal
import sys
import tarfile
import time
from pathlib import Path

import cv2
import httpx
import soundfile
from dhs.openers import Openers
from dhs.store import ProfileStore
from dhs.voice import CONSENT_STYLE, SPEECH_DEFAULTS, VoiceStudio
from dhs_capture.face import FaceAnalyzer
from dhs_capture.media import run_ffmpeg

from . import estudio
from .conferir import som_de
from .motores import PASTA, Ouvido, Servicos
from .sessao import Linha, apresentacao

log = logging.getLogger("gemeo.criacao")
ROSTO = ("frente", "esquerda", "direita", "cima", "baixo", "centro", "sorriso")
GESTOS = {"centro": "falando", "sorriso": "ouvindo"}  # passo do cadastro → trecho que o clone usa quase como foi gravado
FICA = ("face/live", "face/estudio.png", "voice/refs", "voice/aberturas", "profile.json")  # o que o clone precisa para conversar


class Recusada(Exception):
    """A gravação não serve; a mensagem diz à pessoa o que refazer."""


class Voz(VoiceStudio):
    """Os textos são os do cadastro, com a frase de autorização sorteada para esta pessoa."""

    textos: list[dict] = []

    def scripts(self) -> list[dict]:
        return self.textos


class Criacao:
    def __init__(self, trabalho: dict):
        self.t = trabalho
        self.linha = Linha(trabalho["motor"], trabalho["id"], trabalho["chave"])
        self.http = self.linha.http
        self.loja = ProfileStore(Path(trabalho["perfis"]), trabalho["perfil"])
        self.pasta = self.loja.dir
        self.pasta.mkdir(parents=True, exist_ok=True)
        self.pausa = asyncio.Event()
        self.filho = None
        self.pronto = False

    def contar(self, parte: str, valor: float, detalhe: str) -> None:
        self.linha.contar("progresso", parte=parte, valor=round(min(1, valor), 3), detalhe=detalhe)

    # ── arquivos ────────────────────────────────────────────────────────

    async def baixar(self, nome: str, destino: Path) -> bool:
        destino.parent.mkdir(parents=True, exist_ok=True)
        async with self.http.stream("GET", f"/arquivo/{nome}") as resposta:
            if resposta.status_code == 404:
                return False
            resposta.raise_for_status()
            with destino.open("wb") as arquivo:
                async for parte in resposta.aiter_bytes():
                    arquivo.write(parte)
        return True

    async def subir(self, nome: str, origem: Path) -> None:
        async def partes():
            with origem.open("rb") as arquivo:
                while parte := arquivo.read(1 << 20):
                    yield parte

        for tentativa in range(4):
            try:
                resposta = await self.http.put(f"/arquivo/{nome}", content=partes(), timeout=300)
                resposta.raise_for_status()
                return
            except httpx.HTTPError:
                if tentativa == 3:
                    raise
                await asyncio.sleep(2**tentativa)

    async def guardar(self, nome: str, so: tuple[str, ...] | None = None) -> None:
        pacote = self.pasta.with_name(f"{self.pasta.name}.{nome}.tar")

        def juntar() -> None:
            with tarfile.open(pacote, "w") as tar:
                for item in so or [p.name for p in self.pasta.iterdir()]:
                    if (self.pasta / item).exists():
                        tar.add(self.pasta / item, item)

        try:
            await asyncio.to_thread(juntar)
            await self.subir(nome, pacote)
        finally:
            pacote.unlink(missing_ok=True)

    # ── rosto ───────────────────────────────────────────────────────────

    async def juntar_video(self) -> None:
        """Os passos viram uma gravação só, com a anotação de onde está cada gesto."""
        rosto = self.loja.face_dir
        if (rosto / "video.mp4").exists():
            return
        rosto.mkdir(parents=True, exist_ok=True)
        medidas, trechos, inicio, roteiro = None, [], 0.0, {}
        for n, passo in enumerate(ROSTO):
            bruto, limpo = rosto / f"{passo}.bruto", rosto / f"{passo}.mp4"
            if not await self.baixar(f"captura-{passo}", bruto):
                raise Recusada(f"Falta a gravação do passo “{passo}”.")
            escala = f"scale={medidas[0]}:{medidas[1]}:force_original_aspect_ratio=increase:flags=lanczos,crop={medidas[0]}:{medidas[1]}" if medidas else "scale=-2:'min(1080,ih)':flags=lanczos"
            # celular em pé: fica o quadrado em volta do rosto (a tela pede para ele ficar logo acima do meio)
            escala = f"crop=iw:min(iw\\,ih):0:max(0\\,min(ih-oh\\,0.42*ih-oh/2)),{escala}"
            await asyncio.to_thread(
                run_ffmpeg, "-i", str(bruto), "-an", "-vf", f"fps=25,{escala},format=yuv420p", "-c:v", "libx264",
                "-preset", "veryfast", "-crf", "15", str(limpo),
            )  # fmt: skip
            bruto.unlink()
            video = cv2.VideoCapture(str(limpo))
            quadros = int(video.get(cv2.CAP_PROP_FRAME_COUNT))
            medidas = medidas or (int(video.get(cv2.CAP_PROP_FRAME_WIDTH)), int(video.get(cv2.CAP_PROP_FRAME_HEIGHT)))
            video.release()
            if passo in GESTOS:
                roteiro[GESTOS[passo]] = [round(inicio, 2), round(inicio + quadros / 25, 2)]
            inicio += quadros / 25
            trechos.append(limpo)
            self.contar("rosto", 0.02 + 0.06 * (n + 1) / len(ROSTO), "Preparando o seu vídeo")
        lista = rosto / "lista.txt"
        lista.write_text("".join(f"file '{t.name}'\n" for t in trechos))
        junto = rosto / "junto.mp4"
        await asyncio.to_thread(run_ffmpeg, "-f", "concat", "-safe", "0", "-i", str(lista), "-c", "copy", str(junto))
        (rosto / "roteiro.json").write_text(json.dumps(roteiro))
        video = cv2.VideoCapture(str(trechos[0]))
        video.set(cv2.CAP_PROP_POS_FRAMES, int(video.get(cv2.CAP_PROP_FRAME_COUNT)) // 2)
        ok, quadro = video.read()
        video.release()
        if ok:
            lado = min(quadro.shape[:2])
            topo, borda = 0, (quadro.shape[1] - lado) // 2
            quadro = cv2.resize(quadro[topo : topo + lado, borda : borda + lado], (480, 480), interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(rosto / "retrato.jpg"), quadro, [cv2.IMWRITE_JPEG_QUALITY, 88])
        await asyncio.to_thread(self._retrato_de_estudio, trechos)
        for resto in (*trechos, lista):
            resto.unlink()
        junto.rename(rosto / "video.mp4")

    def _retrato_de_estudio(self, trechos: list[Path]) -> None:
        """De onde nasce o rosto gerado: o melhor instante de frente, em estúdio escuro."""
        leitor = FaceAnalyzer()
        try:
            achados = []
            for trecho in (t for t in trechos if t.stem in ("frente", "centro")):
                with contextlib.suppress(ValueError):
                    achados.append(estudio.escolher(trecho, leitor))
            if not achados:
                raise Recusada("Não achei um instante com o seu rosto de frente. Grave de novo olhando para a câmera.")
            quadro, leitura = max(achados, key=lambda a: estudio.nota(a[1]))
            estudio.fazer(quadro, leitura, estudio.cortador(), self.loja.face_dir / estudio.ARQUIVO)
        finally:
            leitor.close()

    async def desenhar(self, bastante: asyncio.Event) -> None:
        """As bocas de cada som, desenhadas no rosto da pessoa. `bastante`: já dá para conversar."""
        rosto = self.loja.face_dir
        if (rosto / "completo").exists():
            bastante.set()
            return
        self.filho = await asyncio.create_subprocess_exec(
            sys.executable, "-m", "dhs_avatar.mouths", "--face-dir", str(rosto), stdout=asyncio.subprocess.PIPE, cwd=PASTA,
            env={**os.environ, "OMP_NUM_THREADS": str(os.cpu_count() or 4)}, preexec_fn=_junto_do_pai,
        )  # fmt: skip
        erro = None
        async for bruta in self.filho.stdout:
            with contextlib.suppress(ValueError):
                aviso = json.loads(bruta)
                erro = aviso.get("error") or erro
                if aviso["stage"] == "bocas":
                    self.contar("rosto", 0.08 + 0.92 * aviso["progress"], aviso["detail"])
                elif aviso["stage"] == "conversa":
                    bastante.set()
        codigo = await self.filho.wait()
        if codigo:
            raise RuntimeError(erro or f"o desenho do rosto parou (código {codigo})")
        (rosto / "completo").touch()
        self.contar("rosto", 1, "Rosto pronto")
        bastante.set()

    # ── voz ─────────────────────────────────────────────────────────────

    async def clonar_voz(self, voz: Voz) -> None:
        if self.loja.data["voice"]["clone"]:
            return
        gravados = self.t["clone"]["textos"]
        voz.textos = [{"id": k, "title": k, "text": v, "required": k in (CONSENT_STYLE, "natural")} for k, v in gravados.items()]
        self.loja.update("voice", takes=[])
        for n, passo in enumerate(gravados):
            bruto = self.pasta / f"{passo}.bruto"
            if not await self.baixar(f"captura-{passo}", bruto):
                continue
            som = await asyncio.to_thread(som_de, bruto, 48_000)
            bruto.unlink()
            onda = self.pasta / f"{passo}.wav"
            soundfile.write(onda, som, 48_000, subtype="PCM_16")
            tomada = await voz.add_take(passo, onda.read_bytes())
            onda.unlink()
            log.info("%s: nota %s, leitura %s", passo, tomada["report"]["score"], tomada["match"])
            self.contar("voz", 0.15 * (n + 1) / len(gravados), "Ouvindo as suas gravações")
        if not (self.loja.data["consent"] or {}).get("voice_verified"):
            raise Recusada("Não consegui confirmar a sua autorização falada. Grave de novo a frase de autorização.")
        voz.start_clone()
        while voz.busy:
            v = self.loja.data["voice"]
            self.contar("voz", 0.15 + 0.85 * (v["progress"] or 0), v["detail"] or "Criando a sua voz")
            await asyncio.wait([voz._task], timeout=2)
        v = self.loja.data["voice"]
        if not v["clone"]:
            raise Recusada(v["error"] or "Não consegui criar a voz.")

    async def falar(self, voz: Voz) -> None:
        """A voz e, enquanto o rosto é desenhado, a apresentação e as palavrinhas que ele diz na hora.

        Sem elas no pacote, a primeira conversa as gravaria enquanto responde, e as duas coisas disputariam a voz."""
        await self.clonar_voz(voz)
        await voz.services.olhar()
        self.contar("voz", 0.97, "Ensaiando as primeiras palavras")
        await self._comecos(voz, frases=False)
        self.contar("voz", 1, "Voz pronta")

    async def _comecos(self, voz: Voz, frases: bool) -> None:
        falas = Openers(voz)
        falas.intro = apresentacao(self.t["clone"]["nome"])
        await falas.prepare(SPEECH_DEFAULTS | (self.t["clone"].get("fala") or {}), phrases=frases)

    # ── tudo ────────────────────────────────────────────────────────────

    async def criar(self) -> None:
        comecou = time.time()
        andamento = self.pasta.with_name("andamento.tar")
        if not (self.pasta / "profile.json").exists() and await self.baixar("andamento", andamento):
            with tarfile.open(andamento) as tar:
                await asyncio.to_thread(tar.extractall, self.pasta, filter="data")
            self.loja = ProfileStore(self.loja.root, self.loja.id)
        andamento.unlink(missing_ok=True)
        nome = self.t["clone"]["nome"]
        self.loja.update(name=nome, consent={**(self.loja.data["consent"] or {}), "name": nome})
        servicos = Servicos(self.t["motores"])
        voz = Voz(self.loja, servicos, Ouvido(self.t["motores"]["ouvido"], self.t["motores"]["chave"]))
        await servicos.olhar()
        await self.juntar_video()
        bastante = asyncio.Event()
        rosto = asyncio.create_task(self.desenhar(bastante))
        fala = asyncio.create_task(self.falar(voz))
        try:
            esperando = asyncio.create_task(bastante.wait())
            await _todas(rosto, fala, ate=(esperando, fala))
            await self._entregar(comecou, parcial=not rosto.done())
            comecos = asyncio.create_task(self._comecos(voz, frases=True))
            await _todas(rosto, comecos, ate=(rosto, comecos))
            await self.guardar("pacote", FICA)
            self.linha.contar("melhorado")
        finally:
            for tarefa in (rosto, fala):
                tarefa.cancel()

    async def _entregar(self, comecou: float, parcial: bool) -> None:
        await self.guardar("pacote", FICA)
        if (retrato := self.loja.face_dir / "retrato.jpg").exists():
            await self.subir("retrato", retrato)
        await self.subir("demonstracao", self.loja.voice_dir / "demonstracao.wav")
        clone = self.loja.data["voice"]["clone"]
        self.pronto = True
        self.linha.contar(
            "criado", ok=True, segundos=round(time.time() - comecou), semelhanca_voz=clone["likeness"],
            clareza=clone["intelligibility"], melhorando=parcial,
        )  # fmt: skip

    async def rodar(self) -> None:
        ajudantes = [asyncio.create_task(self.linha.enviar()), asyncio.create_task(self.linha.receber()), asyncio.create_task(self._ordens())]
        self.linha.contar("etapa", etapa="na_sala")
        trabalho, pausa = asyncio.create_task(self.criar()), asyncio.create_task(self.pausa.wait())
        motivo = "erro"
        try:
            await asyncio.wait([trabalho, pausa], return_when=asyncio.FIRST_COMPLETED)
            if not trabalho.done():
                motivo = "trocou"
                if self.filho and self.filho.returncode is None:
                    self.filho.kill()
                trabalho.cancel()
                await asyncio.gather(trabalho, return_exceptions=True)
                if not self.linha.perdida.is_set():
                    await self.guardar("andamento")
            else:
                trabalho.result()
                motivo = "concluida"
        except Recusada as recusa:
            motivo = "concluida"
            self.linha.contar("criado", ok=False, motivo=str(recusa))
        except Exception as erro:  # noqa: BLE001 - o motor decide se tenta de novo
            log.exception("a criação parou")
            self.linha.contar("falha", mensagem=f"{type(erro).__name__}: {erro}"[:300])
        finally:
            for ajudante in ajudantes:
                ajudante.cancel()
            await asyncio.gather(*ajudantes, return_exceptions=True)
            self.linha.contar("etapa", etapa="fim", motivo=motivo)
            limite = time.time() + 30
            while self.linha.eventos and time.time() < limite and not self.linha.perdida.is_set():
                await self.linha.descarregar()

    async def _ordens(self) -> None:
        while True:
            ordem = asyncio.create_task(self.linha.ordens.get())
            perdida = asyncio.create_task(self.linha.perdida.wait())
            await asyncio.wait([ordem, perdida], return_when=asyncio.FIRST_COMPLETED)
            if perdida.done() or ordem.result().get("type") == "encerrar":
                self.pausa.set()
                return


async def _todas(*vigiadas: asyncio.Task, ate: tuple[asyncio.Task, ...]) -> None:
    """Espera `ate` terminar, mas para na hora se qualquer uma das vigiadas falhar."""
    faltam = set(ate)
    while faltam:
        prontas, _ = await asyncio.wait({*faltam, *(v for v in vigiadas if not v.done())}, return_when=asyncio.FIRST_COMPLETED)
        for tarefa in prontas:
            tarefa.result()
        faltam -= prontas


def _junto_do_pai() -> None:
    from .motores import _junto

    if sys.platform == "linux":
        _junto()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    arquivo = Path(sys.argv[1])
    trabalho = json.loads(arquivo.read_text(encoding="utf-8"))
    arquivo.unlink()

    async def rodar() -> None:
        criacao = Criacao(trabalho)
        with contextlib.suppress(NotImplementedError):
            asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, criacao.pausa.set)
        await criacao.rodar()

    asyncio.run(rodar())
    os._exit(0)


if __name__ == "__main__":
    main()
