"""Quem pergunta "quem é você?" ouve que é um clone, sempre."""
import unittest

from dhs_brain.persona import Persona, build_messages, disclosure


class Identidade(unittest.TestCase):
    def setUp(self):
        self.p = Persona(name="Helena")

    def test_responde_que_e_clone(self):
        for pergunta in (
            "Bom dia. Quem é você e o que você faz?", "Você é quem?", "Se apresenta pra gente, por favor.", "Qual é o seu nome?",
            "Como você se chama?", "Você é uma pessoa de verdade?", "Você é um robô?", "Com quem eu estou falando?",
        ):  # fmt: skip
            self.assertIn("clone digital de Helena, uma inteligência artificial", disclosure(self.p, pergunta), pergunta)
            self.assertIn("já respondeu que é o clone", build_messages(self.p, [], pergunta)[-1]["content"], pergunta)

    def test_nao_atrapalha_as_outras(self):
        for pergunta in ("Quem é o responsável pela obra?", "Qual é o nome do cliente?", "O que você acha do prazo?", "Você é da área comercial?"):
            self.assertEqual(disclosure(self.p, pergunta), "", pergunta)


if __name__ == "__main__":
    unittest.main()
