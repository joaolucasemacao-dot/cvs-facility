"""Números por extenso, em português, para a voz. O modelo de voz lê "1822" como "882"; escrito em palavras, ele não erra."""
from __future__ import annotations

import re

_UNITS = (
    "zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove"
).split()
_TENS = "_ _ vinte trinta quarenta cinquenta sessenta setenta oitenta noventa".split()
_HUNDREDS = "_ cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos".split()
_SCALES = (("", ""), ("mil", "mil"), ("milhão", "milhões"), ("bilhão", "bilhões"), ("trilhão", "trilhões"))
_MONTHS = "_ janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
_ORDINALS = "_ primeiro segundo terceiro quarto quinto sexto sétimo oitavo nono décimo".split()
_MEASURES = {
    "km": "quilômetros", "kg": "quilos", "g": "gramas", "cm": "centímetros", "mm": "milímetros", "m": "metros",
    "ml": "mililitros", "min": "minutos", "km/h": "quilômetros por hora",
    "m²": "metros quadrados", "m2": "metros quadrados", "gb": "gigas",
}  # fmt: skip
# Terminam em "a", mas são masculinas (dois dias) ou nem são o que se conta (de dois para três).
_MASCULINE = re.compile(
    r"^(?:dias?|\w*gramas?|problemas?|programas?|sistemas?|temas?|mapas?|esquemas?|planetas?"
    r"|\w{1,2}|para|pela|mas|cada|era|seria|agora|ainda|toda|ela|numa)$",
    re.I,
)
_FEMININE = re.compile(r"(?:as?|ções|ção|dades?|gens?|vezes?|noites?|mulheres|partes?|bases?|fases?|frases?|metades?)$", re.I)


def _hundreds(n: int, feminine: bool) -> str:
    if n == 100:
        return "cem"
    parts = []
    if n >= 100:
        word = _HUNDREDS[n // 100]
        parts.append(re.sub(r"os$", "as", word) if feminine else word)
        n %= 100
    if n >= 20:
        parts.append(_TENS[n // 10])
        n %= 10
    if n:
        parts.append({1: "uma", 2: "duas"}.get(n, _UNITS[n]) if feminine else _UNITS[n])
    return " e ".join(parts)


def cardinal(n: int, feminine: bool = False) -> str:
    if n == 0:
        return "zero"
    groups = []
    while n:
        n, rest = divmod(n, 1000)
        groups.append(rest)
    if len(groups) > len(_SCALES):
        return " ".join(_UNITS[int(d)] for g in reversed(groups) for d in f"{g:03d}")
    words: list[str] = []
    for power in range(len(groups) - 1, -1, -1):
        value = groups[power]
        if not value:
            continue
        said = _hundreds(value, feminine and power < 2)
        if power:
            said = "mil" if power == 1 and value == 1 else f"{said} {_SCALES[power][value > 1]}"
        # "dois mil e vinte", "mil e duzentos", mas "mil duzentos e trinta".
        joined = " e " if words and power == 0 and (value < 100 or value % 100 == 0) else " "
        words.append((joined if words else "") + said)
    return "".join(words)


def _whole(text: str) -> int:
    return int(text.replace(".", ""))


def _digits(text: str) -> str:
    """Telefone e documento: número por número, com um respiro a cada parte."""
    parts = [re.sub(r"\D", "", part) for part in re.split(r"[\s().\-/]+", text)]
    return ", ".join(" ".join(_UNITS[int(d)] for d in part) for part in parts if part)


_NUMBER = r"\d{1,3}(?:\.\d{3})+|\d+"


def _money(found: re.Match) -> str:
    value, cents, scale = _whole(found[1]), int((found[2] or "0").ljust(2, "0")[:2]), found[3]
    if scale:
        tail = f" vírgula {cardinal(int(found[2]))}" if found[2] else ""
        return f"{cardinal(value)}{tail} {scale} " + ("reais" if scale == "mil" else "de reais")
    said = f"{cardinal(value)} {'real' if value == 1 else 'reais'}" if value or not cents else ""
    if value >= 1_000_000 and value % 1_000_000 == 0:
        said = f"{cardinal(value)} de reais"
    if cents:
        said += f"{' e ' if said else ''}{cardinal(cents)} {'centavo' if cents == 1 else 'centavos'}"
    return said


def _time(found: re.Match) -> str:
    hour, minute = int(found[1]), int(found[2] or 0)
    if hour > 24 or minute > 59:
        return found[0]
    return f"{cardinal(hour, True)} {'hora' if hour == 1 else 'horas'}" + (f" e {cardinal(minute)}" if minute else "")


def _date(found: re.Match) -> str:
    day, month, year = int(found[1]), int(found[2]), found[3]
    if not (1 <= day <= 31 and 1 <= month <= 12):
        return found[0]
    said = f"{'primeiro' if day == 1 else cardinal(day)} de {_MONTHS[month]}"
    return said + (f" de {cardinal(int(year) + (2000 if len(year) == 2 else 0))}" if year else "")


def _plain(found: re.Match) -> str:
    whole, decimal, following = found[1], found[2], (found[3] or "").strip()
    if len(whole) > 6 and "." not in whole:
        return _digits(whole) + (found[3] or "")
    word = following.split()[0] if following else ""
    feminine = bool(word and _FEMININE.search(word) and not _MASCULINE.match(word))
    said = cardinal(_whole(whole), feminine)
    if decimal:
        zeros = len(decimal) - len(decimal.lstrip("0"))
        said += " vírgula " + "zero " * zeros + (cardinal(int(decimal)) if int(decimal) else "")
    return said.strip() + (found[3] or "")


def _ordinal(found: re.Match) -> str:
    word = _ORDINALS[int(found[1])]
    return re.sub("o$", "a", word) if found[2] == "ª" else word


def _measure(found: re.Match) -> str:
    return f"{found[1]} {_MEASURES[found[2].lower()]}"


_RULES = [
    (re.compile(r"\+?(?:\d{2}[ .-]?)?\(?\d{2}\)?[ .-]?9?\d{4}-\d{4}\b|\b9?\d{4}-\d{4}\b"), lambda m: _digits(m[0])),
    (re.compile(r"\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}\b|\b\d{5}-\d{3}\b"), lambda m: _digits(m[0])),
    (re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?\b"), _date),
    (re.compile(rf"R\$\s*({_NUMBER})(?:,(\d{{1,2}}))?(?:\s+(milh(?:ão|ões)|bilh(?:ão|ões)|mil\b))?(?: reais)?"), _money),
    (re.compile(rf"\b({_NUMBER}),(\d{{2}})()\s+reais\b"), _money),
    (re.compile(r"\b(\d{1,2})\s?(?:h|:(?=\d{2}\b))(\d{2})?(?:min)?\b"), _time),
    (re.compile(r"\b(\d{1,2}) horas e (\d{1,2})(?: minutos)?\b"), _time),
    (re.compile(r"\b([1-9]|10)([ºª°])(?!C)"), _ordinal),
    (re.compile(r"\b(dia) 1\b(?![.,]?\d)", re.I), r"\1 primeiro"),
    (re.compile(r"(?<=\d)\s?%"), " por cento"),
    (re.compile(r"(\d)\s?(km/h|km|kg|cm|mm|ml|min|m²|m2|gb|g|m)\b", re.I), _measure),
    (re.compile(r"(?<=\d)\s?[-–]\s?(?=\d)"), " a "),
    (re.compile(rf"\b({_NUMBER})(?:,(\d+))?(?![\dº])( +[a-zà-ú]+)?", re.I), _plain),
]


def spell(text: str) -> str:
    if not re.search(r"\d", text):
        return text
    for pattern, change in _RULES:
        text = pattern.sub(change, text)
    return text
