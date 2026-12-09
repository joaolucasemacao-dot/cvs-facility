"""Prepara o texto dos agentes para uma leitura natural em português do Brasil.

Mantém o significado: só troca a forma escrita pela forma falada (R$ 1.234,56 → "mil duzentos e trinta e
quatro reais e cinquenta e seis centavos"; 10/12/2026 → "10 de dezembro de 2026"; 14h30 → "catorze e trinta").
"""
from __future__ import annotations

import re

from num2words import num2words

MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]

# Como os nomes dos agentes e siglas devem soar (o motor leria "Joe" como "Jiô").
PRONUNCIA = {
    "Joe": "Djôu",
    "Jesse": "Djéssi",
    "Milton": "Míltom",
    "Lex": "Léks",
    "Harvey": "Rárvei",
    "Sherlock": "Xérloque",
    "Hamilton": "Rémilton",
    "CVS": "cê vê ésse",
    "WhatsApp": "uótzap",
    "Instagram": "instagrã",
    "NFS-e": "nota fiscal de serviço",
    "NF-e": "nota fiscal",
    "CNPJ": "cê ene pê jota",
    "CPF": "cê pê éfe",
    "PIX": "pix",
    "Pix": "pix",
    "LGPD": "lei geral de proteção de dados",
    "CLT": "cê éle tê",
    "OAB": "ó a bê",
    "ISS": "í ésse ésse",
    "MEI": "mei",
    "e-mail": "imeiu",
    "online": "onlaine",
}

ABREVIACOES = {
    r"\bSr\.": "senhor", r"\bSra\.": "senhora", r"\bDr\.": "doutor", r"\bDra\.": "doutora",
    r"\bnº": "número", r"\bNº": "número", r"\betc\.": "etcétera", r"\bex\.:": "por exemplo:", r"\bEx\.:": "Por exemplo:",
    r"\bart\.": "artigo", r"\bArt\.": "Artigo", r"\bp\. ?ex\.": "por exemplo",
}


# substantivos femininos comuns nas falas dos agentes (para "duas reuniões", "uma nota", "duzentas vendas")
FEMININO = re.compile(r"^\w*(ões|ção|ções|são|sões|gem|gens|dade|dades)$")
FEMININO_PALAVRAS = set("""nota notas venda vendas reunião pessoa pessoas hora horas semana semanas consulta consultas vaga vagas
cobrança cobranças mensagem empresa empresas conta contas parcela parcelas vez vezes clínica clínicas avaliação tarefa tarefas
despesa despesas receita receitas foto fotos cliente_ unidade unidades sessão sessões proposta propostas fatura faturas
entrevista entrevistas candidata candidatas funcionária funcionárias vendedora vendedoras postagem postagens publicação
publicações noite noites tarde tardes manhã manhãs etapa etapas lead_ oportunidade oportunidades""".split())
FEMININO_EXCECOES = {"dia", "dias", "mapa", "problema", "problemas", "sistema", "programa", "tema", "clima", "para"}


def _feminino(palavras: str) -> str:
    p = re.sub(r"\bum\b", "uma", palavras)
    p = re.sub(r"\bdois\b", "duas", p)
    return re.sub(r"entos\b", "entas", p)


def _num(n: float | int) -> str:
    return num2words(n, lang="pt_BR").replace(",", "")


def _reais(valor: float) -> str:
    texto = num2words(round(valor, 2), lang="pt_BR", to="currency").replace(",", "")
    return texto.replace("zero reais e ", "")


def _numero_br(s: str) -> float:
    """'1.234,56' → 1234.56 ; '1234' → 1234 ; '3,5' → 3.5"""
    s = s.strip()
    if "," in s:
        return float(s.replace(".", "").replace(",", "."))
    if re.fullmatch(r"\d{1,3}(\.\d{3})+", s):
        return float(s.replace(".", ""))
    return float(s)


def limpar(texto: str) -> str:
    t = re.sub(r"```.*?```", " ", texto, flags=re.S)  # código não se lê
    t = re.sub(r"https?://\S+", "o link", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)  # [texto](link) → texto
    t = re.sub(r"[*_#`>|]+", " ", t)  # marcas de formatação
    t = re.sub(r"^\s*[-•·]\s+", "", t, flags=re.M)  # marcadores de lista
    # cada linha termina em pausa (itens de lista não se emendam)
    t = "\n".join(l if not l.strip() or l.rstrip()[-1] in ".!?…:;," else l.rstrip() + "." for l in t.split("\n"))
    t = re.sub(r"^\s*(\d+)[.)]\s+", r"\1. ", t, flags=re.M)
    t = re.sub(r"[\U0001F000-\U0001FAFF☀-➿️‍]", "", t)  # emojis
    t = re.sub(r"[ \t]+", " ", t)
    return t.strip()


def normalizar(texto: str) -> str:
    t = limpar(texto)
    for k, v in ABREVIACOES.items():
        t = re.sub(k, v, t)
    # dinheiro: R$ 1.234,56 / R$1200 / R$ 3 mil
    t = re.sub(r"R\$\s?(\d[\d.]*(?:,\d{1,2})?)\s?(mil|milhões|milhão)\b",
               lambda m: f"{_num(_numero_br(m.group(1)))} {m.group(2)}{' de' if m.group(2) != 'mil' else ''} reais", t)
    t = re.sub(r"R\$\s?(\d[\d.]*(?:,\d{1,2})?)", lambda m: _reais(_numero_br(m.group(1))), t)
    # porcentagem
    t = re.sub(r"(\d[\d.]*(?:,\d+)?)\s?%", lambda m: f"{_num(_numero_br(m.group(1)))} por cento", t)
    # datas 10/12/2026 e 10/12
    def data(m: re.Match[str]) -> str:
        d, mes = int(m.group(1)), int(m.group(2))
        if not (1 <= d <= 31 and 1 <= mes <= 12):
            return m.group(0)
        ano = m.group(3)
        dia = "primeiro" if d == 1 else _num(d)
        if ano:
            a = int(ano) + (2000 if len(ano) == 2 else 0)
            return f"{dia} de {MESES[mes - 1]} de {_num(a)}"
        return f"{dia} de {MESES[mes - 1]}"
    t = re.sub(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?\b", data, t)
    # horas 14h30, 14:30, 9h
    def hora(m: re.Match[str]) -> str:
        g = m.groups()
        h, mi = int(g[0]), int((g[1] if len(g) > 1 else None) or 0)
        if h > 23 or mi > 59:
            return m.group(0)
        base = "meio-dia" if h == 12 and not mi else ("uma" if h == 1 else "duas" if h == 2 else _num(h))
        if h == 12 and not mi:
            return base
        return f"{base} e {_num(mi)}" if mi else f"{base} horas"
    t = re.sub(r"\b(\d{1,2})[h:](\d{2})\b", hora, t)
    t = re.sub(r"\b(\d{1,2})h\b", hora, t)
    # ordinais 1º, 2ª
    t = re.sub(r"\b(\d+)[ºo°]\b", lambda m: num2words(int(m.group(1)), lang="pt_BR", to="ordinal"), t)
    t = re.sub(r"\b(\d+)ª\b", lambda m: num2words(int(m.group(1)), lang="pt_BR", to="ordinal")[:-1] + "a", t)
    # números soltos (1.234 / 3,5 / 42)
    def numero(m: re.Match[str]) -> str:
        palavras = _num(_numero_br(m.group(0)))
        depois = t[m.end():m.end() + 25].lstrip().split(" ")[0].lower().strip(".,;:!?")
        antes = t[max(0, m.start() - 8):m.start()].lower()
        if "número" in antes or "nº" in antes:
            return palavras  # "nota número quarenta e dois"
        fem = depois in FEMININO_PALAVRAS or (depois not in FEMININO_EXCECOES and FEMININO.search(depois or "-"))
        return _feminino(palavras) if fem else palavras
    t = re.sub(r"\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b|\b\d+,\d+\b|\b\d+\b", numero, t)
    # nomes e siglas
    for k, v in PRONUNCIA.items():
        t = re.sub(rf"(?<![\w-]){re.escape(k)}(?![\w-])", v, t)
    t = re.sub(r"\s+([,.!?;:])", r"\1", t)
    return re.sub(r"\s+", " ", t).strip()


def dividir(texto: str, limite: int = 350) -> list[str]:
    """Divide em trechos que terminam em fim de frase (ou vírgula), sem cortar palavras."""
    frases = re.split(r"(?<=[.!?…])\s+|\n+", texto)
    partes: list[str] = []
    atual = ""
    for f in (x.strip() for x in frases):
        if not f:
            continue
        while len(f) > limite:  # frase gigante: corta em vírgula/ponto e vírgula, senão em espaço
            corte = max(f.rfind(", ", 0, limite), f.rfind("; ", 0, limite))
            if corte < limite // 3:
                corte = f.rfind(" ", 0, limite)
            corte = corte if corte > 0 else limite
            if atual:
                partes.append(atual)
                atual = ""
            partes.append(f[: corte + 1].strip())
            f = f[corte + 1 :].strip()
        if len(atual) + len(f) + 1 > limite and atual:
            partes.append(atual)
            atual = f
        else:
            atual = f"{atual} {f}".strip()
    if atual:
        partes.append(atual)
    return partes
