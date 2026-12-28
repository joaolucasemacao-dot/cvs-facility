"""Voz: amostras, transcrição, autorização falada e criação do perfil de voz."""
from __future__ import annotations

import asyncio
import contextlib
import io
import logging
import re
import time
import unicodedata
import uuid
from pathlib import Path

import httpx
import numpy as np
import soundfile
from dhs_capture.audio import analyze, best_excerpt, prepare_reference
from dhs_speech.recognizer import SpeechRecognizer
from dhs_speech.vad import speech_segments
from scipy.signal import resample_poly

from .store import ProfileStore

log = logging.getLogger("dhs.voice")
VOICE_RATE = 24_000
USUAL_CPU = 1.3  # ritmo medido num computador de 4 núcleos sem placa de vídeo
CONSENT_STYLE = "autorizacao"
# Medido com 4 vozes sintéticas: mesma voz de 0,983 a 0,997; vozes diferentes de 0,944 a 0,977.
# O corte barra vozes claramente diferentes sem recusar quem variou o tom. É uma verificação
# grosseira: vozes parecidas passam. A garantia principal é a autorização falada e a gravação ao vivo.
SAME_SPEAKER = 0.96
FAITHFUL = 0.75  # parte do texto reconhecida a partir da qual a pessoa leu o que estava escrito
TUNING = 2  # versão da criação da voz: as vozes de uma versão anterior são refeitas das mesmas gravações
TEST_LINES = [
    "Bom dia, pessoal. Vamos começar pelos números do mês passado.",
    "Olha, eu acho que dá para resolver isso ainda hoje.",
]
SPEECH_DEFAULTS = {
    "style": "natural", "speed": 1.0, "expressiveness": 0.5, "intonation": 0.5, "emotion": "alta", "pause": 0.25,
}  # fmt: skip

SCRIPTS = [
    {
        "id": CONSENT_STYLE, "title": "Autorização", "required": True,
        "text": "Eu, [nome], autorizo o Digital Human Studio a gravar meu rosto e minha voz "
        "para criar a minha representação digital.",
    },
    {
        "id": "natural", "title": "Conversa natural", "required": True,
        "text": "Olá, tudo bem? Meu nome é [nome]. Hoje estou gravando minha voz para criar uma representação digital "
        "minha. Quero que essa voz soe exatamente como eu converso normalmente.",
    },
    {
        "id": "explicacao", "title": "Explicação", "required": False,
        "text": "Imagine que estou explicando um produto para um cliente. Vou explicar todos os detalhes com calma, "
        "clareza e segurança, como faria em uma reunião profissional.",
    },
    {
        "id": "entusiasmo", "title": "Entusiasmo", "required": False,
        "text": "Essa é uma oportunidade muito interessante! Quero mostrar para você tudo o que podemos construir e "
        "como essa solução pode facilitar o seu dia a dia.",
    },
    {
        "id": "serio", "title": "Tom sério", "required": False,
        "text": "Vou explicar alguns pontos importantes. Primeiro precisamos entender a necessidade, depois analisar as "
        "possibilidades e finalmente apresentar a melhor solução.",
    },
    {
        "id": "espontaneo", "title": "Conversa espontânea", "required": False,
        "text": "Agora vou falar naturalmente, como se estivesse conversando com um amigo. Quero contar uma história, "
        "explicar algo que aconteceu comigo e responder algumas perguntas.",
    },
    {
        "id": "perguntas", "title": "Perguntas e respostas", "required": False,
        "text": "Como você está? O que gostaria de saber? Posso explicar melhor. Vamos conversar com calma para entender "
        "todos os detalhes.",
    },
]  # fmt: skip


def fill_name(text: str, name: str) -> str:
    """O nome é opcional: sem ele, a leitura continua sendo uma frase natural."""
    if not name:
        text = text.replace("Eu, [nome], ", "Eu ").replace("Meu nome é [nome]. ", "")
    return text.replace("[nome]", name)


def plain_words(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return re.findall(r"[a-z0-9]+", text)


def similarity(expected: str, heard: str) -> float:
    """Parte das palavras esperadas que foi dita, na ordem."""
    import difflib

    a, b = plain_words(expected), plain_words(heard)
    if not a:
        return 0.0
    return sum(m.size for m in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()) / len(a)


def read_text(script: str, heard: str) -> str:
    """O que a pessoa leu, com a grafia do texto. O reconhecimento troca palavras parecidas, e uma referência com
    palavras erradas estraga a voz clonada. Se a leitura foi cortada no começo ou no fim, o texto é cortado junto."""
    import difflib

    words = script.split()
    plain = ["".join(plain_words(w)) for w in words]
    blocks = difflib.SequenceMatcher(None, plain, plain_words(heard), autojunk=False).get_matching_blocks()[:-1]
    if not blocks or similarity(script, heard) < FAITHFUL:
        return heard
    first, last = blocks[0].a, blocks[-1].a + blocks[-1].size
    # Uma ou duas palavras não reconhecidas na ponta são engano do reconhecimento, e não corte da gravação.
    return " ".join(words[first if first > 2 else 0 : last if last < len(words) - 2 else len(words)])


def resample(audio: np.ndarray, source: int, target: int) -> np.ndarray:
    if source == target:
        return audio
    divisor = int(np.gcd(source, target))
    return resample_poly(audio, target // divisor, source // divisor).astype(np.float32)


def rhythm(info: dict) -> float | None:
    """Segundos de trabalho por segundo de fala. Antes da primeira fala, vale o que um processador comum costuma levar."""
    return info.get("rtf") or (USUAL_CPU if info.get("device") == "cpu" else None)


class NoSound(RuntimeError):
    """O motor respondeu, mas sem nenhuma fala: acontece com textos muito curtos."""


class VoiceStudio:
    def __init__(self, store: ProfileStore, services: ServiceManager, recognizer: SpeechRecognizer):
        self.store = store
        self.services = services
        self.recognizer = recognizer
        self._task: asyncio.Task | None = None
        self._lock = asyncio.Lock()

    @property
    def url(self) -> str:
        return self.services.services["voice"].url

    @property
    def busy(self) -> bool:
        return self._task is not None and not self._task.done()

    def scripts(self) -> list[dict]:
        data = self.store.data
        custom = data["voice"].get("custom_scripts", [])
        return [{**s, "text": fill_name(s["text"], self.name)} for s in SCRIPTS] + custom

    @property
    def name(self) -> str:
        return self.store.data["name"] or self.store.data["persona"].get("name", "").strip()

    def add_script(self, title: str, text: str) -> dict:
        script = {"id": f"extra-{uuid.uuid4().hex[:6]}", "title": title, "text": text, "required": False, "custom": True}
        scripts = [*self.store.data["voice"].get("custom_scripts", []), script]
        self.store.update("voice", custom_scripts=scripts)
        return script

    def remove_script(self, script_id: str) -> None:
        scripts = [s for s in self.store.data["voice"].get("custom_scripts", []) if s["id"] != script_id]
        self.store.update("voice", custom_scripts=scripts)

    # ── amostras ────────────────────────────────────────────────────────

    async def add_take(self, script_id: str, wav: bytes) -> dict:
        script = next((s for s in self.scripts() if s["id"] == script_id), None)
        if script is None:
            raise ValueError("Texto de gravação desconhecido.")
        audio, rate = soundfile.read(io.BytesIO(wav), dtype="float32", always_2d=True)
        audio = audio.mean(1)
        if not 0.5 <= len(audio) / rate <= 120:
            raise ValueError("A gravação precisa ter entre meio segundo e dois minutos.")

        low = await asyncio.to_thread(resample, audio, rate, 16_000)
        speech = await asyncio.to_thread(speech_segments, low)
        report = analyze(audio, rate, speech)
        take_id = uuid.uuid4().hex[:10]
        folder = self.store.voice_dir / "takes"
        folder.mkdir(parents=True, exist_ok=True)
        soundfile.write(folder / f"{take_id}.wav", audio, rate, subtype="PCM_16")

        start, end = best_excerpt(speech, len(audio) / rate)
        reference = prepare_reference(await asyncio.to_thread(resample, audio, rate, VOICE_RATE), VOICE_RATE, start, end)
        soundfile.write(folder / f"{take_id}.ref.wav", reference, VOICE_RATE, subtype="PCM_16")

        transcript, asr_error, match = "", None, 0.0
        if report.status != "falha":
            try:
                # A dica traz só a grafia dos nomes; dar o texto inteiro faria o Whisper "ouvir" o que não foi dito.
                names = ", ".join(filter(None, (self.name, "Digital Human Studio.")))
                heard = await self.recognizer.transcribe(resample(reference, VOICE_RATE, 16_000), prompt=names)
                transcript = heard.text
                match = similarity(script["text"], transcript)
            except httpx.HTTPError:
                asr_error = "O reconhecimento de fala não respondeu. Escreva a transcrição manualmente."
        take = {
            "id": take_id, "script": script_id, "title": script["title"], "created_at": time.time(),
            "report": report.as_dict(), "excerpt": [round(start, 2), round(end, 2)],
            "transcript": read_text(script["text"], transcript), "heard": transcript, "match": round(match, 2),
            "error": asr_error, "use": report.status != "falha",
        }  # fmt: skip
        async with self._lock:
            takes = [t for t in self.store.data["voice"]["takes"] if t["script"] != script_id or script_id != CONSENT_STYLE]
            self.store.update("voice", takes=[*takes, take], status=self._idle_status())
            if script_id == CONSENT_STYLE:
                self._verify_consent(take)
        return take

    def _idle_status(self) -> str:
        if self.busy:
            return self.store.data["voice"]["status"]
        return "concluido" if self.store.data["voice"]["clone"] else "aguardando"

    def _verify_consent(self, take: dict) -> None:
        words = plain_words(take["heard"])
        ok = take["match"] >= 0.7 and any(w.startswith("autoriz") for w in words)
        consent = self.store.data["consent"] or {}
        self.store.update(consent={**consent, "voice_verified": ok, "voice_heard": take["heard"]})

    def update_take(self, take_id: str, transcript: str | None, use: bool | None) -> None:
        takes = self.store.data["voice"]["takes"]
        take = next((t for t in takes if t["id"] == take_id), None)
        if take is None:
            raise ValueError("Gravação não encontrada.")
        if transcript is not None:
            take["transcript"] = transcript.strip()
        if use is not None:
            take["use"] = use
        self.store.update("voice", takes=takes)

    def delete_take(self, take_id: str) -> None:
        takes = self.store.data["voice"]["takes"]
        gone = next((t for t in takes if t["id"] == take_id), None)
        if gone is None:
            return
        for path in (self.store.voice_dir / "takes").glob(f"{take_id}*"):
            path.unlink()
        self.store.update("voice", takes=[t for t in takes if t["id"] != take_id])
        if gone["script"] == CONSENT_STYLE:
            self.store.update(consent={**(self.store.data["consent"] or {}), "voice_verified": False})

    def chosen_takes(self) -> dict[str, dict]:
        """Melhor gravação de cada tom: qualidade do áudio e fidelidade da leitura."""
        best: dict[str, dict] = {}
        for take in self.store.data["voice"]["takes"]:
            if not take["use"] or not take["transcript"] or take["report"]["status"] == "falha":
                continue
            value = take["report"]["score"] + 30 * take["match"] + take["created_at"] / 1e12
            current = best.get(take["script"])
            if current is None or value > current["value"]:
                best[take["script"]] = {**take, "value": value}
        return best

    # ── clonagem ────────────────────────────────────────────────────────

    def start_clone(self) -> None:
        if self.busy:
            raise RuntimeError("A voz já está sendo criada.")
        if not (self.store.data["consent"] or {}).get("voice_verified"):
            raise RuntimeError("Grave primeiro a autorização falada.")
        if "natural" not in self.chosen_takes():
            raise RuntimeError("Grave o texto “Conversa natural”: ele é a base da sua voz.")
        if not self.services.ready("voice"):
            raise RuntimeError("O motor de voz ainda não está pronto.")
        self._task = asyncio.create_task(self._clone())

    async def cancel(self) -> None:
        if self.busy:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _surviving(self, work, what: str):
        """Se o motor de voz fechar no meio do trabalho, espera ele reabrir e refaz uma vez."""
        try:
            return await work()
        except httpx.TransportError as error:
            log.warning("o motor de voz não respondeu a %s: %r", what, error)
            if not isinstance(error, httpx.TimeoutException) and await self.services.recovered("voice"):
                with contextlib.suppress(httpx.TransportError):
                    return await work()
            raise RuntimeError(
                "O motor de voz fechou no meio do trabalho. Feche outros programas pesados e tente de novo."
            ) from error

    async def _post(self, path: str, body: dict, timeout: float = 600) -> dict:
        response = await self._surviving(
            lambda: self.services.http.post(self.url + path, json=body, timeout=timeout), path
        )
        if response.status_code >= 400:
            raise RuntimeError(response.json().get("detail", "o motor de voz recusou o pedido"))
        return response.json()

    async def _embedding(self, path: Path) -> np.ndarray:
        return np.array((await self._post("/embedding", {"wav": str(path)}))["embedding"], np.float32)

    async def _clone(self) -> None:
        step = lambda p, d: self.store.progress("voice", progress=round(p, 2), detail=d)  # noqa: E731
        try:
            self.store.update("voice", status="processando", progress=0.0, error=None, detail="Conferindo a identidade da voz")
            takes = self.chosen_takes()
            folder = self.store.voice_dir / "takes"
            consent = takes.pop(CONSENT_STYLE, None)
            if consent is None:
                raise RuntimeError("A gravação da autorização não pode ser usada. Grave novamente.")
            owner = await self._embedding(folder / f"{consent['id']}.ref.wav")
            strangers = []
            for take in list(takes.values()):
                score = float(owner @ await self._embedding(folder / f"{take['id']}.ref.wav"))
                if score < SAME_SPEAKER:
                    strangers.append(take["title"])
            if strangers:
                raise RuntimeError(
                    "A voz destas gravações não parece ser a mesma da autorização: "
                    f"{', '.join(strangers)}. Só é possível clonar a voz de quem autorizou."
                )

            self.store.update("voice", status="criando")
            step(0.35, "Extraindo o timbre das melhores amostras")
            written = {s["id"]: s["text"] for s in self.scripts()}
            references = [
                {
                    "style": style, "wav": str(folder / f"{t['id']}.ref.wav"),
                    # O que a pessoa corrigiu à mão vale mais do que o texto da tela.
                    "text": t["transcript"] if t["transcript"] != t["heard"] else read_text(written.get(style, ""), t["heard"]),
                }
                for style, t in takes.items()
            ]  # fmt: skip
            await self._post("/profile", {"profile": self.store.id, "references": references})

            step(0.5, "Comparando o clone com a sua voz e ajustando o tom")
            await self._post("/tune", {"profile": self.store.id, "references": references, "texts": TEST_LINES})

            step(0.8, "Gerando a fala de demonstração")
            who = f"eu sou a voz digital de {self.name}" if self.name else "esta é a minha voz digital"
            text = f"Olá, {who}. Esta frase foi gerada agora, a partir da gravação."
            demo = self.store.voice_dir / "demonstracao.wav"
            audio, timing = await self._surviving(lambda: self.synthesize(text, SPEECH_DEFAULTS), "fala de demonstração")
            soundfile.write(demo, audio, VOICE_RATE, subtype="PCM_16")

            step(0.9, "Conferindo a fala gerada")
            likeness = float(owner @ await self._embedding(demo))
            heard = (await self.recognizer.transcribe(resample(audio, VOICE_RATE, 16_000))).text
            intelligible = similarity(text, heard)
            if intelligible < 0.5:
                raise RuntimeError("A fala gerada saiu incompreensível. Confira as transcrições e tente de novo.")
            clone = {
                "created_at": time.time(), "version": TUNING, "model": self.services.services["voice"].info.get("model"),
                "styles": [r["style"] for r in references], "likeness": round(likeness, 3),
                "intelligibility": round(intelligible, 2), "demo_text": text, "timing": timing,
                "takes": {style: t["id"] for style, t in takes.items()},
            }  # fmt: skip
            self.store.update("voice", status="concluido", progress=1.0, detail="", clone=clone)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - vira status "falha" na interface
            log.exception("falha ao clonar a voz")
            self.store.update("voice", status="falha", detail="", error=str(error) or type(error).__name__)

    def request_body(self, text: str, options: dict, request_id: str | None = None) -> dict:
        allowed = {k: v for k, v in (SPEECH_DEFAULTS | options).items() if k in SPEECH_DEFAULTS}
        return {**allowed, "text": text, "profile": self.store.id, "id": request_id}

    def stream(self, body: dict, timeout: float = 180):
        """O som desta fala, aos pedaços. Quem usa outro fornecedor de voz troca só isto."""
        return self.services.http.stream("POST", self.url + "/stream", json=body, timeout=httpx.Timeout(timeout, connect=5))

    async def synthesize(self, text: str, options: dict) -> tuple[np.ndarray, dict]:
        """Fala completa + tempos medidos."""
        started = time.perf_counter()
        first = None
        parts = []
        async with self.stream(self.request_body(text, options), 600) as response:
            if response.status_code != 200:
                raise RuntimeError(f"o motor de voz respondeu {response.status_code}")
            async for chunk in response.aiter_bytes():
                first = first or time.perf_counter() - started
                parts.append(chunk)
        audio = np.frombuffer(b"".join(parts), "<i2").astype(np.float32) / 32768
        if len(audio) < VOICE_RATE * 0.2 or np.abs(audio).max() < 0.01:
            raise NoSound("O motor de voz não gerou áudio.")
        elapsed = time.perf_counter() - started
        seconds = len(audio) / VOICE_RATE
        return audio, {
            "first_audio_ms": round(first * 1000), "total_ms": round(elapsed * 1000),
            "audio_ms": round(seconds * 1000), "rtf": round(elapsed / seconds, 2),
        }  # fmt: skip
