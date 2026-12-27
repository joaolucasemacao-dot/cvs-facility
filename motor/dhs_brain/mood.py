"""Sinais claros de simpatia no que foi dito. O rosto só sorri quando há motivo; na dúvida, fica neutro."""
from __future__ import annotations

import re

_WARM = re.compile(
    r"\b(?:k{3,}|(?:ha){2,}h?|(?:he){2,}|(?:rs){1,}|risos?|obrigad[oa]s?|valeu|agrade[çc]\w*|parab[ée]ns|"
    r"bom dia|boa tarde|boa noite|prazer em|que (?:legal|bom|massa|maravilha|[óo]timo|alegria|engra[çc]ad[oa])|"
    r"muito bom|excelente|adorei|amei|sensacional|incr[íi]vel|perfeito|maravilh\w+|show de bola|bem[- ]vind[oa]s?|"
    r"boa not[íi]cia|deu certo|conseguimos|ganhamos|fechamos|piada|engra[çc]ad[oa]|feliz|saudades?)\b",
    re.I,
)
_HEAVY = re.compile(
    r"\b(?:morr\w+|faleceu|falecimento|luto|doen[çc]a|c[âa]ncer|hospital|acidente|triste\w*|chor\w+|demiti\w*|"
    r"problema\w*|preju[íi]zo\w*|reclama\w*|errad[oa]|atras\w+|cancel\w+|infelizmente|n[ãa]o (?:gostei|deu certo|foi)|"
    r"raiva|p[ée]ssim[oa]|horr[íi]vel|desculp\w+)\b",
    re.I,
)


def warm(text: str) -> bool:
    return bool(_WARM.search(text)) and not _HEAVY.search(text)
