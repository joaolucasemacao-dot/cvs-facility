"""Memória de longo prazo do clone: o que a pessoa ensinou, o que ele percebeu nas conversas e os documentos dela.

Tudo fica em arquivos do perfil, neste computador. O que ele percebe sozinho entra como sugestão e só passa a valer
depois que a pessoa aprova (a não ser que ela escolha o contrário).

A busca é por palavras (BM25 com o começo de cada palavra), sem outro modelo de IA na memória. Ela não entende
sinônimos: "preço" não encontra "valor". Em troca, leva menos de um milésimo de segundo.
"""
from __future__ import annotations

import json
import math
import os
import re
import threading
import time
import unicodedata
import uuid
import zipfile
from collections import Counter
from pathlib import Path

KINDS = {
    "fato": "Fato", "opiniao": "Opinião", "preferencia": "Preferência", "pessoa": "Pessoa",
    "decisao": "Decisão", "tarefa": "Tarefa", "correcao": "Correção",
}  # fmt: skip
MAX_ITEMS = 2000
CHUNK = 420  # caracteres por trecho de documento: cabe numa pergunta sem atrasar a resposta
DOCUMENT_TYPES = (".txt", ".md", ".docx", ".pdf")

_COMMON = set(
    "a o e as os um uma uns umas de do da dos das em no na nos nas por pelo pela para pra pro com sem que se mas ou eu tu ele "
    "ela nos vos eles elas voce voces meu minha meus minhas seu sua seus suas esse essa isso este esta isto aquele aquela "
    "aquilo ser sou era foi sao esta estao estou estava ter tem tenho tinha vai vou vamos ir fazer faz faco qual quais "
    "quem quando onde como porque quanto quanta quantos quantas mais menos muito muita ja nao sim ai la aqui entao tambem so "
    "ate sobre entre depois antes the me te lhe pode posso poderia gente coisa sabe saber dizer fala falar disse acha ha "
    "voces todo toda tudo nada algum alguma bem bom boa dia oi ola favor explica explique conta conte "
    "fica ficou ficar ficaram marcou marcar marcada marcado marcaram combinou combinada combinado combinamos definida definido "
    "lembra lembrar lembre falou falei falamos falaram mesmo hora horas sera quer quero queria preciso previsto prevista".split()
)


def stems(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return [w[:6] for w in re.findall(r"[a-z0-9]{2,}", plain) if w not in _COMMON]


def split(text: str, size: int = CHUNK) -> list[str]:
    """Trechos que terminam no fim de uma frase ou de um parágrafo."""
    pieces = [p.strip() for p in re.split(r"(?<=[.!?;:])\s+|\n+", text) if p.strip()]
    chunks: list[str] = []
    for piece in pieces:
        while len(piece) > size:
            cut = piece.rfind(" ", 0, size)
            cut = cut if cut > size // 2 else size
            chunks.append(piece[:cut])
            piece = piece[cut:].strip()
        if chunks and len(chunks[-1]) + len(piece) + 1 <= size:
            chunks[-1] += f" {piece}"
        else:
            chunks.append(piece)
    return chunks


def read_document(path: Path, name: str) -> str:
    """Texto de um documento. PDF escaneado (só imagem) não tem texto para ler, e o erro diz isso."""
    kind = Path(name).suffix.lower()
    if kind in (".txt", ".md"):
        raw = path.read_bytes()
        try:
            return raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            return raw.decode("cp1252", "replace")
    if kind == ".docx":
        try:
            with zipfile.ZipFile(path) as package:
                info = package.getinfo("word/document.xml")
                if info.file_size > 40_000_000:
                    raise ValueError("documento grande demais")
                xml = package.read(info).decode("utf-8")
        except (zipfile.BadZipFile, KeyError) as error:
            raise ValueError("o arquivo do Word está danificado") from error
        import html

        xml = re.sub(r"</w:p>|<w:br[^>]*/>", "\n", xml)
        return html.unescape(re.sub(r"<[^>]+>", "", xml))
    if kind == ".pdf":
        import pypdf

        try:
            pages = pypdf.PdfReader(str(path)).pages
            text = "\n".join(page.extract_text() or "" for page in list(pages)[:400])
        except Exception as error:  # noqa: BLE001 - PDFs estragados falham de muitas maneiras
            raise ValueError("não consegui ler este PDF") from error
        if len(text.strip()) < 20:
            raise ValueError("este PDF só tem imagens; exporte uma versão com texto")
        return text
    raise ValueError("use um arquivo .txt, .md, .docx ou .pdf")


class Index:
    """Busca por palavras em uma lista de trechos: {"text": ..., "about": palavras a mais que também valem}."""

    def __init__(self, entries: list[dict]):
        self.entries = entries
        self.counts = [Counter(stems(f"{e['text']} {e.get('about', '')}")) for e in entries]
        seen = Counter(word for count in self.counts for word in count)
        self.weights = {w: math.log(1 + (len(entries) - n + 0.5) / (n + 0.5)) for w, n in seen.items()}
        self.average = (sum(c.total() for c in self.counts) / len(entries) if entries else 0) or 1.0

    def search(self, question: str, budget: int = 900, most: int = 4) -> list[dict]:
        """O que tem a ver com a pergunta, do mais ao menos parecido, sem passar de `budget` caracteres."""
        asked = set(stems(question))
        if not self.entries or not asked:
            return []
        # Quem pergunta pelo telefone da Maria não quer o de outra pessoa: o nome citado precisa estar no trecho.
        names = {w for word in re.findall(r"(?<=[\wà-ú,] )[A-ZÀ-Ú][\wà-ú]+", question) for w in stems(word)}
        rare = math.log(1 + len(self.entries) + 0.5)  # peso de uma palavra que não está em lugar nenhum
        total = sum(self.weights.get(w, rare) for w in asked)
        scored = []
        for entry, count in zip(self.entries, self.counts, strict=True):
            common = asked & count.keys()
            if not common or (names and not names & common) or sum(self.weights[w] for w in common) < 0.3 * total:
                continue
            length = 1.2 * (0.25 + 0.75 * count.total() / self.average)
            scored.append((sum(self.weights[w] * count[w] * 2.2 / (count[w] + length) for w in common), entry))
        found, used = [], 0
        for _, entry in sorted(scored, key=lambda s: -s[0])[:most]:
            if used + len(entry["text"]) > budget and found:
                break
            found.append(entry)
            used += len(entry["text"])
        return found


class Memory:
    def __init__(self, folder: Path):
        self.path = folder / "memoria.json"
        self._lock = threading.RLock()
        self._data = {"items": [], "documents": [], "questions": []}
        if self.path.exists():
            self._data |= json.loads(self.path.read_text(encoding="utf-8"))
        self._index: Index | None = None

    def _save(self) -> None:
        self._index = None
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_name(self.path.name + ".tmp")
        temporary.write_text(json.dumps(self._data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(temporary, self.path)

    def clear(self) -> None:
        with self._lock:
            self._data = {"items": [], "documents": [], "questions": []}
            self._index = None
            self.path.unlink(missing_ok=True)

    def view(self) -> dict:
        with self._lock:
            documents = [
                {"id": d["id"], "name": d["name"], "at": d["at"], "parts": len(d["chunks"])} for d in self._data["documents"]
            ]
            return {"items": list(self._data["items"]), "documents": documents, "questions": list(self._data["questions"])}

    # ── o que ele sabe ──────────────────────────────────────────────────

    def add(self, text: str, kind: str = "fato", source: str = "ensinado", approved: bool = True) -> dict | None:
        """Guarda uma informação. O que já se sabe não entra duas vezes."""
        text = " ".join(text.split())[:600]
        words = set(stems(text))
        if not words:
            return None
        with self._lock:
            for item in self._data["items"]:
                known = set(stems(item["text"]))
                if len(words & known) >= 0.85 * max(len(words), len(known)):
                    return None
            item = {
                "id": uuid.uuid4().hex[:10], "text": text, "kind": kind if kind in KINDS else "fato",
                "source": source, "at": time.time(), "approved": approved,
            }  # fmt: skip
            self._data["items"] = [*self._data["items"], item][-MAX_ITEMS:]
            self._save()
            return item

    def change(self, item_id: str, **values) -> bool:
        with self._lock:
            for item in self._data["items"]:
                if item["id"] == item_id:
                    item.update({k: v for k, v in values.items() if v is not None})
                    self._save()
                    return True
            return False

    def forget(self, item_id: str) -> bool:
        """Apaga uma informação, um documento ou uma pergunta."""
        with self._lock:
            before = sum(map(len, self._data.values()))
            for part in self._data:
                self._data[part] = [i for i in self._data[part] if i["id"] != item_id]
            if sum(map(len, self._data.values())) == before:
                return False
            self._save()
            return True

    def add_document(self, name: str, text: str) -> dict:
        chunks = split(re.sub(r"[ \t]+", " ", text))[:3000]
        if not chunks:
            raise ValueError("o documento está vazio")
        with self._lock:
            self._data["documents"] = [d for d in self._data["documents"] if d["name"] != name]
            document = {"id": uuid.uuid4().hex[:10], "name": name, "at": time.time(), "chunks": chunks}
            self._data["documents"].append(document)
            self._save()
            return {"id": document["id"], "name": name, "at": document["at"], "parts": len(chunks)}

    def wonder(self, question: str) -> None:
        """Uma pergunta que ele não soube responder, para a pessoa ensinar depois."""
        question = " ".join(question.split())[:300]
        words = set(stems(question))
        with self._lock:
            for known in self._data["questions"]:
                if words == set(stems(known["text"])):
                    known["times"] += 1
                    self._save()
                    return
            if words:
                entry = {"id": uuid.uuid4().hex[:10], "text": question, "at": time.time(), "times": 1}
                self._data["questions"] = [*self._data["questions"], entry][-100:]
                self._save()

    def search(self, question: str, budget: int = 900, most: int = 4) -> list[dict]:
        with self._lock:
            if self._index is None:
                entries = [{"text": i["text"], "from": KINDS[i["kind"]]} for i in self._data["items"] if i["approved"]]
                entries += [
                    {"text": c, "from": d["name"], "about": d["name"]} for d in self._data["documents"] for c in d["chunks"]
                ]
                self._index = Index(entries)
            index = self._index
        return index.search(question, budget, most)


# ── aprender com as conversas ───────────────────────────────────────────

LEARN_SCHEMA = {
    "type": "object",
    "properties": {
        "memorias": {
            "type": "array",
            "maxItems": 6,
            "items": {
                "type": "object",
                "properties": {
                    "tipo": {"type": "string", "enum": ["fato", "opiniao", "preferencia", "pessoa", "decisao", "tarefa"]},
                    "texto": {"type": "string", "maxLength": 220},
                },
                "required": ["tipo", "texto"],
            },
        }
    },
    "required": ["memorias"],
}


def learn_messages(lines: list[str]) -> list[dict]:
    return [
        {
            "role": "system",
            "content": (
                "Você lê falas de uma conversa e anota só o que vale lembrar no futuro: fatos, opiniões, preferências, "
                "pessoas citadas, decisões e tarefas. Use apenas o que foi dito, com nomes, números e datas iguais. "
                "Escreva cada anotação como uma frase completa em português. Ignore cumprimentos, perguntas e conversa fiada. "
                "Se não houver nada importante, devolva a lista vazia. Responda em JSON."
            ),
        },
        {"role": "user", "content": "Falas:\n" + "\n".join(f"- {line}" for line in lines)},
    ]


def grounded(note: str, said: str, share: float = 0.6) -> bool:
    """A anotação usa as palavras que foram ditas? Números precisam aparecer todos. Barra o que o modelo inventou."""
    words, heard = set(stems(note)), set(stems(said))
    if not words:
        return False
    if any(w.isdigit() and w not in heard for w in words):
        return False
    return len(words & heard) >= share * len(words)


def parse_notes(answer: str, said: str) -> list[tuple[str, str]]:
    try:
        notes = json.loads(answer)["memorias"]
    except (ValueError, KeyError, TypeError):
        return []
    found = [(n["tipo"], n["texto"].strip()) for n in notes if grounded(n.get("texto", ""), said)]
    return [(kind, text) for kind, text in found if not text.endswith("?")]


# ── pedidos que ele cumpre de verdade ───────────────────────────────────

_NOTE = re.compile(
    r"\b(?:anot[ae]r?|registr[ae]r?|marqu[ae] a[íi]|me lembr[ae]|n[ãa]o (?:se )?esque[çc]a(?: de)?)\b[\s,:]*(?:a[íi][\s,:]*)?"
    r"(?:que |de |para mim |pra mim |isso[\s,:]*)*(?P<what>.{6,})",
    re.I,
)
_CLOCK = re.compile(
    r"\bque horas (?:s[ãa]o|tem)|\bque dia (?:é|da semana é) hoje|\bdia da semana\b|\bhoje\b|\bamanh[ãa]\b|\bontem\b"
    r"|\bem que (?:dia|m[êe]s|ano) (?:a gente est|estamos)",
    re.I,
)
DAYS = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"]
MONTHS = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()


def note_request(text: str) -> str | None:
    """"Anota aí que a entrega é sexta" → "a entrega é sexta"."""
    found = _NOTE.search(text)
    return found["what"].strip(" .!?") if found and not text.strip().endswith("?") else None


def clock_note(text: str, now: float | None = None) -> str | None:
    if not _CLOCK.search(text):
        return None
    t = time.localtime(now)
    return f"Agora são {t.tm_hour}h{t.tm_min:02d} de {DAYS[t.tm_wday]}, {t.tm_mday} de {MONTHS[t.tm_mon - 1]} de {t.tm_year}."
