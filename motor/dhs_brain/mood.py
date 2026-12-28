"""O sentimento claro no que foi dito. O rosto só reage quando há motivo; na dúvida, fica neutro."""
from __future__ import annotations

import re

_WARM = re.compile(
    r"\b(?:k{3,}|(?:ha){2,}h?|(?:he){2,}|(?:rs){1,}|risos?|obrigad[oa]s?|valeu|agrade[çc]\w*|parab[ée]ns|"
    r"bom dia|boa tarde|boa noite|prazer em|que (?:legal|bom|massa|maravilha|[óo]timo|alegria|engra[çc]ad[oa])|"
    r"muito bom|excelente|adorei|amei|sensacional|incr[íi]vel|perfeito|maravilh\w+|show de bola|bem[- ]vind[oa]s?|"
    r"(?:boa|[óo]tima) (?:not[íi]cia|ideia|pergunta)|que beleza|com (?:muito )?prazer|contente|ador(?:o|ar\w*)|"
    r"deu certo|conseguimos|ganhamos|fechamos|piada|engra[çc]ad[oa]|feliz|saudades?)\b",
    re.I,
)
_HEAVY = re.compile(
    r"\b(?:morr\w+|faleceu|falecimento|luto|doen[çc]a|c[âa]ncer|hospital|acidente|triste\w*|chor\w+|demiti\w*|"
    r"(?<!sem )(?<!n[ãa]o tem )problema\w*|sinto muito|lament\w+|p[êe]sames|sua perda|preocup\w+|dif[íi]cil|dificuldades?|crise|"
    r"preju[íi]zo\w*|reclama\w*|errad[oa]|atras\w+|cancel\w+|infelizmente|n[ãa]o (?:gostei|deu certo|foi)|"
    r"raiva|p[ée]ssim[oa]|horr[íi]vel|desculp\w+)\b",
    re.I,
)

_STRIKING = re.compile(
    r"\b(?:nossa|caramba|acredita|inacredit[áa]vel|imagina s[óo]|adivinha|de repente|do nada|voc[êe] n[ãa]o vai acreditar|"
    r"surpres\w+|chocad\w+|milh(?:[ãa]o|[õo]es) de|uau|impression\w+|inesperad[oa]|olha s[óo]|s[ée]rio(?=\?)|sabia que|"
    r"dobr(?:ou|amos|aram)|triplic\w+|recorde)\b",
    re.I,
)


def warm(text: str) -> bool:
    return bool(_WARM.search(text)) and not _HEAVY.search(text)


def feeling(text: str) -> str | None:
    """`alegre`, `pesado`, `surpresa` ou nada. Diante de uma notícia ruim, nem sorriso nem espanto."""
    if _HEAVY.search(text):
        return "pesado"
    return "alegre" if _WARM.search(text) else "surpresa" if _STRIKING.search(text) else None
