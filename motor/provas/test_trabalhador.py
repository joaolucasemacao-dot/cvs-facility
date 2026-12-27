"""python -m unittest provas.test_trabalhador: o sinal de vida do trabalhador não pode parar por nada."""
import asyncio
import contextlib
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


if __name__ == "__main__":
    unittest.main()
