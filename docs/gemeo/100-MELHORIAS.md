# 100 melhorias do rosto e da conversa

A lista que ninguém pediu item por item. Cada linha diz a verdade sobre onde está.

**77 feitas agora, 13 já existiam, 4 esperam uma placa de vídeo para medir e 6 não foram feitas.**

“Feito agora” quer dizer que está no código e foi conferido em teste ou em vídeo gravado. O rosto gerado só roda **ao vivo** com placa NVIDIA
(ver [ROSTO.md](ROSTO.md)), e isso ainda não foi testado.

## Boca

| # | Melhoria | Situação |
| --- | --- | --- |
| 1 | A boca nasce junto com o rosto; não há mais recorte colado por cima | Feito agora |
| 2 | Dentes de cima e de baixo separados, com sombra entre eles | Feito agora |
| 3 | Língua aparece nos sons que a usam | Feito agora |
| 4 | Fundo da boca escuro e com profundidade, não uma mancha lisa | Feito agora |
| 5 | Versão Pro do gerador, que guarda quatro vezes mais detalhe por lado que a Lite | Feito agora |
| 6 | Enquadramento mais perto: mais pontos de imagem para cada dente | Feito agora |
| 7 | A imagem é ampliada antes de ir para a rede, para a cor dos lábios e dos dentes não borrar | Feito agora |
| 8 | Realce só na luz, sem criar contorno branco na pele | Feito agora |
| 9 | 56% mais banda para o vídeo: dente é o primeiro a sumir quando falta | Feito agora |
| 10 | O retrato de partida é escolhido com a boca em repouso | Feito agora |
| 11 | Os últimos 8 s de som decidem a forma da boca, e não só a letra do instante | Feito agora |
| 12 | Som e imagem saem do mesmo relógio de 40 ms | Feito agora |
| 13 | “Aham” e “entendi” mexem a boca como fala de verdade | Feito agora |
| 14 | Queixo, bochecha e pescoço acompanham a abertura | Feito agora |
| 15 | Dente com cor de dente (marfim claro), por inteiro: nem azulado nem branco de papel, e só dentro da boca | Feito agora |

## Olhos

| # | Melhoria | Situação |
| --- | --- | --- |
| 16 | Olhos gerados a cada quadro, sem figuras trocadas | Feito agora |
| 17 | Piscadas irregulares, com a pálpebra passando por posições intermediárias | Feito agora |
| 18 | Sobrancelha e testa se mexem com a ênfase da voz | Feito agora |
| 19 | O sorriso aperta os olhos | Feito agora |
| 20 | O retrato de partida nunca sai com o olho meio fechado | Feito agora |
| 21 | Brilho nos olhos mantido no retrato de estúdio | Feito agora |
| 22 | Quantas vezes pisca e quanto o olhar varia viraram números que dão para comparar | Feito agora |
| 23 | Seguir com o olhar a posição de quem conversa | Não feito |
| 24 | Olhar para o lado de propósito quando está pensando | Não feito |

## Rosto e corpo

| # | Melhoria | Situação |
| --- | --- | --- |
| 25 | Cabeça, cabelo, ombros e roupa se movem juntos | Feito agora |
| 26 | Nada é entortado: a imagem não é esticada para fingir movimento | Feito agora |
| 27 | Nenhum vídeo repetido por baixo | Feito agora |
| 28 | Dobras do rosto mudam com a fala | Feito agora |
| 29 | Primeiro pedaço, que nasce borrado, é descartado antes de alguém ver | Feito agora |
| 30 | Um pedaço continua do outro pelos últimos quadros, sem corte visível | Feito agora |
| 31 | A cor é corrigida pelo retrato a cada pedaço, para a pele não ir mudando | Feito agora |
| 32 | O tranco virou medida: aceleração do nariz quadro a quadro | Feito agora |
| 33 | O movimento do corpo virou medida | Feito agora |
| 34 | Mãos e gestos de braço | Não feito |
| 35 | Trocar de humor sob comando, com um segundo retrato sorrindo | Não feito |
| 36 | Aceno de cabeça sob comando durante a escuta | Não feito |

## Estúdio e imagem

| # | Melhoria | Situação |
| --- | --- | --- |
| 37 | Fundo de estúdio carvão, quase preto | Feito agora |
| 38 | Luz suave atrás da cabeça para separar o cabelo do fundo | Feito agora |
| 39 | Grão leve no fundo, que evita as faixas do vídeo comprimido | Feito agora |
| 40 | O fundo da casa da pessoa é retirado, com cuidado nos fios do cabelo | Feito agora |
| 41 | A cor do fundo antigo é retirada da borda do cabelo | Feito agora |
| 42 | Cabeça sempre na mesma altura, com ombros dentro da imagem | Feito agora |
| 43 | Luz fraca é corrigida, respeitando o tom de pele | Feito agora |
| 44 | Pele azulada pela tela do computador é corrigida | Feito agora |
| 45 | Chiado de câmera de notebook é reduzido | Feito agora |
| 46 | 40 instantes da gravação são comparados para achar o melhor | Feito agora |
| 47 | Pessoa de lado, tremida ou piscando perde ponto na escolha | Feito agora |
| 48 | Na tela, a borda do vídeo se dissolve no fundo: some a moldura | Feito agora |
| 49 | Na chamada, a pessoa inteira cabe no quadro; no celular em pé, o rosto enche a largura | Feito agora |
| 50 | Clones criados antes ganham retrato de estúdio sem regravar | Feito agora |

## Conversa

| # | Melhoria | Situação |
| --- | --- | --- |
| 51 | Ela não espera o silêncio pronto acabar para começar a responder | Feito agora |
| 52 | Interrompida, cala em 40 ms | Feito agora |
| 53 | O rosto termina o gesto ao ser interrompida, em vez de congelar | Feito agora |
| 54 | O que ela ia dizer e não disse é jogado fora, inclusive o que estava sendo gerado | Feito agora |
| 55 | A palavrinha de escuta sai na hora, e não depois do silêncio | Feito agora |
| 56 | Voz que chega aos pedaços não abre buraco no meio da frase | Feito agora |
| 57 | Ouve enquanto fala | Já existia |
| 58 | Percebe se a pessoa terminou ou só respirou | Já existia |
| 59 | Começa com algo já gravado quando a resposta demora | Já existia |
| 60 | Nunca duas vozes ao mesmo tempo | Já existia |
| 61 | Negocia sem passar do limite que a empresa autorizou | Já existia |
| 62 | Lembra o que a pessoa contou, só com autorização | Já existia |
| 63 | Pausas de tamanho humano entre frases | Já existia |
| 64 | Vozes Cartesia e ElevenLabs prontas para ligar com a chave | Já existia |
| 65 | Falar, rir e suspirar com um modelo só, como a Nuance | Não feito |

## Velocidade e estabilidade

| # | Melhoria | Situação |
| --- | --- | --- |
| 66 | O rosto roda num processo só dele: se cair, a conversa não cai | Feito agora |
| 67 | Se o gerador cai, religa e continua dos últimos quadros | Feito agora |
| 68 | O tempo de cada pedaço é medido sem parar e ajusta a fila | Feito agora |
| 69 | A fila é a menor que a máquina aguenta | Feito agora |
| 70 | Várias conversas dividem a mesma placa, cada uma na sua vez | Feito agora |
| 71 | O número de lugares respeita a placa de vídeo | Feito agora |
| 72 | A placa é aquecida antes de aceitar a primeira pessoa | Feito agora |
| 73 | Se a máquina não acompanha, o rosto gerado não é oferecido ao vivo | Feito agora |
| 74 | Segundos de imagem parada aparecem no relatório | Feito agora |
| 75 | Emendas, descartes e religadas também | Feito agora |
| 76 | Sem placa, a conversa continua com o rosto simples, e o painel diz o motivo | Feito agora |
| 77 | Pro em tempo real numa RTX 5090 e Lite numa RTX 4090 | Falta medir na placa |
| 78 | Tempo de resposta com o rosto gerado ao vivo | Falta medir na placa |
| 79 | Conversa de 10 minutos sem a pessoa ir mudando de cara | Falta medir na placa |
| 80 | Três conversas na mesma placa | Falta medir na placa |

## Segurança e verdade

| # | Melhoria | Situação |
| --- | --- | --- |
| 81 | “Clone de IA” continua escrito na imagem o tempo todo | Já existia |
| 82 | A porta do gerador exige chave, conferida sem vazar tempo | Feito agora |
| 83 | A chave nunca vai para o navegador nem para o registro | Feito agora |
| 84 | O retrato viaja junto do pacote cifrado do clone | Feito agora |
| 85 | O retrato some do servidor quando a conversa acaba | Já existia |
| 86 | Clonar pede autorização falada da própria pessoa | Já existia |
| 87 | Ninguém instala rosto de terceiro pelos rostos prontos | Já existia |
| 88 | O rosto de demonstração é de uma pessoa que não existe, e não o da Emma | Feito agora |
| 89 | A versão Pro tem licença que permite vender (Apache-2.0), conferida na ficha oficial | Feito agora |
| 90 | Os modelos só entram se a assinatura oficial bater | Feito agora |

## Instalação e medida

| # | Melhoria | Situação |
| --- | --- | --- |
| 91 | Uma imagem Docker pronta só para o rosto | Feito agora |
| 92 | Liga com um comando, sem mexer no resto | Feito agora |
| 93 | O código do gerador fica preso na revisão testada | Feito agora |
| 94 | Pro ou Lite por uma variável | Feito agora |
| 95 | A placa pode ficar em outra máquina | Feito agora |
| 96 | Baixar continua de onde parou | Já existia |
| 97 | Um medidor compara dois vídeos quaisquer nos mesmos números | Feito agora |
| 98 | Testes automáticos da fila, da emenda, da interrupção e da queda | Feito agora |
| 99 | Outro gerador pode entrar no lugar sem mexer na conversa | Feito agora |
| 100 | Vídeo de prova feito pelo mesmo código que vai ao ar | Feito agora |

## Por que as que faltam, faltam

- **Olhar que segue a pessoa, olhar para o lado ao pensar, humor e aceno sob comando:** o modelo recebe só o retrato e o som. Ele não aceita ordens de gesto.
- **Mãos e braços:** o quadro vai da cabeça aos ombros.
- **Voz e rosto num modelo só:** é o que a Nuance tem, fechado e só em inglês. Não há equivalente aberto em português que conheçamos.
