# Conversa por vídeo em tempo real

Personagens e clones que conversam por vídeo dentro da CVS, com a Nuance Labs como referência de qualidade. Este documento traz o
diagnóstico, as escolhas, o que foi medido e o que **não** foi possível fazer. Medido em dezembro de 2026, com rostos e vozes sintéticos.

## Diagnóstico: o que havia e onde doía

| Parte | O que foi encontrado | O que foi feito |
| --- | --- | --- |
| Tela | O vídeo ficava dentro de um cartão, sem câmera, sem interromper, sem medir nada | Tela de chamada inteira, refeita. Aba **Testes** separada |
| Demora | A maior parte do tempo é o cérebro local escrevendo a primeira frase (1,1 a 2,2 s). Depois vêm perceber o fim da fala (0,5 s), a voz (0,3 a 0,6 s) e o ouvido (0,3 a 0,4 s) | Voz pronta dez vezes mais leve, primeira frase cortada na primeira pausa natural e começos já gravados |
| Movimento | A cabeça repetia o mesmo caminho a cada 19,9 s: parecia um vídeo em repetição | Caminho sorteado a cada instante, com piscadas em intervalos que não se repetem |
| Escuta | Reagia só às palavras | Também ao tom: volume, altura e ritmo de quem fala |
| Identidade | Só existia o clone de uma pessoa | Personagens com nome, objetivo, contexto, jeito, voz, histórico e memória autorizada |
| Fila | Depois que um cliente saía, a personagem ficava ocupada por 60 s; se ninguém entrasse, por 15 min | 8 s quando a pessoa sai; 45 s quando ninguém entra |
| Vaga | Quem fechava a página e voltava na hora ouvia “todos os lugares estão ocupados” | A conversa nova espera os segundos em que a antiga termina |
| Memória | Depois de umas 15 trocas, ela dizia não saber o nome que a pessoa tinha contado: 0 de 4 perguntas certas | O que a pessoa conta de si é separado e entregue ao cérebro como anotação: 8 de 8 |
| Formulário | “Adicionar pergunta” enviava o formulário antes da hora | Corrigido |
| Código repetido | Ajustes de voz e notas escritos duas vezes | Uma peça só para clones, personagens e testes |
| Dependências | Nenhuma sobrando. Entrou `@nuancelabs/js-sdk`, carregado só quando a conversa usa a Nuance | 24 KB, fora do carregamento inicial |

Foram mantidos o cadastro do clone, a sala de reuniões, a agenda, o Joe, a criptografia e o isolamento entre clientes.

## Nuance Labs: o que ela oferece e como foi ligada

Os sites da empresa não abrem neste ambiente. As informações vêm de trechos da documentação oficial mostrados por busca e dos tipos do
pacote oficial `@nuancelabs/js-sdk` 0.44.0.

- **Só fala inglês por enquanto.** Por isso ela não é o motor padrão, e o app avisa “só em inglês” em todo lugar em que ela aparece.
- As personas são três (`sam`, `sonia`, `mira`). **Não há como usar o rosto ou a voz do cliente.**
- Custa US$ 0,10 por minuto, com crédito pré-pago. Uma conversa dura até 60 minutos.
- A chave fica só no servidor da CVS. O navegador recebe um passe que serve para uma conversa e precisa ser usado em 60 segundos.
- Foram ligados: `system_prompt`, `persona_id`, `expressiveness`, câmera, transcrição dos dois lados, interrupção pela voz e pelo botão e encerramento.

**Situação: escrita e testada até onde dá sem conta.** O pedido do passe é testado com um servidor de mentira. **A conversa de verdade com
a Nuance nunca foi feita**, porque falta a chave. Para ligar: Conexões → Nuance Live, ou a variável `NUANCE_API_KEY`.

## Por que o motor da CVS continua sendo o principal

| Tecnologia | Voz e rosto juntos | Português | Roda sem placa de vídeo | Decisão |
| --- | --- | --- | --- | --- |
| Nuance Live (Nuplex) | Sim, modelo fechado | Não | Roda nos servidores deles | Opção, só em inglês |
| NVIDIA PersonaPlex e Moshi | Só voz, ouvindo e falando ao mesmo tempo | Não | Não | Não serve hoje |
| AVTR-1 (Avaturn) | Rosto em tempo real, pesos abertos | Não confirmado | Não: a empresa fala em RTX 4060 | Candidato quando houver placa. Licença a confirmar |
| RealVideo (Z.ai) | Vídeo em tempo real | Não confirmado | Não | Licença a confirmar |
| Voz em tempo real da OpenAI | Só voz | Sim, com queixas de qualidade no fórum deles | Serviço pago | Não usado: chave obrigatória e a voz não é a do cliente |
| **Motor da CVS** | Partes separadas, coordenadas | **Sim** | **Sim** | **Padrão** |

**A diferença, sem rodeio.** A Nuance gera voz e rosto no mesmo modelo, e cada expressão nasce junto com o som. O nosso motor é
modular: ouvido, cérebro, voz e rosto são peças diferentes, que trabalham ao mesmo tempo e trocam avisos. Ele **ouve enquanto fala**, e
não espera uma etapa inteira acabar para começar a outra. Mas a expressão é escolhida por regras a partir do que foi dito e do tom, e não
criada por um modelo. Não é a mesma tecnologia, e não dizemos que é.

## O rosto principal agora é outro

O que vem na seção abaixo descreve o **rosto simples**, usado só quando não há placa de vídeo. Com placa, a pessoa inteira é criada a cada
quadro: ver [ROSTO.md](ROSTO.md).

## A boca do rosto simples, medida contra gente falando

O defeito estava em dois lugares. A **forma** de cada boca saía de uma conta feita à mão, e o “u” virava beijo. E o **ritmo** dava trancos:
a boca pulava mais de um terço da abertura de um quadro para o outro.

As duas coisas foram refeitas a partir do Ditto (Apache-2.0), uma rede que aprendeu com pessoas falando. Ela ouviu 28 minutos de vozes
sintéticas, e medimos quanto cada ponto do rosto anda. O Ditto só ensinou: ele não roda na conversa, que continua leve.
Conferido em 22 falas de vozes que não entraram em treino nenhum:

| | Antes | Agora | Gente (Ditto) |
| --- | --- | --- | --- |
| Quadros com tranco | 5,7% | 2,2% | 1,1% |
| Velocidade média da boca | 0,099 | 0,084 | 0,081 |
| Largura no “u” / no “i” | -0,64 / 0,12 | -0,71 / 0,51 | -0,95 / 0,93 |
| Lábios fechados pegos em “p”, “b” e “m” | 80% | 79% | não se aplica |

**O que ainda falta para a Nuance.** Ela cria o rosto inteiro a cada instante. Aqui a boca é desenhada antes, em 35 posições por posição da
cabeça, e o programa percorre o caminho entre elas. Por isso a língua não aparece sozinha, os dentes de baixo mudam pouco, e o “i” ainda estica
menos do que em gente. Gerar o rosto inteiro ao vivo, como ela, pede placa de vídeo.

**Conferido em conversa de verdade**, com os rostos novos, na mesma máquina de 4 núcleos e sem placa de vídeo: 25 quadros por segundo, nenhuma
travada, primeiro som em 1,04 s no meio de 5 respostas e 2,0 s no pior de cada dez, resposta em si em 2,6 s, imagem 25 ms antes do som.
Gravar a tela na mesma máquina derruba para 12 quadros por segundo e 1,9 s: é o peso da gravação, e mostra que a máquina trabalha no limite.

Rostos criados antes continuam conversando com a boca antiga. Refazer a criação dá a eles a boca nova.

## Como a conversa funciona

1. **Ouvir.** O microfone chega sem parar, com eco e ruído reduzidos no aparelho. A transcrição parcial sai enquanto a pessoa fala.
2. **Reagir.** O tom e as palavras mudam o rosto durante a fala: atenção, curiosidade, preocupação, alegria. Na dúvida, fica neutro.
3. **Esperar a vez.** Um modelo de entonação decide se a pessoa terminou ou só respirou. Frase no meio da ideia ganha mais tempo.
4. **Pensar.** A resposta começa a ser escrita antes de a pausa se confirmar. Se a pessoa continua, o rascunho é descartado.
5. **Começar.** Se o computador é lento, ela abre com algo já gravado que combina com o assunto: “Bom,”, “Poxa.”, “Que bom!”.
6. **Falar.** A voz sai em pedaços, e a boca acompanha o som que está tocando. A pessoa pode entrar por cima a qualquer momento.

## Personagens

- **Rostos prontos** (Helena e Marcos) são de pessoas que não existem. Os arquivos `.cvs` não ficam no Git: instale em Personagens → Instalar rosto pronto.
  Só entram arquivos com a assinatura registrada em `server/motor/corpos.json`: ninguém consegue pôr ali o rosto de outra pessoa.
- **Usar o próprio clone** como rosto ou voz de uma personagem pede a permissão da pessoa, em Segurança. Ao desligar, a personagem para na hora.
- **Memória** só é guardada se quem conversa autorizar, e cada pessoa só tem a sua. Dá para ver e apagar tudo.
- **Clientes** entram por um link, depois que o dono conversa com a personagem e dá as notas. O aviso de que é uma IA aparece antes, durante e na fala.


## Os 12 testes, medidos

Conversa real pela tela do app, com microfone e câmera sintéticos, numa máquina de **4 núcleos sem placa de vídeo** que também rodava o navegador.

| Teste | Resultado | Como foi medido |
| --- | --- | --- |
| 1. Conexão de áudio | **Passou.** 0% de perda, 0% de som remendado | Contadores do próprio navegador |
| 2. Conexão de vídeo | **Passou.** 1280×720, 25 quadros por segundo; 0,2 s parado em 10 minutos | Quadros mostrados na tela |
| 3. Boca e som juntos | **Passou.** Imagem de 20 a 37 ms antes do som; o limite que as pessoas notam é 125 ms (ITU-R BT.1359) | Espera de cada um no aparelho. A boca em si: 87% dos lábios fechados pegos |
| 4. Interrupção | **Passou.** De 160 a 680 ms pela voz; cerca de 250 ms pelo botão | Do começo da voz da pessoa ao silêncio dela |
| 5. Ouvir enquanto fala | **Passou.** Percebeu a pessoa no meio da própria fala | Os dois sons ao mesmo tempo |
| 6. Tempo de resposta | **Passou no primeiro som:** 1,1 s no meio de 35 respostas, 2,0 s no pior de cada dez. **A resposta em si:** 2,9 a 3,5 s | Do fim da voz da pessoa ao primeiro som dela |
| 7. Reconexão | **Passou.** Voltou em 0,7 s | Conexão derrubada de propósito |
| 8. Conversa longa | **Passou.** 10 min 51 s, 67 falas, sem erro; memória entre 486 e 516 MB | Relatório da aba Testes |
| 9. Memória do contexto | **Passou depois de corrigida.** Nome, cidade e número de apartamentos lembrados 10 perguntas depois; na conversa seguinte, “Que bom te ver de novo” | Pergunta direta |
| 10. Celular | **Passou na tela de celular** (390×844, toque). Aparelho de verdade: não testado | Navegador imitando um celular |
| 11. Português do Brasil | **Passou no entendimento e nas respostas.** O sotaque precisa de um ouvinte | 14 perguntas faladas; um erro de escrita (“acabai”) |
| 12. Erros e encerramento | **Passou.** Microfone negado explica o que fazer e deixa escrever; encerrar fecha e libera o lugar | Microfone recusado de propósito |

**Nenhuma meta de 500 ms foi atingida**, e o app não diz que foi: o menor tempo do meio foi 1,1 s.

### Onde o tempo vai, em cada resposta

| Etapa | Tempo do meio | Observação |
| --- | --- | --- |
| Perceber que a pessoa terminou | 0,51 s | Menos que isso, ela atropela quem só respirou |
| Entender o que foi dito | 0,32 s | Acontece durante a etapa acima |
| Primeira palavra pensada | 0,35 a 0,69 s | |
| **Primeira frase pensada** | **1,6 a 2,0 s** | **O gargalo.** Cresce com a disputa por processador |
| Voz da primeira frase | 0,38 a 0,45 s | Com a voz clonada: 1,2 s |
| Primeiro som, no servidor | 0,55 s | Já é a abertura gravada |
| A resposta em si, no servidor | 2,9 a 3,5 s | Depois da abertura |

A chave do Claude, ou uma máquina com mais núcleos ou placa de vídeo, encurta exatamente a etapa mais lenta. Isso não foi medido aqui.

## Os 7 critérios, em separado

A comparação com a Emma e a Nora é com o que a Nuance **descreve** e com os trechos encontrados por busca. Os vídeos oficiais não abrem
aqui: **não houve comparação lado a lado**. As notas são de quem desenvolveu; a que vale é a do dono, na aba Testes.

| Critério | Hoje | O que falta para o nível da Nuance |
| --- | --- | --- |
| 1. Realismo do rosto | Bom. É vídeo de pessoa, com fundo parado e corpo em movimento. Cabelo muito claro contra o fundo ainda mostra a borda | Rosto criado quadro a quadro por um modelo, com placa de vídeo |
| 2. Boca junto com a fala | Bom. Movimento contínuo, imagem e som com cerca de 20 ms de diferença. Pega 87% dos lábios fechados de “p”, “b” e “m” | Língua e dentes mudando a cada som |
| 3. Naturalidade da voz | Boa, com sotaque brasileiro, pausas e perguntas com entonação. A emoção é discreta | Ênfase escolhida pelo sentido da frase, risada e suspiro |
| 4. Contato visual | Bom. Olha para a câmera, desvia ao pensar e volta; pisca em intervalos sorteados | Seguir a posição de quem conversa |
| 5. Escuta | Boa. Acena, reage ao tom e às palavras, e não fala por cima. O repertório é limitado | Reação criada no instante, e não escolhida entre as que existem |
| 6. Tempo de resposta | Primeiro som em cerca de 1,2 s. **A resposta em si ainda leva de 2 a 4 s** nesta máquina | Mais núcleos, placa de vídeo ou a chave do Claude |
| 7. Mesma pessoa sempre | Forte. Rosto, voz e nome não mudam entre as falas nem entre as conversas | Nada pendente |

## O que não foi testado

- A conversa de verdade com a Nuance: falta a chave.
- Câmera, microfone e eco de um aparelho real, e um celular antigo de verdade. O teste de celular foi com a tela e o toque de um.
- Placa de vídeo: não há nenhuma neste ambiente.
- Quantas palavras das vozes prontas um ouvinte brasileiro estranha: falta gente ouvindo.
