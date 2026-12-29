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
from dhs.openers import Openers, trim
from dhs.store import ProfileStore
from dhs.voice import SPEECH_DEFAULTS, VoiceStudio
from dhs_avatar.lips import LipReader
from dhs_brain.base import GenerationOptions
from dhs_brain.memory import LEARN_SCHEMA, Memory, learn_messages, parse_notes
from dhs_brain.minutes import is_question
from dhs_brain.persona import Persona, disclosure
from dhs_speech.turn import load as abrir_vez

from .motores import MODELOS, Ouvido, Servicos, abrir_cerebro
from .nuvem import VozDaNuvem
from . import estudio
from .gerado import Gerador, PalcoGerado, RostoGerado, regiao_da_boca
from .palco import Palco
from .rosto import Rosto

log = logging.getLogger("gemeo.sessao")
SO_PALCO = {"mouth", "audio_begin", "audio_end", "audio_complete", "pong", "flush", "gesture", "murmur", "partial"}
DESPEDIU = 8  # segundos até liberar a personagem para o próximo, quando quem conversava saiu porque quis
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


class Conversa(NaSala, Conversation):
    """Uma pessoa e uma personagem, como numa chamada de vídeo: ela cumprimenta, conversa e, com autorização, lembra."""

    saudou = False
    ola = ""
    _gravando: asyncio.Task | None = None

    def receber(self, pessoa: str, conhece: bool) -> None:
        """Escolhe o cumprimento e já o grava enquanto a sala abre: a voz tem o processador só para ela, e ele sai na hora."""
        nome = pessoa.split()[0] if pessoa else ""
        oi = f"Oi, {nome}!" if nome else "Oi!"
        self.ola = f"{oi} Que bom te ver de novo." if conhece else f"{oi} Eu sou {self.persona.identity}."
        self._gravando = asyncio.create_task(self._gravar())

    async def _gravar(self) -> None:
        self.openers.load(self.speech)
        if self.ola in self.openers.sounds:
            return
        with contextlib.suppress(RuntimeError, httpx.HTTPError):  # sem a gravação, ela fala do jeito comum
            som, _ = await self.voice.synthesize(self.ola, self.speech)
            if (som := trim(som, 12)) is not None:
                self.openers.sounds[self.ola] = som

    async def cumprimentar(self) -> None:
        """Uma vez só. Quem chega pela primeira vez ouve, antes de tudo, que está falando com uma inteligência artificial."""
        if self._gravando:
            await asyncio.wait([self._gravando], timeout=15)
        if not (self.saudou or self._answering or self.detector.active or self.history):
            await self.say(self.ola)
        self.saudou = True

    async def _warm_up(self) -> None:
        """O cérebro só começa a ler quem ela é depois que o cumprimento está gravado."""
        if self._gravando:
            await asyncio.wait([self._gravando], timeout=20)
        await self._prepare_brain()

    def _nome(self) -> str:
        return self.persona.partner.strip() or "A pessoa"

    async def aprender(self, sabidas: list[str]) -> list[dict]:
        """O que vale lembrar do que A PESSOA disse. Nada do que a personagem falou vira fato, e nada que não foi dito entra."""
        falas = [m["content"] for m in self.history if m["role"] == "user"]
        itens = [{"tipo": i["kind"], "texto": i["text"]} for i in self.memory.view()["items"] if i["text"] not in sabidas]
        inteiro = "\n".join(falas)
        if len(inteiro) >= 40:
            nome = self._nome()
            pedido = learn_messages(falas[-80:])
            pedido[0]["content"] += f" Quem fala é {nome}: escreva na terceira pessoa, começando por “{nome}”."
            resposta = "".join([p async for p in self.brain.stream(pedido, GenerationOptions(500, 0.1, 1.0, LEARN_SCHEMA))])
            itens += [{"tipo": tipo, "texto": texto} for tipo, texto in parse_notes(resposta, f"{nome}\n{inteiro}")]
        return itens


class Olhar:
    """A câmera de quem conversa, se a pessoa ligar: um quadro por segundo diz se há alguém e se está sorrindo. Cada quadro é
    lido na memória e esquecido. O leitor de rosto só é aberto quando a primeira câmera liga."""

    def __init__(self, conversa: Conversa):
        self.conversa, self.leitor, self.ocupado = conversa, None, False
        conversa.look = self.ler

    def ler(self, quadro) -> dict:
        from dhs_capture.face import FaceAnalyzer

        self.leitor = self.leitor or FaceAnalyzer()
        leitura = self.leitor.read(quadro)
        return {"faces": leitura.faces, "smile": leitura.smile}

    async def ver(self, quadro) -> None:
        if quadro is None:
            self.conversa.sight = None
            return
        if self.ocupado:
            return
        self.ocupado = True
        try:
            leitura = await asyncio.to_thread(self.ler, quadro)
        except Exception as erro:  # noqa: BLE001 - sem enxergar, a conversa continua
            log.warning("não li a câmera: %s", erro)
            return
        finally:
            self.ocupado = False
        antes = self.conversa.sight
        self.conversa.sight = {"at": time.monotonic(), **leitura}
        if not antes or antes["faces"] != leitura["faces"] or (antes["smile"] >= 0.5) != (leitura["smile"] >= 0.5):
            await self.conversa.send("sight", faces=leitura["faces"], smile=leitura["smile"] >= 0.5)
        if leitura["smile"] >= 0.5:
            await self.conversa.react("sorriso", 7)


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

    async def _rosto(self, pasta: Path, onde: dict | None) -> Rosto | RostoGerado:
        """O rosto gerado quando há placa de vídeo; sem ela, o simples. Uma falha do gerador não derruba a conversa, mas fica no registro."""
        if onde:
            gerador = Gerador(onde["url"], onde["chave"])
            try:
                retrato = pasta.parent / estudio.ARQUIVO
                if not retrato.exists():  # clone criado antes do rosto gerado: o retrato sai do que ele já tem
                    await asyncio.to_thread(estudio.do_pacote, pasta, retrato)
                await asyncio.wait_for(gerador.abrir(await asyncio.to_thread(retrato.read_bytes)), 60)
                return RostoGerado(retrato, gerador, await asyncio.to_thread(regiao_da_boca, retrato))
            except Exception:
                log.exception("o rosto gerado não abriu; esta conversa usa o rosto simples")
                await gerador.fechar()
        return await asyncio.to_thread(Rosto, pasta)

    async def rodar(self) -> str:
        t = self.t
        ajudantes = [asyncio.create_task(self.linha.enviar()), asyncio.create_task(self.linha.receber())]
        palco = conversa = None
        motivo = "erro"
        try:
            loja = ProfileStore(Path(t["perfis"]), t["perfil"])
            servicos = Servicos(t["motores"], bool(t.get("voz_pronta")))
            ouvido = Ouvido(t["motores"]["ouvido"], t["motores"]["chave"])
            fala = SPEECH_DEFAULTS | (t["clone"].get("fala") or {})
            nuvem = fala.pop("nuvem", None) if t.get("voz_nuvem") else None
            voz = VozDaNuvem(loja, servicos, ouvido, t["voz_nuvem"], nuvem, t["id"]) if nuvem else VoiceStudio(loja, servicos, ouvido)
            persona = Persona.from_dict({**t["clone"].get("persona", {}), "name": t["clone"]["nome"]})
            rosto, vez, _ = await asyncio.gather(
                self._rosto(loja.face_dir / "live", t["motores"].get("rosto")),
                asyncio.to_thread(abrir_vez, MODELOS / "asr" / "vez" / "smart-turn-v3.2-cpu.onnx"),
                servicos.olhar(),
            )
            comecos = Openers(voz)
            if (dela := voz.store.data["voice"]["clone"].get("pronta")) and t.get("guardados"):
                comecos.guardados = Path(t["guardados"]) / dela  # voz de ninguém: o que já foi gravado serve para as próximas conversas
            if nuvem and t.get("guardados"):
                comecos.guardados = voz.pasta(Path(t["guardados"]))
            comecos.intro = f"Oi! {disclosure(persona, 'Quem é você?')}"
            comecos.load(fala)
            painel = Painel(self.linha)
            memoria = Memory(Path(t["pasta"]))  # memória só desta sessão: nada passa de uma reunião para outra
            for doc in t.get("documentos") or []:
                memoria.add_document(doc["nome"], (Path(t["pasta"]) / f"doc-{doc['id']}").read_text(encoding="utf-8"))
            dela = t.get("personagem") or {}
            for texto in dela.get("memorias") or []:
                memoria.add(texto, "fato", "outra conversa")
            sabidas = [i["text"] for i in memoria.view()["items"]]
            tipo = {"teste": Teste, "conversa": Conversa}.get(t["tipo"], Reuniao)
            conversa = tipo(
                painel, servicos, ouvido, abrir_cerebro(t["motores"], t.get("cerebro"), t.get("vaga"), t["clone"]["id"]), voz, persona, fala, 0.65,
                lambda _: None, LipReader(), comecos, vez, None, memoria,
            )  # fmt: skip
            if isinstance(rosto, RostoGerado):
                conversa.lips = None  # a boca nasce do som, junto com o resto do rosto
                palco = conversa.palco = PalcoGerado(rosto, conversa._on_command)
                palco.custo = t.get("gerador_custo") or palco.custo
            else:
                palco = conversa.palco = Palco(rosto, conversa._on_command)
            palco.ao_ouvir = conversa.ouvir
            if tipo is not Reuniao:
                painel.palco = palco
                if tipo is Conversa:
                    conversa.history = [dict(f) for f in t.get("falas") or []]  # outra máquina caiu: continua de onde estava
                    palco.selo("Personagem de IA")
                    palco.ao_ver = Olhar(conversa).ver
                corrida = Conversation.run(conversa)
            else:
                conversa.stage = palco
                conversa.title, conversa.preview = t.get("titulo", ""), False
                conversa.mode = t.get("modo") if t.get("modo") in MODES else "autonomo"
                self._retomar(conversa)
                corrida = Conversation.run(conversa)  # o aviso aos participantes já foi exigido na criação da reunião
            if isinstance(conversa, Conversa):
                conversa.receber(dela.get("pessoa", ""), bool(dela.get("conhece")))
                if persona.identity in conversa.ola:
                    comecos.intro = conversa.ola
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
            if motivo not in ("trocou", "sala_caiu") and isinstance(conversa, Conversa) and dela.get("lembrar"):
                await self._aprender(conversa, motivo, sabidas)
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
        leve = conversa.quick or comecos.guardados is not None
        if isinstance(conversa, Conversa):
            await asyncio.sleep(1 if leve else 12)  # primeiro o cumprimento e a primeira pergunta
        calmo_desde = 0.0

        def ocupado() -> bool:
            nonlocal calmo_desde
            if leve:  # grava uma palavrinha em um ou dois décimos de segundo: só espera quando a resposta está sendo feita
                return conversa.state == "pensando" or (conversa._answering and not conversa.reply.complete)
            if conversa.reply is not None or conversa._answering or conversa.detector.active:
                calmo_desde = time.time()
            return time.time() - calmo_desde < 6

        while True:
            falta_dizer = not getattr(conversa, "introduced", True)
            if not falta_dizer and not ocupado() and comecos.intro not in comecos.sounds:
                comecos.intro = ""  # já se apresentou: gravar isso agora só ocuparia a voz
            if not ocupado() and not (falta_dizer and conversa.palco.pessoas()):  # com gente na sala, primeiro ele se apresenta
                await comecos.prepare(conversa.speech, stop=ocupado, phrases=leve)
            await asyncio.sleep(0.5 if leve and not comecos.ready else 2)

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
                if isinstance(conversa, Conversa) and not conversa.saudou:
                    await asyncio.sleep(0.8)
                    await conversa.cumprimentar()
            else:
                vazia_desde = vazia_desde or time.time()
                parada = time.time() - vazia_desde
                paciencia = DESPEDIU if isinstance(conversa, Conversa) and palco.saiu_porque_quis else self.t.get("vazia", VAZIA)
                if self.houve_gente and parada > paciencia:
                    return self.encerrar("todos_sairam")
                if not self.houve_gente and time.time() - self.comecou > self.t.get("ninguem", 45 if isinstance(conversa, Conversa) else NINGUEM):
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
                duracao=round(time.time() - self.comecou), rosto="gerado" if isinstance(palco, PalcoGerado) else "simples",
                **{k: m[k] for k in ("pedaco_ms", "parado_s", "emendas", "descartados", "religou") if k in m},
            )  # fmt: skip

    async def _aprender(self, conversa: Conversa, motivo: str, sabidas: list[str]) -> None:
        self.linha.contar("etapa", etapa="escrevendo_ata", motivo=motivo)  # a sala fecha já; a memória sai em seguida
        try:
            if itens := await asyncio.wait_for(conversa.aprender(sabidas), 90):
                self.linha.contar("memorias", itens=itens)
        except Exception as erro:  # noqa: BLE001 - a conversa já terminou bem; a falha aparece no histórico
            log.exception("não consegui guardar o que valia lembrar")
            self.linha.contar("aviso", mensagem=f"A memória desta conversa não foi guardada ({type(erro).__name__}).")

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
