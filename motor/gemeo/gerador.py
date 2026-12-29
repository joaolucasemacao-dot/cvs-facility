"""O gerador do rosto: a pessoa inteira é criada de novo a cada quadro, a partir de um retrato e do som da fala.

Não há boca colada nem vídeo repetido. A rede (SoulX-FlashHead 1.3B, Soul AILab) recebe os últimos 8 s de som e os últimos
quadros mostrados e devolve o próximo pedaço de vídeo: boca, dentes, olhos, testa, cabelo e ombros nascem juntos.

Precisa de placa de vídeo NVIDIA para conversar ao vivo. Sem ela o mesmo código roda no processador, muito mais devagar: serve
para provas e vídeos gravados, nunca para uma conversa. `ritmo` em /health diz a verdade medida nesta máquina.

    python -m gemeo.gerador --modelos modelos/rosto --codigo soulx-flashhead --versao pro --porta 8795
"""
from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import logging
import os
import sys
import time
import types
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

log = logging.getLogger("gemeo.gerador")
FPS, OUVE, CONTEXTO = 25, 16_000, 8  # quadros por segundo; som que a rede escuta; segundos de som que ela lembra
LADO, TOTAL = 512, 33  # a rede foi treinada em 512 × 512 e desenha 33 quadros por vez, contando os que servem de emenda
EMENDA = {"pro": 5, "lite": 9}  # quadros já mostrados que ela recebe para continuar o movimento
PASSOS = (1000, 750, 500, 250)
RAPIDO = os.environ.get("FLASHHEAD_LOSSY_ACCEL", "0") == "1"


def novos(versao: str) -> int:
    return TOTAL - EMENDA[versao]


def _sem_o_que_nao_usamos() -> None:
    """O código original importa peças de treino e de várias placas; aqui só entra a rede."""
    import importlib.util

    de_verdade = {n for n in ("loguru", "pyloudnorm", "xfuser") if n not in sys.modules and importlib.util.find_spec(n)}

    def oco(nome: str, **dentro) -> None:
        if nome.split(".")[0] in de_verdade:
            return
        partes = nome.split(".")
        for i in range(1, len(partes) + 1):
            sys.modules.setdefault(".".join(partes[:i]), types.ModuleType(".".join(partes[:i])))
        vars(sys.modules[nome]).update(dentro)

    oco("loguru", logger=log)
    oco("pyloudnorm")
    falta = lambda *_, **__: (_ for _ in ()).throw(RuntimeError("este recurso precisa do xfuser"))  # noqa: E731
    oco("xfuser.core.distributed", **{n: falta for n in (
        "get_sequence_parallel_rank", "get_sequence_parallel_world_size", "get_sp_group", "get_world_group", "init_distributed_environment",
        "initialize_model_parallel", "get_classifier_free_guidance_world_size", "get_classifier_free_guidance_rank")})  # fmt: skip
    oco("xfuser.core.long_ctx_attention", xFuserLongContextAttention=falta)


class Rede:
    """A rede aberta uma vez; cada pessoa é um `Retrato` e cada pedaço diz de onde continua."""

    def __init__(self, modelos: Path, codigo: Path, versao: str = "pro", aparelho: str | None = None, nucleos: int = 0):
        sys.path.insert(0, str(codigo))
        _sem_o_que_nao_usamos()
        import torch
        from flash_head.audio_analysis.wav2vec2 import Wav2Vec2Model
        from flash_head.src.modules.flash_head_model import WanModelAudioProject
        from transformers import Wav2Vec2FeatureExtractor

        self.torch, self.versao = torch, versao
        self.aparelho = aparelho or ("cuda" if torch.cuda.is_available() else "cpu")
        self.tipo = torch.bfloat16
        if nucleos and self.aparelho == "cpu":
            torch.set_num_threads(nucleos)
        pasta = modelos / ("Model_Pro" if versao == "pro" else "Model_Lite")
        self.rede = WanModelAudioProject.from_pretrained(pasta, torch_dtype=self.tipo).eval().requires_grad_(False).to(self.aparelho)
        if versao == "pro":
            from flash_head.wan.modules import WanVAE

            self.pintor = WanVAE(vae_path=str(modelos / "VAE_Wan" / "Wan2.1_VAE.pth"), dtype=self.tipo, device=self.aparelho, use_fp16_accum=RAPIDO and self.aparelho == "cuda")
        else:
            from flash_head.ltx_video.ltx_vae import LtxVAE

            self.pintor = LtxVAE(str(modelos / "VAE_LTX"), dtype=self.tipo, device=self.aparelho)
        self.ouvido = Wav2Vec2Model.from_pretrained(modelos / "wav2vec2-base-960h", local_files_only=True, attn_implementation="eager")
        self.ouvido = self.ouvido.eval().to(self.aparelho)
        self.preparo = Wav2Vec2FeatureExtractor.from_pretrained(modelos / "wav2vec2-base-960h", local_files_only=True)
        if self.aparelho == "cuda":
            # As mesmas escolhas dos autores; com FLASHHEAD_LOSSY_ACCEL=1 a Pro chega ao vivo numa RTX 5090 só.
            torch.backends.cudnn.benchmark = RAPIDO
            if RAPIDO:
                from flash_head.fp8_gemm import enable_fp8_gemm

                enable_fp8_gemm(self.rede)
            pro = versao == "pro"
            self.rede = torch.compile(self.rede, mode="max-autotune-no-cudagraphs" if pro else "default")
            alvo = self.pintor if pro else self.pintor.model
            alvo.encode = torch.compile(alvo.encode)
            alvo.decode = torch.compile(alvo.decode, mode="max-autotune" if pro else "default")
        curva = [5 * (t / 1000) / (1 + 4 * (t / 1000)) for t in PASSOS]
        self.passos = [*curva, 0.0]
        self.emenda, self.novos = EMENDA[versao], novos(versao)
        self.tempo = {"rede": 0.0, "imagem": 0.0, "pedaco": 0.0}

    def _de_imagem(self, quadros: np.ndarray):
        """RGB 0–255 [n, a, l, 3] → [1, 3, n, a, l] entre -1 e 1."""
        x = self.torch.from_numpy(np.ascontiguousarray(quadros)).to(self.aparelho, self.tipo)
        return (x / 255 - 0.5).mul(2).permute(3, 0, 1, 2)[None]

    def _guardar(self, video):
        z = self.pintor.encode(video)
        return z[0] if z.dim() == 5 else z

    def retrato(self, rgb: np.ndarray, semente: int = 42) -> Retrato:
        with self.torch.inference_mode():
            imagem = self._de_imagem(rgb[None])
            ficha = self._guardar(imagem.repeat(1, 1, TOTAL, 1, 1))
            return Retrato(imagem, ficha, ficha[:, :1].clone(), self.torch.Generator(self.aparelho).manual_seed(semente))

    def _escutar(self, som: np.ndarray):
        t = self.torch
        x = np.squeeze(self.preparo(som, sampling_rate=OUVE).input_values)
        cenas = CONTEXTO * FPS
        saida = self.ouvido(t.from_numpy(x).float()[None].to(self.aparelho), seq_len=cenas, output_hidden_states=True)
        camadas = t.stack(saida.hidden_states[1:], 1).squeeze(0).permute(1, 0, 2)
        quais = (t.arange(cenas - TOTAL, cenas)[:, None] + t.arange(-2, 3)).clamp(0, cenas - 1)
        return camadas[quais.to(self.aparelho)][None].to(self.tipo)

    def pedaco(self, quem: Retrato, som: np.ndarray, antes: np.ndarray | None = None) -> np.ndarray:
        """`som`: os últimos 8 s a 16 kHz, terminando no fim do pedaço que vai nascer. `antes`: os últimos quadros mostrados,
        quando a pessoa foi interrompida e o vídeo precisa continuar de outro ponto. Devolve RGB [novos, a, l, 3]."""
        from flash_head.utils.utils import match_and_blend_colors_torch

        t, comeco = self.torch, time.perf_counter()
        with t.inference_mode():
            if antes is not None:
                quem.movimento = self._guardar(self._de_imagem(antes[-self.emenda :]))
            ouvido, k = self._escutar(som), quem.movimento.shape[1]

            def ruido():
                return t.randn(quem.ficha.shape, generator=quem.sorte, device=self.aparelho).to(self.tipo)

            x = ruido()
            for agora, depois in zip(self.passos, self.passos[1:], strict=False):
                x[:, :k] = quem.movimento
                rumo = self.rede(x=x[None], timestep=t.tensor([agora * 1000], device=self.aparelho), context=ouvido, y=quem.ficha[None])[0]
                x = (1 - depois) * (x - rumo * agora) + depois * ruido()
            x[:, :k] = quem.movimento
            if self.aparelho == "cuda":
                t.cuda.synchronize()
            meio = time.perf_counter()
            video = match_and_blend_colors_torch(self.pintor.decode(x).float(), quem.imagem.float(), 1.0).to(self.tipo)
            quem.movimento = self._guardar(video[:, :, -self.emenda :])
            saida = ((video[0, :, self.emenda :].float() + 1) / 2).permute(1, 2, 3, 0).clip(0, 1).mul(255).round().byte().cpu().numpy()
        fim = time.perf_counter()
        for nome, gasto in (("rede", meio - comeco), ("imagem", fim - meio), ("pedaco", fim - comeco)):
            self.tempo[nome] = gasto if not self.tempo[nome] else 0.7 * self.tempo[nome] + 0.3 * gasto
        return saida


class Retrato:
    def __init__(self, imagem, ficha, movimento, sorte):
        self.imagem, self.ficha, self.movimento, self.sorte = imagem, ficha, movimento, sorte


# ── servidor: uma placa, várias conversas ──────────────────────────────────


def abrir(rede, chave: str):
    """`rede` pode ser qualquer coisa com `retrato`, `pedaco`, `novos`, `emenda` e `tempo`: outra tecnologia entra por aqui."""
    app, trava = FastAPI(), asyncio.Lock()
    estado = {"conversas": 0, "pedacos": 0}

    @app.get("/health")
    async def saude(pedido: Request):
        if not hmac.compare_digest(pedido.headers.get("x-dhs-token", ""), chave):
            return JSONResponse({}, 401)
        dura = rede.novos / FPS
        ritmo = round(rede.tempo["pedaco"] / dura, 3) if rede.tempo["pedaco"] else None
        return {"versao": rede.versao, "aparelho": rede.aparelho, "ritmo": ritmo, "ao_vivo": bool(ritmo and ritmo < 0.9),
                "tempo": {k: round(v, 3) for k, v in rede.tempo.items()}, "dura": dura, **estado}  # fmt: skip

    @app.websocket("/pessoa")
    async def pessoa(ws: WebSocket):
        if not hmac.compare_digest(ws.headers.get("x-dhs-token", ""), chave):
            await ws.close(4401)
            return
        await ws.accept()
        estado["conversas"] += 1
        try:
            dados = json.loads(await ws.receive_text())
            figura = cv2.imdecode(np.frombuffer(await ws.receive_bytes(), np.uint8), cv2.IMREAD_COLOR)
            if figura is None or figura.shape != (LADO, LADO, 3):
                await ws.close(4400, "o retrato precisa ter 512 × 512")
                return
            async with trava:
                quem = await asyncio.to_thread(rede.retrato, figura[..., ::-1], int(dados.get("semente", 42)))
            await ws.send_text(json.dumps({"novos": rede.novos, "emenda": rede.emenda, "versao": rede.versao, "aparelho": rede.aparelho}))
            amostras = CONTEXTO * OUVE
            while True:
                corpo = await ws.receive_bytes()
                som = np.frombuffer(corpo[: amostras * 2], "<i2").astype(np.float32) / 32768
                resto = corpo[amostras * 2 :]
                antes = np.frombuffer(resto, np.uint8).reshape(-1, LADO, LADO, 3) if resto else None
                async with trava:
                    quadros = await asyncio.to_thread(rede.pedaco, quem, som, antes)
                estado["pedacos"] += 1
                await ws.send_bytes(quadros.tobytes())
        except WebSocketDisconnect:
            pass
        finally:
            estado["conversas"] -= 1

    return app


def main() -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    p = argparse.ArgumentParser()
    p.add_argument("--modelos", type=Path, required=True)
    p.add_argument("--codigo", type=Path, required=True)
    p.add_argument("--versao", choices=("pro", "lite"), default="pro")
    p.add_argument("--porta", type=int, required=True)
    p.add_argument("--endereco", default="127.0.0.1")
    a = p.parse_args()
    rede = Rede(a.modelos, a.codigo, a.versao)
    if rede.aparelho == "cuda":  # a primeira conta monta o programa da placa e demora; ninguém deve esperar por ela
        quem = rede.retrato(np.full((LADO, LADO, 3), 90, np.uint8))
        for _ in range(3):
            rede.pedaco(quem, np.zeros(CONTEXTO * OUVE, np.float32))
        rede.tempo = dict.fromkeys(rede.tempo, 0.0)
        for _ in range(3):
            rede.pedaco(quem, np.zeros(CONTEXTO * OUVE, np.float32))
        log.info("pronto: %s", rede.tempo)
    uvicorn.run(abrir(rede, os.environ["DHS_TOKEN"]), host=a.endereco, port=a.porta, log_level="warning", ws_max_size=64 << 20)


if __name__ == "__main__":
    main()
