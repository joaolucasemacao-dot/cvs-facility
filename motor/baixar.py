"""Baixa os modelos das fontes oficiais, com revisão fixa e SHA-256, e os deixa no formato leve do processador.

Uso: python baixar.py [--sem-cerebro] [--conferir] [--rosto pro|lite]     (pasta: GEMEO_MODELOS, ou ./modelos)
Pode ser interrompido e chamado de novo: continua de onde parou.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
MODELOS = Path(os.environ.get("GEMEO_MODELOS") or AQUI / "modelos")
PEDACO = 1 << 20


def assinatura(arquivo: Path) -> str:
    conta = hashlib.sha256()
    with arquivo.open("rb") as fonte:
        while bloco := fonte.read(PEDACO):
            conta.update(bloco)
    return conta.hexdigest()


def baixar(url: str, destino: Path, ficha: dict) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    parte = destino.with_name(destino.name + ".parte")
    for tentativa in range(1, 6):
        feito = parte.stat().st_size if parte.exists() else 0
        if feito > ficha["size"]:
            parte.unlink()
            feito = 0
        try:
            if feito < ficha["size"]:
                pedido = urllib.request.Request(url, headers={"User-Agent": "modelos/1", **({"Range": f"bytes={feito}-"} if feito else {})})
                with urllib.request.urlopen(pedido, timeout=60) as resposta:
                    if feito and resposta.status != 206:
                        feito = 0
                    with parte.open("ab" if feito else "wb") as saida:
                        while bloco := resposta.read(PEDACO):
                            saida.write(bloco)
            if parte.stat().st_size != ficha["size"]:
                raise OSError("a conexão caiu no meio")
            if assinatura(parte) != ficha["sha256"]:
                parte.unlink()
                raise OSError("o arquivo não confere com a assinatura oficial")
            parte.replace(destino)
            return
        except (OSError, urllib.error.URLError) as erro:
            print(f"    tentativa {tentativa} de 5: {erro}", flush=True)
            if tentativa == 5:
                raise
            time.sleep(2**tentativa)


def preparar() -> None:
    from dhs_speech import parakeet
    from dhs_voice import light_export

    voz = MODELOS / "voice" / "Qwen3-TTS-12Hz-0.6B-Base"
    if not light_export.ready(voz):
        print("• Deixando a voz no formato leve", flush=True)
        light_export.export(voz)
    light_export.discard_official(voz)
    ouvido = MODELOS / "asr" / "parakeet"
    if not (parakeet.available(ouvido) and parakeet.works(ouvido)):
        raise SystemExit("Este processador não executa o reconhecimento de fala (Parakeet).")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="  %(message)s", stream=sys.stdout)
    opcoes = argparse.ArgumentParser()
    opcoes.add_argument("--sem-cerebro", action="store_true", help="sem o modelo de conversa local (3,3 GB): só com a chave do Claude")
    opcoes.add_argument("--conferir", action="store_true", help="recalcula as assinaturas, sem baixar")
    opcoes.add_argument("--rosto", choices=("pro", "lite"), help="só os modelos do rosto gerado, para a máquina com placa de vídeo")
    a = opcoes.parse_args()
    faltam = 0
    lista = json.loads((AQUI / ("modelos-rosto.json" if a.rosto else "modelos.json")).read_text(encoding="utf-8"))
    for modelo in lista:
        if a.rosto and modelo["id"] not in (f"flashhead-{a.rosto}", "wav2vec2"):
            continue
        if a.sem_cerebro and modelo["dir"] == "llm":
            continue
        print(f"• {modelo['title']} — {modelo['license']}", flush=True)
        for ficha in modelo["files"]:
            pasta = MODELOS / modelo["dir"]
            destino = pasta / ficha["path"]
            if not destino.exists() and "becomes" in ficha and (pasta / ficha["becomes"]).exists():
                continue  # já convertido; o original foi apagado
            if destino.exists() and destino.stat().st_size == ficha["size"] and (not a.conferir or assinatura(destino) == ficha["sha256"]):
                continue
            if a.conferir:
                print(f"    com problema: {destino}")
                faltam += 1
                continue
            baixar(modelo["base_url"] + ficha["path"], destino, ficha)
            print(f"    ok {ficha['path']}", flush=True)
    if not a.conferir and not a.rosto:
        preparar()
    print("Modelos prontos." if not faltam else f"{faltam} arquivo(s) com problema.")
    return 1 if faltam else 0


if __name__ == "__main__":
    raise SystemExit(main())
