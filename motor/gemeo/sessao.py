"""Uma sessão: um clone, numa sala, num processo só dele.

Memória, transcrição, conexão e arquivos temporários são deste processo e somem com ele. Se ele cair, só esta conversa
cai: quem coordena abre outra e devolve a transcrição já feita. Uso: python -m gemeo.sessao trabalho.json
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import signal
import sys
import time
from pathlib import Path

import cv2
import httpx
import psutil
from dhs.conversation import Conversation
from dhs.meeting import MODES, Meeting
from dhs.openers import Openers
from dhs.store import ProfileStore
from dhs.voice import SPEECH_DEFAULTS, VoiceStudio
from dhs_avatar.lips import LipReader
from dhs_brain.memory import Memory
from dhs_brain.minutes import is_question
from dhs_brain.persona import Persona
from dhs_speech.turn import load as abrir_vez

from .motores import MODELOS, Ouvido, Servicos, abrir_cerebro
from .palco import Palco
from .rosto import Rosto

log = logging.getLogger("gemeo.sessao")
SO_PALCO = {"mouth", "audio_begin", "audio_end", "audio_complete", "pong", "flush", "react", "gesture", "murmur", "partial"}
VAZIA = 60  # segundos com a sala vazia, depois de ter tido gente, até a reunião ser dada como encerrada
NINGUEM = 15 * 60  # espera pelo primeiro participante


class Linha:
    """Conversa com o Motor de Reuniões: eventos vão em grupos pequenos, ordens chegam na hora."""

    def __init__(self, url: str, sessao: str, chave: str):
        self.http = httpx.AsyncClient(
            base_url=f"{url.rstrip('/')}/motor/sessoes/{sessao}", headers={"Authorization": f"Bearer {chave}"},
            timeout=httpx.Timeout(40, connect=5), trust_env=not url.startswith("http://127."),
        )  # fmt: skip
        self.eventos: list[dict] = []
        self.ordens: asyncio.Queue = asyncio.Queue()
        self.perdida = asyncio.Event()  # outra máquina assumiu ou a sessão foi encerrada
        self._ha = asyncio.Event()
        self._numero = 0

    def contar(self, tipo: str, **dado) -> None:
        self._numero += 1
        self.eventos.append({"n": self._numero, "em": round(time.time() * 1000), "tipo": tipo, **dado})
        self._ha.set()

    async def enviar(self) -> None:
        while True:
            await self._ha.wait()
            await asyncio.sleep(0.15)
            await self.descarregar()

    async def descarregar(self) -> None:
        self._ha.clear()
        grupo = self.eventos[:200]
        if not grupo:
            return
        try:
            resposta = await self.http.post("/eventos", json={"eventos": grupo})
            if resposta.status_code in (401, 404, 409, 410):
                self.perdida.set()
            resposta.raise_for_status()
            del self.eventos[: len(grupo)]
        except httpx.HTTPError as erro:
            log.warning("eventos esperando o motor voltar: %s", erro)
            await asyncio.sleep(1)
        if self.eventos:
            self._ha.set()

    async def receber(self) -> None:
        depois = 0
        while True:
            try:
                resposta = await self.http.get("/ordens", params={"depois": depois, "espera": 20})
                if resposta.status_code in (401, 404, 409, 410):
                    self.perdida.set()
                    return
                resposta.raise_for_status()
                for ordem in resposta.json()["ordens"]:
                    depois = max(depois, ordem["n"])
                    self.ordens.put_nowait(ordem["dado"])
            except (httpx.HTTPError, ValueError):
                await asyncio.sleep(1)  # o motor pode estar reiniciando; a reunião continua


class Painel:
    """No lugar do navegador da pessoa: recebe os avisos e entrega os comandos."""

    def __init__(self, linha: Linha):
        self.linha = linha
        self.palco: Palco | None = None  # só na sala de testes; na reunião, a própria `Meeting` fala com ele
        self.entrada: asyncio.Queue = asyncio.Queue()

    async def send_text(self, texto: str) -> None:
        dado = json.loads(texto)
        if self.palco:
            self.palco.tratar(dado)
        tipo = dado.pop("type")
        if tipo not in SO_PALCO:
            dado.pop("messages", None)
            self.linha.contar(tipo, **dado)

    async def send_bytes(self, dados: bytes) -> None:
        if self.palco:
            await self.palco.send_bytes(dados)

    async def receive(self) -> dict:
        return await self.entrada.get()

    def mandar(self, dado: dict) -> None:
        self.entrada.put_nowait({"type": "websocket.receive", "text": json.dumps(dado)})


def apresentacao(nome: str) -> str:
    return f"Oi! Eu sou o clone digital de {nome}, uma inteligência artificial."


class NaSala:
    """O que a reunião e a sala de testes têm em comum."""

    palco: Palco

    async def _sentence_started(self, sentence_id: str, turn: int | None = None) -> None:
        """Depois da palavrinha gravada, quanto tempo até a resposta de verdade: é o que a pessoa sente."""
        r = self.reply
        if r and r.opener and sentence_id == f"{r.turn}-1" and "content_ms" not in r.metrics:
            r.metrics["content_ms"] = round((time.perf_counter() - r.ended_at) * 1000)
        await super()._sentence_started(sentence_id, turn)

    async def ouvir(self, pcm: bytes) -> None:
        if self.mic_on:
            await self._on_audio(pcm)


class Reuniao(NaSala, Meeting):
    async def _speaker(self, audio) -> str:
        quem = self.palco.quem_falou(len(audio) / 16_000 if audio is not None else 3)
        if quem and quem["papel"] != "ponte":
            return quem["nome"][:40]
        return await super()._speaker(audio)  # por uma ponte, todos chegam na mesma faixa: separa pelo timbre

    def _should_speak(self, text: str) -> bool:
        if self.mode == "ouvir" or self.taken:
            return False
        pessoas = self.palco.pessoas()
        if self.mode == "autonomo" and len(pessoas) == 1 and pessoas[0]["papel"] != "ponte":
            return True  # só os dois na sala: toda fala é para o clone
        if self.mode == "autonomo" and pessoas and pessoas[0]["papel"] == "ponte" and len(self.voices.centers) < 2:
            # Pela ponte não dá para contar as pessoas, só as vozes. Enquanto houver uma só, a pergunta é para ele;
            # quando aparece a segunda, ele volta a esperar ser chamado.
            if is_question(text):
                return True
        return super()._should_speak(text)

    # ── apresentação ────────────────────────────────────────────────────

    def _introduction(self) -> str:
        if self.introduced:
            return ""
        self.introduced = True
        return apresentacao(self.persona.name or "uma pessoa") + " "

    def _pronta(self) -> tuple | None:
        """A apresentação já gravada na voz clonada, se ela existir."""
        som = self.openers.sounds.get(self.openers.intro) if self.openers else None
        return (self.openers.intro, som) if som is not None and len(som) else None

    async def speak(self, text: str) -> None:
        pronta = None if self.introduced else self._pronta()
        if not pronta:
            return await super().speak(text)
        self.introduced = True
        await self._interrupt()
        self._begin(ended_at=time.perf_counter(), script=text)
        self.reply.opener = pronta

    async def _recite(self, reply, queue) -> None:
        if reply.opener:
            await self._comeco(reply)
            await queue.put((f"{reply.turn}-0", reply.opener[0]))
        await super()._recite(reply, queue)

    async def _introduce(self, reply) -> None:
        if not (pronta := self._pronta()):
            return await super()._introduce(reply)
        self.introduced, reply.opener = True, pronta
        await self._comeco(reply)
        await self._speak_voice_only(reply, f"{reply.turn}-0", pronta[0])

    async def _comeco(self, reply) -> None:
        reply.text = reply.sentences[f"{reply.turn}-0"] = reply.opener[0]
        await self._announce(reply.turn, f"{reply.turn}-0", reply.opener[0])

    async def _record_reply(self, reply, interrupted: bool) -> None:
        if reply.opener and self.openers and reply.opener[0] == self.openers.intro:
            reply.opener = None  # esta vale como fala, e não como a palavrinha de quem está pensando
            if interrupted and len(reply.heard) < 2:
                self.introduced = False  # cortado no meio: ele se apresenta de novo na próxima vez
        await super()._record_reply(reply, interrupted)

    # ── o que o palco já tocou ──────────────────────────────────────────

    async def _on_command(self, data: dict) -> None:
        if data.get("type") in ("playing", "drained"):
            return await Conversation._on_command(self, data)
        await super()._on_command(data)


class Teste(NaSala, Conversation):
    pass


class Sessao:
    def __init__(self, trabalho: dict):
        self.t = trabalho
        self.linha = Linha(trabalho["motor"], trabalho["id"], trabalho["chave"])
        self.fim: asyncio.Future = asyncio.get_running_loop().create_future()
        self.comecou = time.time()
        self.houve_gente = bool(trabalho.get("linhas"))

    def encerrar(self, motivo: str) -> None:
        if not self.fim.done():
            self.fim.set_result(motivo)

    async def rodar(self) -> str:
        t = self.t
        ajudantes = [asyncio.create_task(self.linha.enviar()), asyncio.create_task(self.linha.receber())]
        palco = conversa = None
        motivo = "erro"
        try:
            loja = ProfileStore(Path(t["perfis"]), t["perfil"])
            servicos = Servicos(t["motores"])
            ouvido = Ouvido(t["motores"]["ouvido"], t["motores"]["chave"])
            voz = VoiceStudio(loja, servicos, ouvido)
            fala = SPEECH_DEFAULTS | (t["clone"].get("fala") or {})
            persona = Persona.from_dict({**t["clone"].get("persona", {}), "name": t["clone"]["nome"]})
            rosto, vez, _ = await asyncio.gather(
                asyncio.to_thread(Rosto, loja.face_dir / "live"),
                asyncio.to_thread(abrir_vez, MODELOS / "asr" / "vez" / "smart-turn-v3.2-cpu.onnx"),
                servicos.olhar(),
            )
            comecos = Openers(voz)
            comecos.intro = apresentacao(persona.name)
            comecos.load(fala)
            painel = Painel(self.linha)
            memoria = Memory(Path(t["pasta"]))  # memória só desta sessão: nada passa de uma reunião para outra
            for doc in t.get("documentos") or []:
                memoria.add_document(doc["nome"], (Path(t["pasta"]) / f"doc-{doc['id']}").read_text(encoding="utf-8"))
            tipo = Teste if t["tipo"] == "teste" else Reuniao
            conversa = tipo(
                painel, servicos, ouvido, abrir_cerebro(t["motores"], t.get("cerebro"), t.get("vaga"), t["clone"]["id"]), voz, persona, fala, 0.65,
                lambda _: None, LipReader(), comecos, vez, None, memoria,
            )  # fmt: skip
            palco = conversa.palco = Palco(rosto, conversa._on_command)
            palco.ao_ouvir = conversa.ouvir
            if tipo is Teste:
                painel.palco = palco
                corrida = Conversation.run(conversa)
            else:
                conversa.stage = palco
                conversa.title, conversa.preview = t.get("titulo", ""), False
                conversa.mode = t.get("modo") if t.get("modo") in MODES else "autonomo"
                self._retomar(conversa)
                corrida = Conversation.run(conversa)  # o aviso aos participantes já foi exigido na criação da reunião
            await palco.entrar(t["sala"]["url"], t["sala"]["token"])
            palco.sala.on("disconnected", lambda *_: self.encerrar("sala_caiu"))
            self.linha.contar("etapa", etapa="na_sala")
            principal = asyncio.create_task(corrida)
            painel.mandar({"type": "mic", "on": True})
            ajudantes += [
                asyncio.create_task(self._ordens(painel, conversa)), asyncio.create_task(self._sala(palco, conversa)),
                asyncio.create_task(self._medir(palco, servicos)), asyncio.create_task(self._perdida()),
                asyncio.create_task(self._ensaiar(comecos, conversa)),
            ]  # fmt: skip
            vivas = {principal, *ajudantes}
            while not self.fim.done() and not principal.done():
                prontas, vivas = await asyncio.wait([self.fim, *vivas], return_when=asyncio.FIRST_COMPLETED)
                for tarefa in prontas:
                    if tarefa is not self.fim and not tarefa.cancelled() and tarefa.exception():
                        raise tarefa.exception()
                vivas.discard(self.fim)
            motivo = self.fim.result() if self.fim.done() else "erro"
            conversa.mic_on = False
            await conversa._interrupt(notify=False)
            if motivo not in ("trocou", "sala_caiu") and isinstance(conversa, Reuniao) and conversa.lines:
                await self._ata(conversa, motivo)
            principal.cancel()
            await asyncio.gather(principal, return_exceptions=True)
        except Exception as erro:  # noqa: BLE001 - o motor precisa saber por que esta sessão parou
            log.exception("a sessão parou")
            motivo = "erro"
            self.linha.contar("falha", mensagem=f"{type(erro).__name__}: {erro}"[:300])
        finally:
            for ajudante in ajudantes:
                ajudante.cancel()
            await asyncio.gather(*ajudantes, return_exceptions=True)
            if palco:
                await palco.sair()
            self.linha.contar("etapa", etapa="fim", motivo=motivo)
            limite = time.time() + 20
            while self.linha.eventos and time.time() < limite and not self.linha.perdida.is_set():
                await self.linha.descarregar()
        return motivo

    def _retomar(self, conversa: Reuniao) -> None:
        """Volta de onde a reunião estava quando outro processo caiu."""
        for linha in self.t.get("linhas") or []:
            conversa.lines.append({**linha, "id": len(conversa.lines)})
            conversa.history.append(
                {"role": "assistant", "content": linha["text"]} if linha.get("clone")
                else {"role": "user", "content": f"Na reunião:\n{linha['who']}: {linha['text']}"}
            )  # fmt: skip
        conversa._unread = len(conversa.lines)
        conversa.introduced = any(linha.get("clone") for linha in conversa.lines)

    async def _perdida(self) -> None:
        await self.linha.perdida.wait()
        self.encerrar("trocou")

    async def _ordens(self, painel: Painel, conversa) -> None:
        while True:
            ordem = await self.linha.ordens.get()
            if ordem.get("type") == "encerrar":
                self.encerrar(ordem.get("motivo", "encerrada"))
                return
            if ordem.get("type") == "fala":  # ajustes da voz durante o teste
                conversa.speech = SPEECH_DEFAULTS | ordem.get("fala", {})
                continue
            painel.mandar(ordem)

    async def _ensaiar(self, comecos: Openers, conversa) -> None:
        """As palavrinhas já vêm prontas da criação; só faltam se a voz mudou. Quem está conversando passa na frente."""
        calmo_desde = 0.0

        def ocupado() -> bool:
            nonlocal calmo_desde
            if conversa.reply is not None or conversa._answering or conversa.detector.active:
                calmo_desde = time.time()
            return time.time() - calmo_desde < 6

        while True:
            falta_dizer = not getattr(conversa, "introduced", True)
            if not falta_dizer and not ocupado():
                comecos.intro = ""  # já se apresentou: gravar isso agora só ocuparia a voz
            if not ocupado() and not (falta_dizer and conversa.palco.pessoas()):  # com gente na sala, primeiro ele se apresenta
                await comecos.prepare(conversa.speech, stop=ocupado, phrases=False)
            await asyncio.sleep(2)

    async def _sala(self, palco: Palco, conversa) -> None:
        """Quem entrou, quem saiu, e o fim da reunião quando todos vão embora."""
        antes, vazia_desde = None, time.time()
        fim_em = self.t.get("fim_em")
        while True:
            palco.mudou.clear()
            pessoas = palco.pessoas()
            if pessoas != antes:
                self.linha.contar("pessoas", pessoas=pessoas)
                antes = pessoas
            if pessoas:
                vazia_desde = None
                if not self.houve_gente:
                    self.houve_gente = True
                if isinstance(conversa, Reuniao) and not conversa.introduced and conversa.mode != "ouvir":
                    await asyncio.sleep(1.2)  # o tempo de a pessoa abrir o som
                    if not conversa.introduced and not conversa._answering:
                        await conversa.speak("")  # só a apresentação, que já está gravada: começa na hora e não ocupa a voz
            else:
                vazia_desde = vazia_desde or time.time()
                parada = time.time() - vazia_desde
                if self.houve_gente and parada > self.t.get("vazia", VAZIA):
                    return self.encerrar("todos_sairam")
                if not self.houve_gente and time.time() - self.comecou > self.t.get("ninguem", NINGUEM):
                    return self.encerrar("ninguem_entrou")
            if fim_em and time.time() * 1000 > fim_em:
                return self.encerrar("tempo_esgotado")
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(palco.mudou.wait(), 2)

    async def _medir(self, palco: Palco, servicos: Servicos) -> None:
        eu = psutil.Process()
        eu.cpu_percent()
        while True:
            await asyncio.sleep(3)
            await servicos.olhar()
            m = palco.medidas
            self.linha.contar(
                "medidas", fps=m["fps"], atrasados=m["atrasados"], quadros=m["quadros"], desenho_ms=round(m["desenho_ms"], 1),
                cpu=round(eu.cpu_percent()), mb=round(eu.memory_info().rss / 1e6), conectado=palco.ligado,
                duracao=round(time.time() - self.comecou),
            )  # fmt: skip

    async def _ata(self, conversa: Reuniao, motivo: str) -> None:
        self.linha.contar("etapa", etapa="escrevendo_ata", motivo=motivo)  # o motor já fecha a sala: ninguém fica olhando para um clone mudo
        with contextlib.suppress(Exception):
            await asyncio.wait_for(conversa._write_minutes(), 150)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    cv2.setNumThreads(1)
    arquivo = Path(sys.argv[1])
    trabalho = json.loads(arquivo.read_text(encoding="utf-8"))
    arquivo.unlink()  # tem a chave desta sessão

    async def rodar() -> None:
        sessao = Sessao(trabalho)
        for sinal in (signal.SIGTERM, signal.SIGINT):
            with contextlib.suppress(NotImplementedError):
                asyncio.get_running_loop().add_signal_handler(sinal, sessao.encerrar, "trocou")
        log.info("fim: %s", await sessao.rodar())

    asyncio.run(rodar())
    os._exit(0)  # o WebRTC nativo às vezes segura o fim do processo


if __name__ == "__main__":
    main()
