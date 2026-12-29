"""python -m unittest provas.test_gerado: a fila do rosto gerado. O gerador daqui é de mentira e pinta em cada quadro o som que recebeu;
serve para provar a sincronia, as emendas e a interrupção, não a qualidade da imagem."""
import asyncio
import time
import unittest

import numpy as np

A = 960


class DeMentira:
    """Devolve quadros com a força do som de cada 40 ms no primeiro ponto e conta o que recebeu."""

    def __init__(self, novos=24, emenda=9, demora=0.15):
        self.novos, self.emenda, self.demora, self.versao = novos, emenda, demora, "teste"
        self.pedidos = []

    async def pedaco(self, som, antes):
        self.pedidos.append((som, antes))
        await asyncio.sleep(self.demora)
        quadros = np.zeros((self.novos, 512, 512, 3), np.uint8)
        fim = som[-self.novos * 640 :].reshape(self.novos, 640)
        for n in range(self.novos):
            quadros[n, 0, 0, 0] = min(255, int(np.abs(fim[n].astype(int)).mean() // 40))
            quadros[n, 0, 0, 1] = len(self.pedidos) % 256
        return quadros

    async def fechar(self): ...


def tom(segundos):
    t = np.arange(int(24_000 * segundos))
    return (8000 * np.sign(np.sin(2 * np.pi * 200 * t / 24_000))).astype("<i2")


def fala(turno, som):
    return turno.to_bytes(4, "little") + som.tobytes()


class Fila(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from gemeo.gerado import PalcoGerado, RostoGerado

        self.avisos, self.sons, self.imagens = [], [], []

        async def tocou(dado):
            self.avisos.append((time.perf_counter(), dado))

        self.g = DeMentira()
        self.palco = PalcoGerado(RostoGerado(None, self.g), tocou)

        async def tocar(pedaco):
            self.sons.append((time.perf_counter(), int(np.abs(pedaco.astype(int)).mean())))

        self.palco._tocar = tocar
        self.palco._pintar = lambda q: q
        self.palco.video = type("V", (), {"capture_frame": lambda _, q: self.imagens.append((time.perf_counter(), int(q[0, 0, 0]), int(q[0, 0, 1])))})()
        self.palco.custo = 0.2
        self.tarefa = asyncio.create_task(self.palco._relogio())
        await asyncio.sleep(1.2)

    async def asyncTearDown(self):
        self.tarefa.cancel()
        await asyncio.gather(self.tarefa, return_exceptions=True)

    async def dizer(self, turno, segundos):
        self.palco.tratar({"type": "audio_begin", "turn": turno, "id": 1})
        await self.palco.send_bytes(fala(turno, tom(segundos)))
        self.palco.tratar({"type": "audio_complete", "turn": turno, "last": 1})
        return time.perf_counter()

    async def test_calado_ele_continua_vivo(self):
        await asyncio.sleep(2)
        self.assertGreater(len(self.imagens), 60)
        self.assertGreater(len({q for _, _, q in self.imagens}), 2)  # sempre pedaços novos, nada repetido
        self.assertLess(self.palco.medidas["parado_s"], 0.05)

    async def test_a_resposta_nao_espera_o_silencio_acabar(self):
        veio = await self.dizer(1, 1.0)
        await asyncio.sleep(1.8)
        comecou = next(t for t, forca in self.sons if forca > 1000)
        self.assertLess(comecou - veio, 0.62)  # um pedaço em andamento, mais um; e não 0,96 s de fila
        self.assertGreaterEqual(self.palco.medidas["emendas"], 1)
        com_emenda = [antes for _, antes in self.g.pedidos if antes is not None]
        self.assertTrue(com_emenda and all(a.shape == (9, 512, 512, 3) for a in com_emenda))
        tipos = [d["type"] for _, d in self.avisos]
        self.assertEqual(tipos, ["playing", "drained"])
        self.assertLess(abs(self.avisos[0][0] - comecou), 0.06)

    async def test_boca_e_som_andam_juntos(self):
        await self.dizer(1, 1.0)
        await asyncio.sleep(2)
        som = next(t for t, forca in self.sons if forca > 1000)
        imagem = next(t for t, forca, _ in self.imagens if forca > 25)
        self.assertAlmostEqual(imagem - som, 0.08, delta=0.05)  # o som espera dois passos no envio; a imagem também

    async def test_interrompido_cala_na_hora(self):
        await self.dizer(1, 4.0)
        await asyncio.sleep(1.5)
        self.assertGreater(self.sons[-1][1], 1000)
        self.palco.tratar({"type": "flush", "turn": 2})
        await asyncio.sleep(0.1)
        parou = len(self.sons)
        await asyncio.sleep(1.5)
        self.assertTrue(all(forca == 0 for _, forca in self.sons[parou:]))
        self.assertNotIn("drained", [d["type"] for _, d in self.avisos])
        await self.dizer(3, 0.5)  # e volta a falar normalmente
        await asyncio.sleep(1.2)
        self.assertGreater(max(forca for _, forca in self.sons[-35:]), 1000)

    async def test_gerador_lento_aparece_na_medida(self):
        self.g.demora = 1.3
        await asyncio.sleep(3)
        self.assertGreater(self.palco.medidas["parado_s"], 0.1)

    async def test_o_gerador_cai_e_a_conversa_segue(self):
        self.g.quedas, original = 2, self.g.pedaco

        async def cai(som, antes):
            if self.g.quedas:
                self.g.quedas -= 1
                raise ConnectionError
            return await original(som, antes)

        async def abrir(_retrato, semente=42): ...

        self.g.pedaco, self.g.abrir = cai, abrir
        self.palco.rosto.retrato = __import__("pathlib").Path(__file__)
        await asyncio.sleep(2)
        self.assertEqual(self.palco.medidas["religou"], 2)
        await self.dizer(1, 0.6)
        await asyncio.sleep(1.5)
        self.assertEqual([d["type"] for _, d in self.avisos], ["playing", "drained"])

    async def test_a_fala_que_chega_aos_pedacos(self):
        """A voz da nuvem chega enquanto é gerada: a imagem não pode inventar silêncio no meio da frase."""
        self.palco.tratar({"type": "audio_begin", "turn": 1, "id": 1})
        for _ in range(8):
            await self.palco.send_bytes(fala(1, tom(0.4)))
            await asyncio.sleep(0.2)
        self.palco.tratar({"type": "audio_complete", "turn": 1, "last": 1})
        await asyncio.sleep(3)
        tocados = [forca > 1000 for _, forca in self.sons]
        primeiro, ultimo = tocados.index(True), len(tocados) - 1 - tocados[::-1].index(True)
        self.assertEqual(sum(tocados), 80)
        self.assertLessEqual(ultimo - primeiro + 1, 82)

    async def test_som_inteiro_sem_buraco(self):
        await self.dizer(1, 3.0)
        await asyncio.sleep(4)
        tocados = [forca > 1000 for _, forca in self.sons]
        primeiro, ultimo = tocados.index(True), len(tocados) - 1 - tocados[::-1].index(True)
        self.assertTrue(all(tocados[primeiro : ultimo + 1]))
        self.assertEqual(ultimo - primeiro + 1, 75)


class Placa(unittest.IsolatedAsyncioTestCase):
    """A conversa com o processo que tem a placa, de ponta a ponta, com uma rede de mentira no lugar da verdadeira."""

    async def asyncSetUp(self):
        import uvicorn
        from gemeo.gerador import abrir

        class Rede:
            novos, emenda, versao, aparelho, tempo = 28, 5, "pro", "teste", {"rede": 0.4, "imagem": 0.1, "pedaco": 0.5}

            def retrato(self, rgb, semente):
                return {"cor": rgb[0, 0].copy(), "semente": semente}

            def pedaco(self, quem, som, antes=None):
                quadros = np.zeros((28, 512, 512, 3), np.uint8)
                quadros[:, 0, 0], quadros[:, 1, 0, 0] = quem["cor"], int(round(float(som[-1]) * 100))
                quadros[:, 1, 0, 1] = 0 if antes is None else antes[-1, 0, 0, 0]
                return quadros

        with __import__("socket").socket() as s:
            s.bind(("127.0.0.1", 0))
            self.porta = s.getsockname()[1]
        self.servidor = uvicorn.Server(uvicorn.Config(abrir(Rede(), "segredo"), host="127.0.0.1", port=self.porta, log_level="error", ws_max_size=64 << 20))
        self.tarefa = asyncio.create_task(self.servidor.serve())
        while not self.servidor.started:
            await asyncio.sleep(0.02)
        self.url = f"http://127.0.0.1:{self.porta}"

    async def asyncTearDown(self):
        self.servidor.should_exit = True
        await self.tarefa

    async def test_ida_e_volta(self):
        import cv2
        from gemeo.gerado import CONTEXTO, Gerador

        retrato = np.zeros((512, 512, 3), np.uint8)
        retrato[..., 2] = 200  # vermelho em BGR
        g = Gerador(self.url, "segredo")
        await g.abrir(cv2.imencode(".png", retrato)[1].tobytes(), 9)
        self.assertEqual((g.novos, g.emenda, g.versao), (28, 5, "pro"))
        som = np.zeros(CONTEXTO, np.int16)
        som[-1] = 16384
        antes = np.full((5, 512, 512, 3), 77, np.uint8)
        q = await g.pedaco(som, antes)
        self.assertEqual(q.shape, (28, 512, 512, 3))
        self.assertEqual((q[0, 0, 0].tolist(), q[0, 1, 0, 0], q[0, 1, 0, 1]), ([200, 0, 0], 50, 77))
        await g.fechar()

    async def test_sem_a_chave_nao_entra(self):
        from gemeo.gerado import Gerador

        g = Gerador(self.url, "errada")
        with self.assertRaises(Exception):  # noqa: B017 - qualquer recusa serve
            await g.abrir(b"x")

    async def test_quantos_rostos_cabem(self):
        import os
        from pathlib import Path
        from unittest import mock

        from gemeo.motores import Motores

        with __import__("tempfile").TemporaryDirectory() as pasta, mock.patch.dict(os.environ, {"GEMEO_ROSTO_URL": self.url, "GEMEO_ROSTO_CHAVE": "segredo"}):
            m = Motores(Path(pasta), Path(pasta) / "r", 4)
            await m.olhar_gerador()
            self.assertEqual(m.rostos, 2)  # 0,5 s para 1,12 s de vídeo
            self.assertEqual(m.enderecos()["rosto"]["url"], self.url)
            m.gerador = "http://127.0.0.1:9"
            await m.olhar_gerador()
            self.assertEqual((m.rostos, m.enderecos()["rosto"]), (0, None))  # sem placa, o rosto simples


class Estudio(unittest.TestCase):
    def test_fundo_escuro_e_enquadramento(self):
        from gemeo import estudio

        quadro = np.full((1080, 1080, 3), 230, np.uint8)
        quadro[300:, 340:740] = (90, 120, 180)
        recorte = np.zeros((1080, 1080), np.float32)
        recorte[300:, 340:740] = 1
        imagem = estudio.montar(quadro, (0.39, 0.3, 0.22, 0.3), recorte)
        self.assertEqual(imagem.shape, (512, 512, 3))
        self.assertLess(imagem[:200, :40].mean(), 45)  # nada da parede clara
        self.assertGreater(imagem[-3, 256].mean(), 70)  # o corpo chega à borda de baixo

    def test_camera_ruim_e_corrigida_sem_mudar_a_pessoa(self):
        from gemeo.estudio import tratar

        caixa, sorte = (0.25, 0.25, 0.5, 0.5), np.random.default_rng(1)
        pele = np.full((240, 240, 3), (95, 120, 165), np.uint8)
        self.assertLess(np.abs(tratar(pele, caixa).astype(int) - pele).max(), 3)  # o que está bom não muda
        escura = (pele * 0.3).astype(np.uint8)
        self.assertGreater(tratar(escura, caixa).mean(), escura.mean() * 1.6)
        chiada = np.clip(pele + sorte.normal(0, 9, pele.shape), 0, 255).astype(np.uint8)
        self.assertLess(tratar(chiada, caixa)[60:180, 60:180].std(0).mean(), chiada[60:180, 60:180].std(0).mean() * 0.6)
        azul = tratar(np.full((240, 240, 3), (160, 120, 110), np.uint8), caixa)[120, 120]
        self.assertGreater(int(azul[2]), int(azul[0]))

    def test_o_melhor_instante(self):
        from dhs_capture.face import FaceReading
        from gemeo.estudio import nota

        bom = FaceReading(1, (0.3, 0.2, 0.3, 0.4), sharpness=200)
        for pior in ({"blink": 0.6}, {"yaw": 20.0}, {"mouth_open": 0.5}, {"sharpness": 20.0}):
            self.assertGreater(nota(bom), nota(FaceReading(1, (0.3, 0.2, 0.3, 0.4), **{"sharpness": 200, **pior})))



class Dentes(unittest.TestCase):
    def test_dente_azulado_fica_marfim_e_o_olho_azul_continua(self):
        from gemeo.gerado import nitido

        quadro, azul = np.full((512, 512, 3), (190, 140, 115), np.uint8), (120, 200, 215)
        quadro[300:320, 230:280] = azul  # dente
        quadro[150:170, 230:280] = azul  # olho
        boca = np.zeros((512, 512), np.float32)
        boca[270:350, 180:330] = 1
        saida = nitido(quadro, 512, boca)[..., ::-1].astype(int)
        dente, olho, pele = saida[310, 255], saida[160, 255], saida[290, 200]
        self.assertGreater(dente[0] - dente[2], 5)  # nunca frio
        self.assertLess(dente[0] - dente[2], 50)  # nem amarelo
        branco = quadro.copy()
        branco[300:320, 230:280] = (240, 240, 238)
        self.assertLess(nitido(branco, 512, boca)[310, 255].max(), 240 - 10)  # nem branco de papel
        self.assertGreater(olho[2] - olho[0], 60)
        self.assertLess(np.abs(pele - (190, 140, 115)).max(), 4)


class Aviso(unittest.TestCase):
    def test_o_aviso_de_ia_fica_dentro_do_que_a_tela_mostra(self):
        """A tela dissolve 11% de cada lado do quadrado, e o celular em pé corta 13%. O aviso tem de caber no que sobra."""
        from gemeo.palco import Palco, _selo

        palco = object.__new__(Palco)
        palco.largura = palco.altura = 720
        for texto in ("Clone de IA", "Personagem de IA"):
            palco._selo = _selo(720, texto)
            imagem = np.full((720, 720, 3), 90, np.uint8)
            palco._quadro_de(imagem)
            colunas = np.flatnonzero((imagem != 90).any(axis=(0, 2)))
            self.assertGreaterEqual(colunas[0], 0.13 * 720)
            self.assertLessEqual(colunas[-1], 0.87 * 720)


if __name__ == "__main__":
    unittest.main()
