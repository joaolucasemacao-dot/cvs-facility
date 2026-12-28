"""Conversa em tempo real: escuta → transcreve → pensa → fala (voz clonada e, com GPU, rosto).

Cada resposta pertence a um `turn`. Interromper avança o turno; tudo o que chega de um turno antigo
é descartado, o que impede respostas duplicadas e áudios sobrepostos.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import copy
import json
import logging
import re
import time
from collections import deque
from dataclasses import dataclass, field, replace

import httpx
import numpy as np
from dhs_avatar import manners
from dhs_avatar.lips import CORDIAL, FPS, Head, LipReader, LipStream
from dhs_avatar.manners import Listener
from dhs_brain.base import Brain, BrainError
from dhs_brain.calc import solve
from dhs_brain.deal import Deal
from dhs_brain.memory import Index, Memory, clock_note, note_request
from dhs_brain.mood import cue, feeling, warm
from dhs_brain.persona import (
    Persona,
    approval_topic,
    build_messages,
    disclosure,
    forgot_who,
    invented_detail,
    is_offer,
    thinking_aloud,
)
from dhs_brain.sentences import RepetitionGuard, SentenceStream
from dhs_speech.recognizer import SpeechRecognizer, Transcript
from dhs_speech.tone import Tone
from dhs_speech.turn import SmartTurn, hanging, patience, telling
from dhs_speech.vad import TurnDetector
from dhs_voice.text import speakable
from fastapi import WebSocket, WebSocketDisconnect

from .openers import ASIDES, POLITE, QUICK_VOICE, Openers
from .voice import VoiceStudio, rhythm

GOING_ON = 0.35  # pela entonação, abaixo disto a pessoa só respirou e vai continuar
MURMUR_VOLUME = 0.7
# O rosto de quem fala, pelo sentido da frase: sorriso (ou preocupação) e testa.
MOODS = {None: (CORDIAL, 0.0), "alegre": (0.45, 0.08), "pesado": (-0.5, -0.06), "surpresa": (0.28, 0.3)}


def spoken_face(text: str, subject: str | None) -> tuple[float, float]:
    """O sorriso e a testa de quem diz esta frase, dentro de uma resposta sobre `subject`."""
    own = feeling(text)
    smile, brow = MOODS[own or subject]
    if own is None and subject == "pesado":
        smile, brow = 0.7 * smile, 0.0  # o assunto é sério, mas a frase já é o conselho: sobra o cuidado, sem sorriso
    if text.rstrip().endswith("?"):
        brow = max(brow, 0.22)
    elif _UNKNOWN.search(text):
        smile, brow = min(smile, 0.04), 0.26  # a dúvida de quem não sabe: o sorriso sai e a sobrancelha sobe
    return smile, brow
_UNKNOWN = re.compile(
    r"\bessa eu n[ãa]o sei|\bn[ãa]o (?:me )?(?:ensinaram|contaram)|\bningu[ée]m me (?:contou|ensinou)"
    r"|\bn[ãa]o (?:foi|fui) ensinad|\b(?:vou|preciso) (?:confirmar|checar|verificar)"
    r"|\bn[ãa]o tenho (?:ess[ae]|est[ae]|a) (?:informa[çc][ãa]o|dado|resposta|data|valor)|\banotei a (?:sua )?pergunta",
    re.I,
)
# "Espera um pouco": quem pede isso quer silêncio, não uma resposta.
_HOLD = re.compile(
    r"(?:^|[.!?…]\s+)(?:(?:n[ãa]o|ei|opa|ah|[óo]|s[óo]|por favor|t[áa] bom)[\s,]+)*"
    r"(?:(?:esper[ae]|pera[íi]?|per[aá] a[íi]|calma|aguard[ae]|par[ae]|chega|segura|um (?:momento|minut\w+|instante|segund\w+))"
    r"(?:[\s,]+(?:a[íi]|um pouc\w+|um (?:momento|minut\w+|instante|segund\w+)|s[óo]|de falar|por favor|j[áa]))*[\s,.!…]*)+$",
    re.I,
)
log = logging.getLogger("dhs.conversation")
MAX_HISTORY = 16  # mensagens enviadas ao modelo
SAMPLE_RATE = 24_000
# o que a pessoa conta de si, e as perguntas em que ela espera que isso tenha sido guardado
_OF_SELF = re.compile(
    r"\b(?:meu nome|me chamo|eu (?:sou|moro|trabalho|cuido|tenho|gosto|prefiro|nasci|vivo)|(?:meu|minha|meus|minhas) \w+ (?:é|são|se chama|mora|tem|fica))\b", re.I
)
_RECALL = re.compile(
    r"\blembra|\besquec|\bmeu nome\b|\bme chamo\b|\b(?:eu|te) (?:disse|falei|contei|expliquei)\b|\bqual (?:é |era )?(?:o |a )?(?:meu|minha)\b|\bquem (?:é que )?eu sou\b"
    r"|\bonde (?:é que )?(?:eu (?:moro|trabalho)|fica (?:o |a )?(?:meu|minha))\b|\b(?:sabe|sabia) (?:de|sobre) mim\b", re.I
)
SLOW_ANSWER = 1400  # ms até a resposta ficar pronta; acima disso a pessoa sente a espera, e um começo já pronto ajuda
FIRST_STRETCH, STRETCH = 10, 45  # letras por trecho de fala: 45 são cerca de 3 segundos
LOST = "Desculpa, me embolei aqui. Você pode falar de outro jeito?"  # quando a resposta não presta
UNSURE = "Isso eu preciso confirmar antes de dizer."
SLOW_VOICE = 0.8  # segundos de trabalho por segundo de fala, com a máquina livre: na conversa a voz divide o processador


def skip_silence(pcm: bytearray) -> bool:
    """Tira o silêncio do começo da frase. Verdadeiro quando já há voz."""
    step = 960  # 20 ms
    blocks = np.frombuffer(bytes(pcm[: len(pcm) // step * step]), "<i2").reshape(-1, step // 2).astype(np.float32)
    loud = np.flatnonzero(np.sqrt((blocks**2).mean(1)) > 300)
    del pcm[: max(0, (loud[0] if len(loud) else len(blocks)) - 1) * step]
    return bool(len(loud))


def joined(before: str, after: str) -> str:
    """Dois pedaços da mesma fala. Quando o primeiro parou em "mas" ou "e", o ponto que o reconhecimento pôs ali sai."""
    if before and after and hanging(before):
        before = before.rstrip(" .…,")
        after = after[0].lower() + after[1:]
    return f"{before} {after}".strip()


def rest_after(text: str) -> float:
    """O silêncio que uma pessoa deixa depois desta frase, em segundos. Depois de uma ideia longa, um pouco mais."""
    end = text.rstrip(" \"'”)")[-1:]
    pause = {",": 0.14, ";": 0.24, ":": 0.26, "?": 0.46, "!": 0.32, "…": 0.55}.get(end, 0.36)
    return pause + (0.1 if len(text.split()) > 14 else 0.0)


def quiet_edge(pcm: bytes, end: bool = False) -> float:
    """Segundos de silêncio que já vêm no começo (ou no fim) deste som."""
    step = 480  # 20 ms
    samples = np.frombuffer(pcm[: len(pcm) // 2 * 2], "<i2").astype(np.float32)
    samples = samples[::-1] if end else samples
    blocks = samples[: len(samples) // step * step].reshape(-1, step)
    loud = np.flatnonzero(np.sqrt((blocks**2).mean(1)) > 300)
    return (int(loud[0]) if len(loud) else len(blocks)) * step / SAMPLE_RATE


def breath(pcm: bytearray, least: float = 0.9) -> int:
    """Onde a pessoa respiraria: bytes até o fim da última pausa natural, se antes dela já há fala que valha a pena."""
    step = 960  # 20 ms
    blocks = np.frombuffer(bytes(pcm[: len(pcm) // step * step]), "<i2").reshape(-1, step // 2).astype(np.float32)
    quiet = np.sqrt((blocks**2).mean(1)) < 300
    run, best = 0, 0
    for index, silent in enumerate(quiet):
        run = run + 1 if silent else 0
        if run >= 6 and index * 0.02 >= least:  # 120 ms: vírgula ou fim de frase, não uma consoante
            best = (index + 1) * step
    return best


class Playback:
    """Quanto áudio o navegador ainda tem para tocar e quanto falta juntar para a fala não engasgar."""

    CHARS_PER_SECOND = 13.0
    LONGEST_BREATH = 0.9  # segundos: pausa que ainda parece de quem respira no meio da frase
    RESERVE = 0.3  # os pedaços não chegam em ritmo certo nem quando a voz é mais rápida que a fala

    def __init__(self, clock=time.perf_counter):
        self._clock = clock
        self.rate = self.CHARS_PER_SECOND  # cada pessoa fala num ritmo: a conversa aprende o deste clone
        self._ends = 0.0
        self.total = 0.0  # segundos enviados nesta resposta

    @property
    def ahead(self) -> float:
        return max(0.0, self._ends - self._clock())

    def sent(self, seconds: float) -> None:
        self._ends = max(self._ends, self._clock()) + seconds
        self.total += seconds

    def pause_after(self, piece: float, rest: float, chars: int, rtf: float | None) -> float:
        """Segundos de silêncio se `piece` sair agora, com `rest` segundos já prontos e `chars` letras por falar."""
        rtf = rtf or 1.0
        need = chars / self.rate * (1 - 1 / max(1.0, 1.12 * rtf)) + self.RESERVE
        return max(0.0, need - rest) * rtf - piece

    def cushion(self, chars: int, rtf: float | None) -> float:
        """Segundos de áudio a juntar antes de tocar a frase, para o som nunca alcançar a geração."""
        pace = max(1.0, 1.12 * (rtf or 1.0))  # folga: o processador também cuida de outras coisas
        reserve = 0.0 if rtf and rtf < 0.5 else self.RESERVE
        return max(0.0, chars / self.rate * (1 - 1 / pace) + reserve - self.ahead)


def paced(persona: Persona, rtf: float | None) -> Persona:
    """Com voz lenta, respostas longas travariam a conversa. Vale desde antes da primeira pergunta: mudar as instruções
    no meio obrigaria o cérebro a reler tudo."""
    return replace(persona, pace="ligeira") if persona.pace in ("normal", "curta") and (rtf or 0) > SLOW_VOICE else persona


@dataclass
class Reply:
    turn: int
    ended_at: float  # quando a pessoa terminou de falar (ou enviou o texto)
    confirmed: bool = True  # falso enquanto é só um rascunho, preparado antes de a pessoa terminar
    held: list = field(default_factory=list)
    gate: asyncio.Lock = field(default_factory=asyncio.Lock)
    released: asyncio.Event = field(default_factory=asyncio.Event)
    voice_idle: asyncio.Event = field(default_factory=asyncio.Event)  # a voz não tem frase para gerar
    playback: Playback = field(default_factory=Playback)
    voice_gone: bool = False  # a voz terminou ou falhou
    script: str | None = None  # texto pronto para ser dito como está, sem passar pelo cérebro
    guard: RepetitionGuard | None = None  # o que já tinha sido dito antes desta resposta
    opener: tuple[str, np.ndarray] | None = None  # palavra inicial já gravada na voz clonada
    bridge: tuple[str, str] | None = None  # frase de espera (código e texto): é ouvida, mas não faz parte da resposta
    voicing: asyncio.Lock = field(default_factory=asyncio.Lock)  # uma frase só entra no som depois de a outra acabar
    begun: bool = False  # a resposta de verdade já está tocando
    pause: float = 0.0  # silêncio que ainda falta depois da última frase, para a próxima não sair colada nela
    unfinished: str = ""  # a pessoa parou no meio da história: ele espera mais um pouco antes de tomar a vez
    mood: str | None = None  # o sentimento do que a pessoa disse
    unsure: bool = False  # ia dizer um dado sem fonte e trocou por "vou confirmar"
    text: str = ""
    sentences: dict[str, str] = field(default_factory=dict)
    heard: list[str] = field(default_factory=list)  # frases que começaram a tocar
    metrics: dict = field(default_factory=dict)
    complete: bool = False  # todas as frases já foram enviadas
    finished: asyncio.Event = field(default_factory=asyncio.Event)


class Conversation:
    def __init__(
        self, socket: WebSocket, services: ServiceManager, recognizer: SpeechRecognizer, brain: Brain,
        voice: VoiceStudio, persona: Persona, speech: dict, end_silence: float, save, lips: LipReader | None = None,
        openers: Openers | None = None, smart_turn: SmartTurn | None = None,
        look=None, memory: Memory | None = None, monitor=None, max_history: int = MAX_HISTORY,
    ):  # fmt: skip
        self.ws = socket
        self.services = services
        self.recognizer = recognizer
        self.brain = brain
        self.voice = voice
        self.persona = persona
        self.speech = speech
        self.detector = TurnDetector(end_silence=end_silence)
        self.end_silence = end_silence
        self._head = Head()  # o movimento da cabeça continua de uma frase para a outra
        self._pace_set = False
        self._rate = Playback.CHARS_PER_SECOND  # letras por segundo na voz deste clone
        self.history: list[dict] = []
        self.messages: list[dict] = []
        self.guard = RepetitionGuard()
        self.turn = 0
        self.reply: Reply | None = None
        self.state = ""
        self.session: str | None = None  # sessão WebRTC no LiveTalking
        self.mic_on = False
        self._save = save
        # Cérebro e voz no mesmo processador se atrapalham tanto que os dois ficam até cinco vezes mais lentos.
        self._shares = getattr(brain, "resumable", False) and not brain.gpu
        self.openers = openers if self._shares else None
        self.lips = lips  # sem placa de vídeo: escolhe a boca de cada quadro
        self._task: asyncio.Task | None = None
        self._background: set[asyncio.Task] = set()
        self._partial: asyncio.Task | None = None
        self._partial_at = 0
        self._asr_ms: float | None = None
        self._send_lock = asyncio.Lock()
        self.smart_turn = smart_turn
        self.listener = Listener()
        self._known: tuple[int, str] = (0, "")  # desta fala: quantas amostras já viraram texto, e qual
        self._leaning = False  # o corpo está na postura de quem escuta
        self._finished: float | None = None  # chance de a pessoa ter terminado, pela entonação
        self._reacted: dict[str, float] = {}
        self.sight: dict | None = None  # o que a câmera de quem conversa mostrou por último, se ela deixou
        self._looking: asyncio.Task | None = None
        self.look = look
        self.memory = memory
        self.monitor = monitor
        self.max_history = max_history
        self.strict = False  # numa reunião, nenhum dado sai sem fonte
        self._facts = False  # a resposta em andamento usa algo da memória
        self.instruction: str | None = None  # recado particular da pessoa para a próxima resposta
        self._joined = ""  # o que ela já tinha dito quando continuou a frase por cima da resposta
        self.tone: Tone | None = Tone()  # o jeito de falar de uma pessoa só; numa reunião com várias, não vale
        self._tone: str | None = None  # o que ele mostrou na fala em andamento
        self._tone_at = 0.0
        self._waits: deque[float] = deque(maxlen=5)  # quanto as últimas respostas levaram para ficar prontas, em ms
        self._early: tuple[int, Index | None] = (0, None)  # o começo de uma conversa longa, que já saiu do histórico
        self._told: list[str] = []  # o que a pessoa contou de si nesse começo

    # ── transporte ──────────────────────────────────────────────────────

    async def send(self, kind: str, **data) -> None:
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            async with self._send_lock:
                await self.ws.send_text(json.dumps({"type": kind, **data}, ensure_ascii=False))

    async def _send_audio(self, turn: int, pcm: bytes) -> None:
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            async with self._send_lock:
                if turn == self.turn:
                    await self.ws.send_bytes(turn.to_bytes(4, "little") + pcm)

    async def set_state(self, state: str) -> None:
        self.detector.clone_speaking = state == "falando"
        if state != self.state:
            self.state = state
            await self.send("state", state=state)

    async def _idle(self) -> None:
        await self.set_state("ouvindo" if self.mic_on else "pronto")
        if self._leaning and not self.detector.active:
            await self.gesture(manners.rest(self.listener.side, self.listener.face))
            self._leaning = False

    def _spawn(self, coroutine) -> asyncio.Task:
        task = asyncio.create_task(coroutine)
        self._background.add(task)
        task.add_done_callback(self._background.discard)
        return task

    async def run(self) -> None:
        await self.send("ready", messages=self.messages)
        self._spawn(self._warm_up())
        await self._idle()
        try:
            while True:
                message = await self.ws.receive()
                if message["type"] == "websocket.disconnect":
                    break
                if message.get("bytes"):
                    await self._on_audio(message["bytes"])
                elif message.get("text"):
                    await self._on_command(json.loads(message["text"]))
        except WebSocketDisconnect:
            pass
        finally:
            await self.close()

    async def close(self) -> None:
        await self._interrupt(notify=False)
        for task in list(self._background):
            task.cancel()
        if self.session:
            with contextlib.suppress(httpx.HTTPError):
                await self.services.http.post(self.avatar_url + "/dhs/close")
        if self.messages:
            self._save(self.messages)

    async def _warm_up(self) -> None:
        """Voz e cérebro prontos antes da primeira pergunta."""
        with contextlib.suppress(httpx.HTTPError):
            body = self.voice.request_body("Oi.", self.speech, "aquecimento")
            await self.services.http.post(self.voice.url + "/stream", json=body, timeout=60)
        await self._prepare_brain()

    async def _prepare_brain(self) -> None:
        """O cérebro relê a conversa enquanto ninguém fala; na próxima pergunta, só falta ler a pergunta."""
        self._set_pace()
        with contextlib.suppress(BrainError):
            await self.brain.warm_up(build_messages(self.persona, self._recent_history(), "Oi"))

    @property
    def avatar_url(self) -> str:
        return self.services.services["avatar"].url

    # ── comandos do navegador ───────────────────────────────────────────

    async def _on_command(self, data: dict) -> None:
        kind = data.get("type")
        if kind == "mic":
            self.mic_on = bool(data.get("on"))
            await self._discard_draft()
            self.detector.reset()
            if not self._answering:
                await self._idle()
        elif kind == "text":
            text = str(data.get("text", "")).strip()[:2000]
            if text:
                self._joined = ""
                await self._interrupt()
                self._begin(text=text, ended_at=time.perf_counter())
        elif kind == "interrupt":
            began, speaking = time.perf_counter(), self._answering
            await self._interrupt()
            if speaking:
                await self.send("interrupted", by="botao", ms=round((time.perf_counter() - began) * 1000))
            await self._idle()
        elif kind == "playing":
            await self._sentence_started(str(data.get("id")), int(data.get("turn", -1)))
        elif kind == "drained":
            if self.reply and self.reply.turn == data.get("turn") and self.reply.complete:
                self.reply.finished.set()
        elif kind == "offer":
            await self._open_avatar(data)
        elif kind == "sight":
            if data.get("off"):
                self.sight = None
            elif self.look and (self._looking is None or self._looking.done()):
                self._looking = self._spawn(self._see(str(data.get("jpeg", ""))[:400_000]))
        elif kind == "ping":
            await self.send("pong", at=data.get("at"))
        elif kind == "client" and self.monitor:
            known = ("fps", "target_fps", "rtt_ms", "connect_ms", "gaps", "loss", "jitter_ms")
            self.monitor.client = {k: float(data[k]) for k in known if isinstance(data.get(k), int | float)}

    def _set_pace(self) -> None:
        """Uma vez só: mudar as instruções no meio da conversa obrigaria o cérebro a reler tudo, uns 5 segundos."""
        if not self._pace_set and self._voice_rtf:
            self.persona, self._pace_set = paced(self.persona, self._voice_rtf), True

    @property
    def _voice_rtf(self) -> float | None:
        return rhythm(self.services.services["voice"].info)

    @property
    def quick(self) -> bool:
        """A voz é tão leve que não disputa o processador com o cérebro: cada frase sai assim que é escrita."""
        return (self._voice_rtf or 9.0) < QUICK_VOICE

    @property
    def take_turns(self) -> bool:
        return self._shares and not self.quick

    @take_turns.setter
    def take_turns(self, on: bool) -> None:
        self._shares = on

    @property
    def _answering(self) -> bool:
        return self._task is not None and not self._task.done()

    # ── escuta ──────────────────────────────────────────────────────────

    async def _on_audio(self, pcm: bytes) -> None:
        if not self.mic_on:
            return
        samples = np.frombuffer(pcm[: len(pcm) // 2 * 2], "<i2").astype(np.float32) / 32768
        await self.gesture(self.listener.hear(samples))
        await self._hear_tone(samples)
        for event in self.detector.feed(samples):
            if event.kind == "start":
                self._known, self._tone = (0, ""), None
                await self.gesture(self.listener.start(interrupted=self._answering and self.state == "falando"))
                if self._answering:
                    speaking, began = self.state == "falando", time.perf_counter()
                    await self._interrupt(speaking=True)
                    if speaking:
                        # Da primeira sílaba da pessoa até a ordem de calar sair daqui.
                        spent = round((self.detector.barge_in_speech + time.perf_counter() - began) * 1000)
                        await self.send("interrupted", by="voz", ms=spent)
                        if self.monitor:
                            self.monitor.record({"interrupt_ms": spent})
                self._partial_at = 0
                await self.set_state("escutando")
            elif event.kind == "pause":
                # Talvez a frase tenha acabado: a resposta começa a ser preparada em silêncio.
                self._finished = None
                self._begin(audio=event.audio, confirmed=False)
                await self.gesture(self.listener.pause())
                if self.smart_turn:
                    self._spawn(self._judge(event.audio, self.turn))
            elif event.kind == "resume":
                await self._discard_draft()
            elif event.kind == "end":
                self.listener.end()
                ended_at = time.perf_counter() - event.silence
                if self.reply:
                    self.reply.metrics["turn_ms"] = round(event.silence * 1000)
                if self.reply and not self.reply.confirmed:
                    await self._confirm(self.reply, ended_at)
                else:
                    self._begin(audio=event.audio, ended_at=ended_at)
        self._maybe_partial()

    async def _hear_tone(self, samples: np.ndarray) -> None:
        """Uma vez por segundo, enquanto a pessoa fala: a voz dela está mais viva ou mais para baixo que o normal dela?"""
        if not self.tone or not self.detector.active:
            return
        self.tone.feed(samples)
        if self.listener.now - self._tone_at < 1:
            return
        self._tone_at = self.listener.now
        if (kind := self.tone.read()) and kind != self._tone:
            self._tone = kind
            await self.send("tone", kind=kind)
            await self.gesture(self.listener.tone(kind))

    async def react(self, kind: str, pause: float) -> None:
        """Um sorriso leve, só com motivo e sem repetir toda hora."""
        now = time.monotonic()
        if self.state == "falando" or now - self._reacted.get(kind, -1e9) < pause:
            return
        self._reacted[kind] = now
        await self.gesture(manners.smile(self.listener.side))

    async def gesture(self, frames: list[list[int]] | None) -> None:
        """O corpo de quem escuta ou pensa. Enquanto ele fala, quem manda no corpo é a voz."""
        if frames and self.state != "falando":
            self._leaning = True
            await self.send("gesture", frames=frames)

    def _may_murmur(self) -> bool:
        waiting = self.detector.active or bool(self.reply and self.reply.unfinished)
        return self.openers is not None and waiting and self.listener.may_murmur()

    async def _murmur(self, kind: str = "acompanha") -> None:
        """A pessoa parou no meio da ideia: uma palavra, na voz do clone, mostra que ele acompanha e espera o resto."""
        if not self._may_murmur() or (sound := self.openers.aside(kind)) is None:
            return
        mouths = []
        if self.lips:
            stream = self.lips.start()
            mouths = stream.feed(sound) + stream.finish()
        pcm = (sound.clip(-1, 1) * MURMUR_VOLUME * 32767).astype("<i2").tobytes()
        await self.gesture(manners.nod(1, 20, self.listener.side, False, self.listener.face))
        await self.send("murmur", pcm=base64.b64encode(pcm).decode(), ids=mouths)

    async def _wait_for_more(self, reply: Reply, text: str) -> None:
        """O silêncio acabou antes de as palavras chegarem, e elas dizem que a história não terminou: a vez continua dela.
        Se ela voltar a falar, `_interrupt` guarda o que já foi dito e junta com o resto."""
        reply.unfinished, self.listener.speaking = text, True
        await self.set_state("escutando")
        await self._murmur("espera")
        await asyncio.sleep(max(0.0, patience(None, text, self.end_silence) - (time.perf_counter() - reply.ended_at)))
        reply.unfinished, self.listener.speaking = "", False
        await self.set_state("pensando")

    async def _show_feeling(self, text: str) -> None:
        """O que a pessoa está contando muda o rosto dele na hora, antes mesmo de ela terminar."""
        await self.gesture(self.listener.feel(cue(self.listener.news(text))))

    async def _see(self, data: str) -> None:
        """Um quadro da câmera de quem conversa. É lido na memória e descartado; nada é gravado."""
        try:
            reading = await asyncio.to_thread(self.look, base64.b64decode(data))
        except ValueError:
            return
        self.sight = {"at": time.monotonic(), **reading}
        if reading["smile"] >= 0.5:
            await self.react("sorriso", 7)

    def _sight_note(self) -> str | None:
        if not self.sight or time.monotonic() - self.sight["at"] > 4:
            return None
        faces = self.sight["faces"]
        who = "ninguém aparece na imagem" if not faces else "uma pessoa aparece" if faces == 1 else f"{faces} pessoas aparecem"
        mood = " e ela está sorrindo" if faces == 1 and self.sight["smile"] >= 0.5 else ""
        return f"Pela câmera, {who}{mood}. É só isso que você consegue ver; comente apenas se perguntarem."

    async def _judge(self, audio: np.ndarray, turn: int) -> None:
        """Ouve a entonação da última frase: terminou ou só respirou?"""
        finished = await asyncio.to_thread(self.smart_turn, audio)
        if turn == self.turn and self.detector.active:
            self._finished = finished
            self.detector.wait = patience(finished, None, self.end_silence)
            if finished < GOING_ON:
                await self._murmur(self.listener.said if self.listener.said in ASIDES else "acompanha")

    def _maybe_partial(self) -> None:
        """Transcrição parcial, só quando o reconhecimento é rápido o bastante para não atrasar a final."""
        if self._asr_ms is None or self._asr_ms > 300 or not self.detector.active or self._answering:
            return
        length = sum(len(w) for w in self.detector._speech)
        if length - self._partial_at < 16_000 * 1.2 or (self._partial and not self._partial.done()):
            return
        self._partial_at = length
        self._partial = self._spawn(self._transcribe_partial(self.detector.current_audio, self.turn))

    async def _hear(self, audio: np.ndarray, pause: bool = False) -> Transcript:
        """O que foi dito até uma pausa não é transcrito de novo: no fim de uma fala longa, só falta o último pedaço."""
        done, before = self._known
        if not before or len(audio) < done:
            done, before = 0, ""
        heard = await self.recognizer.transcribe(audio[done:], quick=True)
        text = joined(before, heard.text)
        if pause and heard.text and len(audio) - done >= 3 * 16_000:
            self._known = (len(audio), text)
        return Transcript(text, heard.milliseconds)

    async def _transcribe_partial(self, audio: np.ndarray, turn: int) -> None:
        with contextlib.suppress(httpx.HTTPError):
            heard = await self._hear(audio)
            if heard.text and turn == self.turn and self.detector.active:
                await self.send("partial", text=heard.text)
                await self._show_feeling(heard.text)

    # ── resposta ────────────────────────────────────────────────────────

    def _begin(
        self, ended_at: float = 0.0, text: str | None = None, audio: np.ndarray | None = None, confirmed: bool = True,
        script: str | None = None,
    ) -> None:  # fmt: skip
        self.turn += 1
        self.reply = Reply(self.turn, ended_at, confirmed, script=script)
        self.reply.voice_idle.set()
        self.reply.guard = copy.deepcopy(self.guard)
        self.reply.playback.rate = self._rate
        if confirmed:
            self.reply.released.set()
        self._task = asyncio.create_task(self._answer(self.reply, text, audio))

    async def _when_confirmed(self, reply: Reply, action, *args) -> None:
        """Enquanto a fala da pessoa não terminou de verdade, nada do rascunho aparece nem toca."""
        async with reply.gate:
            if reply.confirmed:
                await action(*args)
            else:
                reply.held.append((action, args))

    async def _confirm(self, reply: Reply, ended_at: float) -> None:
        reply.ended_at = ended_at
        async with reply.gate:
            reply.confirmed = True
            for action, args in reply.held:
                await action(*args)
            reply.held.clear()
        reply.released.set()

    async def _discard_draft(self) -> None:
        if self.reply and not self.reply.confirmed:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self.guard = self.reply.guard  # o rascunho nunca foi ouvido: repetir as frases dele não é repetição
            self.turn += 1
            self.reply = None

    async def _interrupt(self, notify: bool = True, speaking: bool = False) -> None:
        """`speaking`: foi a voz da pessoa que interrompeu. Se o clone mal começou, ela está continuando a frase."""
        await self._discard_draft()
        reply, task = self.reply, self._task
        active = self._answering
        self.turn += 1
        if active:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        if self.session and active:
            with contextlib.suppress(httpx.HTTPError):
                await self.services.http.post(self.avatar_url + "/interrupt_talk", json={"sessionid": self.session})
        if notify and active:
            await self.send("flush", turn=self.turn)
        if active and reply and reply.unfinished:
            self._joined, self.guard = reply.unfinished, reply.guard or self.guard
        elif active and reply:
            said = [i for i in reply.heard if not (reply.opener and i == f"{reply.turn}-0")]
            last = self.messages[-1] if self.messages else {}
            if speaking and not said and last.get("role") == "user" and last.get("spoken"):
                self._joined = self.history.pop()["content"]
                self.messages.pop()
                self.guard = reply.guard or self.guard
                await self.send("continued", turn=reply.turn)
            else:
                await self._record_reply(reply, interrupted=True)
        self.reply = None

    async def _record_reply(self, reply: Reply, interrupted: bool) -> None:
        """No histórico fica só o que o clone chegou a dizer em voz alta."""
        text = " ".join(reply.sentences[i] for i in reply.heard if i in reply.sentences) if interrupted else reply.text
        if reply.opener and reply.script is None and text == reply.opener[0] and "inteligência artificial" not in text:
            text = ""  # só o "Bom," não é uma resposta
        if text:
            self.history.append({"role": "assistant", "content": text})
            self.messages.append(
                {"role": "assistant", "text": text, "at": time.time(), "interrupted": interrupted, "metrics": reply.metrics}
            )
        if self.monitor and "first_audio_ms" in reply.metrics:
            self.monitor.record(reply.metrics)
        await self.send(
            "assistant_done", turn=reply.turn, text=text, interrupted=interrupted, metrics=reply.metrics
        )

    async def _answer(self, reply: Reply, text: str | None, audio: np.ndarray | None) -> None:
        def later(action, *args):
            return self._when_confirmed(reply, action, *args)

        try:
            if reply.script is not None:
                sound = self.openers.sounds.get(reply.script) if self.openers and not self.session else None
                if sound is not None and len(sound):  # já gravado: começa na hora
                    await self._perform(reply, lambda queue: self._replay(reply, queue, sound))
                else:
                    await self._perform(reply, lambda queue: self._recite(reply, queue))
                await self._record_reply(reply, interrupted=False)
                await self._idle()
                return
            await later(self._ponder)
            if text is None:
                heard = await self._hear(audio, pause=True)
                self._asr_ms = heard.milliseconds
                reply.metrics["asr_ms"] = heard.milliseconds
                text = heard.text
                if not text:
                    await later(self._nothing_heard)
                    return
                whole = f"{self._joined} {text}".strip()
                if not reply.confirmed and reply.turn == self.turn:
                    self.detector.wait = patience(self._finished, whole, self.end_silence)
                    if hanging(whole) or telling(whole):
                        await self._murmur()
                await self._show_feeling(text)
                text = whole
                if reply.confirmed and (hanging(text) or telling(text)):
                    await self._wait_for_more(reply, text)
            self._set_pace()
            if not await self._wants_to_answer(reply, text, audio):
                return
            if self.openers:
                self.openers.waiting = len(self._waits) > 0 and sorted(self._waits)[len(self._waits) // 2] > SLOW_ANSWER
            messages = self._messages(text)
            await later(self._record_user, reply, text, audio is not None)

            queue: asyncio.Queue[tuple[str, str] | None] = asyncio.Queue()
            if self.openers and not self.session and not reply.text and (
                opener := self._who_i_am(text) or self.openers.choose(text)
            ):
                reply.opener = opener
                reply.text = reply.sentences[f"{reply.turn}-0"] = opener[0]
                await later(self._announce, reply.turn, f"{reply.turn}-0", opener[0])
                await queue.put((f"{reply.turn}-0", opener[0]))
            await self._perform(reply, lambda queue: self._think(reply, messages, queue, text), queue)
            await self._record_reply(reply, interrupted=False)
            self.instruction = None
            await self._check_limits(reply, text)
            self._spawn(self._prepare_brain())
            await self._idle()
            if reply.text.rstrip().endswith("?"):
                await self.gesture(manners.ask(self.listener.side, self.listener.face))
            elif warm(reply.text):
                await self.react("sorriso", 4)
        except asyncio.CancelledError:
            raise
        except (BrainError, httpx.HTTPError, RuntimeError) as error:
            log.warning("resposta falhou: %s", error)
            await later(self._failed, reply, f"Não consegui responder: {str(error) or type(error).__name__}")
        except Exception:  # noqa: BLE001 - a conversa continua mesmo com um erro inesperado
            log.exception("erro inesperado na resposta")
            await later(self._failed, reply, "Ocorreu um erro inesperado. Veja o registro em .logs/studio.log.")

    async def _ponder(self) -> None:
        await self.set_state("pensando")
        if self.listener.now - self.listener.nodded > 0.8:  # um gesto que mal começou não é cortado
            await self.gesture(manners.ponder(self.listener.side, self.listener.face))

    async def _perform(self, reply: Reply, compose, queue: asyncio.Queue | None = None) -> None:
        """Diz em voz alta o que `compose` for pondo na fila."""
        queue = queue or asyncio.Queue()
        speaker = asyncio.create_task(self._speak(reply, queue))
        filler = asyncio.create_task(self._fill_the_wait(reply)) if reply.opener and reply.script is None else None
        try:
            await compose(queue)
            await queue.put(None)
            await speaker
        finally:
            if filler:
                filler.cancel()
                await asyncio.gather(filler, return_exceptions=True)
            if not speaker.done():
                speaker.cancel()
                await asyncio.gather(speaker, return_exceptions=True)

    async def _fill_the_wait(self, reply: Reply) -> None:
        """O começo acabou e a resposta ainda não veio: ele diz mais uma frase curta, uma vez só."""
        if reply.opener[0] in POLITE:
            return  # depois de "Imagina!", organizar as ideias não faria sentido
        await reply.released.wait()
        while not reply.playback.total:
            await asyncio.sleep(0.05)
        # Uma pausa pequena depois do começo é natural; se a resposta chegar nela, a frase de espera não sai.
        while not reply.begun and reply.playback.ahead > 0:
            await asyncio.sleep(0.03)
        await asyncio.sleep(0.35)
        async with reply.voicing:
            if reply.begun or not (words := self.openers.bridge()):
                return
            reply.bridge = f"{reply.turn}-espera", words[0]
            if len(reply.sentences) == bool(reply.opener):  # na tela, ela não entra depois de um texto que ainda vai ser dito
                await self._announce(reply.turn, *reply.bridge)
            await self._play_ready(reply, reply.bridge[0], words[0], words[1])

    async def _replay(self, reply: Reply, queue: asyncio.Queue, sound: np.ndarray) -> None:
        first = f"{reply.turn}-0"
        reply.opener = reply.script, sound
        reply.text = reply.sentences[first] = reply.script
        await self._announce(reply.turn, first, reply.script)
        await queue.put((first, reply.script))

    async def _recite(self, reply: Reply, queue: asyncio.Queue) -> None:
        stream = SentenceStream()
        for sentence in [*stream.feed(reply.script + " "), *stream.flush()]:
            clean = speakable(sentence)
            if any(c.isalnum() for c in clean):
                sentence_id = f"{reply.turn}-{len(reply.sentences)}"
                reply.sentences[sentence_id] = clean
                reply.text = f"{reply.text} {clean}".strip()
                await self._announce(reply.turn, sentence_id, clean)
                await queue.put((sentence_id, clean))

    async def say(self, text: str) -> None:
        """Diz exatamente este texto, com a voz clonada."""
        await self._interrupt()
        self._begin(ended_at=time.perf_counter(), script=text)

    async def _wants_to_answer(self, reply: Reply, text: str, audio: np.ndarray | None) -> bool:
        """Numa conversa a dois, toda fala é para o clone. Nas reuniões, não."""
        if _HOLD.search(text):
            await self._when_confirmed(reply, self._record_user, reply, text, audio is not None)
            await self._when_confirmed(reply, self._idle)
            return False
        return True

    def _who_i_am(self, text: str) -> tuple[str, np.ndarray] | None:
        """A apresentação já está gravada na voz do clone: a quem pergunta quem ele é, ela sai na hora."""
        intro = getattr(self.openers, "intro", "")
        truth = disclosure(self.persona, text)
        if not intro or not truth or truth not in intro or (sound := self.openers.sounds.get(intro)) is None or not len(sound):
            return None
        return intro, sound

    def _messages(self, text: str) -> list[dict]:
        notes = [note for note in (clock_note(text), self._sight_note(), self._tone_note(), self.instruction) if note]
        earlier = self._earlier(text)
        if self.memory and (what := note_request(text)):
            self.memory.add(what, "tarefa", "conversa", approved=True)
            notes.append("Isso acabou de ser anotado de verdade na sua memória. Confirme em poucas palavras.")
        learned = self.memory.search(text) if self.memory else []
        if result := solve(text):
            learned = [{"text": f"Conta já feita: {result}."}]
        if earlier and _RECALL.search(text):
            # Medido: como nota, o cérebro local ignora e diz que não sabe; como anotação, ele responde com o que ouviu.
            learned = [{"text": line} for line in dict.fromkeys((*self._told, *earlier))] + learned[:2]
        else:
            notes += earlier
        self._facts = bool(learned)
        if deal := Deal.read(self.persona.deal):
            self._pushes = deal.pushes(self.history, text)
            if advice := deal.advice(self.history, text):
                notes.append(advice)
        return build_messages(self.persona, self._recent_history(), text, notes, learned, self.strict)

    def _tone_note(self) -> str | None:
        how = {"animado": "mais viva e animada", "abatido": "mais baixa e devagar"}.get(self._tone or "")
        return f"Agora a voz da pessoa está {how} que o normal dela. Acompanhe o clima, sem comentar isso." if how else None

    def _earlier(self, text: str) -> list[str]:
        """Numa conversa longa, o começo sai do histórico do cérebro, mas não se perde: volta quando a pergunta tem a ver."""
        cut = self._cut()
        if self._early[0] != cut:
            pairs, old = [], self.history[:cut]
            for i, line in enumerate(old):
                if line["role"] == "user":
                    answer = old[i + 1]["content"] if i + 1 < len(old) and old[i + 1]["role"] == "assistant" else ""
                    pairs.append({"text": f"a pessoa disse “{line['content'][:300]}”" + (f" e você respondeu “{answer[:200]}”" if answer else "")})
            self._early = (cut, Index(pairs) if pairs else None)
            told = [x.strip() for line in old if line["role"] == "user" for x in re.split(r"(?<=[.!?])\s+", line["content"]) if _OF_SELF.search(x) and not x.strip().endswith("?")]
            self._told = [f"A pessoa contou de si: “{' '.join(dict.fromkeys(told))[-500:]}”"] if told else []
        index = self._early[1]
        found = [f"Mais cedo nesta conversa, {entry['text']}." for entry in index.search(text, 700, 2)] if index else []
        return found or (self._told if _RECALL.search(text) else [])

    async def _check_limits(self, reply: Reply, question: str) -> None:
        """Avisa a pessoa quando o clone precisou dela: assunto que só ela decide ou algo que ele não sabe."""
        if topic := approval_topic(self.persona, question):
            await self.send("attention", reason="aprovacao", topic=topic, question=question)
        elif _UNKNOWN.search(reply.text):
            if self.memory:
                self.memory.wonder(question)
            await self.send("attention", reason="nao_sabe", topic="", question=question)

    async def _nothing_heard(self) -> None:
        await self.send("nothing_heard")
        await self._idle()

    async def _failed(self, reply: Reply, message: str) -> None:
        await self.send("error", message=message)
        if reply.text:
            await self._record_reply(reply, interrupted=False)
        await self._idle()

    async def _record_user(self, reply: Reply, text: str, spoken: bool) -> None:
        self._joined = ""
        reply.mood = feeling(text)
        if not spoken:
            self.listener.renew()
            await self._show_feeling(text)
        self.history.append({"role": "user", "content": text})
        self.messages.append({"role": "user", "text": text, "at": time.time(), "spoken": spoken})
        await self.send("user", turn=reply.turn, text=text, spoken=spoken)

    def _recent_history(self) -> list[dict]:
        """Corta o histórico de 8 em 8 falas: enquanto o começo não muda, o cérebro não relê a conversa."""
        return self.history[self._cut() :]

    def _cut(self) -> int:
        excess = max(0, len(self.history) - self.max_history)
        return min(len(self.history), -(-excess // 8) * 8)

    async def _think(self, reply: Reply, messages: list[dict], queue: asyncio.Queue, question: str = "") -> None:
        stream = SentenceStream(clause=36 if self.quick else 60, joints=self.quick)
        started = time.perf_counter()
        ready: list[tuple[str, str]] = []
        sources = "\n".join(m["content"] for m in messages if m["role"] != "assistant") if self.strict else ""
        opener = reply.text  # o que a pessoa já está ouvindo enquanto o cérebro formula o resto

        def silent() -> bool:
            return reply.text == opener

        async def deliver() -> None:
            for sentence_id, text in ready:
                await self._when_confirmed(reply, self._announce, reply.turn, sentence_id, text)
                if not reply.voice_gone:
                    reply.voice_idle.clear()
                await queue.put((sentence_id, text))
            ready.clear()

        def enough() -> bool:
            """A primeira frase sai logo. As outras vão juntas: menos pausas e uma entonação só."""
            first = len(reply.sentences) == (2 if opener else 1)
            # Um começo mais longo dá tempo de juntar uma frase de verdade, em vez de duas palavras e outra espera.
            needed = max(FIRST_STRETCH, min(STRETCH, 2 * len(opener))) if first else STRETCH
            return bool(ready) and len(ready[-1][1]) >= needed

        deal = Deal.read(self.persona.deal) if question else None
        lost = False  # ele começou a escrever o próprio raciocínio: daí em diante nada presta

        async def emit(sentence: str, anyway: bool = False) -> None:
            clean = speakable(sentence)
            nonlocal lost
            lost = lost or thinking_aloud(clean)
            if lost or not any(c.isalnum() for c in clean):
                return
            if forgot_who(clean):
                if (clean := f"Eu sou {self.persona.identity}.") in reply.text:
                    return
            if not (self.guard.accept(clean) or anyway) or (not anyway and reply.sentences and is_offer(clean)):
                return
            if deal and (instead := deal.fix(clean, self._pushes, question)):
                if instead in reply.text:
                    return
                clean, lost = instead, True  # o resto continuaria uma oferta que não existe
            if self.strict and invented_detail(clean, sources):
                if reply.unsure:
                    return
                clean, reply.unsure = UNSURE, True
            reply.metrics.setdefault("llm_sentence_ms", round((time.perf_counter() - started) * 1000))
            reply.text = f"{reply.text} {clean}".strip()
            if self.take_turns and ready:
                sentence_id, before = ready.pop()
                clean = f"{before} {clean}"
            else:
                sentence_id = f"{reply.turn}-{len(reply.sentences)}"
            reply.sentences[sentence_id] = clean
            ready.append((sentence_id, clean))

        options, written, pieces = self.persona.options(facts=self._facts), opener, 0
        if (truth := disclosure(self.persona, question)) and truth not in opener:
            await emit(truth, anyway=True)
            await deliver()
            written = f"{opener} {truth} ".lstrip()
        done = False
        while not done:
            await reply.voice_idle.wait()  # o começo gravado não ocupa a voz
            if reply.voice_gone:
                return  # quem espera a voz recebe o erro dela
            so_far = [{"role": "assistant", "content": written.rstrip()}] if written else []
            left = replace(options, max_tokens=options.max_tokens - pieces)
            before, began = pieces, 0.0
            async with contextlib.aclosing(self.brain.stream(messages + so_far, left)) as answer:
                async for piece in answer:
                    reply.metrics.setdefault("llm_first_ms", round((time.perf_counter() - started) * 1000))
                    began = began or time.perf_counter()
                    written += piece
                    pieces += 1
                    for sentence in stream.feed(piece):
                        await emit(sentence)
                    if lost:
                        done = True
                        break
                    if not self.take_turns:
                        await deliver()
                    elif enough() and pieces < options.max_tokens:
                        break  # a voz tem trabalho: o cérebro para aqui e continua depois
                else:
                    done = True
            if not done:
                # Mesmo parado, ele ainda termina a palavra em andamento; a voz espera por isso.
                word = (time.perf_counter() - began) / max(1, pieces - before)
                await asyncio.sleep(min(0.4, max(0.12, 1.7 * word)))
                await deliver()
        # Se o limite de tamanho cortou a última frase no meio, ela não é dita.
        for rest in stream.flush():
            if rest[-1] in ".!?…\"”')" or silent():
                await emit(rest)
        if lost and silent():
            lost = False
            await emit(deal.stand(self._pushes) if deal and self._pushes else LOST, anyway=True)
        if silent():
            await emit(written.removeprefix(opener), anyway=True)  # só tinha repetições: melhor repetir do que calar
        await deliver()
        if silent():
            raise BrainError("o modelo não formulou uma resposta")

    async def _announce(self, turn: int, sentence_id: str, text: str) -> None:
        await self.send("assistant", turn=turn, id=sentence_id, text=text)

    # ── fala ────────────────────────────────────────────────────────────

    async def _speak(self, reply: Reply, queue: asyncio.Queue) -> None:
        last = None
        try:
            while (item := await queue.get()) is not None:
                last = item[0]
                if self.session:
                    await reply.released.wait()
                    await self._speak_with_avatar(*item)
                else:
                    await self._speak_voice_only(reply, *item)
                if queue.empty():
                    reply.voice_idle.set()
        finally:
            reply.voice_gone = True  # mesmo se a voz falhar, o cérebro não fica esperando para sempre
            reply.voice_idle.set()
        reply.complete = True
        if last is None:
            return
        await self._when_confirmed(reply, self._audio_complete, reply.turn, last)
        # Folga generosa: na CPU o avatar pode demorar; o fim real chega por evento.
        await asyncio.wait_for(reply.finished.wait(), timeout=180)

    async def _audio_complete(self, turn: int, last: str) -> None:
        await self.send("audio_complete", turn=turn, last=last)

    async def _speak_with_avatar(self, sentence_id: str, text: str) -> None:
        options = self.voice.request_body(text, self.speech, sentence_id)
        response = await self.services.http.post(
            self.avatar_url + "/human",
            json={"sessionid": self.session, "type": "echo", "text": text, "tts": options},
        )
        if response.json().get("code") != 0:
            raise RuntimeError("o avatar recusou a fala")

    async def _speak_voice_only(self, reply: Reply, sentence_id: str, text: str) -> None:
        if reply.opener and sentence_id == f"{reply.turn}-0":
            await self._speak_opener(reply, sentence_id)
            return
        body = self.voice.request_body(text, self.speech, sentence_id) | {"mood": feeling(text) or reply.mood}
        cushion = reply.playback.cushion(len(text), self._voice_rtf) * SAMPLE_RATE * 2  # em bytes
        held, said, made, rtf = bytearray(), 0, 0, self._voice_rtf
        self._wear(reply, *spoken_face(text, reply.mood))
        lips = self.lips.start(self._head) if self.lips else None
        started = time.perf_counter()
        first, early, playing = None, 0, False

        async def play(pcm: bytes) -> None:
            nonlocal playing
            async with reply.voicing:
                if not playing:
                    playing = reply.begun = True
                    await self._when_confirmed(reply, self._take_breath, reply, pcm)
                    await self._when_confirmed(reply, self._audio_begin, reply.turn, sentence_id)
                await self._when_confirmed(reply, self._play, reply, pcm, lips)
                await self._when_confirmed(reply, self._leave_pause, reply, text, pcm)

        waiting = self.take_turns and reply.playback.ahead < 0.15  # alguém espera: a frase começa direto na voz
        async with self.voice.stream(body) as response:
            if response.status_code != 200:
                raise RuntimeError("o motor de voz recusou a frase")
            async for chunk in response.aiter_bytes():
                if first is None:
                    first, early = time.perf_counter() - started, len(chunk)
                held += chunk
                made += len(chunk)
                dry = playing and reply.playback.ahead <= 0  # o som acabou no meio da frase: junta de novo, para não picotar
                if (cushion or dry) and made - early >= SAMPLE_RATE * 2:
                    # O ritmo desta frase vale mais que o da última medição, para cima e para baixo: uma medida feita com a
                    # máquina cheia fazia a pessoa esperar segundos à toa.
                    now, sound = time.perf_counter() - started - first, (made - early) / 2 / SAMPLE_RATE
                    rtf = (now + 0.5 * (self._voice_rtf or 1.0)) / (sound + 0.5)
                    cushion = reply.playback.cushion(self._left(text, said), rtf) * SAMPLE_RATE * 2
                if waiting and (waiting := not skip_silence(held)):
                    continue
                # Numa máquina lenta, esperar a frase inteira deixa um silêncio. Se já há uma parte até a vírgula, ela sai:
                # a espera pelo resto cai onde qualquer pessoa pararia.
                whole = len(held) >= cushion
                cut = len(held) // 2 * 2 if whole else breath(held) if reply.playback.ahead < 0.1 else 0
                if cut and not whole:
                    # Duas palavras e um buraco são piores que esperar: antes do começo, a frase de espera cobre o silêncio.
                    piece, rest = cut / 2 / SAMPLE_RATE, (len(held) - cut) / 2 / SAMPLE_RATE
                    if reply.playback.pause_after(piece, rest, self._left(text, said + cut), rtf) > Playback.LONGEST_BREATH:
                        cut = 0
                if cut:
                    await play(bytes(held[:cut]))
                    del held[:cut]
                    said += cut
                    if not whole:
                        cushion = reply.playback.cushion(self._left(text, said), rtf) * SAMPLE_RATE * 2
                    else:
                        cushion = 0
        if first is None:
            raise RuntimeError("o motor de voz não gerou áudio")
        if (seconds := made / 2 / SAMPLE_RATE) > 1.5:
            self._rate = 0.6 * self._rate + 0.4 * min(18.0, max(11.0, len(text) / seconds))
        if "tts_first_ms" not in reply.metrics and "llm_sentence_ms" in reply.metrics:
            self._waits.append(reply.metrics.get("asr_ms", 0) + reply.metrics["llm_sentence_ms"] + first * 1000)
        reply.metrics.setdefault("tts_first_ms", round(first * 1000))
        reply.metrics.setdefault("tts_sentence_ms", round((time.perf_counter() - started) * 1000))
        if len(held) > 1:
            await play(bytes(held[: len(held) // 2 * 2]))
        if lips:
            await self._when_confirmed(reply, self._last_mouths, reply, lips)
        await self._when_confirmed(reply, self._audio_end, reply.turn, sentence_id)

    def _left(self, text: str, said: int) -> int:
        """Letras que ainda faltam falar, pelo som que já saiu."""
        return max(0, len(text) - round(said / 2 / SAMPLE_RATE * self._rate))

    async def _speak_opener(self, reply: Reply, sentence_id: str) -> None:
        async with reply.voicing:
            await self._play_ready(reply, sentence_id, *reply.opener)

    async def _play_ready(self, reply: Reply, sentence_id: str, text: str, sound: np.ndarray) -> None:
        """Toca uma frase já gravada na voz clonada. Nas de quem pensa em voz alta, o olhar se afasta e volta."""
        self._wear(reply, *MOODS[reply.mood])
        if len(sound) > 1.6 * SAMPLE_RATE:
            self._head.away_in = 1 if reply.begun or reply.playback.total else 2
        lips = self.lips.start(self._head) if self.lips else None
        pcm = (sound.clip(-1, 1) * 32767).astype("<i2").tobytes()
        await self._when_confirmed(reply, self._take_breath, reply, pcm)
        await self._when_confirmed(reply, self._audio_begin, reply.turn, sentence_id)
        await self._when_confirmed(reply, self._play, reply, pcm, lips)
        await self._when_confirmed(reply, self._leave_pause, reply, text, pcm)
        if lips:
            await self._when_confirmed(reply, self._last_mouths, reply, lips)
        await self._when_confirmed(reply, self._audio_end, reply.turn, sentence_id)

    @property
    def _unhurried(self) -> float:
        """O ajuste "Pausas entre frases": 1 é o ritmo comum."""
        return min(2.0, max(0.5, float(self.speech.get("pause", 0.25)) / 0.25))

    async def _take_breath(self, reply: Reply, pcm: bytes) -> None:
        """A pausa entre duas frases. Se a voz já demorou isso para chegar, ninguém espera mais."""
        left = min(reply.pause - quiet_edge(pcm), reply.pause) if reply.playback.ahead > 0 else 0.0
        reply.pause = 0.0
        if left > 0.03:
            await self._play(reply, bytes(round(left * SAMPLE_RATE) * 2), None)

    async def _leave_pause(self, reply: Reply, text: str, pcm: bytes) -> None:
        reply.pause = max(0.0, rest_after(text) * self._unhurried - quiet_edge(pcm, end=True))

    def _wear(self, reply: Reply, smile: float, brow: float) -> None:
        """O rosto da próxima frase. A primeira parte da cara com que ele ouviu, e não da que ficou da resposta anterior."""
        if not (reply.begun or reply.playback.total):
            self._head.smile = self.listener.face[0] / 100
        self._head.mood, self._head.brow = smile, brow

    async def _audio_begin(self, turn: int, sentence_id: str) -> None:
        await self.send("audio_begin", turn=turn, id=sentence_id)

    async def _audio_end(self, turn: int, sentence_id: str) -> None:
        await self.send("audio_end", turn=turn, id=sentence_id)

    async def _play(self, reply: Reply, pcm: bytes, lips: LipStream | None) -> None:
        if lips:
            # As bocas chegam antes do som delas.
            samples = np.frombuffer(pcm, "<i2").astype(np.float32) / 32768
            if lips.began is None:
                lips.began = reply.playback.total
            await self._send_mouths(reply, lips, lips.done, lips.feed(samples))
        reply.playback.sent(len(pcm) / 2 / SAMPLE_RATE)
        for start in range(0, len(pcm), 48_000):
            await self._send_audio(reply.turn, pcm[start : start + 48_000])

    async def _last_mouths(self, reply: Reply, lips: LipStream) -> None:
        await self._send_mouths(reply, lips, lips.done, lips.finish())

    async def _send_mouths(self, reply: Reply, lips: LipStream, first: int, mouths: list[int]) -> None:
        if mouths:
            await self.send("mouth", turn=reply.turn, at=round(lips.began + first / FPS, 4), ids=mouths, heads=lips.heads)

    async def _sentence_started(self, sentence_id: str, turn: int | None = None) -> None:
        reply = self.reply
        waiting = bool(reply and reply.bridge and reply.bridge[0] == sentence_id)
        if not reply or not (waiting or sentence_id in reply.sentences) or (turn is not None and turn != reply.turn):
            return
        if not reply.heard:
            reply.metrics["first_audio_ms"] = round((time.perf_counter() - reply.ended_at) * 1000)
            if self.session:
                await self._voice_timing(reply, sentence_id)
            await self.send("metrics", turn=reply.turn, metrics=reply.metrics)
        if not waiting and sentence_id not in reply.heard:
            reply.heard.append(sentence_id)
        await self.set_state("falando")

    async def _voice_timing(self, reply: Reply, sentence_id: str) -> None:
        """No modo avatar quem pede a voz é o LiveTalking; o tempo vem do registro do motor de voz."""
        with contextlib.suppress(httpx.HTTPError, ValueError):
            entries = (await self.services.http.get(self.voice.url + "/history", timeout=2)).json()
            for entry in entries:
                if entry["id"] == sentence_id and entry["first_audio_ms"]:
                    reply.metrics["tts_first_ms"] = entry["first_audio_ms"]

    # ── avatar ao vivo ──────────────────────────────────────────────────

    async def _open_avatar(self, offer: dict) -> None:
        try:
            await self.services.http.post(self.avatar_url + "/dhs/close")
            response = await self.services.http.post(
                self.avatar_url + "/offer", json={"sdp": offer["sdp"], "type": "offer"}, timeout=60
            )
            answer = response.json()
            if "sdp" not in answer:
                raise RuntimeError(answer.get("msg", "sessão recusada"))
        except (httpx.HTTPError, RuntimeError, ValueError, KeyError) as error:
            await self.send("avatar_unavailable", message=f"O avatar ao vivo não abriu: {error}")
            return
        self.session = answer["sessionid"]
        await self.send("answer", sdp=answer["sdp"])
        self._spawn(self._avatar_events(self.session))
        self._spawn(self._avatar_stats(self.session))

    async def _avatar_events(self, session: str) -> None:
        """O LiveTalking avisa quando cada frase começa e termina de tocar de verdade."""
        try:
            async with self.services.http.stream(
                "GET", self.avatar_url + "/sse", params={"sessionid": session}, timeout=httpx.Timeout(None, connect=5)
            ) as response:
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    event = json.loads(line[5:])
                    if event.get("status") == "start":
                        await self._sentence_started(event.get("id"))
                    elif event.get("status") in ("end", "error"):
                        if event["status"] == "error":
                            await self.send("error", message=event.get("error", "falha no avatar"))
                        self._sentence_finished(event.get("id"))
        except httpx.HTTPError:
            pass
        if self.session == session:
            self.session = None
            if self.reply:
                self.reply.finished.set()
            await self.send("avatar_unavailable", message="A conexão com o avatar caiu. A conversa continua só com a voz.")

    def _sentence_finished(self, sentence_id: str | None) -> None:
        reply = self.reply
        if reply and reply.sentences and reply.complete and sentence_id == list(reply.sentences)[-1]:
            reply.finished.set()

    async def _avatar_stats(self, session: str) -> None:
        while self.session == session:
            with contextlib.suppress(httpx.HTTPError, ValueError):
                response = await self.services.http.get(
                    self.avatar_url + "/dhs/stats", params={"sessionid": session}, timeout=3
                )
                if response.status_code == 200:
                    await self.send("avatar_stats", **response.json())
            await asyncio.sleep(1)
