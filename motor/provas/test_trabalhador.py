"""python -m unittest provas.test_trabalhador: o sinal de vida do trabalhador não pode parar por nada."""
import asyncio
import contextlib
import json
import os
import tempfile
import unittest

import httpx

os.environ.setdefault("TRABALHADOR_CHAVE", "chave-de-teste-do-trabalhador")


class Pulso(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from gemeo.trabalhador import Trabalhador

        self.dados = tempfile.TemporaryDirectory()
        os.environ["GEMEO_DADOS"] = self.dados.name
        self.t, self.pulsos = Trabalhador(), []

        def motor(pedido: httpx.Request) -> httpx.Response:
            self.pulsos.append(pedido.url.path)
            self.ultimo = json.loads(pedido.content or b"{}")
            return httpx.Response(200, json={"largar": [], "apagados": []})

        self.t.http = httpx.AsyncClient(base_url="http://motor/motor", transport=httpx.MockTransport(motor))
        self.t.motores.enderecos = lambda: {"voz": "http://127.0.0.1:9"}

    async def asyncTearDown(self):
        self.dados.cleanup()

    async def rodar(self, segundos: float) -> asyncio.Task:
        tarefa = asyncio.create_task(self.t.pulsar())
        await asyncio.sleep(segundos)
        vivo = not tarefa.done()
        tarefa.cancel()
        with contextlib.suppress(BaseException):
            await tarefa
        return vivo

    async def test_sessao_que_ainda_nao_abriu_o_processo(self):
        self.t.sessoes["s1"] = {"perfil": "p", "tipo": "reuniao", "desde": 0, "mb": 0, "processo": None, "ps": None}
        self.assertTrue(await self.rodar(0.8))
        self.assertEqual(len(self.pulsos), 1)

    async def test_erro_inesperado_nao_encerra_o_sinal(self):
        async def quebra():
            raise RuntimeError("qualquer coisa")

        self.t.medir = quebra
        self.assertTrue(await self.rodar(0.5))

    async def test_ao_desligar_se_despede_na_hora(self):
        async def nada(*_):
            pass

        self.t.motores.ligar = self.t.motores.desligar = self.t.ouvir = nada
        tarefa = asyncio.create_task(self.t.rodar())
        await asyncio.sleep(0.3)
        antes = len(self.pulsos)
        self.t.saindo.set()
        await asyncio.wait_for(tarefa, 3)
        self.assertGreater(len(self.pulsos), antes)
        self.assertTrue(self.ultimo["saindo"])

    async def test_dois_servidores_na_mesma_pasta_nao(self):
        from pathlib import Path

        from gemeo.trabalhador import sozinho

        with self.assertRaises(SystemExit):
            sozinho(Path(self.dados.name) / "trava", espera=0)
        with tempfile.TemporaryDirectory() as outra:
            sozinho(Path(outra) / "trava", espera=0).close()

    async def test_reiniciar_mantem_a_maquina(self):
        antes = self.t.id
        self.t.trava.close()
        from gemeo.trabalhador import Trabalhador

        depois = Trabalhador()
        self.addAsyncCleanup(depois.http.aclose)
        self.assertEqual(antes.rsplit("-", 1)[0], depois.id.rsplit("-", 1)[0])
        self.assertNotEqual(antes, depois.id)
        self.assertRegex(depois.id, r"^t-[0-9a-f]{12}-[0-9a-f]{8}$")


class Vagas(unittest.TestCase):
    def conta(self, nucleos, livre=14, **medido):
        from gemeo.trabalhador import vagas_de

        return vagas_de(nucleos, livre, medido)

    def test_cada_video_a_mais_tira_processador_da_voz(self):
        sem, com = self.conta(4, voz_ritmo=1.4, video_nucleos=0.6), self.conta(4, voz_ritmo=1.4, video_nucleos=0.6, voz_na_placa=True)
        self.assertLess(sem["vagas"], 3)  # três vídeos e a voz em 4 núcleos: medido, a resposta passa de 30 s
        self.assertGreaterEqual(com["vagas"], sem["vagas"])
        self.assertEqual(sem["confortavel"], 1)

    def test_maquina_maior_leva_mais_e_sem_memoria_nao_leva(self):
        self.assertGreater(self.conta(16, voz_ritmo=0.7, video_nucleos=0.5)["vagas"], self.conta(4, voz_ritmo=0.7, video_nucleos=0.5)["vagas"])
        self.assertEqual(self.conta(16, livre=1.2)["vagas"], 0)

    def test_um_dia_ruim_nao_fecha_a_maquina(self):
        self.assertEqual(self.conta(4, voz_ritmo=6.0, video_nucleos=0.6)["vagas"], 1)


class Pecas(unittest.TestCase):
    def test_o_que_a_primeira_instalacao_precisa_esta_no_projeto(self):
        """Quem já tem os modelos convertidos não percebe a falta; quem instala do zero, sim."""
        from dhs_voice.weights import MOLDS

        self.assertEqual({a.stem for a in MOLDS.glob("*.onnx")}, {"decoder", "reader", "speaker"})


if __name__ == "__main__":
    unittest.main()
