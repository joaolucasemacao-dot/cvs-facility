"""Negociar sem prometer o que não pode.

O dono diz o preço, o mínimo e o que aceita em troca. A cada pedido de desconto, a conta de até onde dá para ir é feita aqui, e
não pelo modelo: ele só recebe o valor que pode oferecer agora, e escolhe as palavras. O mínimo nunca entra na conversa antes da
hora, e uma frase com valor abaixo do permitido não chega a ser falada."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

_PRESSURE = re.compile(
    r"\b(?:car[oa]|carinh[oa]|salgad\w|pesad[oa]|puxad[oa]|descont\w+|abatiment\w+|abaix\w+|baix(?:ar|a|e)\b|melhor(?:ar|a|e) (?:o |esse |isso|ai)|mais barat\w|menos"
    r"|concorrent\w+|outr[oa] (?:empresa|orcamento|lugar)|cobr\w+ menos|nao (?:cabe|tenho (?:tudo )?isso|da pra mim)|fora do (?:meu )?orcamento|faz por|fecha por|deixa por|pago|consigo pagar|negoci\w+|(?:valor|preco) minimo|minimo que|menor (?:valor|preco))\b"
)
_ACCEPTS = re.compile(r"^\W*(?:sim|claro|fechad\w|combinad\w|beleza|perfeito|otimo|pode ser|ta bom|tudo bem|consigo|da sim|aceit\w|topo|ok)\b|\b(?:fechad\w|combinad\w|fechamos|aceito|consigo sim)\b")
_DENIES = re.compile(r"\b(?:nao|nem|abaixo|menos (?:do )?que)\b")
_UNITS = {w: n for n, w in enumerate("zero um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove".split())} | {
    "catorze": 14, "vinte": 20, "trinta": 30, "quarenta": 40, "cinquenta": 50, "sessenta": 60, "setenta": 70, "oitenta": 80, "noventa": 90, "cem": 100, "cento": 100, "duzentos": 200, "trezentos": 300,
    "quatrocentos": 400, "quinhentos": 500, "seiscentos": 600, "setecentos": 700, "oitocentos": 800, "novecentos": 900,
}  # fmt: skip

SPOKEN = " Responda só com a sua fala, em até duas frases curtas."  # sem isto, o modelo pequeno às vezes lia o plano em voz alta


def _plain(text: str) -> str:
    return unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()


def amounts(text: str) -> list[float]:
    """Os números de uma frase, em algarismos ("1.200,50") ou por extenso ("trezentos e quarenta", "dois mil")."""
    plain, found = _plain(text), []
    for digits, thousand in re.findall(r"(?<![\d.,])(\d+(?:\.\d{3})*(?:,\d+)?)(?![\d]|\s*%)(?:\s*(mil)\b)?", plain):
        found.append(float(digits.replace(".", "").replace(",", ".")) * (1000 if thousand else 1))
    plain = re.sub(r"\d[\d.,]*\s*mil\b", " ", plain)
    total = group = 0
    inside = False
    for word in [*re.findall(r"[a-z]+", plain), ""]:
        if word in _UNITS:
            group, inside = group + _UNITS[word], True
        elif word == "mil":
            total, group, inside = total + (group or 1) * 1000, 0, True
        elif not (inside and word == "e"):
            if inside:
                found.append(float(total + group))
            total, group, inside = 0, 0, False
    return found


def money(value: float) -> str:
    whole = f"{int(value):,}".replace(",", ".")
    cents = round(value % 1 * 100)
    return f"{whole},{cents:02d} reais" if cents else f"{whole} reais"


def _round(value: float, price: float) -> float:
    """Um valor que gente diria: de 5 em 5, de 10 em 10 ou de 50 em 50, conforme o tamanho."""
    step = 1 if price < 50 else 5 if price < 300 else 10 if price < 2000 else 50 if price < 10_000 else 100
    return round(value / step) * step


@dataclass
class Deal:
    price: float
    floor: float
    offer: str = ""
    trades: list[str] = field(default_factory=list)  # o que a pessoa dá em troca de um valor menor
    close: str = ""  # o próximo passo quando ela aceita

    @classmethod
    def read(cls, data: dict | None) -> Deal | None:
        try:
            price = float((data or {}).get("price") or 0)
            floor = float((data or {}).get("floor") or price)
        except (TypeError, ValueError):
            return None
        if price <= 0:
            return None
        trades = [t.strip() for t in re.split(r"[;\n]+", str(data.get("trades") or "")) if t.strip()][:4]
        return cls(price, min(price, max(0.0, floor)), str(data.get("offer") or "").strip(), trades, str(data.get("close") or "").strip())

    def pushes(self, history: list[dict], question: str) -> int:
        """Quantas vezes a pessoa já pediu para baixar, contando agora."""
        return sum(bool(_PRESSURE.search(_plain(m["content"]))) for m in [*history, {"role": "user", "content": question}] if m["role"] == "user")

    def allowed(self, pushes: int) -> float:
        """Até onde dá para ir agora: o primeiro pedido não muda o preço; o segundo leva a metade do caminho; daí em diante, o mínimo."""
        if pushes < 2 or self.floor >= self.price:
            return self.price
        return max(self.floor, _round((self.price + self.floor) / 2, self.price)) if pushes == 2 else self.floor

    def prompt(self) -> list[str]:
        """O que vale a conversa inteira. O mínimo não aparece: um modelo pequeno o contaria a quem perguntasse."""
        return [
            "",
            "COMO VOCÊ VENDE",
            f"- Você oferece {self.offer or 'o serviço da empresa'}. O preço é {money(self.price)}.",
            "- Antes de falar em valor, entenda o que a pessoa precisa: uma pergunta de cada vez, curta, sobre o que ela acabou de contar.",
            "- Diante de uma dúvida ou objeção, mostre primeiro que entendeu, com as palavras dela. Depois responda. Não discuta.",
            "- Depois de dizer um valor, pare. Deixe a pessoa responder, sem emendar justificativas.",
            "- Não ofereça desconto por conta própria, não invente promoção nem prazo acabando e não diga que existe um valor mínimo.",
            *([f"- Quando a pessoa aceitar, o próximo passo é: {self.close}"] if self.close else []),
        ]

    def advice(self, history: list[dict], question: str) -> str | None:
        """O que fazer com ESTE pedido de desconto."""
        plain = _plain(question)
        if not _PRESSURE.search(plain):
            now = self.allowed(self.pushes(history, question))
            return f"O valor que você já ofereceu nesta conversa é {money(now)}. Não volte ao preço cheio." if now < self.price else None
        pushes = self.pushes(history, question)
        now, before = self.allowed(pushes), self.allowed(pushes - 1)
        bid = next((v for v in amounts(question) if 0.2 * self.price <= v <= self.price), None)
        if bid is not None and bid >= now:
            return f"Aceite os {money(bid)} com simpatia, repita o valor e diga o próximo passo{': ' + self.close if self.close else ''}.{SPOKEN}"
        no = f" Diga com jeito que {money(bid)} não dá." if bid else ""
        if now == self.price:
            say = f"Mostre que entendeu a preocupação com o valor.{no} Mantenha {money(now)}, sem baixar, e pergunte o que pesa mais: o valor ou o momento."
        elif now == before:
            say = f"Mantenha {money(now)}, o valor que você já ofereceu, com simpatia.{no} Diga que já é o melhor que consegue e ofereça levar o pedido para a equipe."
        else:
            trade = self.trade(pushes)
            say = f"Comece por “Olha...”.{no} Ofereça {money(now)}{f', em troca disto: {trade}' if trade else ''}. Pergunte se assim fica bom." + (" Diga que é o melhor que consegue." if now == self.floor else "")
        return say + SPOKEN

    def trade(self, pushes: int) -> str:
        return self.trades[min(pushes - 2, len(self.trades) - 1)] if self.trades and pushes > 1 else ""

    def fix(self, sentence: str, pushes: int, question: str) -> str | None:
        """O que dizer no lugar de uma frase que prometeria menos do que o permitido agora; None se ela está certa."""
        now, plain = self.allowed(pushes), _plain(sentence)
        denies = _DENIES.search(plain)
        low = [v for v in amounts(sentence) if 0.2 * self.price <= v < now]
        cut = [p for p in map(float, re.findall(r"(\d+(?:[.,]\d+)?)\s*(?:%|por cento)", plain.replace(",", "."))) if self.price * (1 - p / 100) < now - 0.5]
        off = re.search(r"\b(?:descont|abat|tir|menos)\w*", plain) and (cut or [v for v in amounts(sentence) if 0 < v < 0.2 * self.price and self.price - v < now])
        bid = next((v for v in amounts(question) if 0.2 * self.price <= v < now), None)
        gives_in = bid is not None and _ACCEPTS.search(plain) and not denies and not any(v >= now for v in amounts(sentence))
        back = now < self.price and any(now < v <= self.price for v in amounts(sentence)) and now not in amounts(sentence)  # voltou atrás no que ofereceu
        # Cedeu no preço e esqueceu, ou trocou, o que pediria de volta: o modelo pequeno já deu a visita extra em vez de tirar.
        if now < self.allowed(pushes - 1) and now in amounts(sentence) and _PRESSURE.search(_plain(question)):
            words = [w[:3] for w in re.findall(r"\w{3,}", _plain(self.trade(pushes)))]
            if not all(re.search(rf"\b{w}", plain) for w in words):
                return self.stand(pushes)
        if denies and not off or not (low or off or gives_in or back):
            return None
        return self.stand(pushes)

    def stand(self, pushes: int) -> str:
        """O valor que vale agora, dito sem depender do modelo."""
        now = self.allowed(pushes)
        if trade := now < self.price and self.trade(pushes):
            return f"Olha... consigo fazer por {money(now)}, com uma condição: {trade}. Fica bom assim?"
        return f"Olha... o melhor que eu consigo agora é {money(now)}." if now < self.price else f"Esse valor eu não consigo. O preço é {money(now)}."
