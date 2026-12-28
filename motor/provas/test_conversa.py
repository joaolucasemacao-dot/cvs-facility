"""Conversa com uma personagem: voz pronta, começos gravados e a vaga liberada quando a pessoa sai."""

import asyncio
import json
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from gemeo import sessao
from gemeo.sessao import Conversa, Sessao
from gemeo.trabalhador import usar_voz_pronta


class VozPronta(unittest.TestCase):
    def test_nada_da_voz_do_corpo_fica_na_pasta(self):
        with tempfile.TemporaryDirectory() as p:
            pasta = Path(p)
            (pasta / "voice" / "refs").mkdir(parents=True)
            (pasta / "voice" / "refs" / "gravacao.wav").write_bytes(b"a voz de alguem")
            (pasta / "profile.json").write_text(json.dumps({"voice": {"takes": [1], "clone": {"model": "qwen"}}}))
            usar_voz_pronta(pasta, "F1")
            ficha = json.loads((pasta / "profile.json").read_text())["voice"]
            self.assertEqual((ficha["takes"], ficha["clone"]["pronta"], ficha["status"]), ([], "F1", "concluido"))
            self.assertEqual(len(list((pasta / "voice" / "refs").iterdir())), 1)
            self.assertFalse((pasta / "voice" / "refs" / "gravacao.wav").exists())
            with self.assertRaises(RuntimeError):
                usar_voz_pronta(pasta, "../outra")


def conversa(**mais):
    c = Conversa.__new__(Conversa)
    c.saudou, c.introduced, c._task, c.reply = True, True, None, None
    for nome, valor in mais.items():
        setattr(c, nome, valor)
    return c


def sessao_de(**t):
    s = Sessao.__new__(Sessao)
    s.t, s.comecou, s.houve_gente, s.fins = t, time.time(), True, []
    s.linha = SimpleNamespace(contar=lambda *a, **k: None)
    s.encerrar = s.fins.append
    return s


class Vaga(unittest.IsolatedAsyncioTestCase):
    async def _fim(self, segundos_parada, quis, entrou=True):
        s = sessao_de()
        s.houve_gente = entrou
        palco = SimpleNamespace(mudou=asyncio.Event(), pessoas=lambda: [], saiu_porque_quis=quis)
        inicio, desvio = time.time(), [0.0]
        s.comecou = inicio
        with mock.patch.object(sessao, "time", SimpleNamespace(time=lambda: inicio + desvio[0])):
            tarefa = asyncio.create_task(s._sala(palco, conversa()))
            await asyncio.sleep(0.02)
            desvio[0] = segundos_parada
            palco.mudou.set()
            await asyncio.sleep(0.05)
            tarefa.cancel()
        return s.fins

    async def test_quem_sai_porque_quis_libera_a_vaga_logo(self):
        self.assertEqual(await self._fim(5, True), [])
        self.assertEqual(await self._fim(9, True), ["todos_sairam"])

    async def test_queda_de_internet_ganha_tempo_para_voltar(self):
        self.assertEqual(await self._fim(9, False), [])
        self.assertEqual(await self._fim(sessao.VAZIA + 1, False), ["todos_sairam"])

    async def test_ninguem_entrou(self):
        self.assertEqual(await self._fim(30, False, entrou=False), [])
        self.assertEqual(await self._fim(46, False, entrou=False), ["ninguem_entrou"])


class Comecos(unittest.IsolatedAsyncioTestCase):
    async def test_a_voz_leve_grava_os_comecos_sem_atrasar_a_resposta(self):
        pedidos = []

        class Falso:
            guardados, intro, sounds, ready, quick = Path("x"), "", {"": 1}, False, True

            async def prepare(self, fala, stop, phrases):
                pedidos.append((stop(), phrases))
                self.ready = True

        c = conversa(state="pensando", speech={})
        dormir = asyncio.sleep
        with mock.patch.object(sessao.asyncio, "sleep", lambda _s: dormir(0.001)), mock.patch.object(Conversa, "quick", True, create=True):
            tarefa = asyncio.create_task(sessao_de()._ensaiar(Falso(), c))
            await dormir(0.05)
            self.assertEqual(pedidos, [], "enquanto ela pensa, a voz fica livre para a resposta")
            c.state = "ouvindo"
            await dormir(0.05)
            tarefa.cancel()
        self.assertEqual(pedidos[0], (False, True))


if __name__ == "__main__":
    unittest.main()
