"""A voz da nuvem dentro da conversa: chega aos pedaços e, se falhar, a voz deste computador assume sem repetir nada."""

import asyncio
import json
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import httpx
from dhs.voice import VoiceStudio
from gemeo.nuvem import VozDaNuvem


@asynccontextmanager
async def daqui(_self, corpo, timeout=180):
    yield httpx.Response(200, content=b"daqui", request=httpx.Request("POST", "http://voz"))


def voz(responde):
    v = VozDaNuvem.__new__(VozDaNuvem)
    v.services = SimpleNamespace(da_nuvem=True)
    v.endereco, v.qual, v.sessao, v.viva = {"url": "http://cvs/api/vozes/motor", "chave": "passe"}, {"agente": "joe"}, "reuniao-1", True
    v.http = httpx.AsyncClient(transport=httpx.MockTransport(responde))
    return v


async def falar(v, texto="Oi!", **mais):
    async with v.stream({"text": texto, **mais}) as r:
        return b"".join([p async for p in r.aiter_bytes()])


class Nuvem(unittest.TestCase):
    def test_leva_o_agente_a_conversa_e_a_emocao(self):
        pedidos = []

        def responde(r):
            pedidos.append(json.loads(r.content))
            return httpx.Response(200, content=b"nuvem")

        self.assertEqual(asyncio.run(falar(voz(responde), mood="alegre")), b"nuvem")
        self.assertEqual(pedidos, [{"text": "Oi!", "voz": {"agente": "joe"}, "sessao": "reuniao-1", "emocao": "animada"}])

    def test_se_falhar_fica_com_a_voz_daqui_ate_o_fim(self):
        for falha in (lambda r: httpx.Response(429), mock.Mock(side_effect=httpx.ConnectError("sem rede"))):
            chamadas = []

            def responde(r, falha=falha, chamadas=chamadas):
                chamadas.append(1)
                return falha(r)

            async def tudo(responde=responde):
                v = voz(responde)
                return [await falar(v), await falar(v)], v

            with mock.patch.object(VoiceStudio, "stream", daqui), self.assertLogs("gemeo.nuvem", "WARNING"):
                sons, v = asyncio.run(tudo())
            self.assertEqual((sons, len(chamadas), v.services.da_nuvem), ([b"daqui"] * 2, 1, False))

    def test_cada_voz_guarda_os_comecos_na_pasta_dela(self):
        v = voz(lambda r: httpx.Response(200))
        with tempfile.TemporaryDirectory() as p:
            uma = v.pasta(Path(p))
            v.qual = {"agente": "mac"}
            self.assertNotEqual(uma, v.pasta(Path(p)))


if __name__ == "__main__":
    unittest.main()
