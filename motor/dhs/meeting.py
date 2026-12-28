"""O clone numa reunião: ouve, transcreve e fala quando deve, com a pessoa no controle.

Duas janelas do navegador participam. O painel (`ws`) é particular: manda o som da reunião e recebe a transcrição, os
avisos e os comandos. O palco (`stage`) é o que os outros veem: só rosto, voz e o selo de inteligência artificial. Nada do
painel passa por ele.

O clone nunca entra escondido: a reunião só começa depois que a pessoa confirma que avisou os participantes, e antes da
primeira fala ele se identifica como inteligência artificial.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import time
from difflib import SequenceMatcher

import httpx
import numpy as np
from dhs_brain.base import BrainError
from dhs_brain.memory import Index
from dhs_brain.minutes import addressed, is_question, write_minutes
from dhs_brain.persona import approval_topic, invented_detail
from fastapi import WebSocket, WebSocketDisconnect

from .conversation import Conversation, Reply

log = logging.getLogger("dhs.meeting")
MODES = ("ouvir", "participar", "autonomo")
ON_STAGE = {
    "ready", "state", "gesture", "murmur", "mouth", "audio_begin", "audio_end", "audio_complete", "flush",
    "metrics", "pong",
}  # fmt: skip
RECENT = 1400  # caracteres da reunião que ele relê antes de responder


class Voices:
    """Separa quem fala pelo timbre. Os timbres dos participantes ficam só na memória e somem no fim da reunião."""

    def __init__(self) -> None:
        self.centers: list[np.ndarray] = []
        self.counts: list[int] = []

    def who(self, timbre: np.ndarray, same: float) -> int:
        timbre = timbre / (np.linalg.norm(timbre) + 1e-9)
        likeness = [float(timbre @ c / np.linalg.norm(c)) for c in self.centers]
        if likeness and max(likeness) >= same:
            index = int(np.argmax(likeness))
            self.counts[index] += 1
            self.centers[index] = self.centers[index] + (timbre - self.centers[index]) / min(20, self.counts[index])
            return index
        self.centers.append(timbre)
        self.counts.append(1)
        return len(self.centers) - 1


class Meeting(Conversation):
    def __init__(self, *args, save_meeting=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.tone = None  # várias pessoas falam: não há um "normal" para comparar
        self.stage: WebSocket | None = None
        self.mode = "ouvir"
        self.preview = True  # mostra a resposta para a pessoa antes de falar
        self.title = ""
        self.people: dict[int, str] = {}
        self.lines: list[dict] = []
        self.strict = True
        self.voices = Voices()
        self.paused = self.taken = self.introduced = False
        self.proposal: dict | None = None
        self.minutes: dict | None = None
        self._last_who = -1
        self._unread = 0  # até onde da transcrição o cérebro já viu
        self._answered = (-1, 0.0)
        self._save_meeting = save_meeting
        self._writing: asyncio.Task | None = None
        self.started_at = time.time()

    # ── transporte ──────────────────────────────────────────────────────

    async def send(self, kind: str, **data) -> None:
        await super().send(kind, **data)
        if self.stage and kind in ON_STAGE:
            with contextlib.suppress(RuntimeError, WebSocketDisconnect):
                private = {"messages": []} if kind == "ready" else {}
                await self.stage.send_text(json.dumps({"type": kind, **data, **private}, ensure_ascii=False))

    async def _send_audio(self, turn: int, pcm: bytes) -> None:
        if self.stage and turn == self.turn:
            with contextlib.suppress(RuntimeError, WebSocketDisconnect):
                await self.stage.send_bytes(turn.to_bytes(4, "little") + pcm)

    async def serve_stage(self, socket: WebSocket) -> None:
        """O palco só avisa o que já tocou. Ele não manda em nada."""
        self.stage = socket
        await socket.send_json({"type": "ready", "messages": []})
        await super().send("stage", open=True)
        try:
            while True:
                data = json.loads(await socket.receive_text())
                if data.get("type") in ("playing", "drained", "ping"):
                    await super()._on_command(data)
        except (WebSocketDisconnect, RuntimeError, ValueError):
            pass
        finally:
            if self.stage is socket:
                self.stage = None
                await self._interrupt()
                await super().send("stage", open=False)

    async def run(self) -> None:
        first = json.loads((await self.ws.receive()).get("text") or "{}")
        if first.get("type") != "start" or first.get("announced") is not True:
            await self.send("blocked", message="Avise os participantes de que um clone de IA vai acompanhar a reunião.")
            return
        self.title = str(first.get("title", ""))[:120]
        self.mode = first.get("mode") if first.get("mode") in MODES else "ouvir"
        await super().run()

    async def close(self) -> None:
        if self._writing:
            self._writing.cancel()
        self.voices = Voices()
        lines, self.messages = self.lines, []  # a reunião tem arquivo próprio
        await super().close()
        if lines and self._save_meeting:
            self._save_meeting(self.record())

    def record(self) -> dict:
        return {
            "title": self.title or "Reunião", "started_at": self.started_at, "ended_at": time.time(), "mode": self.mode,
            "lines": self.lines, "minutes": self.minutes,
        }  # fmt: skip

    # ── painel ──────────────────────────────────────────────────────────

    async def _on_command(self, data: dict) -> None:
        kind, text = data.get("type"), str(data.get("text", "")).strip()[:1000]
        if kind == "mode" and data.get("mode") in MODES:
            self.mode = data["mode"]
            if self.mode == "ouvir":
                await self._interrupt()
        elif kind == "preview":
            self.preview = bool(data.get("on"))
        elif kind == "pause":
            self.paused = bool(data.get("on"))
            await self._interrupt()
            self.detector.reset()
        elif kind == "take":
            # A pessoa assumiu: o clone cala na hora e só acompanha.
            self.taken = bool(data.get("on"))
            await self._drop_proposal()
            await self._interrupt()
        elif kind == "instruction":
            self.instruction = f"Orientação particular da pessoa que você representa: {text}" if text else None
        elif kind == "say" and text:
            await self._drop_proposal()
            await self.speak(text)
            return
        elif kind == "approve" and self.proposal:
            words = text or self.proposal["text"]
            await self._drop_proposal()
            await self.speak(words)
            return
        elif kind == "reject":
            await self._drop_proposal()
        elif kind == "correct" and text:
            if self.memory:
                self.memory.add(text, "correcao", "reunião", approved=True)
            await self.speak(f"Corrigindo o que eu disse: {text}")
            return
        elif kind == "rename":
            await self._rename(str(data.get("who", "")), str(data.get("name", "")).strip()[:40])
        elif kind == "minutes":
            if self._writing is None or self._writing.done():
                self._writing = self._spawn(self._write_minutes())
        elif kind in ("mic", "interrupt", "ping"):
            await super()._on_command(data)
            return
        else:
            return
        await self._status()

    async def _status(self) -> None:
        await super().send(
            "meeting", mode=self.mode, preview=self.preview, paused=self.paused, taken=self.taken, stage=self.stage is not None,
            instruction=self.instruction is not None,
        )  # fmt: skip
        await self._idle()

    async def _drop_proposal(self) -> None:
        if self.proposal:
            self.proposal = None
            await super().send("proposal", text=None)

    async def _rename(self, who: str, name: str) -> None:
        if not name:
            return
        for line in self.lines:
            if line["who"] == who:
                line["who"] = name
        for index, known in self.people.items():
            if known == who:
                self.people[index] = name
        await super().send("renamed", who=who, name=name)

    async def _write_minutes(self) -> None:
        await super().send("minutes", working=True)
        try:
            while self._answering:
                await asyncio.sleep(0.5)
            self.minutes = await write_minutes(self.brain, self.lines)
            await super().send("minutes", working=False, minutes=self.minutes)
            await self._prepare_brain()
        except BrainError as error:
            await super().send("minutes", working=False, error=str(error))

    # ── falar ───────────────────────────────────────────────────────────

    async def speak(self, text: str) -> None:
        if self.stage is None:
            await self.send("attention", reason="palco", topic="", question="Abra a janela do clone para ele poder falar.")
            return
        await self.say(f"{self._introduction()}{text}")

    def _introduction(self) -> str:
        """Antes da primeira fala, ele diz o que é."""
        if self.introduced:
            return ""
        self.introduced = True
        return f"Oi, eu sou o clone digital de {self.persona.name or 'uma pessoa'}, uma inteligência artificial. "

    async def _record_reply(self, reply: Reply, interrupted: bool) -> None:
        before = len(self.messages)
        await super()._record_reply(reply, interrupted)
        if len(self.messages) > before:
            await self._line(f"{self.persona.name or 'Clone'} (IA)", self.messages[-1]["text"], clone=True)
            self._unread = len(self.lines)

    # ── ouvir ───────────────────────────────────────────────────────────

    async def _on_audio(self, pcm: bytes) -> None:
        if not self.paused:
            await super()._on_audio(pcm)

    def _may_murmur(self) -> bool:
        """Só a sós com uma pessoa: num grupo, um "entendi" a cada fala atrapalharia. Ouvindo ou calado, nenhum som sai."""
        alone = len(self.people) <= 1 and self.mode != "ouvir" and not self.taken and self.stage is not None
        return alone and super()._may_murmur()

    async def _line(self, who: str, text: str, clone: bool = False) -> None:
        line = {"id": len(self.lines), "who": who, "text": text, "at": time.time(), "clone": clone}
        self.lines.append(line)
        await super().send("line", **line)

    async def _speaker(self, audio: np.ndarray | None) -> str:
        """Quem falou, pelo timbre. Falas muito curtas ficam com a última voz ouvida."""
        if audio is not None and (len(audio) >= 16_000 * 1.2 or self._last_who < 0):
            with contextlib.suppress(httpx.HTTPError, KeyError, ValueError):
                pcm = base64.b64encode((np.clip(audio[-16_000 * 8 :], -1, 1) * 32767).astype("<i2").tobytes()).decode()
                body = {"pcm": pcm, "rate": 16_000}
                response = await self.services.http.post(self.voice.url + "/embedding", json=body, timeout=10)
                response.raise_for_status()
                found = response.json()
                self._last_who = self.voices.who(np.array(found["embedding"], np.float32), found["same"])
        index = max(0, self._last_who)
        return self.people.setdefault(index, f"Pessoa {index + 1}")

    def _is_echo(self, text: str) -> bool:
        """O som do computador inteiro inclui a voz do próprio clone; ele não responde a si mesmo."""
        said = next((line["text"] for line in reversed(self.lines) if line["clone"]), "")
        return bool(said) and SequenceMatcher(None, text.lower(), said.lower()[: 2 * len(text)]).ratio() > 0.75

    def _should_speak(self, text: str) -> bool:
        if self.mode == "ouvir" or self.taken:
            return False
        if addressed(text, [self.persona.name]):
            return True
        who, when = self._answered
        if who == self._last_who and time.monotonic() - when < 15 and is_question(text):
            return True  # continuação da pergunta que ele acabou de responder
        # Autônomo: entra sem ser chamado só quando a pergunta é sobre algo que ele sabe mesmo.
        return self.mode == "autonomo" and is_question(text) and bool(self.memory and self.memory.search(text))

    async def _wants_to_answer(self, reply: Reply, text: str, audio: np.ndarray | None) -> bool:
        who = await self._speaker(audio)
        speak = not self._is_echo(text) and self._should_speak(text)
        await self._when_confirmed(reply, self._heard, reply, who, text, speak)
        ask_first = self.mode == "participar" and self.preview
        if not speak or ask_first or self.stage is None or approval_topic(self.persona, text):
            if speak:
                await reply.released.wait()
                await self._propose(text)
            return False
        self._answered = (self._last_who, time.monotonic())
        if not self.introduced:
            await reply.released.wait()
            await self._introduce(reply)
        return True

    async def _introduce(self, reply: Reply) -> None:
        """A resposta vem logo depois, na mesma fala."""
        words, sentence_id = self._introduction().strip(), f"{reply.turn}-0"
        reply.sentences[sentence_id] = reply.text = words
        await self._announce(reply.turn, sentence_id, words)
        await self._speak_voice_only(reply, sentence_id, words)

    async def _heard(self, reply: Reply, who: str, text: str, speak: bool) -> None:
        self._joined = ""
        if self._is_echo(text):
            await self._idle()
            return
        await self._line(who, text)
        if not speak:
            await self._idle()

    async def _propose(self, question: str) -> None:
        """Prepara a resposta e mostra só para a pessoa, que aprova, muda ou descarta."""
        text = ""
        messages = self._messages(question)
        async for piece in self.brain.stream(messages, self.persona.options(facts=self._facts)):
            text += piece
        topic = approval_topic(self.persona, question)
        sources = "\n".join(m["content"] for m in messages if m["role"] != "assistant")
        check = invented_detail(text, sources)
        self.proposal = {"question": question, "text": text.strip(), "topic": topic, "check": check}
        self._answered = (self._last_who, time.monotonic())
        await super().send("proposal", **self.proposal)
        await super().send("attention", reason="aprovacao" if topic else "chamado", topic=topic or "", question=question)
        await self._idle()

    # ── o que o cérebro lê ──────────────────────────────────────────────

    async def _record_user(self, reply: Reply, text: str, spoken: bool) -> None:
        self.history.append({"role": "user", "content": self._context(text)})
        self._unread = len(self.lines)

    def _context(self, question: str) -> str:
        """O que foi dito desde a última resposta dele, terminando na pergunta."""
        fresh, used = [], 0
        for line in reversed(self.lines[self._unread :]):
            entry = f"{line['who']}: {line['text']}"
            if used + len(entry) > RECENT:
                break
            fresh.insert(0, entry)
            used += len(entry)
        if not fresh or not fresh[-1].endswith(question):
            fresh.append(f"{self.people.get(max(0, self._last_who), 'Pessoa 1')}: {question}")
        return "Na reunião:\n" + "\n".join(fresh)

    def _messages(self, text: str) -> list[dict]:
        messages = super()._messages(text)
        earlier = [{"text": f"{line['who']} disse: {line['text']}"} for line in self.lines[: self._unread]]
        found = Index(earlier).search(text, budget=500, most=3) if earlier else []
        before = "\n".join(f"- {item['text']}" for item in found)
        content = messages[-1]["content"].replace(text, self._context(text), 1)
        if before:
            content += f"\n\n(Mais cedo nesta reunião:\n{before})"
        content += "\n\n(Você está numa reunião. Responda à última fala, em uma ou duas frases.)"
        messages[-1] = {"role": "user", "content": content}
        return messages
