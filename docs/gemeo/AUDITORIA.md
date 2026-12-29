# CVS Digital Twin: auditoria do que existia

O que foi examinado: o estúdio de clones que já existia (separado da CVS), o servidor e o app da CVS Facility e o agente Joe.
Cada problema foi confirmado lendo o código ou medindo, e não por suposição. As correções estão na branch `claude/digital-twin`.

**Prioridade.** Crítica: impede o uso em reuniões reais ou expõe dados. Alta: quebra em uso normal. Média: piora a experiência.

## Rosto, voz e conversa

| # | Prioridade | Problema encontrado | Impacto | Solução | Situação |
| --- | --- | --- | --- | --- | --- |
| 1 | Crítica | O rosto era montado no navegador de quem assistia, depois de baixar de 8 a 11 MB de vídeo e as bocas | Celular antigo travava ou nem abria | O servidor monta cada quadro e envia vídeo pronto (H.264/VP8 por WebRTC) | Corrigido e medido |
| 2 | Crítica | O estúdio atendia uma conversa por instalação | Nenhuma reunião em paralelo | Um processo por reunião, coordenado pelo Motor de Reuniões | Corrigido. Três ao mesmo tempo funcionam, com resposta lenta nesta máquina (ver 46) |
| 3 | Crítica | Entrar numa reunião exigia alguém compartilhando uma aba | O clone nunca chegava sozinho | Sala própria da CVS, onde ele entra sem ajuda. Meet, Zoom e Teams: ver [PLATAFORMAS.md](PLATAFORMAS.md) | Corrigido na sala; plataformas dependem de terceiros |
| 4 | Alta | A voz era um recurso só, sem fila: dois pedidos juntos se atropelavam | Falas cortadas com dois clones | Fila por ordem de chegada, dividida em blocos | Corrigido |
| 5 | Alta | As frases de abertura gravadas eram ligadas ao número do perfil, e não ao clone | Recriar o clone perdia as aberturas | Vão junto com o pacote do clone | Corrigido |
| 6 | Alta | As frases de abertura que faltavam eram geradas durante a reunião | Demoras de 20 a 50 s com três reuniões | São feitas na criação. Se a voz foi ajustada depois, ele só as grava quando ninguém está falando | Corrigido |
| 7 | Alta | O cérebro local relia toda a personalidade a cada troca de reunião | Primeira resposta lenta | O estado lido fica guardado e é recarregado | Corrigido |
| 8 | Alta | O cérebro local disputava processador com a voz e podia parar | Silêncios longos | Prioridade menor e espera sem ocupar o processador | Corrigido |
| 9 | Média | O modelo pequeno, às vezes, dizia ser “um modelo de linguagem” | Quebra a identidade do clone | Frase trocada antes de ser falada | Corrigido |
| 10 | Média | Vídeo gravado com o celular em pé era reduzido inteiro, e o rosto ficava pequeno | Rosto com menos detalhe | Recorte em volta do rosto antes de reduzir | Corrigido |
| 11 | Média | O cadastro só avisava no fim que uma gravação não servia | A pessoa refazia tudo | Cada passo é conferido logo depois de gravado, e só ele é refeito | Corrigido |
| 12 | Média | Sorriso, olhar e cabeça vinham só dos gestos que a própria pessoa gravou | Menos variedade que os serviços pagos | Agora respondem à conversa, com quatro expressões do rosto inteiro que se misturam. Ver [QUALIDADE.md](QUALIDADE.md) | Em parte |

## Servidor, segurança e isolamento

| # | Prioridade | Problema encontrado | Impacto | Solução | Situação |
| --- | --- | --- | --- | --- | --- |
| 13 | Crítica | Rostos e vozes ficavam em arquivos abertos | Vazamento de dado biométrico | AES-256-GCM, uma chave por clone, protegida por uma chave de cada cliente | Corrigido e testado |
| 14 | Crítica | A primeira versão do motor entregava avisos sem separar os clientes | Uma empresa veria reuniões de outra | Tudo é filtrado por cliente; há teste que tenta ler o do vizinho | Corrigido e testado |
| 15 | Crítica | O Joe não distinguia o dono de um cliente | Qualquer pessoa no WhatsApp poderia dar ordens ao clone | Número do dono confirmado por código; ferramentas só existem para ele | Corrigido e testado |
| 16 | Alta | Autorização era só uma caixa marcada | Clonagem de outra pessoa | Frase com três palavras sorteadas, lida na câmera, com conferência da fala e do movimento da boca | Corrigido. Não é prova contra um vídeo falso bem feito |
| 17 | Alta | Programas auxiliares ficavam abertos quando o principal caía | Memória ocupada até reiniciar | Fecham junto com quem os abriu | Corrigido |
| 18 | Alta | Portas fixas | Dois programas na mesma máquina brigavam | Portas livres escolhidas ao abrir | Corrigido |
| 19 | Alta | Cada conexão de acompanhamento deixava um ouvinte para trás | Memória crescendo | Ouvintes retirados ao desconectar | Corrigido |
| 20 | Alta | O plano atual do servidor (Render) não transmite vídeo por UDP nem tem processador para isso | O clone não roda ali | O motor fica em outra máquina; a CVS fala com ele por endereço e chave | Preparado; falta contratar a máquina |
| 21 | Média | A CVS regrava o documento de estado inteiro a cada mudança | Lentidão com muita agenda | As reuniões do clone ficam em tabela própria | Contornado |
| 22 | Média | As ferramentas do Joe eram imediatas, sem espera por outro serviço | Não dava para consultar agenda externa | Aceitam operações demoradas, com limite de tempo | Corrigido |

## Achados usando o app de ponta a ponta

Testes no navegador, com rosto e voz sintéticos passando pela câmera e pelo microfone, do cadastro à reunião.

| # | Prioridade | Problema encontrado | Impacto | Solução | Situação |
| --- | --- | --- | --- | --- | --- |
| 23 | Alta | O clone era entregue antes de ter a apresentação e as palavrinhas gravadas | Quem abria o teste logo em seguida esperava até 12 s pela resposta | Elas são gravadas junto com a voz, enquanto o rosto é desenhado | Corrigido |
| 24 | Alta | A conferência da autorização recusava quem abre pouco a boca | Pessoa legítima não passava | Mede o movimento de toda a boca, e não só do queixo | Corrigido |
| 25 | Média | O horário livre sugerido pulava vagas e contava a própria reunião que estava mudando | Sugestão mais tarde que o necessário | Procura a partir do horário pedido e ignora a reunião em mudança | Corrigido, com teste |
| 26 | Média | No celular, o aviso de conflito aparecia fora da tela | Parecia que o botão não funcionava | A tela rola até o aviso | Corrigido |
| 27 | Média | O progresso do rosto voltava de 94% para 28% a cada posição da cabeça | Parecia ter recomeçado | A conta passou a ser do rosto inteiro | Corrigido |
| 28 | Baixa | Falha do vídeo mostrava a mensagem técnica em inglês | O cliente não entendia | Mensagem simples, com o que conferir | Corrigido |
| 29 | Baixa | Na lista da equipe não havia entrada para o Digital Twin | Difícil de achar no celular | Cartão na equipe, além do início | Corrigido |

## Achados derrubando o sistema de propósito

Reuniões reais, com a rede cortada, programas encerrados à força e três clones ao mesmo tempo.

| # | Prioridade | Problema encontrado | Impacto | Solução | Situação |
| --- | --- | --- | --- | --- | --- |
| 30 | Crítica | Um servidor reiniciado contava as vagas duas vezes: 18 em vez de 2 | Reuniões aceitas sem ter onde rodar | Cada máquina tem identidade fixa, e o registro antigo cai | Corrigido, com teste |
| 31 | Alta | Depois de uma queda, o clone contava a própria conexão antiga como uma pessoa | Ficava calado achando que não era com ele | Conexões de clone não contam como pessoas | Corrigido e testado |
| 32 | Alta | O convidado via um clone mudo por 13 s depois do fim, enquanto o resumo era escrito | Parecia travado | A sala fecha na hora; o resumo vem depois | Corrigido, com teste |
| 33 | Alta | O horário seguia ocupado enquanto o resumo era escrito | Reunião seguinte recusada sem motivo | O horário fica livre no fim da reunião | Corrigido, com teste |
| 34 | Alta | Quem chegava antes do clone esperava 10 s pela primeira reação | Má primeira impressão | As aberturas gravadas são carregadas antes de o clone entrar | Corrigido |
| 35 | Alta | Com a voz lenta, a fala saía picada | Difícil de entender | Só toca pedaços de 2 s ou mais | Corrigido |
| 36 | Alta | No Meet, pelo modo assistido, o clone só respondia se fosse chamado pelo nome | Não conversava | Com uma só voz na reunião, ele responde às perguntas | Corrigido e testado |
| 37 | Média | A queda da internet não aparecia na tela do convidado | Pessoa falava sozinha | Aviso em 2 s e volta automática | Corrigido e testado com corte real de rede |
| 38 | Média | Dois servidores na mesma pasta apagavam os arquivos um do outro | Reuniões caindo | O segundo se recusa a abrir | Corrigido, com teste |
| 39 | Média | A conta de vagas ignorava que cada vídeo a mais deixa a voz mais lenta | Prometia vagas demais | A conta inclui essa disputa | Corrigido, com teste |
| 40 | Crítica | Faltavam no projeto os moldes que convertem a voz | Numa instalação nova, o clone nunca ligaria | Moldes incluídos, com teste | Corrigido; descoberto montando a instalação do zero |
| 41 | Crítica | O cérebro local fechava com “instrução ilegal” em processadores Intel novos | Numa instalação nova, o clone nunca ligaria | Imagem base com compilador mais novo | Corrigido |
| 42 | Alta | Um pico de uso podia deixar a máquina com zero vagas para sempre | Servidor parado sem motivo | O mínimo é uma vaga, e a medida se refaz | Corrigido, com teste |
| 43 | Alta | Um servidor desligado por mais de um dia não sabia dos clones revogados | A personalidade lida continuava no disco dele | Ele pergunta por cada clone que ainda guarda | Corrigido, com teste |
| 44 | Média | “Apagar também o histórico” apagava sem confirmar | Perda por toque errado | Pede confirmação | Corrigido e testado |
| 45 | Alta | O servidor reiniciava sem se despedir, e o motor ainda mandava reuniões para ele por 30 s | Clone chegava 23 s atrasado | Ele avisa ao sair, e a reunião passa a outro na hora | Corrigido, com teste |
| 46 | **Crítica** | Sem placa de vídeo, a resposta com conteúdo leva cerca de 10 s, e mais com várias reuniões | Não é qualidade de venda | Máquina com mais núcleos ou placa. Ver [QUALIDADE.md](QUALIDADE.md) | **Aberto: depende de contratar a máquina** |

## Auditoria da conversa por vídeo em tempo real

O diagnóstico completo, com o que foi medido em cada etapa e a comparação de tecnologias, está em [CONVERSA.md](CONVERSA.md).

| # | Prioridade | Problema encontrado | Impacto | Solução | Situação |
| --- | --- | --- | --- | --- | --- |
| 47 | Crítica | A resposta com a voz pronta levava cerca de 3 s | Não parecia conversa | Voz dez vezes mais leve, primeira frase cortada na primeira pausa e começos já gravados | Corrigido: 1,1 s até o primeiro som |
| 48 | Alta | Numa conversa longa ela esquecia o nome da pessoa | Quebrava a sensação de falar com alguém | O que a pessoa conta de si vai para o cérebro como anotação | Corrigido, com teste |
| 49 | Alta | A cabeça repetia o mesmo caminho a cada 19,9 s | Parecia vídeo em repetição | Caminho sorteado a cada instante | Corrigido e medido |
| 50 | Alta | O lugar ficava preso depois que a pessoa saía, e quem voltava na hora era recusado | Cliente sem atendimento | 8 s para liberar, e a conversa nova espera a antiga terminar | Corrigido, com teste |
| 51 | Média | A diferença entre som e imagem nunca era medida | Indicador vazio | Conta feita pela espera de cada um no aparelho | Corrigido |
| 52 | Média | “Adicionar pergunta” enviava o formulário | Personagem salva pela metade | Botão corrigido | Corrigido |
| 53 | Alta | A forma da boca era uma conta feita à mão, e o movimento pulava de um quadro para o outro | A fala parecia travada, e o “u” parecia um beijo | Forma e ritmo medidos em gente falando (ver CONVERSA.md) | Corrigido: trancos de 5,7% para 2,2% dos quadros |
| 54 | Alta | O cérebro local às vezes escrevia o próprio raciocínio e ele era falado | A pessoa ouviria “o usuário está tentando negociar” | A frase é reconhecida e cortada antes da voz | Corrigido, com teste |
| 55 | Alta | Nada impedia o cérebro de oferecer um desconto que a empresa não autorizou | Prejuízo e promessa falsa | Uma conta decide o menor valor de cada momento. A frase abaixo dele, ou que esquece a troca combinada, é substituída | Corrigido, com teste |
| 56 | **Crítica** | A boca era um desenho colado sobre o vídeo: sem profundidade, dente borrado, corpo parado | Não convencia ninguém a comprar | Rosto refeito com um modelo que cria a pessoa inteira a cada quadro ([ROSTO.md](ROSTO.md)) | Pronto no código. **Ao vivo depende de contratar a placa** |
| 57 | Alta | Na tela da conversa, o vídeo quadrado do rosto novo era cortado e escondia o aviso de IA | Rosto gigante e aviso invisível | Pessoa inteira no quadro, bordas que se dissolvem e aviso para dentro | Corrigido, conferido no computador e em tela de celular |

## O que já estava bom e foi mantido

- Cada cliente da revenda tem banco de dados separado.
- As senhas e chaves já ficavam só no servidor.
- O visual e os componentes do app foram reaproveitados; não há outro painel de usuários.
- O estúdio instalado no computador continua funcionando, sem mudanças.
