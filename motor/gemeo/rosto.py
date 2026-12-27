"""O rosto do clone, desenhado no servidor quadro a quadro.

O celular recebe só o vídeo pronto. Os trechos e as bocas foram feitos uma única vez, na criação do clone
(`dhs_avatar/mouths.py`), a partir da gravação da própria pessoa; aqui eles são escolhidos e encaixados.
Os gestos (aceno, sorriso, piscadas) são sempre os que a pessoa fez: nada é sorteado para parecer vivo.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

TROCA = 7  # quadros para passar de um trecho ao outro
ADIANTE = 1


def _suave(valor: float, alvo: float, passo: float) -> float:
    return min(alvo, valor + passo) if valor < alvo else max(alvo, valor - passo)


class Trecho:
    """Um pedaço da gravação, que vai e volta. Fica comprimido na memória: 500 quadros abertos seriam 700 MB por clone."""

    def __init__(self, video: Path, quadros: list, encontro: list[int]):
        self.quadros, self.encontro = quadros, encontro
        self.total = len(quadros)
        self.unicos = self.total // 2 + 1  # o resto é a volta dos mesmos quadros
        leitor, self._jpeg = cv2.VideoCapture(str(video)), []
        while len(self._jpeg) < self.unicos:
            ok, imagem = leitor.read()
            if not ok:
                break
            self._jpeg.append(cv2.imencode(".jpg", imagem, [cv2.IMWRITE_JPEG_QUALITY, 94])[1])
        leitor.release()
        if len(self._jpeg) < 2:
            raise ValueError(f"trecho vazio: {video.name}")

    def imagem(self, indice: int) -> np.ndarray:
        indice %= self.total
        if indice >= len(self._jpeg):
            indice = max(0, min(len(self._jpeg) - 1, self.total - indice))
        return cv2.imdecode(self._jpeg[indice], cv2.IMREAD_COLOR)


class Rosto:
    def __init__(self, pasta: Path):
        dados = json.loads((pasta / "live.json").read_text(encoding="utf-8"))
        self.fps, self.largura, self.altura = dados["fps"], dados["width"], dados["height"]
        self.descanso = dados["rest"]
        folha = cv2.imread(str(pasta / "mouths.webp"), cv2.IMREAD_UNCHANGED)
        if folha is None or folha.shape[2] != 4:
            raise ValueError("as imagens da boca não abriram")
        boca = dados["mouth"]
        self.bocas = boca["count"]
        self._cantos = dados["at"]
        a, w = boca["height"], boca["width"]
        # Cor já multiplicada pela transparência: a borda não ganha um halo escuro ao ser girada.
        self._folha = []
        for i in range(self.bocas * len(self._cantos)):
            y, x = i // boca["columns"] * a, i % boca["columns"] * w
            peca = folha[y : y + a, x : x + w].astype(np.float32)
            alfa = peca[..., 3:] / 255
            self._folha.append(np.dstack([peca[..., :3] * alfa, alfa]).astype(np.float32))
        self.trechos = {
            nome: Trecho(pasta / f"{nome}.mp4", t["frames"], t["meet"]) for nome, t in dados["clips"].items()
        }  # fmt: skip
        self.reacoes = dados.get("reactions") or {}
        self.atual = "falando" if self.reacoes else "ouvindo"
        self.posicao = 0
        self._indo: tuple[str, int, int] | None = None  # trecho, quadro, quantos já passaram
        self._reacao: str | None = None
        self._calado = 10**6
        self.mostrada = self._antes = self.descanso
        self._presenca = 0.0
        self._pesos = [float(i == 0) for i in range(len(self._cantos))]

    def reagir(self, nome: str) -> bool:
        """`sorriso` ou `aceno`, se a pessoa fez isso ao gravar."""
        if nome in self.reacoes and self._reacao is None and self._indo is None and self._presenca == 0:
            self._reacao = nome
            return True
        return False

    def quadro(self, boca: int | None) -> np.ndarray:
        """O próximo quadro em BGR. `boca`: índice, ou None quando o clone está calado."""
        falando = boca is not None and 0 <= boca < self.bocas
        self._calado = 0 if falando else self._calado + 1
        self._escolher(falando)
        self._antes, self.mostrada = self.mostrada, boca if falando else self.descanso
        self._presenca = _suave(self._presenca, float(falando), 1 / 3 if falando else 1 / 8)
        imagem = self._pintar(self.atual, self.posicao)
        if self._indo:
            nome, indice, passados = self._indo
            parte = (passados + 1) / TROCA
            parte = parte * parte * (3 - 2 * parte)
            imagem = cv2.addWeighted(imagem, 1 - parte, self._pintar(nome, indice), parte, 0)
            if passados + 1 >= TROCA:
                self.atual, self.posicao, self._indo = nome, indice, None
            else:
                self._indo = (nome, (indice + 1) % self.trechos[nome].total, passados + 1)
        self.posicao = (self.posicao + 1) % self.trechos[self.atual].total
        return imagem

    # ── escolha do trecho ───────────────────────────────────────────────

    def _escolher(self, falando: bool) -> None:
        if self._indo:
            return
        if self.reacoes:
            if self._reacao and self.atual == "ouvindo" and (falando or self.posicao >= self.reacoes[self._reacao]["to"] - ADIANTE):
                self._reacao = None
            alvo = "ouvindo" if self._reacao and not falando else "falando"
        else:
            alvo = "falando" if self._calado < 2.2 * self.fps else "ouvindo"
        if alvo == self.atual:
            return
        encontro = self.reacoes[self._reacao]["meet"] if alvo == "ouvindo" and self._reacao else self.trechos[self.atual].encontro
        self._indo = (alvo, encontro[(self.posicao + ADIANTE) % len(encontro)] % self.trechos[alvo].total, 0)

    # ── encaixe da boca ─────────────────────────────────────────────────

    def _pintar(self, nome: str, indice: int) -> np.ndarray:
        trecho = self.trechos[nome]
        imagem = trecho.imagem(indice)
        if not self._presenca:
            return imagem
        vista, *encaixes = trecho.quadros[indice % trecho.total]
        self._pesos = [_suave(p, float(i == vista), 0.25) for i, p in enumerate(self._pesos)]
        soma = sum(self._pesos) or 1.0
        partes = [(i, p / soma) for i, p in enumerate(self._pesos) if p > 0]
        cantos = []
        for i, _ in partes:
            m = np.array(encaixes[i * 6 : i * 6 + 6], np.float64).reshape(2, 3)
            m = m @ np.array([[1, 0, self._cantos[i][0]], [0, 1, self._cantos[i][1]], [0, 0, 1.0]])
            cantos.append(m)
        a, w = self._folha[0].shape[:2]
        pontas = np.concatenate([(np.array([[0, 0, 1], [w, 0, 1], [0, a, 1], [w, a, 1]]) @ m.T) for m in cantos])
        x0, y0 = np.maximum(np.floor(pontas.min(0)).astype(int), 0)
        x1 = min(self.largura, int(np.ceil(pontas[:, 0].max())))
        y1 = min(self.altura, int(np.ceil(pontas[:, 1].max())))
        if x1 <= x0 or y1 <= y0:
            return imagem
        tinta = None
        for (i, peso), m in zip(partes, cantos, strict=True):
            m = m.copy()
            m[:, 2] -= [x0, y0]
            base = i * self.bocas
            peca = self._folha[base + self.mostrada]
            if self._antes != self.mostrada:  # meio caminho no quadro da troca: a boca desliza em vez de saltar
                peca = cv2.addWeighted(peca, 0.65, self._folha[base + self._antes], 0.35, 0)
            camada = cv2.warpAffine(peca, m, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR) * peso
            tinta = camada if tinta is None else tinta + camada
        tinta *= self._presenca
        area = imagem[y0:y1, x0:x1].astype(np.float32)
        area *= 1 - tinta[..., 3:]
        area += tinta[..., :3]
        imagem[y0:y1, x0:x1] = np.clip(area, 0, 255).astype(np.uint8)
        return imagem
