"""Testes do serviço de voz: python testes.py  (o teste de áudio roda se o modelo estiver instalado)."""
import os
import unittest

from texto_ptbr import dividir, normalizar


class Texto(unittest.TestCase):
    def test_dinheiro_datas_horas(self):
        self.assertEqual(normalizar("Total: R$ 1.234,56."), "Total: mil duzentos e trinta e quatro reais e cinquenta e seis centavos.")
        self.assertIn("três mil reais", normalizar("Caixa de R$ 3 mil"))
        self.assertIn("cinquenta centavos", normalizar("R$0,50"))
        self.assertIn("dez de dezembro de dois mil e vinte e seis", normalizar("Dia 10/12/2026"))
        self.assertIn("catorze e trinta", normalizar("às 14h30"))
        self.assertIn("nove horas", normalizar("às 9h"))
        self.assertIn("dez por cento", normalizar("10% de desconto"))

    def test_concordancia_e_nomes(self):
        t = normalizar("Joe marcou 2 reuniões e 1 avaliação com 2 clientes.")
        self.assertTrue(t.startswith("Djôu"))
        self.assertIn("duas reuniões", t)
        self.assertIn("uma avaliação", t)
        self.assertIn("dois clientes", t)
        self.assertIn("número quarenta e dois", normalizar("nota nº 42"))

    def test_limpeza(self):
        self.assertEqual(normalizar("**Oi** 🎉 veja https://x.com"), "Oi veja o link.")
        self.assertEqual(normalizar("- um\n- dois"), "um. dois.")

    def test_divisao(self):
        partes = dividir("Frase curta. " * 100, 300)
        self.assertTrue(all(len(p) <= 300 for p in partes))
        self.assertEqual(" ".join(partes).count("Frase curta."), 100)
        self.assertTrue(all(len(p) <= 120 for p in dividir("palavra " * 200, 120)))


@unittest.skipUnless(os.path.exists(os.path.join(os.environ.get("VOZ_MODELOS", "modelos"), "kokoro-v1.0-q8.onnx")), "modelo não instalado")
class Audio(unittest.TestCase):
    def test_gera_audio_em_portugues(self):
        try:
            from fastapi.testclient import TestClient
        except (ImportError, RuntimeError) as e:  # cliente de teste opcional (pip install httpx)
            self.skipTest(f"cliente de teste indisponível: {e}")

        from servidor_voz import app

        c = TestClient(app)
        r = c.post("/falar", json={"texto": "Olá, tudo bem?", "voz": "pf_dora", "velocidade": 1})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.content[:4], b"RIFF")
        self.assertGreater(len(r.content), 24000)
        self.assertEqual(c.post("/falar", json={"texto": "oi", "voz": "xx_nao_existe"}).status_code, 400)
        ids = [v["id"] for v in c.get("/vozes").json()["vozes"]]
        self.assertTrue({"pf_dora", "pm_alex", "pm_santa"} <= set(ids))


if __name__ == "__main__":
    unittest.main(verbosity=1)
