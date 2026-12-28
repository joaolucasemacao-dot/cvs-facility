# Qualidade do rosto e da voz

Medido em dezembro de 2026, com pessoas sintéticas, numa máquina de 4 núcleos **sem placa de vídeo**. O vídeo medido é o que o
convidado recebe pela internet, e não o que sai do gerador.

> A conversa por vídeo refeita, com as medidas novas de resposta, voz pronta e escuta, está em [CONVERSA.md](CONVERSA.md). Os números de resposta desta página são da voz clonada e da versão anterior.

**Resumo honesto.** O rosto é a própria gravação da pessoa. Por cima dela, são desenhados do mesmo rosto a boca que fala, as piscadas e o
olhar que acompanham a conversa. O resultado é convincente numa chamada de vídeo, mas **fica abaixo dos melhores serviços pagos em
expressão**: são quatro expressões que se misturam, e eles geram o rosto inteiro a cada instante. **A qualidade não está aprovada**: falta a comparação lado a lado e falta o dono julgar o próprio rosto.

## O que não foi possível comparar

Não há conta em nenhum dos serviços de referência, e as páginas deles não abriram neste ambiente. A coluna “referência” abaixo vem do que
eles **anunciam**, e não de medição nossa. Para uma comparação justa, a mesma pessoa precisa gravar o mesmo vídeo nos dois lugares.

## Os 10 pontos

| Ponto | Como o nosso faz | Medido aqui | O que as referências anunciam | Avaliação |
| --- | --- | --- | --- | --- |
| Semelhança facial | Vídeo da própria pessoa | Fora da boca, os pixels são da gravação | Cópia treinada com cerca de 2 min de vídeo | Forte |
| Textura da pele | Gravação; a boca é desenhada a partir de um quadro da própria pessoa | 720 linhas. Boca um pouco mais suave que o resto | HeyGen pede gravação em 1080p. Beyond Presence: 1080p, segundo listas de terceiros | Boa, com resolução menor |
| Olhos | Da gravação e, por cima, 9 desenhos do mesmo rosto: pálpebra, direção do olhar e aperto de quem sorri | Desviam ao pensar e voltam; piscada demorada na ênfase | Emma: olhar que se perde e volta, piscada longa. Tavus: olhar gerado na hora | Boa. Não seguem a posição de quem fala |
| Lábios | Movimento contínuo, desenhado com a boca da pessoa: 35 posições por posição da cabeça e o caminho entre elas. O som diz a abertura e a largura a cada 40 ms | Em vozes que o programa nunca ouviu: correspondência de 0,79 na abertura e 0,81 na largura; 87% dos fechamentos de “p”, “b” e “m” pegos | Boca e rosto inteiro gerados juntos | Boa. A língua não é desenhada à parte |
| Cabeça | Trechos da gravação e, por cima, o gesto que acompanha a força da voz: desce na sílaba forte e muda de inclinação entre as frases | 9° de giro e 5° de inclinação da gravação, mais até 4° do gesto. Pescoço, ombros e tronco vão junto, com atraso e peso | Movimento gerado conforme a fala | Natural. O fundo fica parado: a pessoa é separada dele ao criar o clone |
| Microexpressões | Sorriso largo, surpresa, preocupação e atenção, desenhados no rosto inteiro da pessoa ao criar o clone | Bochecha, testa, olhos e boca mudam juntos, com força contínua. Dependem de palavras claras | Tavus Phoenix-4: emoção controlada ao vivo | **Abaixo** |
| Piscadas | Da gravação | 10 a 14 por minuto; uma pessoa pisca de 10 a 20 | Geradas | Forte |
| Expressão ao escutar | Acena, sorri, estranha e, nas falas longas, diz “Entendi.” ou “Pode falar.” na voz da pessoa | Ver “Como ele se comporta” | Emma e Tavus reagem ao que ouvem e veem | Perto no comportamento, abaixo na variedade |
| Expressão ao falar | Cabeça, sobrancelha, olhar e sorriso acompanham a voz e o sentido da frase | Cordial, alegre, preocupado e surpreso, frase a frase, sem parar a boca | Tavus e D-ID: emoção escolhida | **Abaixo** |
| Continuidade | Emendas com a cabeça na mesma posição | 25 quadros por segundo; no máximo 1 perdido em 5 s. Maior parada: 0,4 s | 25 a 35 quadros por segundo | Boa |

## Como ele se comporta

A referência é a [Emma, da Nuance Labs](https://www.nuancelabs.ai/research/meet-emma-the-first-nuplex-persona), de novembro de 2026. As páginas
deles não abriram neste ambiente: o que está aqui vem de trechos mostrados por buscas, e ninguém daqui conversou com ela. O modelo dela é fechado e
gera voz e rosto juntos, em servidores próprios. **O nosso não é igual por dentro**: repete o comportamento descrito, com regras ligadas ao que acontece.

| O que a Emma faz, segundo a empresa | O que o nosso faz | Quando |
| --- | --- | --- |
| Acena enquanto você fala | Aceno de 1 ou 2 descidas, maior quanto mais a pessoa falou | Na pausa de quem fala, ou quando a voz baixa depois de 8 s sem pausa; no máximo um a cada 4 s, e nunca dois do mesmo tamanho seguidos |
| Diz “mm-hm” | “Entendi.”, “Certo.”, “Pode falar.”, na voz da pessoa e baixinho. Nenhum som sem sentido | Só depois de 6 s de fala, se a entonação ou as palavras mostram que ela vai continuar; no máximo um a cada 14 s |
| Sorri e reage ao tom | Sorriso, preocupação ou surpresa | Quando a transcrição parcial traz uma palavra clara, uma pergunta, uma hesitação ou um número importante. Ele não lê a emoção na voz |
| Olhos que se perdem e voltam | Olha para cima e para o lado, e volta | Ao pensar na resposta e ao começar algumas ideias |
| Piscada longa para dar ênfase | Piscada demorada | Na sílaba mais forte, no máximo a cada 7 s |
| Pausas de quem pensa no que diz | Pausa depois de cada frase conforme a pontuação, e um respiro antes de falar | Vírgula curta, pergunta e reticência mais longas |
| Cabeça que acompanha o que ela diz | Desce na sílaba forte, muda de lado entre as frases | O tempo todo |
| Responde no tempo de uma pessoa (89% das vezes, em teste deles) | 0,5 a 0,8 s | Se a pessoa avisa que vai contar algo, ele espera até 1,3 s e não toma a vez |

Num grupo, ele acena mas não diz nada: atrapalharia os outros. No modo “ouvir”, nenhum som sai. O mesmo jeito vale para todos os clones;
os criados antes desta versão precisam ser refeitos para ganhar o olhar, as piscadas desenhadas e o fundo parado.

## A voz

| Medida | Resultado |
| --- | --- |
| Semelhança com a gravação (1 é a mesma voz) | 0,989 |
| Palavras entendidas por um transcritor | Todas |
| Tempo para gerar 1 s de fala, com a máquina livre | 1,1 a 1,2 s |
| Tempo para gerar 1 s de fala, durante a reunião | 1,1 a 2 s; com três reuniões, 2 a 7 s |

Abaixo de 1 s, a conversa flui. Esta máquina fica pouco acima disso, e o motor junta um pedaço da frase antes de falar.

## O tempo de resposta

| Situação, na máquina de 4 núcleos | Primeira reação | Resposta com conteúdo |
| --- | --- | --- |
| 1 reunião, versão atual, 6 perguntas a 2 clones | 0,5 a 0,8 s | 4,5 a 8,7 s |
| 1 reunião, versão anterior, 30 minutos, 80 perguntas | 0,8 s no meio da lista; 1,2 s na pior | 10 s no meio da lista; de 4,5 a 17 s |
| 2 reuniões | 0,9 a 1,1 s | 14 a 15 s |
| 3 reuniões, na instalação final | 0,7 a 2,2 s | 9 a 33 s |

Na versão atual, a primeira reação é uma frase inteira na voz da pessoa (“Entendi o que você quis dizer. Deixa eu te explicar.”), e uma
segunda frase entra se a resposta ainda não ficou pronta. Ainda assim, nas reuniões medidas sobrou uma pausa de 1,5 a 3,7 s na maioria das
respostas. No estúdio instalado no computador, sem transmitir vídeo, a maior pausa em 6 respostas foi de 0,4 s.

Uma conversa natural pede a resposta em 1 a 2 s. **Esta máquina não serve para venda.** O sistema sabe disso: aceita uma reunião,
ou duas quando há folga, e recusa a seguinte com aviso.

Do tempo de uma reunião, cerca de 0,5 s é esperar a pessoa terminar, 2 a 4 s é pensar e o resto é gerar a voz. As duas últimas
partes são as que uma placa de vídeo acelera.

## O que falta para o nível dos melhores

1. **Placa de vídeo no servidor.** O código já escolhe o modelo inteiro de voz quando encontra uma placa NVIDIA. **Isso nunca foi testado**, porque não há placa aqui.
2. **Um rosto que cria a expressão.** O candidato é o [SoulX-FlashHead](https://github.com/Soul-AILab/SoulX-FlashHead), de licença Apache-2.0. Os autores anunciam três conversas ao vivo numa RTX 4090. **Não está integrado**: sem placa, não há como testar, e integrar sem testar seria fingir.
   O lugar dele está separado: só `motor/gemeo/rosto.py` desenha o rosto.
3. **Ou um serviço pago**, como o [LiveAvatar](https://help.heygen.com/en/articles/12758516-introducing-liveavatar), de US$ 0,10 a 0,25 por minuto. O rosto da pessoa iria para outra empresa, e por isso não foi ligado.

O nosso rosto atual continua útil como opção leve, para quem não tem placa.

## Fontes

- Nuance Labs: <https://www.nuancelabs.ai/research/meet-emma-the-first-nuplex-persona>
- Tavus: <https://docs.tavus.io/sections/replica/overview.md> e <https://tavus.io/post/phoenix-4-real-time-human-rendering-with-emotional-intelligence>
- HeyGen: <https://help.heygen.com/en/articles/9612935-liveavatar-custom-avatar-creation-guide> e <https://docs.liveavatar.com/docs/core-concepts/avatars>
- D-ID: <https://www.prnewswire.com/il/news-releases/d-id-launches-v4-expressive-visual-agents-for-real-time-llm-connected-interaction-at-enterprise-scale-302714463.html>
- Beyond Presence: não há fonte oficial entre as encontradas; o número vem de <https://makerstack.co/reviews/beyond-presence-review/>
