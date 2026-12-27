"""Corta a resposta em frases enquanto ela ainda está sendo escrita, para a fala começar cedo."""
from __future__ import annotations

import re
import unicodedata

_END = re.compile(r"[.!?…]+[\"”')\]]*\s|\n+")
_ABBREVIATION = re.compile(r"(?:^|\s)(?:sr|sra|dr|dra|prof|profa|av|ex|etc|ltda|tel|nº)\.\s$", re.I)


class SentenceStream:
    def __init__(self, first_min: int = 12, min_chars: int = 28, soft_limit: int = 160):
        self.first_min = first_min
        self.min_chars = min_chars
        self.soft_limit = soft_limit
        self._text = ""
        self._emitted = 0

    def feed(self, piece: str) -> list[str]:
        self._text += piece
        out = []
        while (cut := self._cut()) is not None:
            sentence, self._text = self._text[:cut].strip(), self._text[cut:]
            if sentence:
                out.append(sentence)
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
        if not self._emitted and len(self._text) > 60:
            # Quem ouve está esperando: numa primeira frase longa, a vírgula já é um bom ponto para começar a falar.
            comma = self._text.find(", ", 14)
            if comma > 0:
                return comma + 2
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
