"""Reuniões: com quem estão falando, e a ata com decisões e tarefas."""
from __future__ import annotations

import json
import re

from .base import Brain, GenerationOptions
from .memory import grounded, stems

_QUESTION = re.compile(
    r"\?\s*$|^\s*(?:e\s+)?(?:quem|qual|quais|quando|onde|como|quant[oa]s?|por\s?que|o que|ser[áa] que|algu[ée]m sabe)\b"
    r"|^\s*(?:me |voc[êe] (?:pode|consegue|poderia) )?(?:expli(?:ca|que)|cont[ae]|diga|diz|fal[ae])\b"
    r"|\b(?:queria|gostaria de|quero) saber\b",
    re.I,
)
PART = 5000  # caracteres da transcrição por leitura: cabe na memória do cérebro com folga


def is_question(text: str) -> bool:
    return bool(_QUESTION.search(text))


def addressed(text: str, names: list[str]) -> bool:
    """O clone foi chamado pelo nome? "Ana, o que você acha?" sim; "a Ana já viu isso" não."""
    for name in names:
        first = stems(name)[:1]
        if not first:
            continue
        word = re.escape(name.split()[0])
        greeting = r"(?:(?:oi|ei|e a[íi]|ent[ãa]o|agora|bom|e)[\s,]+)*"
        if re.search(rf"(?:^|[.!?,]\s*){greeting}{word}\s*(?:[,.!?:]|$)|,\s*{word}\s*[.?!]*\s*$", text, re.I):
            return True
        direct = re.search(r"\bvoc[êe]\b|\bpode\b|\bconsegue\b", text, re.I)
        if direct and is_question(text) and re.search(rf"\b{word}\b", text, re.I):
            return True
    return False


SCHEMA = {
    "type": "object",
    "properties": {
        "resumo": {"type": "string", "maxLength": 500},
        "decisoes": {"type": "array", "maxItems": 6, "items": {"type": "string", "maxLength": 200}},
        "tarefas": {
            "type": "array",
            "maxItems": 8,
            "items": {
                "type": "object",
                "properties": {
                    "o_que": {"type": "string", "maxLength": 160},
                    "quem": {"type": "string", "maxLength": 40},
                    "prazo": {"type": "string", "maxLength": 40},
                },
                "required": ["o_que", "quem", "prazo"],
            },
        },
        "pendencias": {"type": "array", "maxItems": 5, "items": {"type": "string", "maxLength": 200}},
    },
    "required": ["resumo", "decisoes", "tarefas", "pendencias"],
}


def parts(lines: list[dict], size: int = PART) -> list[str]:
    chunks = [""]
    for line in lines:
        text = f"{line['who']}: {line['text']}\n"
        if chunks[-1] and len(chunks[-1]) + len(text) > size:
            chunks.append("")
        chunks[-1] += text
    return [c for c in chunks if c]


async def _ask(brain: Brain, task: str, text: str, schema: dict | None, tokens: int) -> str:
    messages = [{"role": "system", "content": task}, {"role": "user", "content": text}]
    options = GenerationOptions(max_tokens=tokens, temperature=0.0, repeat_penalty=1.0, schema=schema)
    return "".join([piece async for piece in brain.stream(messages, options)])


async def write_minutes(brain: Brain, lines: list[dict]) -> dict:
    """Resumo, decisões, tarefas e pendências. O que não tiver apoio no que foi dito é descartado."""
    minutes = {"resumo": "", "decisoes": [], "tarefas": [], "pendencias": []}
    task = (
        "Você escreve a ata de uma reunião em português. Use somente o que está na transcrição, com nomes, números e datas "
        "iguais. Decisão é só o que foi combinado de verdade. Tarefa é algo que alguém ficou de fazer; se não disseram quem "
        "ou quando, deixe o campo vazio. Pendência é uma dúvida que ficou sem resposta. Responda em JSON."
    )
    summaries = []
    for part in parts(lines):
        try:
            found = json.loads(await _ask(brain, task, f"Transcrição:\n{part}", SCHEMA, 700))
        except ValueError:  # resposta cortada no meio
            continue
        summaries.append(found["resumo"].strip())
        minutes["decisoes"] += [d for d in found["decisoes"] if grounded(d, part, 0.5)]
        minutes["pendencias"] += [p for p in found["pendencias"] if grounded(p, part, 0.5)]
        for job in found["tarefas"]:
            if grounded(job["o_que"], part, 0.5):
                keep = {k: job[k] if grounded(job[k], part, 0.9) else "" for k in ("quem", "prazo")}
                minutes["tarefas"].append({"o_que": job["o_que"], **keep})
    if len(summaries) > 1:
        joined = "\n".join(summaries)
        task = "Junte os resumos num só, em até cinco frases, sem acrescentar nada."
        minutes["resumo"] = (await _ask(brain, task, joined, None, 260)).strip()
    else:
        minutes["resumo"] = "".join(summaries)
    return minutes
