"""Prepara o texto para ser falado e o divide em frases."""
from __future__ import annotations

import re

_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f\u200d]+")
_ENDINGS = re.compile(r"(?<=[.!?…])[\"”')\]]*\s+(?=[\"“'(\[]?[A-ZÀ-Ý0-9¿¡—-])|\n+")
_ABBREVIATIONS = ("sr.", "sra.", "dr.", "dra.", "prof.", "profa.", "av.", "etc.", "ex.", "nº.", "ltda.", "tel.")


def speakable(text: str) -> str:
    """Remove marcações que não devem ser lidas em voz alta."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    text = re.sub(r"`{1,3}([^`]*)`{1,3}", r"\1", text)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", text, flags=re.M)
    text = re.sub(r"^#+\s*|[*_~|]+", "", text, flags=re.M)
    text = _EMOJI.sub("", text)
    return re.sub(r"[ \t]+", " ", text).strip()


def split_sentences(text: str, max_chars: int = 220) -> list[str]:
    pieces: list[str] = []
    for part in _ENDINGS.split(text):
        part = part.strip()
        if not part:
            continue
        if pieces and pieces[-1].lower().endswith(_ABBREVIATIONS):
            pieces[-1] += " " + part
        else:
            pieces.append(part)
    out: list[str] = []
    for piece in pieces:
        while len(piece) > max_chars:
            cut = max(piece.rfind(mark, 40, max_chars) for mark in (", ", "; ", ": ", " — "))
            if cut < 0:
                cut = piece.rfind(" ", 40, max_chars)
            if cut < 0:
                break
            out.append(piece[: cut + 1].strip())
            piece = piece[cut + 1 :].strip()
        out.append(piece)
    return out
