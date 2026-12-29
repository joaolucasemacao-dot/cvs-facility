# O rosto gerado

O método antigo desenhava 35 bocas antes da conversa e colava uma delas por cima de um vídeo. De perto dava para ver: boca sem profundidade,
dente borrado e corpo parado. Ele deixou de ser o rosto principal. Agora **a pessoa inteira é criada de novo a cada quadro**, a partir de um
retrato e do som da fala. É o mesmo princípio da Nuance Labs, com outro modelo.

## O que é e o que não é

| | Nuance Labs (Nuplex) | CVS |
| --- | --- | --- |
| Rosto criado a cada quadro | Sim | **Sim**, com o SoulX-FlashHead 1.3B |
| Voz e rosto no mesmo modelo | Sim | Não: a voz vem primeiro, e o rosto nasce dela |
| Reage a quem fala, com expressão criada no instante | Sim | Em parte: calada ela continua viva, mas não lê o seu rosto |
| Português do Brasil | Não | **Sim** |
| O rosto e a voz do próprio cliente | Não | **Sim**, com autorização |
| Onde roda | Servidores deles | Na sua máquina, com placa NVIDIA |

O modelo da Nuance é fechado. Ninguém de fora consegue copiar o modelo; o que dá para reproduzir é o comportamento e a qualidade da imagem.

## Como funciona

1. **Retrato.** Dos vídeos do cadastro sai o melhor instante: de frente, nítido, olhos abertos, boca em repouso. O fundo é trocado por um
   estúdio escuro. Clones e rostos prontos que já existiam ganham esse retrato sozinhos, sem regravar.
2. **Gerador** (`gemeo/gerador.py`). Um processo à parte, na máquina com a placa. Recebe os últimos 8 s de som e os últimos quadros mostrados
   e devolve o próximo pedaço de vídeo: 28 quadros na versão Pro, 24 na Lite.
3. **Palco** (`gemeo/gerado.py`). Mantém uma fila curta de instantes prontos. Quando chega uma resposta ou uma interrupção, corta a fila e
   continua dos quadros que a pessoa acabou de ver.
4. **Sem placa**, ou se o gerador não acompanha a conversa, o clone usa o rosto simples, e o painel mostra o motivo.

## Qual placa

| Versão | Imagem | Placa para uma conversa ao vivo | Licença dos pesos |
| --- | --- | --- | --- |
| **Pro** (padrão) | Dentes separados, olhos nítidos | RTX 5090: 30,6 quadros por segundo com a aceleração ligada, segundo os autores | Apache-2.0 |
| Lite | Mais leve; dentes borram em movimento rápido | RTX 4090: 96 quadros por segundo, até 3 conversas, segundo os autores | Apache-2.0, e OpenRAIL-M na peça de imagem |

**Nenhuma placa foi testada por nós**: não há nenhuma neste ambiente. Os números são dos autores. Ao ligar, o gerador mede a própria máquina e
só se oferece para conversas se acompanhar.

## Ligar

No `.env` de `motor/instalar`, na máquina com a placa (com o NVIDIA Container Toolkit instalado):

```
GEMEO_ROSTO_URL=http://rosto:8795
GEMEO_ROSTO_CHAVE=   # openssl rand -hex 24
ROSTO_VERSAO=pro     # ou lite
```

```
docker compose --profile placa up -d --build
```

A primeira vez baixa cerca de 7 GB e prepara a placa. O painel **Lugares para reuniões** passa a dizer “Rosto gerado em tempo real”.
Se a placa estiver em outra máquina, use uma rede privada entre as duas: a imagem viaja sem compressão, perto de 160 Mb/s por conversa.

| Variável | Para quê |
| --- | --- |
| `GEMEO_ROSTO_URL` | Onde está o gerador. Vazia: rosto simples |
| `GEMEO_ROSTO_CHAVE` | Senha entre o trabalhador e o gerador |
| `ROSTO_VERSAO` | `pro` ou `lite` |
| `FLASHHEAD_LOSSY_ACCEL` | `1` liga a aceleração dos autores, com uma perda leve de qualidade. É o que põe a Pro ao vivo numa RTX 5090 |
| `GEMEO_ROSTO_ALTURA` | Altura do vídeo que sai para a sala. Vale 720 |

## Medir

```
cd motor && python -m provas.medir_rosto video.mp4 outro.mp4
```

O vídeo de prova tem 21 s, com uma pessoa sintética, feito com a versão Pro pelo mesmo código da CVS. Ele foi **gerado sem placa, fora do
tempo real**: cerca de 210 s de conta para cada 1,12 s de vídeo. O antigo é um trecho de 20 s do rosto simples, com outra personagem.

| | Rosto simples | Rosto gerado |
| --- | --- | --- |
| Nitidez da boca aberta | 5,2 | **9,0** |
| Nitidez dos olhos | 5,8 | **9,6** |
| Movimento do corpo | 0,06 | **1,17** |
| Giro da cabeça | 5,6° | **14,5°** |
| Variação do sorriso | 0,05 | **0,28** |
| Variação do olhar | 0,10 | **0,18** |
| Piscadas por minuto | 18 | 34 |
| Movimento brusco da cabeça (menor é melhor) | 33 | 38 |
| Boca acompanhando o volume da voz (1 seria igual) | 0,47 | 0,46 |

Os três últimos números não melhoraram: ela pisca mais que o comum, mexe a cabeça um pouco mais rápido e acompanha o volume da voz do mesmo jeito.

## O que ainda falta

- **Conversa ao vivo com placa de vídeo: nunca testada.** As ligações foram testadas de ponta a ponta com um gerador de mentira no lugar da placa.
- **Demora.** O rosto é feito em pedaços. Pela conta, a Pro numa RTX 5090 pode somar até 1,8 s à resposta, e a Lite numa RTX 4090, 0,4 s. Não medido.
- **Escuta.** Calada, ela pisca e respira, mas se mexe pouco. Dar a ela a voz da pessoa para reagir fazia a boca abrir na hora errada.
- **Dente em troca rápida de som** ainda amacia em alguns quadros.
- **Conversa longa.** Em 22 s a cor da pele variou pouco e voltou ao lugar. Dez minutos não foram testados.
- **Mãos, e gestos sob comando:** o modelo não faz.
