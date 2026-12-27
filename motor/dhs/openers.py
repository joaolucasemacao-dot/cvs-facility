"""Os começos de resposta: "Bom,", "Então,", "Olha,"... na voz clonada, prontos para tocar na hora.

Quem conversa costuma dizer uma palavrinha dessas enquanto formula a frase. Sem placa de vídeo o clone faz o mesmo:
a palavra sai assim que a pessoa termina de falar, e o cérebro continua a resposta a partir dela.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
from pathlib import Path

import numpy as np

from .voice import VOICE_RATE, VoiceStudio

log = logging.getLogger("dhs.openers")
THINKING = ("Bom,", "Então,", "Olha,")
GREETING, REACTION, FOLLOWING, WELCOME = "Oi!", "Ah,", "Entendi.", "Imagina!"
WORDS = (*THINKING, REACTION, FOLLOWING, GREETING, WELCOME)
# Num processador lento a palavrinha acaba antes de a resposta chegar: o clone pensa em voz alta, como todo mundo.
PHRASES = ("Bom, deixa eu ver.", "Olha, deixa eu pensar.", "Então, vamos lá.")
SLOW_VOICE = 1.1  # segundos de trabalho por segundo de fala
TRIES = 3
GREETINGS = re.compile(r"^(oi+|olá|ola|opa|e aí|e ai|alô|bom dia|boa tarde|boa noite)\b", re.I)
THANKS = re.compile(r"\b(obrigad[oa]|valeu|agradeço)\b", re.I)
GOODBYES = re.compile(r"\b(tchau|até (mais|logo|amanhã|breve)|adeus|falou)\b", re.I)
QUESTIONS = re.compile(
    r"\?|^(me |e )?(cont[ae]|expli(ca|que)|fal[ae]|diga|diz|quem|qual|quais|quando|onde|como|por ?qu[eê]|quanto|o que)\b"
    r"|^(e )?(voc[êe]s?|tu|será que|dá pra|dá para|posso|podemos|existe|tem como) "
    r"|\b(queria|gostaria de|preciso|quero) (saber|entender)\b|\b(pode|poderia|consegue) me\b|\bme (ajud[ae]|explica)\b",
    re.I,
)


def trim(audio: np.ndarray, longest: float = 0.85) -> np.ndarray | None:
    """Só o que foi dito, sem o silêncio em volta. None se saiu mais longo do que o texto pedia."""
    step = VOICE_RATE // 50
    level = np.sqrt((audio[: len(audio) // step * step].reshape(-1, step) ** 2).mean(1))
    if not len(level) or level.max() < 0.01:
        return None
    loud = np.flatnonzero(level > level.max() * 0.06)
    if not 0.14 <= (loud[-1] - loud[0] + 1) / 50 <= longest:
        return None
    word = audio[max(0, loud[0] - 1) * step : (loud[-1] + 4) * step].copy()
    fade = min(len(word), 2 * step)
    word[-fade:] *= np.linspace(1, 0, fade)
    return word


class Openers:
    def __init__(self, voice: VoiceStudio):
        self.voice = voice
        self.sounds: dict[str, np.ndarray] = {}
        self._key: str | None = None
        self._last = self._before = ""
        self.intro = ""  # como ele se apresenta: longo e sempre igual, então também fica pronto

    @property
    def folder(self) -> Path:
        return self.voice.store.voice_dir / "aberturas"

    def _current(self, speech: dict) -> str | None:
        """Muda quando a voz é refeita ou quando os controles de fala mudam."""
        clone = self.voice.store.data["voice"]["clone"]
        if not clone:
            return None
        body = {k: v for k, v in self.voice.request_body("", speech).items() if k not in ("profile", "id", "text")}
        return hashlib.sha256(json.dumps([clone["created_at"], body], sort_keys=True).encode()).hexdigest()[:16]

    @property
    def ready(self) -> bool:
        return all(word in self.sounds for word in WORDS)

    @property
    def slow(self) -> bool:
        return (self.voice.services.services["voice"].info.get("rtf") or 0) > SLOW_VOICE

    def load(self, speech: dict) -> str | None:
        """O que já foi gravado nesta voz, sem gerar nada."""
        key = self._current(speech)
        if key is None:
            self._key, self.sounds = None, {}
            return None
        if key != self._key:
            self._key, self.sounds = key, {}
            self.folder.mkdir(parents=True, exist_ok=True)
            for old in self.folder.glob("*.npz"):
                if old.stem != key:
                    old.unlink()
        path = self.folder / f"{key}.npz"
        if not self.sounds and path.exists():
            with np.load(path) as data:
                self.sounds = {name: data[name].astype(np.float32) for name in data.files}
        return key

    async def prepare(self, speech: dict, stop=lambda: False, phrases: bool | None = None) -> None:
        """Gera o que faltar. `stop` interrompe quando alguém quer conversar.

        `phrases`: na criação saem todas, porque a mesma voz pode ir para uma reunião num computador cheio; dentro da
        reunião, nenhuma, porque a voz já está ocupada com quem está falando."""
        if not (key := self.load(speech)):
            return
        path = self.folder / f"{key}.npz"
        for texts in ((self.intro,) if self.intro else (), WORDS, PHRASES if (self.slow if phrases is None else phrases) else ()):
            missing = [text for text in texts if text not in self.sounds]
            for text in missing:
                takes = []
                for _ in range(1 if text == self.intro else TRIES):
                    if stop():
                        return
                    try:
                        audio, _ = await self.voice.synthesize(text, speech)
                    except RuntimeError:
                        continue  # às vezes o modelo engole uma palavra tão curta; a próxima tentativa vale
                    if (take := trim(audio, 12 if text == self.intro else 2.4 if text in PHRASES else 0.85)) is not None:
                        takes.append(take)
                if self._current(speech) != key:
                    return
                # A do meio em duração: nem engolida, nem arrastada. Vazio quando nenhuma serviu, para não tentar sempre.
                self.sounds[text] = sorted(takes, key=len)[len(takes) // 2] if takes else np.zeros(0, np.float32)
            if missing:
                np.savez(path, **self.sounds)
                log.info("começos de resposta prontos: %s", " | ".join(t for t in missing if len(self.sounds[t])))

    def choose(self, heard: str) -> tuple[str, np.ndarray] | None:
        """O começo que combina com o que a pessoa disse, sem repetir o anterior."""
        text = heard.strip()
        if GOODBYES.search(text):
            return None
        if THANKS.search(text) and not QUESTIONS.search(text):
            options = [WELCOME] if self._last != WELCOME else []
        elif GREETINGS.match(text):
            options = [GREETING]
        elif QUESTIONS.search(text):
            options = [w for w in (*(PHRASES if self.slow else ()), *THINKING) if w != self._last]
            options.sort(key=lambda w: (w in THINKING, w == self._before))
        else:
            options = [w for w in (REACTION, FOLLOWING) if w != self._last]
        for word in options:
            if len(self.sounds.get(word, ())):
                self._last, self._before = word, self._last
                return word, self.sounds[word]
        return None
