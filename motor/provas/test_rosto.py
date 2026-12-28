"""python -m unittest provas.test_rosto: o corpo que escuta, o olhar e o "aham" chegam ao quadro que o convidado vê."""
import base64
import json
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np
from dhs_avatar import manners
from dhs_avatar.mouths import VERSION

L, A = 320, 240
RAPIDO = [1, 0, 0, 0, 1, 0]


def rosto_de_teste(pasta: Path, olhos: bool = True) -> None:
    fundo = np.random.default_rng(0).integers(60, 190, (A // 8, L // 8, 3), np.uint8)
    fundo = cv2.resize(fundo, (L, A), interpolation=cv2.INTER_CUBIC)
    for nome in ("ouvindo", "falando"):
        saida = cv2.VideoWriter(str(pasta / f"{nome}.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 25, (L, A))
        for _ in range(11):
            saida.write(fundo)
        saida.release()
    boca = np.zeros((40, 40, 4), np.uint8)
    boca[8:32, 8:32] = (40, 40, 200, 255)
    cv2.imwrite(str(pasta / "mouths.webp"), np.vstack([np.hstack([boca, boca])] * 2))
    trecho = {"frames": [[0, *RAPIDO]] * 20, "meet": list(range(20))}
    dados = {
        "version": VERSION, "fps": 25, "width": L, "height": A, "at": [[140, 140]],
        "mouth": {"open": [0.0, 1.0], "wide": [0.0, 1.0], "columns": 2, "width": 40, "height": 40},
        "head": {"size": 120, "center": [160, 120], "neck": [160, 215], "nose": [160, 125], "brows": [160, 85],
                 "mouth": [160, 155], "corners": [[142, 155], [178, 155]]},
        "clips": {"ouvindo": trecho, "falando": trecho},
    }  # fmt: skip
    if olhos:
        total = len(manners.EYES) - 1
        olho = np.zeros((20, 60, 4), np.uint8)
        olho[2:18, 2:58] = (0, 255, 0, 255)
        cv2.imwrite(str(pasta / "eyes.webp"), np.hstack([olho] * total))
        dados["eyes"] = {"columns": total, "width": 60, "height": 20, "count": total, "at": [130, 90]}
    (pasta / "live.json").write_text(json.dumps(dados))


class Corpo(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.pasta.cleanup()

    def abrir(self, olhos: bool = True):
        from gemeo.rosto import Rosto

        rosto_de_teste(Path(self.pasta.name), olhos)
        return Rosto(Path(self.pasta.name))

    def test_o_aceno_mexe_a_cabeca_e_o_ultimo_quadro_fica(self):
        rosto = self.abrir()
        parado = rosto.quadro(None).astype(int)
        rosto.gesticular(manners.nod(2, 72, 1))
        quadros = [rosto.quadro(None).astype(int) for _ in range(60)]
        self.assertGreater(np.abs(quadros[6] - parado).mean(), 1)
        self.assertAlmostEqual(rosto.gesto[1], 0.34, places=2)  # segue inclinado, ouvindo

    def test_a_piscada_cobre_os_olhos_e_some(self):
        rosto = self.abrir()
        rosto.gesticular(manners.look(manners.curve(20), 0.0, manners.BLINK))
        verde = lambda q: int(q[100, 160, 1]) - int(q[100, 160, 2])  # noqa: E731
        cores = [verde(rosto.quadro(None)) for _ in range(20)]
        self.assertGreater(max(cores), 200)
        self.assertLess(abs(cores[-1]), 60)

    def test_rosto_sem_olhos_desenhados_continua_funcionando(self):
        rosto = self.abrir(olhos=False)
        rosto.gesticular(manners.ponder(1))
        self.assertEqual(rosto.quadro(None).shape, (A, L, 3))

    def test_quem_fala_larga_o_gesto_e_o_aham_nao(self):
        rosto = self.abrir()
        rosto.gesticular(manners.nod(3, 92, 1))
        rosto.quadro(70, None, True)
        self.assertTrue(rosto._gesto)
        rosto.quadro(70, [0, 0, 0, 0, 0, 0])
        self.assertFalse(rosto._gesto)

    def test_noticia_ruim_tira_o_sorriso_da_gravacao(self):
        rosto = self.abrir()
        rosto.gesticular(manners.concern(1))
        for _ in range(25):
            rosto.quadro(None)
        self.assertEqual(rosto._presenca, 1.0)
        self.assertLess(rosto.mostrada[1], -0.4)

    def test_sem_sorriso_gravado_o_rosto_sorri_de_leve(self):
        rosto = self.abrir()
        rosto.reagir("sorriso", manners.smile(1))
        for _ in range(20):
            rosto.quadro(None)
        self.assertGreater(rosto.gesto[4], 0.7)


    def com_expressoes(self):
        rosto_de_teste(Path(self.pasta.name))
        n = 192
        folha = np.full((n, n * 4, 3), 128, np.uint8)
        folha[60:130, 60:130] = (64, 90, 128)  # sorriso: a pele sobe e escurece no meio do rosto
        cv2.imwrite(str(Path(self.pasta.name) / "expressions.png"), folha)
        arquivo = Path(self.pasta.name) / "live.json"
        dados = json.loads(arquivo.read_text())
        dados["expressions"] = {"at": [58, 18], "step": 204 / n, "side": n, "reach": 12, "shade": 0.4}
        arquivo.write_text(json.dumps(dados))
        from gemeo.rosto import Rosto

        return Rosto(Path(self.pasta.name))

    def test_a_expressao_desenhada_muda_o_rosto_e_volta(self):
        rosto = self.com_expressoes()
        parado = rosto.quadro(None).astype(int)
        rosto.gesticular([[0, 0, 0, 0, 100, 0]] * 30)
        rindo = [rosto.quadro(None).astype(int) for _ in range(12)][-1]
        meio = np.s_[95:135, 135:185]
        self.assertLess(rindo[meio].mean(), parado[meio].mean() - 8)  # a dobra do sorriso escurece
        self.assertLess(np.abs(rindo[:20] - parado[:20]).mean(), 0.5)  # o fundo não se mexe
        rosto.gesticular([[0] * 6])
        volta = [rosto.quadro(None).astype(int) for _ in range(40)][-1]
        self.assertLess(np.abs(volta - parado).mean(), 0.5)

    def test_a_expressao_continua_enquanto_ele_fala(self):
        rosto = self.com_expressoes()
        parado = rosto.quadro(None).astype(int)
        for _ in range(15):
            quadro = rosto.quadro(0, [0, 0, 0, 0, 80, 0]).astype(int)
        self.assertLess(quadro[95:125, 135:185].mean(), parado[95:125, 135:185].mean() - 6)


class Aham(unittest.TestCase):
    def test_sai_fora_da_fila_da_resposta(self):
        from gemeo.palco import AMOSTRAS, Som

        som = Som()
        self.assertIsNone(som.murmurio())
        som.murmurar(np.frombuffer(base64.b64decode(base64.b64encode(np.ones(1500, "<i2").tobytes())), "<i2"), [65, 66])
        primeiro, segundo = som.murmurio(), som.murmurio()
        self.assertEqual((len(primeiro[0]), len(segundo[0])), (AMOSTRAS, AMOSTRAS))
        self.assertEqual((primeiro[1], segundo[1]), ((65, None, True), (66, None, True)))
        self.assertIsNone(som.murmurio())
        self.assertEqual((som.turno, som.tocado), (-1, 0))  # a contagem da resposta não andou


if __name__ == "__main__":
    unittest.main()
