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
    r"\b(?:morr\w+|perd(?:i|eu|emos|eram)|faleceu|falecimento|luto|doen[çc]a|c[âa]ncer|hospital|acidente|triste\w*|"
    r"chor\w+|demiti\w*|"
    r"(?<!sem )(?<!n[ãa]o tem )problema\w*|sinto muito|lament\w+|p[êe]sames|sua perda|preocup\w+|dif[íi]cil|"
    r"dificuldades?|crise|"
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


_ASKING = re.compile(
    r"\?|\b(?:ser[áa] que|queria saber|quero saber|gostaria de saber|me (?:explica|diz|conta|fala)|voc[êe] (?:acha|sabe|"
    r"consegue|pode)|"
    r"tem como|d[áa] pra|o que (?:eu|a gente|voc[êe])|como (?:eu|a gente|que|voc[êe]|fa[çc]o|funciona)|qual (?:[ée]|o|a|"
    r"seria)|por que|quanto (?:custa|tempo))\b",
    re.I,
)
_STRESSED = re.compile(
    r"\d{2,}|\b(?:import\w+te|principal\w*|urgente|prioridade|na verdade|o ponto [ée]|a quest[ãa]o [ée]|"
    r"o neg[óo]cio [ée]|preciso|precisamos|"
    r"nunca|sempre|exatamente|com certeza|de verdade|por cento|mil|milh(?:[ãa]o|[õo]es)|metade|o dobro|todo mundo|"
    r"ningu[ée]m)\b",
    re.I,
)
_SEARCHING = re.compile(
    r"\b(?:deixa eu (?:ver|pensar|lembrar)|como (?:[ée] que )?(?:eu )?(?:falo|digo|explico|fala|diz)|n[ãa]o sei (?:bem|"
    r"direito|explicar)|sei l[áa]|"
    r"tipo assim|h[uú]m+|[ée]{2,}|[ãa]h? n[ée]|esqueci|calma a[íi])\b",
    re.I,
)


def cue(text: str) -> str | None:
    """O que, neste trecho, pede uma reação de quem ouve: um sentimento, uma pergunta, um ponto marcado ou uma procura."""
    if mood := feeling(text):
        return mood
    kinds = (("hesita", _SEARCHING), ("pergunta", _ASKING), ("enfase", _STRESSED))
    return next((kind for kind, words in kinds if words.search(text)), None)
