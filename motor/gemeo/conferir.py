"""Confere, logo depois de gravado, cada passo do cadastro: assim a pessoa refaz só o que não serviu."""
from __future__ import annotations

import asyncio
import contextlib
import subprocess
from pathlib import Path

import cv2
import numpy as np
from dhs.voice import CONSENT_STYLE, plain_words, similarity
from dhs_brain.memory import read_document
from dhs_capture.audio import analyze
from dhs_capture.face import FaceAnalyzer
from dhs_capture.media import tool
from dhs_speech.vad import speech_segments
from dhs_voice.match import pitch_track

from .motores import Ouvido

# graus que a cabeça precisa virar em relação à pose de frente
GIROS = {"esquerda": ("yaw", 1, 11), "direita": ("yaw", -1, 11), "cima": ("pitch", -1, 7), "baixo": ("pitch", 1, 7)}


def som_de(arquivo: Path, taxa: int = 16_000) -> np.ndarray:
    feito = subprocess.run(
        [tool("ffmpeg"), "-loglevel", "error", "-nostdin", "-i", str(arquivo), "-vn", "-ac", "1", "-ar", str(taxa), "-f", "s16le", "-"],
        capture_output=True, timeout=120,
    )  # fmt: skip
    return np.frombuffer(feito.stdout, "<i2").astype(np.float32) / 32768


def quadros_de(arquivo: Path, por_segundo: int = 4) -> tuple[list[np.ndarray], float]:
    """Quadros em tamanho original, espaçados. O WebM do navegador não diz a duração; aqui ela é contada."""
    captura = cv2.VideoCapture(str(arquivo))
    quadros, ultimo, tempo = [], -1.0, 0.0
    while captura.grab():
        tempo = captura.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if tempo - ultimo >= 1 / por_segundo:
            ok, quadro = captura.retrieve()
            if ok:
                quadros.append(quadro)
                ultimo = tempo
    captura.release()
    return quadros, tempo


def olhar_rosto(analisador: FaceAnalyzer, arquivo: Path, passo: str, frente: dict | None) -> dict:
    quadros, duracao = quadros_de(arquivo)
    if not quadros or duracao < 0.8:
        return {"ok": False, "dicas": ["A gravação ficou curta demais. Grave de novo."]}
    leituras = [analisador.read(q) for q in quadros]
    vistas = [r for r in leituras if r.faces and r.box]
    altura, largura = quadros[0].shape[:2]
    dicas: list[str] = []
    if len(vistas) < 0.7 * len(leituras):
        return {"ok": False, "dicas": ["Seu rosto não apareceu o tempo todo. Fique de frente para a câmera."]}
    if sum(r.faces > 1 for r in vistas) > 0.25 * len(vistas):
        return {"ok": False, "dicas": ["Apareceu mais de uma pessoa. Grave sozinho."]}
    meio = lambda campo: float(np.median([getattr(r, campo) for r in vistas]))  # noqa: E731
    medidas = {
        "largura": largura, "altura": altura, "segundos": round(duracao, 1), "luz": round(meio("brightness")),
        "nitidez": round(meio("sharpness")), "yaw": round(meio("yaw"), 1), "pitch": round(meio("pitch"), 1),
        "rosto_px": round(float(np.median([r.box[2] for r in vistas])) * largura),
    }  # fmt: skip
    ok = True
    if min(altura, largura) < 480:
        ok = False
        dicas.append("A câmera está em resolução baixa. Use a câmera da frente em alta qualidade ou outro aparelho.")
    if medidas["luz"] < 45:
        ok = False
        dicas.append("Está escuro. Acenda uma luz à sua frente.")
    elif medidas["luz"] > 228:
        ok = False
        dicas.append("Há luz demais no rosto. Saia da frente da janela.")
    if medidas["nitidez"] < 10:
        ok = False
        dicas.append("A imagem está embaçada. Limpe a lente e apoie o aparelho.")
    if medidas["rosto_px"] < 130:
        ok = False
        dicas.append("Chegue mais perto da câmera.")
    if passo in GIROS:
        eixo, sinal, minimo = GIROS[passo]
        base = (frente or {}).get(eixo, 0.0)
        # o 85º percentil: chegou lá por alguns quadros, e não por um erro de medida
        virou = float(np.percentile([sinal * (getattr(r, eixo) - base) for r in vistas], 85))
        medidas["virou"] = round(virou, 1)
        if virou < minimo:
            ok = False
            dicas.append("Vire um pouco mais." if virou > 3 else f"Não vi a cabeça ir para {passo}. Acompanhe a seta.")
    if passo == "frente" and (abs(medidas["yaw"]) > 14 or abs(medidas["pitch"]) > 20):
        ok = False
        dicas.append("Olhe direto para a câmera.")
    if passo == "centro" and float(np.median([r.mouth_open for r in vistas])) > 0.2:
        ok = False
        dicas.append("Fique com a boca fechada neste passo.")
    if passo == "sorriso":
        medidas["sorriso"] = round(float(np.percentile([r.smile for r in vistas], 80)), 2)
        if medidas["sorriso"] < 0.25:
            dicas.append("Quase não vi o sorriso. Se quiser, grave de novo sorrindo mais.")  # não obriga ninguém a sorrir
    nota = 100 - 35 * (not ok) - 12 * (medidas["luz"] < 70) - 10 * (medidas["nitidez"] < 30) - 10 * (medidas["rosto_px"] < 200)
    return {"ok": ok, "nota": max(0, nota), "dicas": dicas, "medidas": medidas}


def jeito_de_falar(som: np.ndarray, fala: list[tuple[float, float]], texto: str) -> dict:
    """Ritmo, tom e melodia: o que a voz do clone vai tentar repetir."""
    from dhs.voice import resample

    dito = sum(b - a for a, b in fala) or 1.0
    trecho = np.concatenate([som[int(a * 16_000) : int(b * 16_000)] for a, b in fala]) if fala else som
    tons = pitch_track(resample(trecho, 16_000, 24_000))
    tons = tons[np.isfinite(tons) & (tons > 0)]
    medida = {"palavras_por_minuto": round(60 * len(plain_words(texto)) / dito)}
    if len(tons) > 10:
        meio = float(np.median(tons))
        medida |= {
            "tom_hz": round(meio),
            "melodia_semitons": round(float(np.percentile(12 * np.log2(tons / meio), 90) - np.percentile(12 * np.log2(tons / meio), 10)), 1),
        }
    return medida


class Conferente:
    def __init__(self, enderecos: dict):
        self.ouvido = Ouvido(enderecos["ouvido"], enderecos["chave"])
        self.analisador: FaceAnalyzer | None = None
        self.um = asyncio.Lock()

    async def olhar(self, arquivo: Path, d: dict) -> dict:
        if d["o_que"] == "documento":
            texto = await asyncio.to_thread(read_document, arquivo, d["nome"])
            return {"ok": bool(texto.strip()), "texto": texto[:1_500_000], "dicas": [] if texto.strip() else ["Não há texto neste arquivo."]}
        async with self.um:
            self.analisador = self.analisador or await asyncio.to_thread(FaceAnalyzer)
            if d["o_que"] == "rosto":
                return await asyncio.to_thread(olhar_rosto, self.analisador, arquivo, d["passo"], d.get("frente"))
            return await self._voz(arquivo, d)

    async def _voz(self, arquivo: Path, d: dict) -> dict:
        som = await asyncio.to_thread(som_de, arquivo)
        if len(som) < 16_000:
            return {"ok": False, "dicas": ["Não ouvi nada. Confira se o microfone está ligado."]}
        fala = await asyncio.to_thread(speech_segments, som)
        relato = analyze(som, 16_000, fala)
        if relato.status == "falha":
            return {"ok": False, "nota": relato.score, "dicas": relato.hints}
        inicio, fim = max(0.0, fala[0][0] - 0.2), fala[-1][1] + 0.2
        ouviu = (await self.ouvido.transcribe(som[int(inicio * 16_000) : int(fim * 16_000)])).text
        igual = similarity(d["texto"], ouviu)
        dicas, ok = list(relato.hints), True
        if igual < 0.6:
            ok = False
            dicas.append("Leia o texto da tela, do começo ao fim." if igual < 0.35 else "Algumas palavras não ficaram claras. Leia com calma.")
        if d["passo"] == CONSENT_STYLE:
            palavras = plain_words(ouviu)
            faltam = [p for p in d.get("palavras", []) if not any(q[:5] == plain_words(p)[0][:5] for q in palavras)]
            if ok and (len(faltam) > 1 or not any(p.startswith("autoriz") for p in palavras)):
                ok = False
                dicas.append("Não ouvi as palavras sorteadas da autorização. Leia a frase inteira.")
            with contextlib.suppress(Exception):
                rosto = await asyncio.to_thread(self._boca_acompanha, arquivo, fala)
                if rosto is False:
                    ok = False
                    dicas.append("Na autorização, seu rosto precisa aparecer falando. Fique de frente para a câmera.")
        return {
            "ok": ok, "nota": round(relato.score * min(1, 0.4 + 0.6 * igual)), "dicas": dicas, "ouviu": ouviu,
            "medidas": {
                "pronuncia": round(100 * igual), "ruido_db": round(relato.snr_db), "volume_db": round(relato.level_db),
                **await asyncio.to_thread(jeito_de_falar, som, fala, ouviu),
            },
        }  # fmt: skip

    def _boca_acompanha(self, arquivo: Path, fala: list[tuple[float, float]]) -> bool:
        """Quem autoriza está mesmo ali, falando: a boca se mexe durante a fala. Não é prova contra um vídeo falso."""
        quadros, _ = quadros_de(arquivo, 8)
        bocas = np.array([r.mouth for q in quadros[:120] if (r := self.analisador.read(q)).box])
        if len(bocas) < max(4, 0.6 * min(120, len(quadros))):
            return False
        # o quanto a boca muda de um quadro para o outro: quem fala passa de 0,5; calado, sorrindo ou virando, fica abaixo de 0,05
        return float(np.abs(np.diff(bocas, axis=0)).sum(1).mean()) > 0.2
