"""Corta a resposta em frases enquanto ela ainda está sendo escrita, para a fala começar cedo."""
from __future__ import annotations

import re
import unicodedata

_END = re.compile(r"[.!?…]+[\"”')\]]*\s|\n+")
_ABBREVIATION = re.compile(r"(?:^|\s)(?:sr|sra|dr|dra|prof|profa|av|ex|etc|ltda|tel|nº)\.\s$", re.I)

# Onde quem fala respira mesmo sem vírgula escrita: antes de emendar outra ideia.
_JOINT = re.compile(r"\s(?=(?:mas|porque|pois|só que|enquanto|e (?:você|eu|ele|ela|a gente|se|aí|depois|também|não|já|assim)|se (?:você|precisar|quiser)|quando você|para (?:você|eu|a gente))\s)", re.I)


class SentenceStream:
    def __init__(self, first_min: int = 12, min_chars: int = 28, soft_limit: int = 160, clause: int = 60, joints: bool = False):
        self.first_min = first_min
        self.min_chars = min_chars
        self.soft_limit = soft_limit
        self.clause = clause
        self.joints = joints  # a voz é rápida: a primeira frase pode começar antes da primeira vírgula
        self._text = ""
        self._emitted = 0

    def feed(self, piece: str) -> list[str]:
        self._text += piece
        out = []
        while (cut := self._cut()) is not None:
            sentence, self._text = self._text[:cut].strip(), self._text[cut:]
            if sentence:
                out.append(sentence if sentence[-1] in ".!?…,;:\"”')]" or not self.joints else sentence + ",")
                self._emitted += 1
        return out

    def flush(self) -> list[str]:
        rest, self._text = self._text.strip(), ""
        return [rest] if rest else []

    def _cut(self) -> int | None:
        needed = self.min_chars if self._emitted else self.first_min
        for match in _END.finditer(self._text):
            if match.end() >= needed and not _ABBREVIATION.search(self._text[: match.end()]):
                return match.end()
        if not self._emitted and len(self._text) > self.clause:
            # Quem ouve está esperando: numa primeira frase longa, a vírgula já é um bom ponto para começar a falar.
            comma = self._text.find(", ", 14)
            if comma > 0:
                return comma + 2
            if self.joints and (joint := _JOINT.search(self._text, 18)):
                return joint.end()
        if len(self._text) > self.soft_limit:
            comma = max(self._text.rfind(", ", 40), self._text.rfind("; ", 40))
            if comma > 0:
                return comma + 2
        return None


def fingerprint(sentence: str) -> str:
    plain = unicodedata.normalize("NFKD", sentence.lower()).encode("ascii", "ignore").decode()
    return " ".join(re.findall(r"[a-z0-9]+", plain))


class RepetitionGuard:
    """Descarta frases iguais às que o clone acabou de dizer nas últimas respostas."""

    def __init__(self, memory: int = 24):
        self._recent: list[str] = []
        self._memory = memory

    def accept(self, sentence: str) -> bool:
        key = fingerprint(sentence)
        if len(key.split()) >= 4 and key in self._recent:
            return False
        self._recent = [*self._recent, key][-self._memory :]
        return True
