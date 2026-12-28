"""O rosto do clone, desenhado no servidor quadro a quadro.

O celular recebe só o vídeo pronto. O trecho, o recorte da pessoa, o fundo e as bocas foram feitos uma única vez, na
criação do clone (`dhs_avatar/mouths.py`), a partir da gravação da própria pessoa; aqui eles são encaixados.
Enquanto o clone fala, a cabeça e os olhos acompanham a força da voz (`dhs_avatar/lips.py`); enquanto ouve, respondem ao
que a pessoa diz (`dhs_avatar/manners.py`). O tronco vai atrás da cabeça e o peito respira. Nada é sorteado para parecer vivo.
A mesma conta roda no navegador do estúdio (`frontend/src/lib/head.ts`).
"""
from __future__ import annotations

import json
from math import ceil
from pathlib import Path

import cv2
import numpy as np

from dhs_avatar.lips import decode
from dhs_avatar.manners import SMILING
from dhs_avatar.mouths import VERSION
from dhs_avatar.portrait import MOUTH_OF_SMILE

MALHA = 8  # o movimento da cabeça é calculado de 8 em 8 pontos e completado entre eles
# Com o gesto no máximo: inclinação em radianos; o resto em alturas de rosto.
INCLINA, DESCE, VIRA, FUNDO, SOBRANCELHA = 0.07, 0.036, 0.026, 0.032, 0.02
CANTO, ESTICA, AFLITA = 0.024, 0.015, 0.02  # os cantos da boca no sorriso; o meio da testa na preocupação
PENDE, RESPIRA, APROXIMA = 0.15, 0.014, 0.045  # o tronco: para o lado, o ar no peito e para a frente
# Pressa de cada parte: cabeça para baixo, para o lado, giro, sobrancelha e sorriso; e a do tronco.
PRESSA, TRONCO, INSPIRA = np.array([13.0, 7, 8, 11, 7]), 2.6, 0.4
# Ninguém fica imóvel: a cabeça de quem está sentado balança um grau ou menos, devagar, em volta do lugar dela.
BALANCO = np.array([[0.05, 0.13, 0.31], [0.08, 0.09, 0.23], [0.09, 0.07, 0.19]])

BOCA_ANTIGA = 5  # a boca desenhada à mão, de antes de ela ser medida em gente falando: segue valendo até a pessoa refazer
SEM_F = 4  # os clones criados antes da boca do "f" continuam conversando; refazer a criação dá a boca nova a eles

# Rostos sem as expressões desenhadas:
TRISTE = (0.0, -0.5, 0.0)  # a boca de quem ouve algo ruim: tira o sorriso que havia na gravação


def _suave(valor: float, alvo: float, passo: float) -> float:
    return min(alvo, valor + passo) if valor < alvo else max(alvo, valor - passo)


def _degrau(valor, de: float, ate: float):
    parte = np.clip((valor - de) / (ate - de), 0, 1)
    return parte * parte * (3 - 2 * parte)


def _balanco(tempo: float) -> np.ndarray:
    k, volta = np.arange(3), 2 * np.pi * tempo
    onda = lambda v: 0.65 * np.sin(BALANCO[:, 1] * v + k) + 0.35 * np.sin(BALANCO[:, 2] * v + 2 * k)  # noqa: E731
    return np.append(BALANCO[:, 0] * (onda(volta) - onda(0) * np.exp(-tempo)), [0, 0])


class Corpo:
    """Dá peso ao corpo: nada muda de lugar de uma vez, e o tronco vai atrás da cabeça, mais devagar."""

    def __init__(self):
        self.pose, self._ritmo = np.zeros(5), np.zeros(5)  # cabeça: desce, inclina, vira; sobrancelha: sobe; boca: sorri
        self.tronco, self._deriva = np.zeros(2), np.zeros(2)  # pende, aproxima
        self.ar = self._folego = self._tempo = 0.0

    def andar(self, alvo: np.ndarray, falando: bool, segundos: float) -> None:
        vezes = ceil(segundos / 0.02)
        parte = segundos / vezes
        for _ in range(vezes):
            self._tempo += parte
            self._ritmo += (PRESSA**2 * (alvo + _balanco(self._tempo) - self.pose) - 2 * PRESSA * self._ritmo) * parte
            self.pose = self.pose + self._ritmo * parte
            desce, inclina, vira = self.pose[:3]
            la = np.array([0.5 * inclina + 0.45 * vira, 0.7 * desce])
            self._deriva += (TRONCO**2 * (la - self.tronco) - 2 * TRONCO * self._deriva) * parte
            self.tronco = self.tronco + self._deriva * parte
            # Quem fala puxa o ar depressa e o solta devagar, junto com a voz.
            passo = (0.75 if self._folego < INSPIRA else 0.13) if falando else 0.25
            self._folego = (self._folego + parte * passo) % 1
        onde = self._folego / INSPIRA if self._folego < INSPIRA else 1 - (self._folego - INSPIRA) / (1 - INSPIRA)
        self.ar = float(_degrau(onde, 0, 1))


class Trecho:
    """Um pedaço da gravação, que vai e volta. Fica comprimido na memória: 500 quadros abertos seriam 700 MB por clone."""

    def __init__(self, video: Path, quadros: list, altura: int):
        self.quadros, self.total = quadros, len(quadros)
        self.faixa = (0, 10**6)  # as colunas em que a pessoa aparece: fora delas só há fundo
        self.unicos = self.total // 2 + 1  # o resto é a volta dos mesmos quadros
        leitor, self._jpeg, self._recorte = cv2.VideoCapture(str(video)), [], []
        usadas, miudos = 0, []
        while len(self._jpeg) < self.unicos:
            ok, imagem = leitor.read()
            if not ok:
                break
            miudos.append(cv2.resize(cv2.cvtColor(imagem[:altura], cv2.COLOR_BGR2GRAY), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
            self._jpeg.append(cv2.imencode(".jpg", imagem[:altura], [cv2.IMWRITE_JPEG_QUALITY, 94])[1])
            if len(imagem) > altura:  # embaixo da pessoa vem o recorte dela, em meia resolução
                recorte = imagem[altura:, : imagem.shape[1] // 2, 1]
                self._recorte.append(cv2.imencode(".jpg", recorte, [cv2.IMWRITE_JPEG_QUALITY, 95])[1])
                usadas = np.maximum(usadas, recorte.max(0))
        leitor.release()
        if self._recorte and len(onde := np.flatnonzero(usadas > 5)):
            self.faixa = (int(onde[0]) * 2, int(onde[-1]) * 2 + 2)
        if len(self._jpeg) < 2:
            raise ValueError(f"trecho vazio: {video.name}")
        self.miudos = miudos  # só para achar os momentos calmos; `Passeio` os solta

    def _unico(self, indice: int) -> int:
        indice %= self.total
        return max(0, min(len(self._jpeg) - 1, self.total - indice)) if indice >= len(self._jpeg) else indice

    def imagem(self, indice: int) -> np.ndarray:
        return cv2.imdecode(self._jpeg[self._unico(indice)], cv2.IMREAD_COLOR)

    def recorte(self, indice: int) -> np.ndarray:
        return cv2.imdecode(self._recorte[self._unico(indice)], cv2.IMREAD_GRAYSCALE)


class Passeio:
    """Por onde a gravação anda. Indo e voltando sempre inteira, ela repetiria as mesmas piscadas a cada 20 segundos, como um
    GIF. Aqui ela muda de sentido em momentos calmos, em que a pessoa está quase parada e de olhos abertos: a emenda não se
    vê, e a distância entre uma piscada e outra não forma um padrão. As piscadas e o olhar continuam sendo os da pessoa."""

    CALMO, LONGE = 0.4, 10  # parte dos quadros que serve; distância mínima de uma piscada, em quadros
    PISCA = (2.4, 8.0)  # segundos entre duas piscadas de quem conversa
    ANDA = 1.6  # segundos, no mínimo, entre duas mudanças de sentido
    AUREA = 0.6180339887

    def __init__(self, muda: np.ndarray, abertos: np.ndarray | None, fps: float):
        """`muda`: quanto a imagem anda de cada quadro para o seguinte. `abertos`: o contraste dos olhos em cada quadro."""
        self.fim, self.fps, self.onde, self.sentido = len(muda), fps, 0, 1
        self._andou, self._vez = 0, 0
        perto = np.maximum(np.append(muda, muda[-1]), np.append(muda[0], muda))
        self.calmos = perto <= np.quantile(perto, self.CALMO)
        fechados = abertos < 0.925 * np.median(abertos) if abertos is not None else np.zeros(self.fim + 1, bool)
        self.piscadas = np.flatnonzero(fechados)
        for i in self.piscadas:
            self.calmos[max(0, i - self.LONGE) : i + self.LONGE + 1] = False
        self._desde = 0  # quadros desde a última piscada
        self._sortear()

    def _sortear(self) -> None:
        """Quando deve vir a próxima piscada. A sequência da razão áurea se espalha por igual e nunca volta ao começo."""
        self._vez += 1
        parte = (self._vez * self.AUREA) % 1
        self._alvo = (self.PISCA[0] + (self.PISCA[1] - self.PISCA[0]) * parte**1.4) * self.fps

    def _ate_piscar(self, sentido: int) -> float:
        frente = self.piscadas[self.piscadas > self.onde] - self.onde if sentido > 0 else self.onde - self.piscadas[self.piscadas < self.onde]
        if len(frente):
            return float(frente.min())
        beirada = self.fim - self.onde if sentido > 0 else self.onde  # chega ao fim da gravação e volta
        volta = np.abs(self.piscadas - (self.fim if sentido > 0 else 0))
        return float(beirada + volta.min()) if len(volta) else 0.0

    def andar(self) -> int:
        aqui = self.onde
        self._andou += 1
        self._desde += 1
        if aqui in self.piscadas:
            if self._desde > 5:
                self._sortear()
            self._desde = 0
        if self.calmos[aqui] and self._andou >= self.ANDA * self.fps:
            segue, volta = (abs(self._desde + self._ate_piscar(s) - self._alvo) for s in (self.sentido, -self.sentido))
            if volta < segue or not len(self.piscadas):
                self.sentido, self._andou = -self.sentido, 0
                if not len(self.piscadas):
                    self._sortear()
                    self._andou = -round(self._alvo)
        if not 0 <= self.onde + self.sentido <= self.fim:
            self.sentido = -self.sentido
        self.onde += self.sentido if self.fim else 0
        return aqui


class Rosto:
    def __init__(self, pasta: Path):
        dados = json.loads((pasta / "live.json").read_text(encoding="utf-8"))
        versao = dados.get("version")
        if versao not in (VERSION, BOCA_ANTIGA, SEM_F):
            raise ValueError("Este clone foi criado em uma versão anterior do rosto. Refaça a criação para conversar com ele.")
        self.fps, self.largura, self.altura = dados["fps"], dados["width"], dados["height"]
        folha = cv2.imread(str(pasta / "mouths.webp"), cv2.IMREAD_UNCHANGED)
        if folha is None or folha.shape[2] != 4:
            raise ValueError("as imagens da boca não abriram")
        boca = dados["mouth"]
        self._aberturas, self._larguras = boca["open"], boca["wide"]
        self._tem_f = versao != SEM_F  # a última fileira é a do "f"
        self._por_vista = (len(self._aberturas) + self._tem_f) * len(self._larguras)
        self._cantos, self._cabeca = dados["at"], dados["head"]
        self.centro = round(float(self._cabeca["center"][0]) / dados["width"], 3)  # onde está o rosto, de 0 a 1: a tela em pé corta em volta dele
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
        self._olho = 0  # o desenho nos olhos; 0 é o da gravação
        self._gesto: list[list[int]] = []  # o corpo de quem escuta; o último quadro fica
        self._passo = 0
        self._fundo = None
        if dados.get("layers"):
            self._fundo = cv2.imread(str(pasta / "backdrop.webp"))
        self.trecho = Trecho(pasta / "falando.mp4", dados["clips"]["falando"]["frames"], self.altura)
        self.passeio, self.trecho.miudos = self._ler_o_trecho(olhos if self._olhos else None), []
        self.posicao = self.passeio.andar()
        self.corpo = Corpo()
        self.mostrada = np.zeros(3)  # abertura, largura e lábio preso nos dentes
        self._presenca = 0.0
        self._pesos = [float(i == 0) for i in range(len(self._cantos))]

    def _ler_o_trecho(self, olhos: dict | None) -> Passeio:
        """Onde a pessoa está quieta e onde ela pisca. Com a pálpebra fechada, a região dos olhos perde o contraste."""
        miudos = self.trecho.miudos
        muda = np.array([cv2.absdiff(a[::2, ::2], b[::2, ::2]).mean() for a, b in zip(miudos, miudos[1:], strict=False)])
        abertos = None
        if olhos:
            meio, medida, abertos = np.diag([0.5, 0.5]), (olhos["width"] // 2, olhos["height"] // 2), []
            for miudo, (_, *encaixes) in zip(miudos, self.trecho.quadros, strict=False):
                m = np.array(encaixes[:6], np.float64).reshape(2, 3) @ self._lugar_dos_olhos
                m = np.column_stack([meio @ m[:, :2] * 2, meio @ m[:, 2]])
                abertos.append(cv2.warpAffine(miudo, m, medida, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP).std())
            abertos = np.array(abertos)
        return Passeio(muda, abertos, self.fps)

    @property
    def gesto(self) -> np.ndarray:
        return self.corpo.pose

    def gesticular(self, quadros: list[list[int]]) -> None:
        self._gesto, self._passo = quadros, 0

    def quadro(self, boca: int | None, gesto: list[int] | None = None, aparte: bool = False) -> np.ndarray:
        """O próximo quadro em BGR. `boca` e `gesto` como em `LipStream`; None quando o clone está calado.
        `aparte`: é só um "entendi", e o corpo continua escutando."""
        falando = boca is not None and boca >= 0
        if falando and not aparte:
            self._gesto = []
        elif self._gesto:
            gesto = self._gesto[min(self._passo, len(self._gesto) - 1)]
            self._passo += 1
        olho = gesto[5] if gesto and self._olhos else 0
        # O mapa do sorriso já aperta os olhos. A troca é de uma vez, como o olho faz: dois olhares misturados são um borrão.
        self._olho = 0 if olho == SMILING and self._mapas else olho
        triste = not falando and not self._mapas and bool(gesto) and gesto[4] < -30
        # Num sorriso largo os dentes aparecem: é uma das bocas desenhadas, levada para cima pelo mapa.
        ri = min(1.0, max(0.0, (self.gesto[4] - 0.35) / 0.5)) if self._mapas and not falando else 0.0
        alvo_da_boca = np.array(TRISTE) if triste else np.array([*MOUTH_OF_SMILE, 0.0]) * ri
        self.mostrada = np.array(decode(boca)) if falando else alvo_da_boca + (self.mostrada - alvo_da_boca) * 0.55
        alvo = np.array(gesto[:5], float) / 100 if gesto else np.zeros(5)
        self.corpo.andar(alvo, falando and not aparte, 1 / self.fps)
        self._presenca = _suave(self._presenca, float(falando or triste or ri > 0), 1 / 3 if falando else 1 / 8)
        imagem = self.trecho.imagem(self.posicao)
        vista, *encaixes = self.trecho.quadros[self.posicao]
        if self._olho:
            self._por_olhos(imagem, encaixes[:6])
        if self._presenca:
            self._por_boca(imagem, vista, encaixes)
        imagem = self._mover(imagem, encaixes[:6])
        self.posicao = self.passeio.andar()
        return imagem

    # ── encaixe da boca ─────────────────────────────────────────────────

    def _por_boca(self, imagem: np.ndarray, vista: int, encaixes: list[float]) -> None:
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
            return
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
        tinta = cv2.warpAffine(peca, m, (int(x1 - x0), int(y1 - y0)), flags=cv2.INTER_LINEAR)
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
        solta = cv2.addWeighted(lado(a), 1 - (linha - a), lado(a + 1), linha - a, 0, dtype=cv2.CV_32F)
        if not self._tem_f or not (presa := float(self.mostrada[2])):
            return solta
        return cv2.addWeighted(solta, 1 - presa, lado(len(self._aberturas)), presa, 0, dtype=cv2.CV_32F)

    # ── corpo ───────────────────────────────────────────────────────────

    def _mover(self, imagem: np.ndarray, encaixe: list[float]) -> np.ndarray:
        """A cabeça gira em torno do pescoço, que leva o movimento aos ombros; o tronco pende e respira. O fundo não se mexe.
        Num rosto antigo, sem o recorte, a imagem em volta teria de ceder: ali o movimento é bem menor."""
        c, tamanho, solto = self._cabeca, self._cabeca["size"], self._fundo is not None
        if not solto and np.abs(self.gesto).max() < 0.02:
            return imagem
        desce, inclina, vira, sobe, ri = self.gesto
        m = np.array(encaixe, np.float64).reshape(2, 3)
        volta = cv2.invertAffineTransform(m)
        x0, x1 = self.trecho.faixa  # com folga para o quanto ela se move
        x0, x1 = max(0, int(x0 - 0.2 * tamanho)) // MALHA * MALHA, min(self.largura, int(x1 + 0.2 * tamanho))
        largo, longo = -(-(x1 - x0) // MALHA), -(-self.altura // MALHA)
        # Cada nó fica no meio do seu quadrado de 8 por 8, que é onde `cv2.resize` o espera, e sobra um em cada beirada.
        xs, ys = (np.arange(-1, n + 1) * MALHA + MALHA / 2 - 0.5 for n in (largo, longo))
        xs, ys = np.meshgrid(xs + x0, ys)
        area = (x0, x1)
        tela = np.stack([xs, ys], -1).astype(np.float64)
        ponto = tela @ volta[:, :2].T + volta[:, 2]
        d = lambda onde, largo, alto: (((ponto - onde) / tamanho / [largo, alto]) ** 2).sum(-1)  # noqa: E731
        if solto:
            peso = 1 - _degrau((ponto[..., 1] - c["center"][1]) / tamanho, 0.42, 1.1)
        else:
            peso = 0.4 * _degrau(1.75 - np.sqrt(d(c["center"], 0.62, 0.68)), 0, 0.75)
        giro = (ponto - c["neck"]) @ np.array([[0, 1], [-1, 0]]) * INCLINA * inclina
        anda = peso[..., None] * (giro + tamanho * np.array([VIRA * vira, DESCE * desce]))
        anda += tamanho * np.exp(-d(c["nose"], 0.3, 0.36))[..., None] * [FUNDO * vira, FUNDO * desce]
        if solto:
            alto = 1 - ys / self.altura
            pende, aproxima = self.corpo.tronco
            anda[..., 0] += PENDE * tamanho * pende * alto + APROXIMA * aproxima * (ponto[..., 0] - c["center"][0])
            anda[..., 1] += APROXIMA * aproxima * (ys - self.altura) - RESPIRA * tamanho * self.corpo.ar * _degrau(alto, 0, 0.25)
        luz = None
        if self._mapas:
            anda, luz = self._exprimir(ponto, anda, ri, sobe, area)
        else:
            anda -= tamanho * np.exp(-d(c["brows"], 0.34, 0.09))[..., None] * [0, SOBRANCELHA * max(0, sobe)]
            for lado, canto in zip((-1, 1), c["corners"], strict=True):
                anda += tamanho * ri * (1 if ri > 0 else 0.7) * np.exp(-d(canto, 0.11, 0.1))[..., None] * [ESTICA * lado, -CANTO]
            if ri < 0:
                anda += tamanho * ri * np.exp(-d(c["brows"], 0.13, 0.07))[..., None] * [0, AFLITA]
        origem = self._crescer(tela - anda @ m[:, :2].T, area)
        if not solto:
            pele = cv2.remap(imagem, origem, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            imagem[:, x0:x1] = self._iluminar(pele, luz)
            return imagem
        recorte = cv2.resize(self.trecho.recorte(self.posicao), (self.largura, self.altura), interpolation=cv2.INTER_LINEAR)
        junto = cv2.remap(cv2.merge([imagem, recorte]), origem, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        pele = self._iluminar(cv2.cvtColor(junto, cv2.COLOR_BGRA2BGR), luz)
        forma = cv2.extractChannel(junto, 3).astype(np.float32) * (1 / 245) - 5 / 245
        forma = cv2.min(cv2.max(forma, 0.0), 1.0)
        pronta = self._fundo.copy()
        pronta[:, x0:x1] = cv2.blendLinear(pele, self._fundo[:, x0:x1], forma, 1 - forma)
        return pronta

    def _crescer(self, malha: np.ndarray, area: tuple[int, int]) -> np.ndarray:
        """Da malha para um valor por ponto. A primeira e a última fileira só servem de apoio, e saem."""
        inteira = (malha.shape[1] * MALHA, malha.shape[0] * MALHA)
        grande = cv2.resize(malha.astype(np.float32), inteira, interpolation=cv2.INTER_LINEAR)
        return grande[MALHA : MALHA + self.altura, MALHA : MALHA + area[1] - area[0]]

    def _iluminar(self, pele: np.ndarray, luz: tuple | None) -> np.ndarray:
        if luz is not None:
            forca, (x0, y0, x1, y1) = luz
            pele[y0:y1, x0:x1] = cv2.multiply(pele[y0:y1, x0:x1], cv2.merge([forca] * 3), dtype=cv2.CV_8U)
        return pele

    def _exprimir(self, ponto: np.ndarray, anda: np.ndarray, ri: float, sobe: float, area: tuple[int, int]) -> tuple[np.ndarray, tuple | None]:
        """A pele anda e escurece como no rosto que a rede desenhou, com a força deste instante e já no lugar em que a
        cabeça está. Devolve o movimento somado e a luz, com a área em que ela vale."""
        soma = None
        for mapa, forca in zip(self._mapas, (ri, sobe, -ri, -sobe), strict=True):
            if forca > 0.02:
                soma = mapa * float(forca) if soma is None else cv2.scaleAdd(mapa, float(forca), soma)
        if soma is None:
            return anda, None
        onde = ((ponto - anda - self._expressoes["at"]) / self._expressoes["step"] - 0.5).astype(np.float32)
        medida = cv2.remap(soma, onde, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        dentro = np.argwhere(((onde > 0) & (onde < self._expressoes["side"] - 1)).all(-1))
        if not len(dentro):
            return anda, None
        (a, b), (c, d) = np.maximum(dentro.min(0), 1), dentro.max(0) + 1
        y0, x0 = (a - 1) * MALHA, (b - 1) * MALHA
        fino = self._crescer(onde[a - 1 : c + 1, b - 1 : d + 1], (0, min((d - b) * MALHA, area[1] - area[0] - x0)))
        fino = fino[: min((c - a) * MALHA, self.altura - y0)]
        luz = cv2.remap(soma[..., 0], fino, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT) + 1
        x1, y1 = x0 + luz.shape[1], y0 + luz.shape[0]
        return anda + medida[..., [2, 1]], (luz, (x0, y0, x1, y1))
