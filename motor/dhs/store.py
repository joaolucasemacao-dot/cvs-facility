"""Perfil do clone em disco. Tudo o que identifica a pessoa fica em `profiles/<id>/`."""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
from pathlib import Path

PROFILE_ID = re.compile(r"^[a-z0-9-]{1,40}$")

EMPTY = {
    "id": "",
    "name": "",
    "created_at": None,
    "consent": None,
    "face": {
        "status": "aguardando", "progress": 0.0, "detail": "", "error": None, "report": None, "avatar": None, "live": None,
    },
    "voice": {"status": "aguardando", "progress": 0.0, "detail": "", "error": None, "takes": [], "clone": None},
    "persona": {},
    "speech": {},
    "performance": "auto",
}


def atomic_write(path: Path, text: str) -> None:
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(text, encoding="utf-8")
    os.replace(temporary, path)


class ProfileStore:
    """Uma pessoa por instalação (`meu-clone`). A pasta por perfil já permite ter outras no futuro."""

    def __init__(self, root: Path, profile_id: str = "meu-clone"):
        if not PROFILE_ID.match(profile_id):
            raise ValueError("identificador de perfil inválido")
        self.root = root
        self.id = profile_id
        self.root.mkdir(parents=True, exist_ok=True)
        self._restrict(self.root)
        self._lock = threading.RLock()
        self._data = self._load()
        self._recover()

    @staticmethod
    def _restrict(path: Path) -> None:
        """Só o dono da conta lê os arquivos (no Windows, o instalador faz isso com icacls)."""
        if os.name != "nt":
            path.chmod(0o700)

    @property
    def dir(self) -> Path:
        return self.root / self.id

    @property
    def face_dir(self) -> Path:
        return self.dir / "face"

    @property
    def voice_dir(self) -> Path:
        return self.dir / "voice"

    def _load(self) -> dict:
        path = self.dir / "profile.json"
        data = json.loads(json.dumps(EMPTY)) | {"id": self.id}
        if path.exists():
            saved = json.loads(path.read_text(encoding="utf-8"))
            for key, value in saved.items():
                data[key] = data[key] | value if isinstance(data.get(key), dict) and isinstance(value, dict) else value
        return data

    def _recover(self) -> None:
        """Processos não sobrevivem ao fechamento do app: nunca deixar um "processando" falso."""
        face = self._data["face"]
        if face["status"] == "criando" and face["avatar"] and not face["live"]:
            face["status"] = "concluido"  # a gravação já foi aceita; só as bocas continuam de onde pararam
        if (face["live"] or {}).get("status") != "pronto":
            face["live"] = None  # o estúdio prepara de novo ao abrir
        for part in ("face", "voice"):
            if self._data[part]["status"] in {"validando", "processando", "criando", "gravando"}:
                self._data[part].update(
                    status="falha", error="O processamento foi interrompido quando o estúdio fechou. Tente novamente."
                )

    @property
    def data(self) -> dict:
        with self._lock:
            return json.loads(json.dumps(self._data))

    def update(self, part: str | None = None, **values) -> dict:
        with self._lock:
            (self._data[part] if part else self._data).update(values)
            self._save()
            return self.data

    def progress(self, part: str, **values) -> None:
        """Atualização frequente: fica só em memória."""
        with self._lock:
            self._data[part].update(values)

    def _save(self) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        self._restrict(self.dir)
        atomic_write(self.dir / "profile.json", json.dumps(self._data, ensure_ascii=False, indent=2))

    def give_consent(self, name: str) -> dict:
        with self._lock:
            self._data["name"] = name
            self._data["created_at"] = self._data["created_at"] or time.time()
            self._data["consent"] = {"name": name, "accepted_at": time.time(), "voice_verified": False}
            if name and not self._data["persona"].get("name"):
                self._data["persona"]["name"] = name.split()[0]
            self._save()
            return self.data

    def delete(self, part: str) -> dict:
        """Apaga de verdade os arquivos do rosto, da voz ou do perfil inteiro."""
        with self._lock:
            if part == "face":
                self._wipe(self.face_dir)
                self._data["face"] = json.loads(json.dumps(EMPTY["face"]))
            elif part == "voice":
                self._wipe(self.voice_dir)
                self._data["voice"] = json.loads(json.dumps(EMPTY["voice"]))
                if self._data["consent"]:
                    self._data["consent"]["voice_verified"] = False
            elif part == "all":
                self._wipe(self.dir)
                self._data = json.loads(json.dumps(EMPTY)) | {"id": self.id}
                return self.data
            else:
                raise ValueError(part)
            self._save()
            return self.data

    @staticmethod
    def _wipe(path: Path) -> None:
        if path.exists():
            # No Windows, um processo encerrado pode segurar o arquivo por alguns instantes.
            for attempt in range(6):
                try:
                    shutil.rmtree(path)
                    return
                except OSError:
                    if attempt == 5:
                        raise
                    time.sleep(0.5)
