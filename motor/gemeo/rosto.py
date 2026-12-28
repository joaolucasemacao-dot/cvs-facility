"""O rosto do clone, desenhado no servidor quadro a quadro.

O celular recebe só o vídeo pronto. Os trechos e as bocas foram feitos uma única vez, na criação do clone
(`dhs_avatar/mouths.py`), a partir da gravação da própria pessoa; aqui eles são escolhidos e encaixados.
Enquanto o clone fala, a cabeça e os olhos acompanham a força da voz (`dhs_avatar/lips.py`); enquanto ouve, respondem ao
que a pessoa diz (`dhs_avatar/manners.py`). O sorriso é o que a pessoa gravou. Nada é sorteado para parecer vivo.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from dhs_avatar.lips import decode
from dhs_avatar.manners import SMILING
from dhs_avatar.mouths import VERSION
from dhs_avatar.portrait import MOUTH_OF_SMILE

TROCA = 7  # quadros para passar de um trecho ao outro
ADIANTE = 1
MALHA = 8  # o movimento da cabeça é calculado de 8 em 8 pontos e completado entre eles
# Com o gesto no máximo: inclinação em radianos; o resto em alturas de rosto.
INCLINA, DESCE, VIRA, FUNDO, SOBRANCELHA = 0.07, 0.036, 0.026, 0.032, 0.02
CANTO, ESTICA, AFLITA = 0.024, 0.015, 0.02  # os cantos da boca no sorriso; o meio da testa na preocupação

# Rostos sem as expressões desenhadas:
TRISTE = (0.0, -0.5)  # a boca de quem ouve algo ruim: tira o sorriso que havia na gravação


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
        if dados.get("version") != VERSION:
            raise ValueError("Este clone foi criado em uma versão anterior do rosto. Refaça a criação para conversar com ele.")
        self.fps, self.largura, self.altura = dados["fps"], dados["width"], dados["height"]
        folha = cv2.imread(str(pasta / "mouths.webp"), cv2.IMREAD_UNCHANGED)
        if folha is None or folha.shape[2] != 4:
            raise ValueError("as imagens da boca não abriram")
        boca = dados["mouth"]
        self._aberturas, self._larguras = boca["open"], boca["wide"]
        self._por_vista = len(self._aberturas) * len(self._larguras)
        self._cantos, self._cabeca = dados["at"], dados["head"]
        a, w = boca["height"], boca["width"]
        self._folha = []
        for i in range(self._por_vista * len(self._cantos)):
            y, x = i // boca["columns"] * a, i % boca["columns"] * w
            self._folha.append(folha[y : y + a, x : x + w, :3].copy())
            if i % self._por_vista == 0:  # a borda é a mesma para todas as bocas de uma posição da cabeça
                alfa = folha[y : y + a, x : x + w, 3:].astype(np.float32) / 255
                self._alfas = [*getattr(self, "_alfas", []), alfa]
        olhos = dados.get("eyes")
        self._olhos = []
        if olhos and (figura := cv2.imread(str(pasta / "eyes.webp"), cv2.IMREAD_UNCHANGED)) is not None:
            a, w = olhos["height"], olhos["width"]
            for i in range(olhos["count"]):
                y, x = i // olhos["columns"] * a, i % olhos["columns"] * w
                peca = figura[y : y + a, x : x + w].astype(np.float32)
                peca[..., :3] *= peca[..., 3:] / 255
                peca[..., 3] /= 255
                self._olhos.append(peca)
            self._lugar_dos_olhos = np.array([[1, 0, olhos["at"][0]], [0, 1, olhos["at"][1]], [0, 0, 1.0]])
        self._expressoes = self._mapas = None
        if (onde := dados.get("expressions")) and (folha := cv2.imread(str(pasta / "expressions.png"))) is not None:
            n = onde["side"]
            medida = (folha.astype(np.float32) - 128) / 127 * np.array([onde["shade"], onde["reach"], onde["reach"]], np.float32)
            self._expressoes = onde
            self._mapas = [medida[:, i * n : (i + 1) * n].copy() for i in range(folha.shape[1] // n)]
        self._olho, self._palpebra = 0, 0.0  # o desenho nos olhos e quanto ele aparece
        self._gesto: list[list[int]] = []  # o corpo de quem escuta; o último quadro fica
        self._passo = 0
        self.trechos = {
            nome: Trecho(pasta / f"{nome}.mp4", t["frames"], t["meet"]) for nome, t in dados["clips"].items()
        }  # fmt: skip
        self.reacoes = dados.get("reactions") or {}
        self.atual = "falando" if self.reacoes else "ouvindo"
        self.posicao = 0
        self._indo: tuple[str, int, int] | None = None  # trecho, quadro, quantos já passaram
        self._reacao: str | None = None
        self._calado = 10**6
        self.mostrada = np.zeros(2)  # abertura e largura da boca
        self.gesto = np.zeros(5)  # cabeça: desce, inclina, vira; sobrancelha: sobe; boca: sorri
        self._presenca = 0.0
        self._pesos = [float(i == 0) for i in range(len(self._cantos))]

    def gesticular(self, quadros: list[list[int]]) -> None:
        self._gesto, self._passo = quadros, 0

    def reagir(self, nome: str, quadros: list[list[int]] = ()) -> bool:
        """O sorriso que a pessoa gravou, e o gesto que vai com ele. Sem ele na gravação, só o gesto (`quadros`)."""
        if quadros and nome in self.reacoes:
            quadros = [[*q[:4], round(q[4] * 0.55), q[5]] for q in quadros]
        if quadros:
            self.gesticular(quadros)
        if nome in self.reacoes and self._reacao is None and self._indo is None and self._presenca == 0:
            self._reacao = nome
            return True
        return False

    def quadro(self, boca: int | None, gesto: list[int] | None = None, aparte: bool = False) -> np.ndarray:
        """O próximo quadro em BGR. `boca` e `gesto` como em `LipStream`; None quando o clone está calado.
        `aparte`: é só um "aham", e o corpo continua escutando."""
        falando = boca is not None and boca >= 0
        if falando and not aparte:
            self._gesto = []
        elif self._gesto:
            gesto = self._gesto[min(self._passo, len(self._gesto) - 1)]
            self._passo += 1
        olho = gesto[5] if gesto and self._olhos else 0
        olho = 0 if olho == SMILING and self._mapas else olho  # o mapa do sorriso já aperta os olhos
        self._olho = olho or self._olho
        self._palpebra = _suave(self._palpebra, float(bool(olho)), 0.5 if olho else 0.34)
        self._calado = 0 if falando else self._calado + 1
        self._escolher(falando)
        triste = not falando and not self._mapas and bool(gesto) and gesto[4] < -30
        # Num sorriso largo os dentes aparecem: é uma das bocas desenhadas, levada para cima pelo mapa.
        ri = min(1.0, max(0.0, (self.gesto[4] - 0.35) / 0.5)) if self._mapas and not falando else 0.0
        alvo_da_boca = np.array(TRISTE) if triste else np.array(MOUTH_OF_SMILE) * ri
        self.mostrada = np.array(decode(boca)) if falando else alvo_da_boca + (self.mostrada - alvo_da_boca) * 0.55
        # Entre uma frase e outra a cabeça volta ao lugar devagar, sem tranco.
        alvo = np.array(gesto[:5], float) / 100 if gesto else np.zeros(5)
        self.gesto += (alvo - self.gesto) * (0.5 if gesto else 0.12)
        self._presenca = _suave(self._presenca, float(falando or triste or ri > 0), 1 / 3 if falando else 1 / 8)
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
        if self._palpebra:
            self._por_olhos(imagem, trecho.quadros[indice % trecho.total][1:7])
        if not self._presenca:
            return self._mover(imagem, trecho.quadros[indice % trecho.total][1:7])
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
            base = i * self._por_vista
            peca = self._boca(base) * self._alfas[i]
            peca = np.dstack([peca, self._alfas[i]])
            camada = cv2.warpAffine(peca, m, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR) * peso
            tinta = camada if tinta is None else tinta + camada
        tinta *= self._presenca
        area = imagem[y0:y1, x0:x1].astype(np.float32)
        area *= 1 - tinta[..., 3:]
        area += tinta[..., :3]
        imagem[y0:y1, x0:x1] = np.clip(area, 0, 255).astype(np.uint8)
        return self._mover(imagem, encaixes[:6])

    def _por_olhos(self, imagem: np.ndarray, encaixe: list[float]) -> None:
        """As pálpebras e o olhar por cima dos da gravação, no lugar em que a cabeça está neste quadro."""
        peca = self._olhos[self._olho - 1]
        a, w = peca.shape[:2]
        m = np.array(encaixe, np.float64).reshape(2, 3) @ self._lugar_dos_olhos
        pontas = np.array([[0, 0, 1], [w, 0, 1], [0, a, 1], [w, a, 1]]) @ m.T
        x0, y0 = np.maximum(np.floor(pontas.min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(pontas.max(0)).astype(int), [self.largura, self.altura])
        if x1 <= x0 or y1 <= y0:
            return
        m[:, 2] -= [x0, y0]
        tinta = cv2.warpAffine(peca, m, (int(x1 - x0), int(y1 - y0)), flags=cv2.INTER_LINEAR) * self._palpebra
        area = imagem[y0:y1, x0:x1].astype(np.float32) * (1 - tinta[..., 3:]) + tinta[..., :3]
        imagem[y0:y1, x0:x1] = np.clip(area, 0, 255).astype(np.uint8)

    def _boca(self, base: int) -> np.ndarray:
        """A boca na posição exata, entre as quatro vizinhas da folha."""
        n = len(self._larguras)
        linha = float(np.interp(self.mostrada[0], self._aberturas, range(len(self._aberturas))))
        coluna = float(np.interp(self.mostrada[1], self._larguras, range(n)))
        a, c = min(int(linha), len(self._aberturas) - 2), min(int(coluna), n - 2)
        lado = lambda k: cv2.addWeighted(  # noqa: E731
            self._folha[base + k * n + c], 1 - (coluna - c), self._folha[base + k * n + c + 1], coluna - c, 0
        )
        return cv2.addWeighted(lado(a), 1 - (linha - a), lado(a + 1), linha - a, 0, dtype=cv2.CV_32F)

    # ── cabeça ──────────────────────────────────────────────────────────

    def _mover(self, imagem: np.ndarray, encaixe: list[float]) -> np.ndarray:
        """Inclina e desloca a cabeça em torno do pescoço. O corpo e o fundo ficam; no meio, a imagem cede aos poucos."""
        if np.abs(self.gesto).max() < 0.02:
            return imagem
        desce, inclina, vira, sobe, ri = self.gesto
        c, tamanho = self._cabeca, self._cabeca["size"]
        m = np.array(encaixe, np.float64).reshape(2, 3)
        volta = cv2.invertAffineTransform(m)
        alcance = 1.25 * tamanho * np.sqrt(abs(np.linalg.det(m[:, :2])))
        meio = m[:, :2] @ c["center"] + m[:, 2]
        x0, y0 = np.maximum((meio - alcance) // MALHA * MALHA, 0).astype(int)
        x1, y1 = min(self.largura, int(meio[0] + alcance)), min(self.altura, int(meio[1] + alcance))
        xs, ys = np.meshgrid(np.arange(x0, x1 + MALHA, MALHA), np.arange(y0, y1 + MALHA, MALHA))
        ponto = np.stack([xs, ys], -1) @ volta[:, :2].T + volta[:, 2]
        d = lambda onde, largo, alto: (((ponto - onde) / tamanho / [largo, alto]) ** 2).sum(-1)  # noqa: E731
        longe = np.sqrt(d(c["center"], 0.62, 0.68))
        peso = np.clip((1.75 - longe) / 0.75, 0, 1)
        peso = (peso * peso * (3 - 2 * peso))[..., None]
        frente = np.exp(-d(c["nose"], 0.3, 0.36))[..., None]
        testa = np.exp(-d(c["brows"], 0.34, 0.09))[..., None]
        giro = (ponto - c["neck"]) @ np.array([[0, 1], [-1, 0]]) * INCLINA * inclina
        anda = peso * (giro + tamanho * np.array([VIRA * vira, DESCE * desce]))
        anda = anda + tamanho * frente * [FUNDO * vira, FUNDO * desce]
        if self._mapas:
            return self._exprimir(imagem, (x0, y0, x1, y1), m, ponto - anda, ri, sobe)
        anda = anda - tamanho * testa * [0, SOBRANCELHA * max(0, sobe)]
        lados = [np.exp(-d(canto, 0.11, 0.1))[..., None] for canto in c["corners"]]
        for lado, canto in zip((-1, 1), lados, strict=True):
            anda = anda + tamanho * ri * (1 if ri > 0 else 0.7) * canto * [ESTICA * lado, -CANTO]
        if ri < 0:
            anda = anda + tamanho * ri * np.exp(-d(c["brows"], 0.13, 0.07))[..., None] * [0, AFLITA]
        mapa = np.stack([xs, ys], -1) - [x0, y0] - anda @ m[:, :2].T
        amplia = np.array([[MALHA, 0, 0], [0, MALHA, 0]], np.float64)
        mapa = cv2.warpAffine(mapa.astype(np.float32), amplia, (x1 - x0, y1 - y0), borderMode=cv2.BORDER_REPLICATE)
        area = imagem[y0:y1, x0:x1]
        imagem[y0:y1, x0:x1] = cv2.remap(area, mapa, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return imagem

    def _exprimir(self, imagem: np.ndarray, area: tuple, m: np.ndarray, ponto: np.ndarray, ri: float, sobe: float) -> np.ndarray:
        """A pele anda e escurece como no rosto que a rede desenhou, com a força deste instante. `ponto`: de onde vem cada
        nó da malha, no rosto parado, já descontado o movimento da cabeça."""
        x0, y0, x1, y1 = area
        soma = None
        for mapa, forca in zip(self._mapas, (ri, sobe, -ri, -sobe), strict=True):
            if forca > 0.02:
                soma = mapa * float(forca) if soma is None else cv2.scaleAdd(mapa, float(forca), soma)
        amplia = np.array([[MALHA, 0, 0], [0, MALHA, 0]], np.float64)
        tamanho = (x1 - x0, y1 - y0)
        cresce = lambda q: cv2.warpAffine(q.astype(np.float32), amplia, tamanho, borderMode=cv2.BORDER_REPLICATE)  # noqa: E731
        luz = None
        if soma is not None:
            onde = ((ponto - self._expressoes["at"]) / self._expressoes["step"] - 0.5).astype(np.float32)
            medida = cv2.remap(soma, onde, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
            ponto = ponto - medida[..., [2, 1]]
            luz = cv2.remap(soma[..., 0], cresce(onde), None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT) + 1
        origem = cresce(ponto @ m[:, :2].T + m[:, 2] - [x0, y0])
        pele = cv2.remap(imagem[y0:y1, x0:x1], origem, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        if luz is not None:
            pele = cv2.multiply(pele, cv2.merge([luz, luz, luz]), dtype=cv2.CV_8U)
        imagem[y0:y1, x0:x1] = pele
        return imagem
