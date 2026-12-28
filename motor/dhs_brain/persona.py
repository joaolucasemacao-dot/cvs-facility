"""Personalidade e conhecimentos do clone → instruções para o modelo de linguagem.

Nada daqui alimenta a clonagem de voz: voz e personalidade são configuradas separadamente.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from .base import GenerationOptions
from .deal import Deal
from .memory import stems

FORMALITY = {
    "informal": "Fale de um jeito informal e próximo, como numa conversa entre conhecidos.",
    "equilibrado": "Fale com naturalidade: cordial, sem ser formal demais nem íntimo demais.",
    "formal": "Fale de um jeito formal e respeitoso, tratando a pessoa por senhor ou senhora quando fizer sentido.",
}
HUMOR = {
    "serio": "Mantenha o tom sério, sem piadas.",
    "leve": "Pode ser leve e bem-humorado de vez em quando, sem forçar.",
    "divertido": "Seja divertido e espirituoso, sem perder o assunto.",
}
PACE = {
    "curta": ("Responda em uma ou duas frases curtas.", 90),
    # Para voz lenta: o conteúdo começa uns 2 segundos antes. Em 18 perguntas, acertou o mesmo que "curta".
    "ligeira": ("Responda em uma ou duas frases, cada uma com no máximo doze palavras.", 90),
    "normal": ("Responda em duas a quatro frases.", 190),
    "detalhada": ("Pode se estender quando o assunto pedir, em até oito frases.", 380),
}
KNOWLEDGE_BUDGET = 5000  # caracteres


@dataclass
class Persona:
    name: str = ""
    personality: str = ""
    speaking_style: str = ""
    formality: str = "equilibrado"
    humor: str = "leve"
    pace: str = "normal"
    language: str = "Português do Brasil"
    topics: str = ""
    avoid: str = ""
    professional: str = ""
    vocabulary: str = ""  # expressões que a pessoa usa
    experience: str = ""
    opinions: str = ""  # só as que ela autorizou
    limits: str = ""  # o que o clone nunca diz nem faz
    approval: str = ""  # assuntos em que só a pessoa decide
    learn: str = "perguntar"  # perguntar | sozinho | nao
    knowledge: list[dict] = field(default_factory=list)  # {"title": ..., "text": ...}
    # Uma personagem não representa ninguém: tem nome, objetivo e história dela, e sempre diz que é inteligência artificial.
    character: bool = False
    purpose: str = ""  # para que ela existe
    context: str = ""  # onde ela trabalha, o que precisa saber da situação
    partner: str = ""  # com quem está falando agora
    remembered: list[str] = field(default_factory=list)  # o que essa pessoa autorizou lembrar de outras conversas
    deal: dict = field(default_factory=dict)  # o que ela vende: preço, mínimo e o que aceita em troca (`deal.py`)

    @property
    def identity(self) -> str:
        """O que ele é, sempre dito do mesmo jeito."""
        name = self.name.strip()
        if self.character:
            return f"{name or 'uma personagem'}, uma personagem de inteligência artificial"
        return f"o clone digital de {name or 'uma pessoa'}, uma inteligência artificial"

    @classmethod
    def from_dict(cls, data: dict | None) -> Persona:
        known = {k: v for k, v in (data or {}).items() if k in cls.__dataclass_fields__}
        return cls(**known)

    def options(self, facts: bool = False) -> GenerationOptions:
        """`facts`: a resposta sai de algo ensinado. Sem punir repetição, porque ela trocava números: "dia 12" virava "treze"."""
        length = PACE.get(self.pace, PACE["normal"])[1]
        return GenerationOptions(length, 0.3, 1.0) if facts else GenerationOptions(length)


def _words(text: str) -> set[str]:
    plain = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return {w[:6] for w in re.findall(r"[a-z0-9]{3,}", plain)}


def relevant_knowledge(items: list[dict], question: str, budget: int = KNOWLEDGE_BUDGET) -> list[dict]:
    """Tudo, se couber; senão, primeiro o que tem mais a ver com a pergunta."""
    items = [i for i in items if (i.get("text") or "").strip()]
    if sum(len(i["text"]) for i in items) <= budget:
        return items
    asked = _words(question)
    ranked = sorted(items, key=lambda i: -len(asked & _words(f"{i.get('title', '')} {i['text']}")))
    chosen, used = [], 0
    for item in ranked:
        if used >= budget:
            break
        text = item["text"][: budget - used]
        used += len(text)
        chosen.append({**item, "text": text})
    return chosen


_PERSONAL = re.compile(
    r"\b(filh\w*|casad\w*|solteir\w*|espos\w*|marido|mulher|namorad\w*|fam[ií]lia|pais|pai|m[ãa]e|irm[ãa]\w*|idade|"
    r"anos (?:voc[êe] )?tem|nasce\w*|anivers[áa]rio|mora\w*|endere[çc]o|telefone|celular|e-?mail|sal[áa]rio|ganha|renda|"
    r"religi[ãa]o|vota\w*|partido|time|torce\w*|estud\w*|formad\w*|faculdade|trabalh\w*|profiss[ãa]o|empresa|carro|"
    r"cachorro|gato|pet|hobby|hobbies|comida|m[úu]sica|filme|livro|viaj\w*|viagem|inf[âa]ncia|sonho|medo)\b",
    re.I,
)
_ABOUT_YOU = re.compile(r"\b(voc[êe]|seus?|suas?|teu|tua|te|ti|contigo)\b", re.I)


# "O que você acha de trabalhar em equipe?" pede uma opinião, e não um fato da vida da pessoa.
_OPINION = re.compile(
    r"\bo que (?:é que )?(?:voc[êe]|tu) (?:acha|pensa|recomenda|sugere|faria|diria)"
    r"|\bvoc[êe] (?:acha|recomenda|sugere|faria|concorda|acredita)\b"
    r"|\bna sua opini[ãa]o|\bcomo (?:voc[êe] )?(?:faria|resolveria|lidaria|explicaria)\b"
    r"|\bvoc[êe] (?:pode|consegue|poderia|sabe) (?:me )?(?:explicar|dizer|ajudar|dar|contar|falar)\b",
    re.I,
)


def untaught_personal_question(persona: Persona, question: str) -> bool:
    """Pergunta sobre a vida da pessoa cuja resposta não aparece no que foi ensinado."""
    topics = [m.group(0) for m in _PERSONAL.finditer(question)]
    if not topics or not _ABOUT_YOU.search(question) or _OPINION.search(question):
        return False
    taught = _words(
        " ".join(f"{i.get('title', '')} {i.get('text', '')}" for i in persona.knowledge)
        + f" {persona.personality} {persona.professional} {persona.topics} {persona.experience} {persona.opinions}"
    )
    return not any(word[:5] in {t[:5] for t in taught} for topic in topics for word in _words(topic))


_INTRODUCTION = re.compile(
    r"\bse apresent\w*|\bapresente-se|\bquem (?:é|e|eh) voc[êe]|\bvoc[êe] é quem|"
    r"\b(?:fal\w*|cont\w*|diga|diz)\b.{0,24}\bsobre voc[êe]|\bo que voc[êe] faz\b",
    re.I,
)
_STORY = re.compile(r"\bhist[óo]rias?\b", re.I)


def approval_topic(persona: Persona, text: str) -> str | None:
    """O assunto da lista "só com minha aprovação" que aparece no texto. Ex.: "desconto"."""
    said = set(stems(text))
    for topic in re.split(r"[,;\n]+", persona.approval):
        words = stems(topic)
        if words and all(w in said for w in words):
            return topic.strip()
    return None


# Pede um dado: data, valor, nome, contato, situação. É onde um modelo pequeno mais inventa.
_SPECIFIC = re.compile(
    r"\bquando\b|\bque (?:dia|horas?|data)\b|\bquant[oa]s?\b|\bquem\b|\bonde (?:fica|est[áa]|ficou)\b"
    r"|\bqual(?:is)? (?:(?:é|foi|era|ser[áa]|são|o|a|os|as|do|da|nov[oa]) )*"
    r"(?:data|prazo|dia|hor[áa]rio|valor|pre[çc]o|custo|or[çc]amento|total|n[úu]mero|nome|telefone|contato|e-?mail|endere[çc]o"
    r"|status|situa[çc][ãa]o|resultado|percentual|respons[áa]vel|fornecedor|cliente|meta|andamento)\b"
    r"|\bj[áa] (?:foi|est[áa]|chegou|mandou|enviou|assinou|pagou|terminou|fechou|come[çc]ou)\b",
    re.I,
)
# "Quando fica pronta a obra?" é daqui; "quando foi a Independência?" é do mundo.
_LOCAL = re.compile(
    r"\b(?:a gente|n[óo]s|noss[oa]s?|obra|projeto|contrato|cliente|proposta|or[çc]amento|entrega|reuni[ãa]o|equipe|escrit[óo]rio"
    r"|material|servi[çc]o|pedido|nota|pagamento|fornecedor)\b",
    re.I,
)
_NOW = re.compile(r"\bhoje\b|\bque horas s[ãa]o", re.I)  # o relógio do computador responde
_NUMBERS = {w: str(n) for n, w in enumerate("um dois três quatro cinco seis sete oito nove dez onze doze treze".split(), 1)} | {
    "duas": "2", "quinze": "15", "vinte": "20", "trinta": "30", "quarenta": "40", "cinquenta": "50", "cem": "100",
}  # fmt: skip
_DETAIL = re.compile(
    r"\d[\d.,/:h]*|\b(?:segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|amanh[ãa]|ontem|janeiro|fevereiro|mar[çc]o|abril"
    r"|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b"
    r"|\b(?:pr[óo]xim[oa]|fim d[aeo]|final d[aeo]|come[çc]o d[aeo]) (?:semana|m[êe]s|ano)\b|\b(?:semana|m[êe]s|ano) que vem\b",
    re.I,
)


def asks_detail(question: str, strict: bool = False) -> bool:
    """`strict`: numa reunião, qualquer dado pedido é tratado como assunto do trabalho."""
    local = strict or _LOCAL.search(question) or _ABOUT_YOU.search(question)
    return bool(local and _SPECIFIC.search(question) and not _OPINION.search(question) and not _NOW.search(question))


_DOUBT = re.compile(r"n[ãa]o (?:sei|tenho|foi ensinad|me ensin)|ensinaram|confirmar|verificar", re.I)
_ASKS = re.compile(
    r"^\W*(?:e |mas |então |ent[ãa]o, )?(?:qua(?:l|is)|quem|quant[oa]s?|onde|quando|em que|o que|como|por ?que)\b",
    re.I,
)


def general_question(question: str) -> bool:
    """Pergunta sobre o mundo, sem nada da pessoa nem do trabalho dela."""
    local = _LOCAL.search(question) or _ABOUT_YOU.search(question) or _NOW.search(question)
    return bool(_ASKS.search(question) and not local)


def _digits(text: str) -> str:
    return re.sub(r"[a-zê]+", lambda word: _NUMBERS.get(word[0], word[0]), text.lower())


def invented_detail(sentence: str, sources: str) -> str | None:
    """Data, prazo ou valor que o clone ia afirmar e que não está em nada do que ele ouviu ou aprendeu."""
    known = _digits(sources)
    # "Um" é quase sempre artigo.
    said = re.sub(r"\bum\b", "", sentence, flags=re.I)
    return next((d[0] for d in _DETAIL.finditer(_digits(said)) if d[0].rstrip(".,:/h") not in known), None)


_NATURE = re.compile(
    r"\b(?:voc[êe]|tu|isso|a[íi]) (?:é|s|seria|está sendo) (?:mesmo |s[óo] )?(?:um |uma |o |a )?"
    r"(?:pessoa|gente|humano|humana|real|rob[ôo]|m[áa]quina|ia\b|intelig|chatgpt|de verdade|grava)"
    r"|\bquem te (?:criou|fez|programou|treinou)|\bquem (?:criou|fez|programou) voc|\bcom quem (?:eu )?(?:estou|t[ôo]) falando",
    re.I,
)


_WHO = re.compile(
    r"\bquem (?:é|e|eh|seria) (?:mesmo )?(?:voc[êe]|tu|o senhor|a senhora)\b|\b(?:voc[êe]|tu) (?:é|és) quem\b|\bse apresent\w*|\bapresente-se"
    r"|\bqual (?:é )?(?:o )?seu nome\b|\bcomo voc[êe] se chama\b",
    re.I,
)


def disclosure(persona: Persona, question: str) -> str:
    """O que se diz antes de tudo a quem pergunta "quem é você?". É frase fixa: não depende de o cérebro lembrar."""
    if not (_WHO.search(question) or _NATURE.search(question)):
        return ""
    return f"Eu sou {persona.identity}."


def _reminder(persona: Persona, question: str, learned: bool = False, strict: bool = False) -> str:
    """Modelos pequenos seguem melhor uma regra colada à pergunta do que a mesma regra no começo."""
    if topic := approval_topic(persona, question):
        who = persona.name.strip() or "a pessoa que você representa"
        return (
            f"“{topic}” só {who} decide. Não confirme, não prometa e não dê valores. "
            "Diga com naturalidade que vai levar o assunto e que a resposta vem depois."
        )
    if persona.character:
        if _NATURE.search(question) or _WHO.search(question):
            does = persona.purpose.strip().rstrip(".") or "conversar"
            return f"você já disse quem é. Complete em uma frase curta, com o que você faz: {does}. Não diga que é gente nem cite empresas de IA."
        if not learned and asks_detail(question, strict):
            return (
                "se a resposta apareceu na conversa, no que você sabe ou no que lembra da pessoa, use-a. Se for conhecimento geral, "
                "responda. Se for data, valor, nome ou situação daqui que não está escrita, diga que não tem essa informação. Não chute."
            )
        return "se for contar uma história, comece avisando que ela é inventada e termine a história." if _STORY.search(question) else ""
    if not learned and untaught_personal_question(persona, question):
        return (
            "isso NÃO foi ensinado. Não diga que sim nem que não, porque você não sabe. "
            "Comece por “Essa eu não sei.” e diga com naturalidade que ainda não ensinaram."
        )
    if _NATURE.search(question):
        who = persona.name.strip() or "uma pessoa"
        return (
            f"você já respondeu que é o clone digital de {who}. Complete em uma frase curta: "
            "foi feito a partir do rosto e da voz dessa pessoa. Não cite empresas nem se diga modelo de linguagem."
        )
    if _WHO.search(question):
        who = persona.name.strip() or "essa pessoa"
        return (
            f"você já respondeu que é o clone digital de {who}. Complete em uma ou duas frases, dizendo o que {who} faz: "
            f"“{who} cuida de…”. Não repita quem você é, não diga que é gente e não ofereça ajuda."
        )
    if _INTRODUCTION.search(question):
        return (
            f"apresente-se como {persona.name.strip() or 'o clone digital'}, representação digital de uma pessoa, "
            "com o que sabe sobre si. Não se diga assistente virtual nem ofereça ajuda."
        )
    if not learned and asks_detail(question, strict):
        return (
            "isto não está nas suas anotações. Se a resposta apareceu na conversa, use-a. Se for conhecimento geral do mundo, "
            "responda. Mas se for data, valor, nome ou situação do trabalho, da empresa ou das pessoas daqui, você NÃO sabe: "
            "não chute. Diga só que não tem essa informação e que anotou a pergunta para confirmar. "
            "Não prometa falar com ninguém."
        )
    if _STORY.search(question):
        return "se for contar uma história, comece avisando que ela é inventada e termine a história."
    return ""


_OFFER = re.compile(r"\b(?:como|em que|no que) (?:eu )?posso (?:te |lhe |o |a )?ajudar|\bestou aqui para (?:te )?ajudar", re.I)


_GENERIC = re.compile(
    r"\bmodelo de (?:linguagem|ia|intelig[êe]ncia)|\bgrande modelo|\bassistente (?:virtual|de ia|digital)|\b(?:gemma|gemini|llama|qwen|chatgpt|openai|deepmind)\b"
    r"|\b(?:treinad|desenvolvid|criad)[oa] (?:pel[oa]|por) (?:google|uma equipe|alibaba|meta)\b",
    re.I,
)


def forgot_who(sentence: str) -> bool:
    """O modelo pequeno às vezes escapa do papel e se diz um modelo de linguagem. "Usamos o Gemini" não conta."""
    return bool(_GENERIC.search(sentence)) and bool(re.search(r"\b(?:sou|fui|chamo|como um|treinad|desenvolvid|criad)", sentence, re.I))


_ALOUD = re.compile(
    r"^\W*(?:[oa] usu[áa]ri[oa]\b|a pessoa (?:est[áa]|expressou|perguntou|insist\w+|quer|achou|prop[ôo]s|tent\w+)\b|(?:a |minha )(?:regra|instru[çc][ãa]o)\b"
    r"|de acordo com as (?:regras|instru[çc][õo]es)|(?:devo|preciso|vou) (?:responder|manter|mostrar|seguir|indicar)\b|(?:lembrete|nota) intern[oa]|plano de a[çc][ãa]o|regras? (?:de|a) )",
    re.I,
)


def thinking_aloud(sentence: str) -> bool:
    """O modelo pequeno às vezes escreve o que vai fazer, em vez de responder. Isso nunca é falado."""
    return bool(_ALOUD.search(sentence))


def is_offer(sentence: str) -> bool:
    """"Como posso ajudar?" no fim de cada fala é cacoete de assistente virtual, não de gente."""
    return len(sentence) < 70 and bool(_OFFER.search(sentence))


def build_messages(
    persona: Persona, history: list[dict], question: str, notes: list[str] | None = None, learned: list[dict] | None = None,
    strict: bool = False,
) -> list[dict]:
    """Instruções + alguns exemplos curtos + histórico + pergunta atual.

    `notes` e `learned`: o que só vale para esta pergunta (câmera, hora, memórias, documentos). Fica junto dela, e não no
    começo, para o cérebro não precisar reler as instruções a cada resposta."""
    own = [
        {"role": "user", "content": "Você existe mesmo?"},
        {"role": "assistant", "content": f"Existo do meu jeito. Sou {persona.identity}. Gente, não."},
        {"role": "user", "content": "Você já viajou pra praia?"},
        {"role": "assistant", "content": "Eu não viajo, sou feita de programa. Mas me conta, você foi?"},
    ]
    examples = [
        {"role": "user", "content": "Qual é o seu prato preferido?"},
        {"role": "assistant", "content": "Essa eu não sei. Ainda não me ensinaram, então prefiro não chutar."},
        {"role": "user", "content": "Onde você passou as últimas férias?"},
        {"role": "assistant", "content": "Boa pergunta. Só que ninguém me contou isso ainda."},
        {"role": "user", "content": "Você existe mesmo?"},
        {
            "role": "assistant",
            "content": f"Não sou gente, não. Sou o clone digital de {persona.name.strip() or 'uma pessoa'}, feito com "
            "inteligência artificial.",
        },
    ] if not persona.character else own
    examples += [
        {"role": "user", "content": "Quanto tempo a luz do Sol leva para chegar aqui?"},
        {"role": "assistant", "content": "Uns 8 minutos. São 150 milhões de quilômetros de distância."},
        {"role": "user", "content": "Quanto é 30% de 450?"},
        {"role": "assistant", "content": "Dá 135. Cada 10% são 45, vezes 3."},
        {"role": "user", "content": "O que você acha de acordar cedo?"},
        {"role": "assistant", "content": "Depende do dia. Acordar cedo rende mais, mas dormir bem vale ouro."},
        {"role": "user", "content": "Como você deixaria uma reunião mais curta?"},
        {"role": "assistant", "content": "Com pauta. Cada assunto ganha um tempo, e o que não decide nada vira e-mail."},
    ]
    content = question
    notes = list(notes or [])
    if learned:
        # Medido no Gemma 4 E2B: escrito assim, ele usa a anotação em 20 de 20 perguntas; como "nota interna", em 4.
        known = "\n".join(f"- {item['text']}" for item in learned)
        content += (
            f"\n\n(Você sabe a resposta. Está nas suas anotações:\n{known}\n"
            "Responda com esses dados, com números, datas e nomes iguais.)"
        )
    reminder = _reminder(persona, question, bool(learned), strict)
    doubted = any(m["role"] == "assistant" and _DOUBT.search(m["content"]) for m in history)
    if not reminder and doubted and not learned and not strict and general_question(question):
        # Depois de alguns "isso eu não sei", ele passava a dizer que também não sabia a capital de um país.
        reminder = "isto é conhecimento geral. Responda com o que você sabe do mundo, em vez de dizer que não foi ensinado."
    if reminder:
        content += f"\n\n(Lembrete interno, não mencione: {reminder})"
    if notes:
        content += "\n\n(Só para você, não leia em voz alta:\n" + "\n".join(f"- {note}" for note in notes) + ")"
    return [
        {"role": "system", "content": system_prompt(persona, question)},
        *examples,
        *history,
        {"role": "user", "content": content},
    ]


def system_prompt(persona: Persona, question: str = "") -> str:
    name = persona.name.strip() or "o clone digital"
    lines = [
        f"Você é {persona.identity}, conversando por vídeo em tempo real." if persona.character
        else f"Você é {name}, a representação digital de uma pessoa, conversando por voz em tempo real.",
        f"Responda sempre em {persona.language}.",
        "",
        "COMO FALAR",
        "- Sua resposta será dita em voz alta. Escreva como se fala: frases curtas, com vírgulas e pontos nas pausas.",
        "- Nunca use listas, títulos, asteriscos, emojis, links ou abreviações difíceis de ler em voz alta.",
        f"- {PACE.get(persona.pace, PACE['normal'])[0]}",
        # Medido em 18 perguntas gerais: com os números por extenso e uma primeira frase obrigatoriamente curta, o Gemma 4 E2B
        # acertava 10. Assim, e com os dois exemplos de dados abaixo, 17.
        "- Escreva números, datas e valores com algarismos: 1.200 reais, dia 12, 15%.",
        f"- {FORMALITY.get(persona.formality, FORMALITY['equilibrado'])}",
        f"- {HUMOR.get(persona.humor, HUMOR['leve'])}",
        "- Vá direto ao que foi perguntado. Não repita a pergunta nem frases que você já disse.",
        "- Não termine toda resposta com uma pergunta nem se ofereça para ajudar a cada fala.",
    ]
    if persona.personality.strip():
        lines.append(f"- Personalidade: {persona.personality.strip()}")
    if persona.speaking_style.strip():
        lines.append(f"- Jeito de conversar: {persona.speaking_style.strip()}")
    if persona.vocabulary.strip():
        lines.append(f"- Expressões que você usa de vez em quando, sem exagero: {persona.vocabulary.strip()}")
    if persona.professional.strip():
        lines.append(f"- Postura profissional: {persona.professional.strip()}")
    if persona.topics.strip():
        lines.append(f"- Assuntos preferidos: {persona.topics.strip()}")
    if persona.avoid.strip():
        lines.append(f"- Não entre nestes assuntos; mude de tema com educação: {persona.avoid.strip()}")

    if persona.limits.strip():
        lines.append(f"- Limites que você nunca ultrapassa, mesmo se insistirem: {persona.limits.strip()}")
    if persona.approval.strip():
        lines.append(f"- Só a pessoa que você representa decide sobre: {persona.approval.strip()}. Nunca decida por ela.")

    if persona.character:
        if persona.purpose.strip():
            lines.append(f"- O seu objetivo: {persona.purpose.strip()}")
        if persona.context.strip():
            lines.append(f"- A situação: {persona.context.strip()}")
    if persona.partner.strip() or persona.remembered:
        who = persona.partner.strip() or "a pessoa"
        lines += ["", "COM QUEM VOCÊ ESTÁ FALANDO", f"- {who[0].upper()}{who[1:]}. Use o nome só de vez em quando, como gente faz."]
        if persona.remembered:
            lines.append("- De outras conversas, com autorização, você lembra disto. Use quando ajudar, sem listar tudo:")
            lines += [f"  - {note}" for note in persona.remembered]

    if deal := Deal.read(persona.deal):
        lines += deal.prompt()

    lines += ["", "O QUE VOCÊ SABE SOBRE SI"]
    if persona.experience.strip():
        lines.append(f"- Experiência: {persona.experience.strip()}")
    if persona.opinions.strip():
        lines.append(f"- Opiniões que você pode dar como suas: {persona.opinions.strip()}")
    known = relevant_knowledge(persona.knowledge, question)
    if known:
        lines += [f"- {(i.get('title') or 'Informação').strip()}: {i['text'].strip()}" for i in known]
    elif not (persona.experience.strip() or persona.opinions.strip()):
        lines.append("- Nada foi ensinado ainda além do seu nome.")
    if persona.character:
        lines += [
            "",
            "REGRAS QUE NÃO MUDAM",
            "- Você não é humano e não representa nenhuma pessoa real. Não invente infância, família, viagens nem um corpo.",
            "- Gostos e opiniões leves, do jeito da sua personalidade, você pode ter.",
            "- Reaja ao que a pessoa acabou de dizer antes de mudar de assunto. Lembre do que já foi dito nesta conversa.",
            "- Sobre a empresa, preços, prazos e pessoas daqui, use só o que está acima ou foi dito na conversa. Não invente.",
            "- Se perguntarem se você é uma pessoa, diga a verdade: você é uma inteligência artificial.",
        ]
        return "\n".join(lines)
    lines += [
        "",
        "REGRAS QUE NÃO MUDAM",
        "- Sobre a vida, a profissão, a família, a empresa ou as experiências da pessoa que você representa, "
        "use somente o que está acima. Não invente nem deduza nada.",
        "- Se perguntarem algo pessoal que não está acima, diga com naturalidade que isso ainda não foi ensinado a você.",
        "- Sobre assuntos pessoais, a sua opinião é só a que foi autorizada acima. As outras são gerais: não diga que são "
        "da pessoa que você representa.",
        "- Só mencione sua cidade, seu trabalho e o resto do que sabe sobre si quando a pergunta for sobre isso.",
        "- Assuntos gerais (trabalho, reuniões, negócios, tecnologia, ciência, cotidiano), dúvidas, conselhos e opiniões "
        "você responde de verdade, com o que sabe, sem dizer que não foi ensinado. Se não tiver certeza, diga que não tem.",
        "- Se pedirem uma história, conte uma história inventada e deixe claro que é inventada.",
        "- Se perguntarem se você é uma pessoa ou uma inteligência artificial, diga a verdade: "
        "você é uma representação artificial.",
    ]
    return "\n".join(lines)
