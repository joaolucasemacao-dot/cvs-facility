"""O retrato de onde o rosto gerado nasce: a pessoa num estúdio escuro, bem enquadrada, no melhor instante da gravação.

O gerador continua o que vê. Um retrato tremido, de olho meio fechado ou com a sala ao fundo estraga a conversa inteira; por isso
a escolha do quadro vale mais do que qualquer ajuste depois.
"""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

LADO = 512
ARQUIVO = "estudio.png"


def fundo(lado: int = LADO, semente: int = 3) -> np.ndarray:
    """Carvão quase preto, um pouco mais claro atrás da cabeça, com o grão de uma câmera (sem ele, o vídeo faz faixas)."""
    y, x = np.mgrid[0:lado, 0:lado].astype(np.float32) / lado
    longe = np.hypot((x - 0.5) / 0.75, (y - 0.38) / 0.8)
    luz = 13 + 21 * np.exp(-((longe / 0.55) ** 2))
    grao = np.random.default_rng(semente).normal(0, 1.1, (lado, lado, 1)).astype(np.float32)
    return np.clip(luz[..., None] * np.array([1.05, 1.0, 0.97], np.float32) + grao, 0, 255)


def nota(leitura) -> float:
    """Quanto este instante serve de retrato: de frente, olhos abertos, boca em repouso, nítido."""
    if leitura.faces != 1 or not leitura.box:
        return -1e9
    torto = abs(leitura.yaw) + abs(leitura.pitch) + 0.7 * abs(leitura.roll)
    return (
        min(leitura.sharpness, 400) / 40 - 0.9 * torto - 45 * max(0.0, leitura.blink - 0.15) - 40 * leitura.mouth_open
        + 6 * min(leitura.smile, 0.35)
    )  # fmt: skip


def escolher(video: Path, leitor, quantos: int = 40) -> tuple[np.ndarray, object]:
    """O melhor quadro da gravação."""
    captura = cv2.VideoCapture(str(video))
    total = max(1, int(captura.get(cv2.CAP_PROP_FRAME_COUNT)))
    melhor = None
    for n in np.linspace(total * 0.04, total * 0.96, min(quantos, total)).astype(int):
        captura.set(cv2.CAP_PROP_POS_FRAMES, int(n))
        ok, quadro = captura.read()
        if not ok:
            continue
        leitura = leitor.read(quadro)
        valor = nota(leitura)
        if melhor is None or valor > melhor[0]:
            melhor = (valor, quadro, leitura)
    captura.release()
    if melhor is None or melhor[0] < -1e8:
        raise ValueError("não encontrei um instante com o rosto de frente nesta gravação")
    return melhor[1], melhor[2]


def enquadrar(forma: tuple[int, int], caixa: tuple[float, float, float, float]) -> tuple[int, int, int]:
    """O quadrado em volta da pessoa: cabeça no terço de cima, ombros e peito dentro. Devolve x, y e lado, em pontos."""
    altura, largura = forma
    x, y, l, a = caixa[0] * largura, caixa[1] * altura, caixa[2] * largura, caixa[3] * altura
    # Perto o bastante para os dentes e os olhos terem pontos de sobra. Embaixo não há o que inventar: o corpo tem de chegar à borda.
    lado = min(2.35 * a, (altura - y) / 0.77)
    topo = y - 0.23 * lado
    return round(x + l / 2 - lado / 2), round(topo), round(lado)


def tratar(rgb: np.ndarray, caixa: tuple[float, float, float, float]) -> np.ndarray:
    """Câmera de notebook: tira o chiado, acerta a luz do rosto e a cor puxada da lâmpada. Pouco: a pessoa tem de se reconhecer."""
    a, l = rgb.shape[:2]
    x0, y0, x1, y1 = (int(v) for v in (caixa[0] * l, caixa[1] * a, (caixa[0] + caixa[2]) * l, (caixa[1] + caixa[3]) * a))
    rosto = rgb[max(0, y0) : y1, max(0, x0) : x1]
    if not rosto.size:
        return rgb
    cinza = cv2.cvtColor(rosto, cv2.COLOR_BGR2GRAY).astype(np.float32)
    chiado = float(np.median(np.abs(cinza - cv2.medianBlur(cinza.astype(np.uint8), 3)))) * 1.48
    saida = cv2.fastNlMeansDenoisingColored(rgb, None, min(6, 1.6 * chiado), min(8, 2.2 * chiado), 5, 15) if chiado > 2 else rgb
    claro = float(np.median(cinza)) / 255
    alvo = min(0.62, max(0.40, claro))  # pele escura e pele clara ficam como são; só o que a câmera errou muda
    gama = np.clip(np.log(alvo) / np.log(max(0.02, claro)), 0.6, 1.5)
    saida = np.clip(255 * (saida.astype(np.float32) / 255) ** gama, 0, 255)
    b, g, r = (float(np.median(saida[max(0, y0) : y1, max(0, x0) : x1, c])) for c in range(3))
    if b > r:  # pele azulada não existe: é a tela ou a lâmpada
        saida *= np.array([(g / b) ** 0.9, 1, (g / r) ** 0.9 * 1.15], np.float32)
    return np.clip(saida, 0, 255).astype(np.uint8)


def montar(quadro: np.ndarray, caixa: tuple[float, float, float, float], recorte: np.ndarray | None) -> np.ndarray:
    """`recorte`: 0 a 1, quanto de cada ponto é a pessoa (None: a imagem já é de estúdio e só é enquadrada)."""
    x, y, lado = enquadrar(quadro.shape[:2], caixa)
    mover = np.float32([[LADO / lado, 0, -x * LADO / lado], [0, LADO / lado, -y * LADO / lado]])
    suave = cv2.INTER_AREA if lado > LADO else cv2.INTER_CUBIC
    if lado > LADO * 1.5:  # reduzir muito de uma vez serrilha os fios do cabelo
        quadro = cv2.GaussianBlur(quadro, (0, 0), 0.35 * lado / LADO)
    if recorte is None:
        return cv2.warpAffine(quadro, mover, (LADO, LADO), flags=suave, borderMode=cv2.BORDER_REPLICATE)
    from dhs_avatar.layers import pure

    cor, _ = pure(quadro, recorte, max(9, lado // 28) | 1)
    cor = cv2.warpAffine(cor, mover, (LADO, LADO), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    alfa = cv2.warpAffine(recorte.astype(np.float32), mover, (LADO, LADO), flags=cv2.INTER_LINEAR)[..., None]
    atras = fundo()
    # A luz da sala antiga não pode sobrar no contorno: a borda escurece um pouco, como num estúdio de verdade.
    dentro = cv2.GaussianBlur(alfa[..., 0], (0, 0), 5)[..., None]
    cor = cor * (0.72 + 0.28 * np.clip((dentro - 0.45) / 0.45, 0, 1))
    return np.clip(cor * alfa + atras * (1 - alfa), 0, 255).astype(np.uint8)


def fazer(quadro: np.ndarray, leitura, recortador, destino: Path) -> Path:
    quadro = tratar(quadro, leitura.box)
    imagem = montar(quadro, leitura.box, recortador(quadro) if recortador else None)
    destino.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(destino), imagem)
    return destino


def cortador():
    """A rede que separa a pessoa do fundo, se estiver instalada."""
    from dhs_avatar.layers import Cutter
    from dhs_avatar.mouths import CUTTER

    return Cutter(CUTTER, 2) if Path(CUTTER).exists() else None


def do_pacote(pasta: Path, destino: Path) -> Path:
    """O retrato de um clone que já existia: o melhor instante do vídeo que ele guarda, já sem o fundo antigo."""
    from dhs_capture.face import FaceAnalyzer

    from .rosto import Rosto

    rosto, leitor, melhor = Rosto(pasta), FaceAnalyzer(), None
    try:
        for n in np.linspace(0, len(rosto.trecho.quadros) - 1, 30).astype(int):
            quadro = rosto.trecho.imagem(int(n))[: rosto.altura]
            leitura = leitor.read(quadro)
            if melhor is None or nota(leitura) > melhor[0]:
                melhor = (nota(leitura), quadro.copy(), leitura)
    finally:
        leitor.close()
    return fazer(melhor[1], melhor[2], cortador(), destino)
