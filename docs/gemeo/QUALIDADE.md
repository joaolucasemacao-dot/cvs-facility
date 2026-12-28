# Qualidade do rosto e da voz

Medido em dezembro de 2026, com pessoas sintéticas, numa máquina de 4 núcleos **sem placa de vídeo**. O vídeo medido é o que o
convidado recebe pela internet, e não o que sai do gerador.

**Resumo honesto.** Escutando, o rosto é a própria gravação da pessoa: a pele, os olhos e as piscadas são reais. Falando, só a boca
é redesenhada. O resultado é convincente numa chamada de vídeo, mas **fica abaixo dos melhores serviços pagos em expressão**, porque ele não cria
emoção nova. **A qualidade não está aprovada**: falta a comparação lado a lado e falta o dono julgar o próprio rosto.

## O que não foi possível comparar

Não há conta em nenhum dos serviços de referência, e as páginas deles não abriram neste ambiente. A coluna “referência” abaixo vem do que
eles **anunciam**, e não de medição nossa. Para uma comparação justa, a mesma pessoa precisa gravar o mesmo vídeo nos dois lugares.

## Os 10 pontos

| Ponto | Como o nosso faz | Medido aqui | O que as referências anunciam | Avaliação |
| --- | --- | --- | --- | --- |
| Semelhança facial | Vídeo da própria pessoa | Fora da boca, os pixels são da gravação | Cópia treinada com cerca de 2 min de vídeo | Forte |
| Textura da pele | Gravação; a boca é desenhada a partir de um quadro da própria pessoa | 720 linhas. Boca um pouco mais suave que o resto | HeyGen pede gravação em 1080p. Beyond Presence: 1080p, segundo listas de terceiros | Boa, com resolução menor |
| Olhos | Da gravação | Não seguem quem fala | Tavus: olhar e emoção gerados na hora | Naturais, mas não reagem |
| Lábios | Movimento contínuo, desenhado com a boca da pessoa: 35 posições por posição da cabeça e o caminho entre elas. O som diz a abertura e a largura a cada 40 ms | Em vozes que o programa nunca ouviu: correspondência de 0,79 na abertura e 0,81 na largura; 87% dos fechamentos de “p”, “b” e “m” pegos | Boca e rosto inteiro gerados juntos | Boa. A língua não é desenhada à parte |
| Cabeça | Trechos da gravação e, por cima, o gesto que acompanha a força da voz: desce na sílaba forte e muda de inclinação entre as frases | 9° de giro e 5° de inclinação da gravação, mais 2° a 3° do gesto | Movimento gerado conforme a fala | Natural. O fundo colado à cabeça cede um pouco |
| Microexpressões | Só as gravadas | Sorriso leve quase constante (0,62 a 0,77 de 1) | Tavus Phoenix-4: emoção controlada ao vivo | **Abaixo** |
| Piscadas | Da gravação | 10 a 14 por minuto; uma pessoa pisca de 10 a 20 | Geradas | Forte |
| Expressão ao escutar | Trecho “escutando”, com aceno | Acena em pausas do outro | HeyGen usa também um trecho gravado escutando. Tavus reage ao que ouve | Igual ao HeyGen, abaixo do Tavus |
| Expressão ao falar | Trechos com a cabeça em movimento | Não muda com o assunto | Tavus e D-ID: emoção escolhida | **Abaixo** |
| Continuidade | Emendas com a cabeça na mesma posição | 25 quadros por segundo; no máximo 1 perdido em 5 s. Maior parada: 0,4 s | 25 a 35 quadros por segundo | Boa |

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

- Tavus: <https://docs.tavus.io/sections/replica/overview.md> e <https://tavus.io/post/phoenix-4-real-time-human-rendering-with-emotional-intelligence>
- HeyGen: <https://help.heygen.com/en/articles/9612935-liveavatar-custom-avatar-creation-guide> e <https://docs.liveavatar.com/docs/core-concepts/avatars>
- D-ID: <https://www.prnewswire.com/il/news-releases/d-id-launches-v4-expressive-visual-agents-for-real-time-llm-connected-interaction-at-enterprise-scale-302714463.html>
- Beyond Presence: não há fonte oficial entre as encontradas; o número vem de <https://makerstack.co/reviews/beyond-presence-review/>
