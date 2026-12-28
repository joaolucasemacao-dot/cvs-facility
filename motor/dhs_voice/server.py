"""Serviço local do motor de voz.

Rotas do estúdio: /health /stream /profile /embedding
Rotas simples (mesmo formato do serviço de voz já usado pela CVS): /saude /vozes /falar
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import hmac
import importlib.util
import io
import json
import logging
import os
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Iterator
from contextlib import closing
from dataclasses import replace
from pathlib import Path

import numpy as np
import soundfile
import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from . import match, prompts, ready
from .numbers import spell
from .params import SAMPLE_RATE, SpeechParams
from .text import speakable, split_sentences
from .timbre import distinct

log = logging.getLogger("dhs.voice.server")
DEFAULT_STYLE = "natural"
MEASURE = "Esta frase serve só para medir o ritmo deste computador."


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    profile: str
    id: str | None = None
    style: str = DEFAULT_STYLE
    speed: float = Field(1.0, ge=0.7, le=1.4)
    expressiveness: float = Field(0.5, ge=0, le=1)
    intonation: float = Field(0.5, ge=0, le=1)
    emotion: str = Field("alta", pattern="^(neutra|media|alta)$")
    pause: float = Field(0.25, ge=0, le=1.5)
    language: str = "Portuguese"


class Reference(BaseModel):
    style: str = Field(pattern="^[a-z0-9-]{1,40}$")
    wav: str
    text: str


class ProfileRequest(BaseModel):
    profile: str
    references: list[Reference]


class TuneRequest(ProfileRequest):
    texts: list[str] = Field(min_length=1, max_length=4)


def params_for(request: SpeechRequest) -> SpeechParams:
    # No meio do controle, 0,6: acima disso a melodia sorteada às vezes sai vários semitons fora do tom da pessoa.
    return SpeechParams(
        temperature=0.3 + 0.6 * request.expressiveness,
        prosody_temperature=0.3 + 0.6 * request.intonation,
        top_k=int(20 + 60 * request.expressiveness),
        language=request.language,
    )


# Às vezes o motor sorteia um começo mudo e a frase inteira sai vazia; quem ouve só percebe um buraco.
QUIET = 0.008  # volume (rms) abaixo do qual ainda não há voz
MUTE = 0.7  # segundos sem voz no começo da frase que mostram que ela saiu muda
TAKES = 5  # vezes que a mesma frase é tentada
LEAD = int(0.04 * SAMPLE_RATE)


def voice_starts(block: np.ndarray) -> int | None:
    """Onde a voz começa em `block`, em amostras, ou None se ele é todo silêncio."""
    steps = [i for i in range(0, len(block), LEAD) if np.sqrt(np.mean(block[i : i + LEAD] ** 2)) > QUIET]
    return max(0, steps[0] - LEAD) if steps else None


class Line:
    """Uma fala inteira por vez, na ordem de chegada: a conversa de um cliente nunca entra no meio da frase de outro."""

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._waiting: deque[threading.Event] = deque()

    def __len__(self) -> int:
        return len(self._waiting)

    def enter(self) -> threading.Event:
        turn = threading.Event()
        with self._guard:
            self._waiting.append(turn)
            if len(self._waiting) == 1:
                turn.set()
        return turn

    def leave(self, turn: threading.Event) -> None:
        with self._guard:
            if turn in self._waiting:
                self._waiting.remove(turn)
            if self._waiting:
                self._waiting[0].set()


class VoiceService:
    def __init__(self, engine, profiles: Path, ready_voices: Path | None = None):
        self.line = Line()
        self._ready_model, self._ready, self._ready_of = ready_voices, None, {}
        self.engine = engine
        self.profiles = profiles.resolve()
        self._prompts: OrderedDict = OrderedDict()
        self._tunings: dict[str, dict] = {}
        self.last_away: float | None = None  # semitons que a última fala saiu do tom, antes da correção
        self.history: deque = deque(maxlen=30)
        self.rtf: float | None = None

    def voice_dir(self, profile: str) -> Path:
        path = (self.profiles / profile / "voice").resolve()
        if self.profiles not in path.parents:
            raise HTTPException(400, "perfil inválido")
        return path

    def prompt_for(self, request: SpeechRequest):
        """Tom de fala = qual gravação serve de referência.

        `alta` usa a gravação do tom escolhido (o modelo continua a emoção dela); `media` usa a
        gravação natural; `neutra` usa só o timbre, sem seguir a entonação de nenhuma gravação.
        """
        style = request.style if request.emotion == "alta" else DEFAULT_STYLE
        folder = self.voice_dir(request.profile) / "refs"
        path = prompts.find(folder, style) or prompts.find(folder, DEFAULT_STYLE)
        if style == DEFAULT_STYLE:  # o tom natural usa a gravação que mais aproximou o clone da pessoa
            path = prompts.find(folder, self.tuning_for(request.profile).get("reference", DEFAULT_STYLE)) or path
        if path is None:
            raise HTTPException(409, "A voz ainda não foi clonada.")
        timbre_only = request.emotion == "neutra"
        key = (str(path), path.stat().st_mtime_ns, timbre_only)
        if key not in self._prompts:
            self._prompts[key] = self.engine.load_prompt(path, timbre_only)
            while len(self._prompts) > 12:
                self._prompts.popitem(last=False)
        self._prompts.move_to_end(key)
        return self._prompts[key]

    def tuning_for(self, profile: str) -> dict:
        """O que a afinação decidiu para esta voz. Vazio nas vozes criadas antes dela existir."""
        if profile not in self._tunings:
            path = self.voice_dir(profile) / "refs" / "ajuste.json"
            self._tunings[profile] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        return self._tunings[profile]

    def forget(self) -> None:
        self._prompts.clear()
        self._tunings.clear()
        self._ready_of.clear()

    def ready_voice(self, profile: str) -> str | None:
        """A voz pronta deste perfil, quando ele não usa a voz clonada de ninguém."""
        if profile not in self._ready_of:
            path = self.voice_dir(profile) / "refs" / ready.FILE
            self._ready_of[profile] = json.loads(path.read_text(encoding="utf-8"))["voz"] if path.exists() else None
        return self._ready_of[profile]

    def open_ready(self) -> ready.ReadyVoices:
        if self._ready is None:
            if not (self._ready_model and ready.available(self._ready_model)):
                raise HTTPException(409, "As vozes prontas não foram baixadas neste servidor. Rode baixar.py.")
            self._ready = ready.ReadyVoices(self._ready_model, max(1, min(3, (os.cpu_count() or 4) - 1)))
        return self._ready

    def _speak_ready(self, request: SpeechRequest, voice: str, cancel: threading.Event) -> Iterator[np.ndarray]:
        voices, started, made = self.open_ready(), time.perf_counter(), 0
        entry = {"id": request.id, "first_audio_ms": None}
        self.history.append(entry)
        worked = 0.0
        for index, sentence in enumerate(split_sentences(spell(speakable(request.text)))):
            if index and request.pause:
                yield np.zeros(int(request.pause * SAMPLE_RATE), np.float32)
            for piece in ready.parts(sentence) if not index else [sentence]:
                began = time.perf_counter()
                sound = voices.say(piece, voice, request.speed, cancel, hurry=made == 0)
                worked += time.perf_counter() - began
                if cancel.is_set():
                    break
                entry["first_audio_ms"] = entry["first_audio_ms"] or round((time.perf_counter() - started) * 1000)
                made += len(sound)
                yield sound
            if cancel.is_set():
                break
        seconds = made / SAMPLE_RATE
        if seconds > 0.5 and not cancel.is_set():
            voices.rtf = worked / seconds if voices.rtf is None else 0.5 * voices.rtf + 0.5 * worked / seconds
        entry.update(total_ms=round((time.perf_counter() - started) * 1000), audio_ms=round(seconds * 1000), cancelled=cancel.is_set())

    def tune(self, profile: str, takes: list[tuple[np.ndarray, str, str]], texts: list[str]) -> dict:
        """Experimenta cada gravação como referência, fica com a fala mais parecida e corrige a diferença que sobrar.

        Tudo é medido depois da correção de tom, como quem conversa vai ouvir."""
        path = self.voice_dir(profile) / "refs" / "ajuste.json"
        path.unlink(missing_ok=True)
        self.forget()
        person = match.listen([(audio, text) for audio, text, _ in takes])
        pitches = {style: match.listen([(audio, text)]).pitch or person.pitch for audio, text, style in takes}
        aways: list[float] = []

        def say(style: str, lines: list[str]) -> match.Sound:
            said = []
            for line in lines:
                self._tunings[profile] = {"pitches": pitches, "usual": float(np.mean(aways)) if aways else 0.0}
                request = SpeechRequest(text=line, profile=profile, style=style)
                said.append((np.concatenate(list(self.speak(request, threading.Event()))), line))
                if self.last_away is not None:
                    aways.append(self.last_away)
            return match.listen(said)

        tried = []
        for _, _, style in takes:
            sound = say(style, texts)
            tried.append((match.difference(sound, person), style, sound))
            log.info("afinação: %s a %.2f da voz original", style, tried[-1][0])
        distance, style, sound = min(tried, key=lambda t: t[0])
        # Cor e ritmo dependem das palavras: o clone lê um texto que a pessoa também leu, e os dois são comparados.
        audio, text, _ = next((t for t in takes if t[2] != style), takes[0])
        read, clone = match.listen([(audio, text)]), say(style, [text])
        tuning = {
            "reference": style, "pitches": {k: round(v, 1) for k, v in {**pitches, DEFAULT_STYLE: person.pitch}.items()},
            "usual": round(float(np.mean(aways)), 2) if aways else 0.0, "gains": match.equalizer(clone, read),
            "speed": round(float(np.clip(read.pace / clone.pace, 0.9, 1.12)), 3), "distance": round(distance, 2),
        }  # fmt: skip
        path.write_text(json.dumps(tuning), encoding="utf-8")
        self.forget()
        return tuning

    def speak(self, request: SpeechRequest, cancel: threading.Event) -> Iterator[np.ndarray]:
        if voice := self.ready_voice(request.profile):
            yield from self._speak_ready(request, voice, cancel)
            return
        prompt = self.prompt_for(request)
        params = params_for(request)
        tuning = self.tuning_for(request.profile)
        pitches = tuning.get("pitches", {})
        target = pitches.get(request.style) or pitches.get(DEFAULT_STYLE)
        guide = match.PitchGuide(target, tuning.get("usual", 0.0)) if target else None
        started = time.perf_counter()
        entry = {"id": request.id, "first_audio_ms": None}
        self.history.append(entry)  # já visível durante a fala: a conversa lê o tempo do primeiro áudio
        generated = 0
        for index, sentence in enumerate(split_sentences(spell(speakable(request.text)))):
            if index and request.pause:
                yield np.zeros(int(request.pause * SAMPLE_RATE), np.float32)
            shaper = match.Shaper(request.speed * tuning.get("speed", 1.0), guide, tuning.get("gains"))
            fade = np.linspace(0, 1, 240, dtype=np.float32)  # 10 ms: evita estalo no início
            for block in self._audible(sentence, prompt, params, cancel):
                entry["first_audio_ms"] = entry["first_audio_ms"] or round((time.perf_counter() - started) * 1000)
                if fade is not None:
                    block = block.copy()
                    block[:240] *= fade[: len(block)]
                    fade = None
                if len(out := shaper.feed(block)):
                    generated += len(out)  # o que toca de fato, já no ritmo da pessoa
                    yield out
            if cancel.is_set():
                break
            if len(out := shaper.flush()):
                generated += len(out)
                yield out
        self.last_away = float(np.median(guide.heard)) if guide and len(guide.heard) else None
        elapsed = time.perf_counter() - started
        seconds = generated / SAMPLE_RATE
        if seconds > 1 and not cancel.is_set():
            # Só o ritmo: a espera pelo primeiro som é medida à parte.
            current = (elapsed - entry["first_audio_ms"] / 1000) / seconds
            self.rtf = current if self.rtf is None else 0.5 * self.rtf + 0.5 * current
        entry.update(total_ms=round(elapsed * 1000), audio_ms=round(seconds * 1000), cancelled=cancel.is_set())

    def _audible(self, sentence: str, prompt, params: SpeechParams, cancel: threading.Event) -> Iterator[np.ndarray]:
        """A frase a partir da primeira voz: a espera muda do começo não sai, e um começo que não vira voz é refeito."""
        for take in range(1, TAKES + 1):
            silent, speaking = 0, False
            with closing(self.engine.stream(sentence, prompt, params, cancel)) as blocks:
                for block in blocks:
                    if not speaking:
                        start = voice_starts(block)
                        if start is None:
                            silent += len(block)
                            if silent >= MUTE * SAMPLE_RATE:
                                break
                            continue
                        speaking, block = True, block[start:]
                    yield block
            if speaking or cancel.is_set():
                return
            log.info("frase muda, refeita (%d de %d)", take, TAKES)
            params = replace(params, temperature=0.9)  # o mesmo sorteio tende a dar no mesmo silêncio

    def measure(self, profile: str) -> None:
        """Descobre o ritmo deste computador antes da primeira conversa, que já precisa dele para não engasgar."""
        for _ in self.speak(SpeechRequest(text=MEASURE, profile=profile), threading.Event()):
            pass


def with_voice(profiles: Path) -> list[Path]:
    """A gravação natural de cada perfil que já tem voz."""
    return [ref for folder in profiles.glob("*/voice/refs") if (ref := prompts.find(folder, DEFAULT_STYLE))]


def pcm16(block: np.ndarray) -> bytes:
    return (np.clip(block, -1, 1) * 32767).astype("<i2").tobytes()


def build_app(service: VoiceService, token: str, warm: threading.Event) -> FastAPI:
    def guard(request: Request) -> None:
        headers = request.headers
        sent = headers.get("x-dhs-token") or headers.get("x-voz-token") or headers.get("authorization", "")
        sent = sent.removeprefix("Bearer ")
        if request.url.path != "/saude" and not hmac.compare_digest(sent.encode(), token.encode()):
            raise HTTPException(401, "acesso negado")

    # Dependência, e não middleware: o middleware do Starlette esconde a desconexão do cliente.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(guard)])

    @app.get("/health")
    def health():
        return {
            "ok": True,
            "model": service.engine.model_name,
            "device": service.engine.device,
            "dtype": str(service.engine.dtype).removeprefix("torch."),
            "load_seconds": round(service.engine.load_seconds, 1),
            "rtf": round(service.rtf, 2) if service.rtf else None,
            "rtf_pronta": round(service._ready.rtf, 2) if service._ready and service._ready.rtf else None,
            "warm": warm.is_set(),
            "fila": len(service.line),
        }

    @app.get("/history")
    def history():
        return list(service.history)

    @app.post("/stream")
    async def stream(body: SpeechRequest, request: Request):
        """PCM 16 bits, mono, 24 kHz. Fechar a conexão interrompe a geração."""
        if await run_in_threadpool(service.ready_voice, body.profile):
            await run_in_threadpool(service.open_ready)
        else:
            await run_in_threadpool(service.prompt_for, body)  # erro aparece antes de começar a resposta
        cancel = threading.Event()

        async def stop_when_gone():
            # Um bloco pode levar segundos na CPU: a interrupção não espera por ele.
            while not await request.is_disconnected():
                await asyncio.sleep(0.05)
            cancel.set()

        loop = asyncio.get_running_loop()
        ready: asyncio.Queue = asyncio.Queue()

        def produce():
            # Uma única thread cria, percorre e fecha o gerador: assim o motor é sempre liberado,
            # mesmo que o pedido seja cancelado no meio de um bloco.
            turn = service.line.enter()
            blocks = service.speak(body, cancel)
            try:
                while not turn.wait(0.05):
                    if cancel.is_set():
                        break
                if cancel.is_set():
                    loop.call_soon_threadsafe(ready.put_nowait, None)
                    return
                for block in blocks:
                    loop.call_soon_threadsafe(ready.put_nowait, block)
                    if cancel.is_set():
                        break
                loop.call_soon_threadsafe(ready.put_nowait, None)
            except Exception as error:  # noqa: BLE001 - repassado a quem espera o áudio
                loop.call_soon_threadsafe(ready.put_nowait, error)
            finally:
                blocks.close()
                service.line.leave(turn)

        async def generate():
            watcher = asyncio.create_task(stop_when_gone())
            threading.Thread(target=produce, name="fala", daemon=True).start()
            try:
                while (block := await ready.get()) is not None:
                    if isinstance(block, Exception):
                        raise block
                    yield pcm16(block)
            finally:
                cancel.set()
                watcher.cancel()

        return StreamingResponse(generate(), media_type="audio/L16; rate=24000; channels=1")

    @app.post("/profile")
    def build_profile(body: ProfileRequest):
        """Cria as referências de voz. Não há treinamento: o modelo extrai o timbre da gravação."""
        folder = service.voice_dir(body.profile) / "refs"
        folder.mkdir(parents=True, exist_ok=True)
        done = []
        for ref in body.references:
            path = Path(ref.wav).resolve()
            if service.profiles not in path.parents:
                raise HTTPException(400, "arquivo fora da pasta de perfis")
            audio, rate = soundfile.read(path, dtype="float32")
            started = time.perf_counter()
            item = service.engine.build_prompt(audio, rate, ref.text)
            service.engine.save_prompt(item, folder / f"{ref.style}.npz")
            done.append({"style": ref.style, "seconds": round(time.perf_counter() - started, 2)})
        for stale in prompts.styles(folder) - {d["style"] for d in done}:
            while path := prompts.find(folder, stale):
                path.unlink()
        (folder / "ajuste.json").unlink(missing_ok=True)
        service.forget()
        return {"references": done}

    @app.post("/tune")
    def tune(body: TuneRequest):
        takes = []
        for ref in body.references:
            path = Path(ref.wav).resolve()
            if service.profiles not in path.parents:
                raise HTTPException(400, "arquivo fora da pasta de perfis")
            audio, rate = soundfile.read(path, dtype="float32")
            if rate != match.RATE:
                raise HTTPException(400, "a gravação de referência precisa estar em 24 kHz")
            takes.append((audio, ref.text, ref.style))
        tuning = service.tune(body.profile, takes, body.texts)
        if service.rtf is None:
            service.measure(body.profile)
        return tuning

    @app.post("/forget")
    def forget():
        service.forget()
        return {"ok": True}

    @app.post("/embedding")
    def embedding(body: dict):
        """Timbre de um arquivo do perfil ou de um trecho enviado, que não é guardado."""
        if "pcm" in body:
            samples = np.frombuffer(base64.b64decode(body["pcm"])[: 2 * 48_000 * 30], "<i2").astype(np.float32) / 32768
            vector, cut = distinct(service.engine.speaker_embedding(samples, int(body["rate"])))
            return {"embedding": vector.tolist(), "same": cut}
        path = Path(body["wav"]).resolve()
        if service.profiles not in path.parents:
            raise HTTPException(400, "arquivo fora da pasta de perfis")
        audio, rate = soundfile.read(path, dtype="float32")
        return {"embedding": service.engine.speaker_embedding(audio, rate).tolist()}

    # ── rotas simples, compatíveis com o serviço de voz da CVS ─────────

    @app.get("/saude")
    def saude():
        return {"ok": True, "modelo": service.engine.model_name, "pronto": warm.is_set()}

    @app.get("/vozes")
    def vozes():
        return {"vozes": sorted(ref.parents[2].name for ref in with_voice(service.profiles))}

    @app.post("/falar")
    def falar(body: dict):
        request = SpeechRequest(
            text=body.get("texto", ""), profile=body.get("voz", ""), speed=float(body.get("velocidade", 1.0))
        )
        audio = np.concatenate(list(service.speak(request, threading.Event())) or [np.zeros(1, np.float32)])
        buffer = io.BytesIO()
        soundfile.write(buffer, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        return Response(buffer.getvalue(), media_type="audio/wav")

    return app


def open_engine(model: Path, device: str | None):
    """Com placa NVIDIA, o modelo inteiro; sem ela, a versão leve do mesmo modelo, que fala em tempo real."""
    try:
        import torch

        device = device or ("cuda:0" if torch.cuda.is_available() else "cpu")
    except ImportError:  # a instalação para processador não traz o PyTorch
        device = "cpu"
    if device == "cpu" and "0.6B" in model.name and os.environ.get("DHS_VOICE_FULL") != "1":
        try:
            from . import light_export

            if not light_export.ready(model):
                log.info("preparando a voz rápida: acontece uma única vez")
                light_export.export(model)
            from .light_engine import LightVoiceEngine

            # Se o processador não aceitar uma instrução, o processo cai aqui dentro. Na terceira vez, desiste.
            tries = model / "leve" / "tentativas.txt"
            failed = int(tries.read_text() or 0) if tries.exists() else 0
            if failed < 2:
                tries.write_text(str(failed + 1))
                engine = LightVoiceEngine(model)
                engine.check()
                tries.unlink()
                return engine
            log.error("a voz rápida caiu neste processador; usando o modelo inteiro, mais lento")
        except Exception:  # noqa: BLE001 - o modelo inteiro fala igual, só que mais devagar
            log.exception("a voz rápida não abriu")
            if importlib.util.find_spec("torch") is None:
                raise SystemExit("Error: a voz não abriu neste computador. Rode o Verificar.cmd.") from None
    from .engine import QwenVoiceEngine

    return QwenVoiceEngine(model, device=device)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--profiles", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8602)
    parser.add_argument("--device", default=None)
    parser.add_argument("--ready", type=Path, default=None, help="pasta das vozes prontas (Supertonic 2)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    token = os.environ.get("DHS_TOKEN", "")
    if len(token) < 16:
        raise SystemExit("DHS_TOKEN ausente: inicie pelo Digital Human Studio.")
    service = VoiceService(open_engine(args.model, args.device), args.profiles, args.ready)
    warm = threading.Event()

    def warm_up():
        # Aquece com a voz do próprio perfil, se já existir, para a 1ª resposta não sair lenta.
        for ref in with_voice(service.profiles):
            try:
                service.engine.warm_up(service.engine.load_prompt(ref))
                service.measure(ref.parents[2].name)
            except Exception:  # noqa: BLE001 - aquecimento é opcional
                log.exception("aquecimento falhou")
            break
        if args.ready and ready.available(args.ready):
            try:
                voices = service.open_ready()
                for _ in range(2):  # a primeira conta sempre demora mais: não vale como medida
                    began = time.perf_counter()
                    sound = voices.say(MEASURE, "F1")
                voices.rtf = (time.perf_counter() - began) / (len(sound) / SAMPLE_RATE)
            except Exception:  # noqa: BLE001
                log.exception("as vozes prontas não abriram")
        warm.set()

    threading.Thread(target=warm_up, daemon=True).start()
    print(json.dumps({"ready": True}), flush=True)
    uvicorn.run(build_app(service, token, warm), host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
