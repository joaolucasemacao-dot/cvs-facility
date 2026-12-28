"""Os começos de resposta: "Bom,", "Então,", "Olha,"... na voz clonada, prontos para tocar na hora.

Quem conversa costuma dizer uma palavrinha dessas enquanto formula a frase. Sem placa de vídeo o clone faz o mesmo:
a palavra sai assim que a pessoa termina de falar, e o cérebro continua a resposta a partir dela.
"""
from __future__ import annotations

import hashlib
import itertools
import json
import logging
import re
from pathlib import Path

import numpy as np

from .voice import VOICE_RATE, NoSound, VoiceStudio, rhythm

log = logging.getLogger("dhs.openers")
THINKING = ("Bom,", "Então,", "Olha,")
GREETING, REACTION, FOLLOWING, WELCOME = "Oi!", "Ah,", "Entendi.", "Imagina!"
WORDS = (*THINKING, REACTION, FOLLOWING, GREETING, WELCOME)
# Sem placa de vídeo a palavrinha acaba antes de a resposta chegar: o clone mostra que entendeu e pensa em voz alta,
# como todo mundo. Nenhuma destas frases responde, concorda ou promete nada: isso fica para o cérebro.
ASKED = (
    "Entendi o que você quis dizer. Deixa eu te explicar.",
    "Boa pergunta. Deixa eu pensar um pouquinho.",
    "Certo, entendi a sua pergunta. Vamos lá.",
    "Olha, deixa eu te responder direitinho.",
)
TOLD = ("Entendi o que você quis dizer.", "Certo, entendi o seu ponto.", "Ah, sim, entendi. Deixa eu pensar nisso.")
# Cumprimento e agradecimento por inteiro, pelo mesmo motivo.
HELLO, THANK_YOU = "Oi! Que bom falar com você.", "Imagina! Eu que agradeço."
POLITE = (GREETING, WELCOME, HELLO, THANK_YOU)
# Se nem assim o resto chegou, ele preenche a espera uma vez, em vez de ficar parado olhando.
BRIDGES = ("Deixa eu organizar a ideia aqui, pra ficar bem claro.", "É só um instantinho, que eu já te respondo.")
# O que ele diz quando a pessoa para no meio da ideia. São palavras de verdade, raras, e cada uma na sua hora.
ASIDES = {
    "acompanha": ("Entendi.", "Certo."),
    "espera": ("Pode falar.", "Certo, pode continuar."),  # a pessoa travou no meio da frase
    "alegre": ("Que bom!",),
    "pesado": ("Poxa.",),
}
MURMURS = tuple(dict.fromkeys(itertools.chain(*ASIDES.values())))
PHRASES = (*ASKED, *TOLD, HELLO, THANK_YOU, *BRIDGES)
INSTANT_VOICE = 0.5  # mais rápida que isso, a resposta chega antes de uma frase inteira fazer falta
TRIES = 3
LONGEST = {**dict.fromkeys(PHRASES, 4.2), "Pode falar.": 1.3, "Certo, pode continuar.": 2.2, "Que bom!": 1.1}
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
        self._last, self._used, self._bridged, self._aside = "", [], "", ""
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
        """A voz demora o bastante para a pessoa perceber a espera."""
        return (rhythm(self.voice.services.services["voice"].info) or 0) > INSTANT_VOICE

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
        sayings = PHRASES if (self.slow if phrases is None else phrases) else ()
        for texts in ((self.intro,) if self.intro else (), WORDS, MURMURS, sayings):
            missing = [text for text in texts if text not in self.sounds]
            for text in missing:
                takes = []
                for _ in range(1 if text == self.intro else 2 if text in PHRASES else TRIES):
                    if stop():
                        return
                    try:
                        audio, _ = await self.voice.synthesize(text, speech)
                    except NoSound:
                        continue  # às vezes o modelo engole uma palavra tão curta; a próxima tentativa vale
                    except RuntimeError as error:  # guardar "vazio" agora calaria estas frases para sempre
                        log.warning("começos de resposta ficam para depois: %s", error)
                        return
                    if (take := trim(audio, 12 if text == self.intro else LONGEST.get(text, 0.85))) is not None:
                        takes.append(take)
                if self._current(speech) != key:
                    return
                # A do meio em duração: nem engolida, nem arrastada. Vazio quando nenhuma serviu, para não tentar sempre.
                self.sounds[text] = sorted(takes, key=len)[(len(takes) - 1) // 2] if takes else np.zeros(0, np.float32)
            if missing:
                np.savez(path, **self.sounds)
                log.info("começos de resposta prontos: %s", " | ".join(t for t in missing if len(self.sounds[t])))

    def choose(self, heard: str) -> tuple[str, np.ndarray] | None:
        """O começo que combina com o que a pessoa disse, sem repetir o anterior."""
        text = heard.strip()
        if GOODBYES.search(text):
            return None
        if THANKS.search(text) and not QUESTIONS.search(text):
            options = [] if self._last in (WELCOME, THANK_YOU) else [THANK_YOU, WELCOME] if self.slow else [WELCOME]
        elif GREETINGS.match(text):
            options = [HELLO, GREETING] if self.slow and self._last != HELLO else [GREETING]
        elif QUESTIONS.search(text):
            options = self._fresh(ASKED, text) + [w for w in THINKING if w != self._last]
        else:
            options = self._fresh(TOLD, text) + [w for w in (REACTION, FOLLOWING) if w != self._last]
        for word in options:
            if len(self.sounds.get(word, ())):
                self._last, self._used = word, [*self._used, word][-6:]
                return word, self.sounds[word]
        return None

    def _fresh(self, phrases: tuple[str, ...], heard: str) -> list[str]:
        """As frases inteiras, da que faz mais tempo que não é usada. Para "sério?" ou "e aí?", elas seriam demais."""
        if not self.slow or len(heard.split()) < 4:
            return []
        when = {phrase: index for index, phrase in enumerate(self._used)}
        return sorted((p for p in phrases if p != self._last), key=lambda p: when.get(p, -1))

    def aside(self, kind: str) -> np.ndarray | None:
        """O que dizer agora (`ASIDES`), sem repetir o anterior. Nada, se só restaria repetir."""
        for text in ASIDES[kind]:
            if text != self._aside and len(self.sounds.get(text, ())):
                self._aside = text
                return self.sounds[text]
        return None

    def bridge(self) -> tuple[str, np.ndarray] | None:
        """Mais uma frase curta para quem ainda está esperando."""
        if not self.slow:
            return None
        for phrase in sorted(BRIDGES, key=lambda p: p == self._bridged):
            if len(self.sounds.get(phrase, ())):
                self._bridged = phrase
                return phrase, self.sounds[phrase]
        return None
