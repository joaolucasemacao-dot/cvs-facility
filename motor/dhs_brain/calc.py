"""A calculadora do clone. Modelos pequenos erram conta de cabeça; aqui o resultado é calculado, e o cérebro só o diz."""
from __future__ import annotations

import re

_WORDS = {
    w: n
    for n, w in enumerate(
        "zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito "
        "dezenove".split()
    )
} | {
    "uma": 1, "duas": 2, "catorze": 14, "vinte": 20, "trinta": 30, "quarenta": 40, "cinquenta": 50, "sessenta": 60, "setenta": 70,
    "oitenta": 80, "noventa": 90, "cem": 100, "cento": 100, "duzentos": 200, "trezentos": 300, "quatrocentos": 400,
    "quinhentos": 500, "seiscentos": 600, "setecentos": 700, "oitocentos": 800, "novecentos": 900,
}  # fmt: skip
_WORD = "|".join(sorted([*_WORDS, "mil"], key=len, reverse=True))
_SPELLED = re.compile(rf"(?<!\d )\b(?:{_WORD})(?:(?: e)? (?:{_WORD}))*\b", re.I)
_N = r"(?:R\$ ?)?(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)( mil(?:h[õã]es|h[ãa]o)?\b)?"
_GAP = r"(?: reais| horas| dias| pessoas| metros)?"
_OF = re.compile(rf"{_N}(?:%| por cento) (?:de |do |da |em |sobre )(?:o |a )?{_N}", re.I)
_OFF = re.compile(rf"{_N}{_GAP} com {_N}(?:%| por cento) de (desconto|acr[ée]scimo|aumento|juros)", re.I)
_TWO = re.compile(rf"{_N}{_GAP} (mais|menos|vezes|x|dividid[oa] (?:por|entre|para)|\+|-|\*|/) {_N}(?!\s*(?:%|por cento))", re.I)
_ASKED = re.compile(r"\bquant[oa]s?\b|\bcalcul\w+|\?|\bfa(?:z|ça) (?:a|essa) conta|\bd[áa] quanto", re.I)


def _digits(text: str) -> str:
    """"quinze por cento de oitocentos" → "15 por cento de 800"."""

    def value(found: re.Match) -> str:
        total = part = 0
        for word in found[0].lower().split():
            if word == "mil":
                total, part = total + (part or 1) * 1000, 0
            elif word != "e":
                part += _WORDS[word]
        return str(total + part)

    return _SPELLED.sub(value, re.sub(r" por cento\b", "%", text, flags=re.I))


def _number(text: str, scale: str | None) -> float:
    value = float(text.replace(".", "").replace(",", "."))
    if not scale:
        return value
    return value * (1000 if scale.strip().lower() == "mil" else 1_000_000)


def _say(value: float) -> str:
    text = f"{round(value, 2):,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return text.removesuffix(",00")


def solve(question: str) -> str | None:
    """A conta que a pergunta pede, já feita. Ex.: "15% de 800 é 120"."""
    if not _ASKED.search(question):
        return None
    text = _digits(question)
    if found := _OFF.search(text):
        value, rate, kind = _number(found[1], found[2]), _number(found[3], found[4]), found[5].lower()
        change = value * rate / 100
        final = value - change if kind == "desconto" else value + change
        return f"{_say(value)} com {_say(rate)}% de {kind} fica {_say(final)} (a diferença é {_say(change)})"
    if found := _OF.search(text):
        rate, value = _number(found[1], found[2]), _number(found[3], found[4])
        return f"{_say(rate)}% de {_say(value)} é {_say(value * rate / 100)}"
    if found := _TWO.search(text):
        a, sign, b = _number(found[1], found[2]), found[3].lower()[0], _number(found[4], found[5])
        if sign in "d/" and b == 0:
            return None
        name, result = {
            "m": ("mais", a + b), "+": ("mais", a + b), "-": ("menos", a - b), "v": ("vezes", a * b), "x": ("vezes", a * b),
            "*": ("vezes", a * b), "d": ("dividido por", a / (b or 1)), "/": ("dividido por", a / (b or 1)),
        }["-" if found[3].lower() == "menos" else sign]  # fmt: skip
        return f"{_say(a)} {name} {_say(b)} é {_say(result)}"
    return None
