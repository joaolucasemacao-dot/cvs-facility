# Vozes humanas dos agentes

O Joe, a Jesse, os outros agentes e as personagens em vídeo podem falar com vozes da **Cartesia** ou da **ElevenLabs**. As duas são pagas,
por letra falada. Sem chave, tudo continua com as vozes que já vinham na CVS.

**Situação: integração pronta, qualidade ainda não medida.** Nunca houve chave destes serviços neste projeto. O caminho inteiro foi testado
com servidores de mentira, que provam o encaixe e nada dizem sobre a voz. Naturalidade, sotaque, demora e custo só valem depois do teste no
laboratório, com o som de verdade. Enquanto isso, o laboratório escreve “não medido”.

## Ligar

1. Em **Conexões**, cole a chave da Cartesia, da ElevenLabs, ou das duas. Outra opção é preencher `CARTESIA_API_KEY` e `ELEVENLABS_API_KEY` no servidor.
2. Abra **Ajustes → Vozes e áudio → Laboratório vocal**.
3. Em **Comparar**, escolha uma voz de cada fornecedor e ouça a mesma frase. Os nomes ficam escondidos até você dar as notas.
4. Em **Agentes**, escolha a voz, o ritmo, a emoção e a expressão de cada um.
5. Nas personagens em vídeo, escolha **Voz humana da nuvem → A voz de Joe** (ou de outro agente).

| Variável | Para quê |
| --- | --- |
| `CARTESIA_API_KEY` | Chave da Cartesia |
| `CARTESIA_MODELO` | Modelo. Vale `sonic-3.6` |
| `ELEVENLABS_API_KEY` | Chave da ElevenLabs |
| `ELEVENLABS_MODELO` | Modelo. Vale `eleven_v4_turbo` |
| `VOZ_LETRAS_DIA` | Teto de letras faladas por dia. Vale 200.000 |

## O que a pesquisa mostrou (dezembro de 2026)

São números públicos, de terceiros ou dos próprios fornecedores. Não são medições nossas.

| Opção | A favor | Contra | Decisão |
| --- | --- | --- | --- |
| Cartesia Sonic 3.6 | Mediana de 101 ms no teste da Vapi; segunda no voto cego em português do Brasil da Voice Arena (1078); controle de emoção e continuidade entre frases | US$ 37 a 49 por milhão de letras, conforme o plano | Integrada |
| ElevenLabs v4 Turbo | US$ 40 por milhão de letras; catálogo grande. O v4 completo tem 1070 no mesmo voto | Não achei o voto do Turbo em português | Integrada |
| Gemini Flash-Lite TTS | Primeira no mesmo voto (1127) | Não achei prova de demora baixa em conversa ao vivo | Candidata a próximo fornecedor |
| ElevenLabs Conversational AI | Ouvido, cérebro e voz em um pacote só | Trocaria o cérebro, a memória e o vídeo que a CVS já tem, e prenderia tudo a uma empresa | Não usada |
| Inworld TTS-2 | Cerca de US$ 25 por milhão de letras | Não achei o voto em português | Não integrada |
| MiniMax 2.8 HD | | 851 no mesmo voto | Não integrada |

Não há vencedora declarada aqui: Cartesia e ElevenLabs estão perto demais para decidir sem ouvir.

## Como funciona

- **Aos pedaços.** O som toca assim que nasce. A resposta é cortada em frases, e cada frase leva o fim da anterior para a entonação continuar.
- **Demora medida de verdade.** O número vai do pedido até o som sair no aparelho, somando o atraso da saída de áudio.
- **Interrupção.** Quando a pessoa fala, o som para e o fornecedor para de gerar. As letras do trecho já pedido entram na conta de uso, porque o fornecedor cobra por elas.
- **Falha.** Se a nuvem não responder antes do primeiro som, a voz da CVS assume e fica até o fim, para não haver duas vozes se alternando.
- **Trocar de fornecedor.** Cada um é uma entrada em `server/voz/fornecedores.ts`, e todos entregam o mesmo som. O resto da CVS não muda.

No chat do app, a resposta escrita fica pronta antes de a voz começar. Na conversa por vídeo, a voz começa na primeira frase.

## Negociação

Em **Personagens → Vendas e negociação** ficam a oferta, o preço, o mínimo, as trocas e o próximo passo. Quem decide até onde ceder é uma
conta, e não o modelo de linguagem: no primeiro pedido o preço fica; no segundo cai até a metade do caminho; no terceiro chega ao mínimo.
Cada queda pede algo em troca. O modelo só escolhe as palavras. Se ele escrever um valor abaixo do permitido, a frase é trocada antes
de virar voz. O mínimo não entra na conversa antes da hora.

## Clonar uma voz

Só administradores, com gravação autorizada pelo dono da voz. A autorização fica registrada com nome e data. **A gravação é enviada ao
fornecedor escolhido**, e a tela avisa antes. Apagar a voz na CVS também apaga no fornecedor.
