# Instalar o servidor dos clones

O app e o Joe continuam onde estão. O trabalho pesado (rosto, voz, ouvido, cérebro e vídeo) fica numa máquina à parte,
porque o plano atual do Render não transmite vídeo por UDP e não tem processador para isso.

## A máquina

| Reuniões ao mesmo tempo | Processador | Memória | Medido? |
| --- | --- | --- | --- |
| 1 | 4 núcleos | 16 GB | Sim. Reage em até 1 s, mas a resposta com conteúdo leva cerca de 10 s: serve para testar, não para vender |
| 3 | 4 núcleos | 16 GB | Sim. Funcionam ao mesmo tempo, mas a resposta leva de 9 a 33 s. O sistema não oferece essa opção sozinho |
| 3 | 16 núcleos, ou três máquinas de 8 | 32 a 48 GB | Não. Estimativa pela conta abaixo |
| 3 ou mais | 8 núcleos e uma placa NVIDIA | 32 GB | Não. É a opção recomendada, e precisa ser testada antes de vender |

O app mostra quantos lugares há. Quando enche, a reunião nova é recusada com aviso, ou espera na fila; nunca é aceita em silêncio.

Disco: 25 GB livres. Primeira abertura: baixa cerca de 7 GB de modelos e, depois da conversão, ocupa perto de 5,5 GB.

**Como a capacidade é calculada.** O trabalhador mede, em uso, quanto custam a voz, o vídeo e a memória de uma reunião, e usa o
menor dos três limites. A conta inclui o quanto cada vídeo a mais deixa a voz mais lenta. Para forçar um número, defina `GEMEO_VAGAS`.

**Mais capacidade.** Abra o mesmo trabalhador em outra máquina, com `MOTOR_URL` e `TRABALHADOR_CHAVE`. Ele se apresenta ao motor sozinho.

## Passo a passo (Ubuntu com Docker)

1. Aponte `motor.SEUDOMINIO` e `video.SEUDOMINIO` para o IP da máquina.
2. Libere no firewall: 80 e 443 (TCP), 7881 (TCP) e 7882 (UDP).
3. Dentro de `motor/instalar`, crie o arquivo `.env`:

   ```
   DOMINIO=seudominio.com.br
   IP_PUBLICO=203.0.113.10
   PUBLIC_URL=https://endereco-do-seu-app-cvs
   MOTOR_CHAVE=      # openssl rand -hex 24
   TRABALHADOR_CHAVE= # openssl rand -hex 24
   LIVEKIT_API_SECRET= # openssl rand -hex 24
   ```

4. Suba tudo com `docker compose up -d --build` e acompanhe com `docker compose logs -f trabalhador`, até aparecer “pronto”.
5. No servidor da CVS, defina `MOTOR_URL=https://motor.SEUDOMINIO` e a mesma `MOTOR_CHAVE`.

**Guarde a `MOTOR_CHAVE` e faça cópia do volume `motor`.** Sem a chave, os rostos e as vozes guardados não abrem mais.
Para trocar a chave depois, guarde antes o segredo do cofre em `MOTOR_COFRE`:

```
printf cofre | openssl dgst -sha256 -hmac "$MOTOR_CHAVE_ANTIGA"
```

## Rosto gerado (precisa de placa NVIDIA)

É o que faz a pessoa inteira se mexer e falar de verdade. Pede uma RTX 5090 (versão Pro) ou uma RTX 4090 (versão Lite). O passo a passo, os
números e o que ainda não foi testado estão em [ROSTO.md](ROSTO.md).

## Cérebro

Com a chave do Claude cadastrada na CVS, o clone pensa com ela (cobrado pela Anthropic, por uso). Sem a chave, usa o modelo que
roda na própria máquina, sem custo por uso e menos capaz. Para não baixar esse modelo: `BAIXAR_OPCOES=--sem-cerebro`.

## Variáveis de ambiente

| Variável | Onde | Obrigatória | Para quê |
| --- | --- | --- | --- |
| `MOTOR_URL`, `MOTOR_CHAVE` | Servidor da CVS | Sim, quando o motor fica em outra máquina | Ligar o app ao Motor de Reuniões |
| `TRABALHADOR_CHAVE`, `LIVEKIT_API_SECRET`, `DOMINIO`, `IP_PUBLICO` | Máquina do motor | Sim | Vídeo e trabalhador |
| `ANTHROPIC_API_KEY` | Servidor da CVS, ou tela Conexões | Não. Paga por uso | Respostas mais inteligentes e mais rápidas que as do modelo local |
| `NUANCE_API_KEY` | Servidor da CVS, ou tela Conexões | Não. US$ 0,10 por minuto | Conversa pela Nuance Labs, **só em inglês** |
| `NUANCE_BASE_URL` | Servidor da CVS | Não | Só se a Nuance informar outro endereço |
| `CARTESIA_API_KEY`, `ELEVENLABS_API_KEY` | Servidor da CVS, ou tela Conexões | Não. Pagas por letra falada | Vozes humanas dos agentes e das personagens (`docs/VOZES.md`) |
| `CARTESIA_MODELO`, `ELEVENLABS_MODELO` | Servidor da CVS | Não | Trocar o modelo de voz sem mexer no código |
| `GEMEO_ROSTO_URL`, `GEMEO_ROSTO_CHAVE`, `ROSTO_VERSAO` | Máquina do motor | Não. Sem elas, o clone usa o rosto simples | Rosto criado a cada quadro, em placa NVIDIA ([ROSTO.md](ROSTO.md)) |
| `VOZ_LETRAS_DIA` | Servidor da CVS | Não. Vale 200.000 | Teto de letras faladas na nuvem por dia |

Nenhuma dessas chaves vai para o navegador.

## Rostos prontos das personagens

São pessoas que não existem. Os arquivos `corpo-helena.cvs` e `corpo-marcos.cvs` são entregues à parte, porque rostos não ficam no Git.
No app, abra Digital Twin → Personagens → Instalar rosto pronto e escolha os dois. O servidor só aceita os arquivos originais, conferidos pela assinatura.

## Sem Docker, para desenvolver

O motor abre sozinho com a CVS no primeiro uso, se `MOTOR_URL` estiver vazio. Falta só o vídeo e o trabalhador:

```
LIVEKIT_PROGRAMA=/caminho/livekit-server npm run server
```

```
cd motor && pip install -r requirements.txt && python baixar.py && TRABALHADOR_CHAVE=... python -m gemeo.trabalhador
```

## Licenças

| Parte | Licença | Uso comercial |
| --- | --- | --- |
| Qwen3-TTS 0.6B (voz) | Apache-2.0 | Sim |
| Supertonic 2 (vozes prontas das personagens) | OpenRAIL-M | Sim, com as proibições de uso da licença, que vai junto do modelo |
| `@nuancelabs/js-sdk` | Apache-2.0 | Sim. O serviço tem contrato próprio |
| Gemma 4 E2B (cérebro local) | Apache-2.0 | Sim |
| Parakeet TDT 0.6B v3 (ouvido) | CC BY 4.0, cite a NVIDIA | Sim |
| Smart Turn v3.2 (vez de falar) | BSD-2-Clause | Sim |
| Silero VAD, YuNet | MIT | Sim |
| MediaPipe Face Landmarker | Apache-2.0 | Sim |
| LivePortrait em ONNX, versão do Ditto (rosto) | MIT e Apache-2.0 | **Confirme antes de vender** |
| SoulX-FlashHead 1.3B, versão Pro, com Wan 2.1 VAE e wav2vec2 (rosto gerado) | Apache-2.0 | Sim |
| SoulX-FlashHead 1.3B, versão Lite | Apache-2.0, e OpenRAIL-M na peça de imagem | Sim, com as proibições de uso da licença |
| LiveKit (vídeo) | Apache-2.0 | Sim |
| llama.cpp | MIT | Sim |

A lista com origem, revisão e assinatura de cada arquivo está em `motor/modelos.json`.
