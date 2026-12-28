"""python -m unittest provas.test_rosto: o corpo que escuta, o olhar, a respiração e o "entendi" chegam ao quadro que o convidado vê."""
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


def rosto_de_teste(pasta: Path, olhos: bool = True, camadas: bool = False, versao: int = VERSION) -> None:
    fundo = np.random.default_rng(0).integers(60, 190, (A // 8, L // 8, 3), np.uint8)
    fundo = cv2.resize(fundo, (L, A), interpolation=cv2.INTER_CUBIC)
    pagina = fundo
    if camadas:  # a pessoa em cima e, embaixo, o recorte dela em meia resolução
        pagina = np.zeros((A * 3 // 2, L, 3), np.uint8)
        pagina[:A] = fundo
        cv2.ellipse(pagina, (80, A + 60), (30, 45), 0, 0, 360, (255, 255, 255), -1)
        cv2.rectangle(pagina, (40, A + 100), (120, A + 119), (255, 255, 255), -1)
        parede = np.full((A, L, 3), 150, np.uint8)
        parede[:, 40:46] = 20
        cv2.imwrite(str(pasta / "backdrop.webp"), parede, [cv2.IMWRITE_WEBP_QUALITY, 101])
    saida = cv2.VideoWriter(str(pasta / "falando.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 25, pagina.shape[1::-1])
    for _ in range(11):
        saida.write(pagina)
    saida.release()
    boca = np.zeros((40, 40, 4), np.uint8)
    boca[8:32, 8:32] = (40, 40, 200, 255)
    cv2.imwrite(str(pasta / "mouths.webp"), np.vstack([np.hstack([boca, boca])] * (3 if versao > 4 else 2)))
    dados = {
        "version": versao, "fps": 25, "width": L, "height": A, "at": [[140, 140]],
        "mouth": {"open": [0.0, 1.0], "wide": [0.0, 1.0], "columns": 2, "width": 40, "height": 40},
        "head": {"size": 120, "center": [160, 120], "neck": [160, 215], "nose": [160, 125], "brows": [160, 85],
                 "mouth": [160, 155], "corners": [[142, 155], [178, 155]]},
        "clips": {"falando": {"frames": [[0, *RAPIDO]] * 20}}, "layers": camadas,
    }  # fmt: skip
    if olhos:
        total = len(manners.EYES) - 1
        olho = np.zeros((20, 60, 4), np.uint8)
        olho[2:18, 2:58] = (0, 255, 0, 255)
        cv2.imwrite(str(pasta / "eyes.webp"), np.hstack([olho] * total))
        dados["eyes"] = {"columns": total, "width": 60, "height": 20, "count": total, "at": [130, 90]}
    (pasta / "live.json").write_text(json.dumps(dados))


class Passeio(unittest.TestCase):
    """A gravação de 10 s não pode virar um GIF: as piscadas vêm em intervalos irregulares e a emenda não dá tranco."""

    def andar(self, minutos=10, com_olhos=True):
        from gemeo.rosto import Passeio

        t = np.arange(249) / 25
        muda = 1 + np.abs(np.sin(2 * t)) + 0.5 * np.abs(np.sin(5.3 * t))
        abertos = np.ones(250)
        for i in (58, 145, 223):
            abertos[i : i + 3] = 0.8
        passeio = Passeio(muda, abertos if com_olhos else None, 25)
        return passeio, muda, np.array([passeio.andar() for _ in range(25 * 60 * minutos)])

    def test_as_piscadas_nao_formam_um_padrao(self):
        passeio, _, onde = self.andar()
        fechado = np.isin(onde, passeio.piscadas)
        comecos = np.flatnonzero(fechado[1:] & ~fechado[:-1]) / 25
        intervalos = np.diff(comecos)
        self.assertTrue(9 <= len(comecos) / 10 <= 24, len(comecos) / 10)  # por minuto, como numa pessoa conversando
        self.assertGreater(intervalos.std(), 0.8)
        self.assertGreater(intervalos.min(), 0.6)
        for volta in range(25 * 5, 25 * 60, 5):  # nenhum trecho de um minuto se repete em outro atraso
            self.assertLess((onde[: 25 * 60] == onde[volta : volta + 25 * 60]).mean(), 0.75)

    def test_so_muda_de_sentido_onde_a_pessoa_esta_quieta(self):
        for com_olhos in (True, False):
            passeio, muda, onde = self.andar(2, com_olhos)
            passo = np.diff(onde)
            self.assertLessEqual(np.abs(passo).max(), 1)
            viradas = onde[1:-1][passo[1:] != passo[:-1]]
            viradas = viradas[(viradas > 0) & (viradas < 249)]
            self.assertGreater(len(viradas), 5)
            self.assertTrue(passeio.calmos[viradas].all())
            self.assertLess(muda[viradas].max(), np.quantile(muda, 0.6))


class Corpo(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.pasta.cleanup()

    def abrir(self, olhos: bool = True, camadas: bool = False):
        from gemeo.rosto import Rosto

        rosto_de_teste(Path(self.pasta.name), olhos, camadas)
        return Rosto(Path(self.pasta.name))

    def test_o_aceno_mexe_a_cabeca_e_o_ultimo_quadro_fica(self):
        rosto = self.abrir()
        parado = rosto.quadro(None).astype(int)
        rosto.gesticular(manners.nod(2, 38, 1))
        quadros = [rosto.quadro(None).astype(int) for _ in range(60)]
        self.assertGreater(max(np.abs(q - parado).mean() for q in quadros[:20]), 0.4)
        self.assertAlmostEqual(rosto.gesto[1], manners.LEAN / 100, delta=0.09)  # segue inclinado, ouvindo

    def test_o_corpo_inteiro_se_move_e_o_fundo_nao(self):
        rosto = self.abrir(camadas=True)
        parado = rosto.quadro(None).astype(int)
        rosto.gesticular([[60, 100, 100, 0, 0, 0]])
        quadros = [rosto.quadro(None).astype(int) for _ in range(80)]
        for quadro in quadros:
            self.assertEqual(np.abs(quadro[:, :60] - parado[:, :60]).max(), 0)  # o poste e a parede ficam no lugar
        self.assertGreater(np.abs(quadros[-1][205:235, 90:230] - parado[205:235, 90:230]).mean(), 1)  # os ombros vão junto
        self.assertGreater(rosto.corpo.tronco[0], 0.8)

    def test_quem_escuta_nunca_congela(self):
        from gemeo.rosto import Corpo as Tronco

        corpo, poses = Tronco(), []
        for _ in range(25 * 20):
            corpo.andar(np.array([0.1, 0.2, 0, 0, 0.1]), False, 0.04)
            poses.append(corpo.pose[:3])
        faixa = np.ptp(poses[50:], axis=0)
        self.assertTrue((faixa > 0.05).all() and (faixa < 0.2).all())
        self.assertLess(np.abs(np.diff(poses[50:], axis=0)).max(), 0.01)

    def test_nada_da_tranco_e_o_peito_respira(self):
        rosto = self.abrir(camadas=True)
        rosto.gesticular([[0, 100, 0, 0, 0, 0]])
        poses, ar = [], []
        for _ in range(110):
            rosto.quadro(None)
            poses.append(rosto.gesto[1])
            ar.append(rosto.corpo.ar)
        self.assertLess(np.abs(np.diff([0, *poses])).max(), 0.13)
        self.assertLess(max(poses), 1.09)  # só o balanço de quem está sentado
        self.assertGreater(max(ar) - min(ar), 0.95)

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

    def test_o_clone_feito_antes_da_boca_do_f_continua_falando(self):
        from gemeo.rosto import Rosto

        presa = (63 * 64 + 20) * 64 + 32
        rosto_de_teste(Path(self.pasta.name), versao=4)
        antigo = Rosto(Path(self.pasta.name))
        for _ in range(10):
            quadro = antigo.quadro(presa, [0, 0, 0, 0, 0, 0])
        self.assertGreater(int(quadro[160, 160, 2]), 180)  # a boca está desenhada
        rosto_de_teste(Path(self.pasta.name), versao=3)
        with self.assertRaises(ValueError):
            Rosto(Path(self.pasta.name))

    def test_quem_fala_larga_o_gesto_e_o_entendi_nao(self):
        rosto = self.abrir()
        rosto.gesticular(manners.nod(2, 38, 1))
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
        self.assertLess(rosto.mostrada[1], -0.15)

    def test_sem_sorriso_gravado_o_rosto_sorri_de_leve(self):
        rosto = self.abrir()
        rosto.gesticular(manners.smile(1))
        for _ in range(45):
            rosto.quadro(None)
        self.assertGreater(rosto.gesto[4], 0.4)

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
        rindo = [rosto.quadro(None).astype(int) for _ in range(25)][-1]
        meio = np.s_[95:135, 135:185]
        self.assertLess(rindo[meio].mean(), parado[meio].mean() - 8)  # a dobra do sorriso escurece
        self.assertLess(np.abs(rindo[:20] - parado[:20]).mean(), 0.5)  # o fundo não se mexe
        rosto.gesticular([[0] * 6])
        volta = [rosto.quadro(None).astype(int) for _ in range(40)][-1]
        self.assertLess(np.abs(volta - parado).mean(), 0.5)

    def test_a_expressao_continua_enquanto_ele_fala(self):
        rosto = self.com_expressoes()
        parado = rosto.quadro(None).astype(int)
        for _ in range(25):
            quadro = rosto.quadro(0, [0, 0, 0, 0, 80, 0]).astype(int)
        self.assertLess(quadro[95:125, 135:185].mean(), parado[95:125, 135:185].mean() - 6)


class Entendi(unittest.TestCase):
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
