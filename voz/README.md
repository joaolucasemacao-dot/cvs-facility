---
title: CVS Facility Voz
emoji: 🔊
colorFrom: gray
colorTo: red
sdk: docker
app_port: 7860
pinned: false
---

# Serviço de voz da CVS Facility (Kokoro TTS)

Transforma as respostas dos agentes em fala natural em português do Brasil, com o modelo aberto
**Kokoro-82M** (hexgrad, licença Apache 2.0). Roda em CPU, sem placa de vídeo, sem chave de API e sem custo por áudio.

## No computador (Windows)

1. Instale o Python 3.10 ou mais novo em https://www.python.org/downloads/ e marque **Add python.exe to PATH**.
2. Dê dois cliques em **iniciar-voz.bat**.
   - Na primeira vez, ele prepara tudo e baixa o modelo e as vozes (cerca de 120 MB).
   - Nas próximas vezes, sobe em segundos.
3. Deixe a janela aberta enquanto usa o app no computador. Para encerrar, feche a janela.

No Mac/Linux, use `./iniciar-voz.sh`.

O app, rodando no mesmo computador (`npm run dev` ou `npm run server`), encontra o serviço sozinho em `http://127.0.0.1:8880`.

## Em produção (app publicado)

O app publicado **nunca** chama o computador de ninguém. Ele pede o áudio ao servidor CVS Connector (`/api/voz`), e o Connector repassa ao serviço de voz configurado na variável `VOZ_URL`.

**Opção grátis — Hugging Face Spaces (CPU básica: 2 vCPU, 16 GB):**

1. Crie uma conta em https://huggingface.co.
2. Vá em **New Space**:
   - **SDK:** Docker
   - **Hardware:** CPU basic (free)
   - **Visibilidade:** pode ser privado
3. Envie o conteúdo desta pasta `voz/` para o Space. Este README já traz a configuração no topo.
4. Em **Settings › Variables and secrets**, crie o secret `VOZ_TOKEN` com uma senha longa.
5. No servidor CVS Connector (Render › Environment), crie:
   - `VOZ_URL`: o endereço do Space, `https://SEU-USUARIO-NOME-DO-SPACE.hf.space`
   - `VOZ_TOKEN`: a mesma senha do passo 4

Limites honestos do plano grátis:

- O Space "dorme" depois de um tempo sem uso. A primeira fala depois disso demora até ~1 minuto, enquanto ele acorda.
- A CPU é compartilhada. Não é processamento ilimitado: é para o uso de uma empresa, não para milhares de áudios por hora.

**Outras opções:** qualquer servidor com Python ou Docker. O `Dockerfile` desta pasta já traz o modelo dentro da imagem. O consumo medido foi de cerca de 70 MB parado e até ~520 MB enquanto fala um texto longo. Por isso, planos com 512 MB de RAM ficam no limite; recomendado 1 GB.

## Rotas

- `GET /saude` → situação do serviço
- `GET /vozes` → vozes instaladas, lidas do arquivo do modelo
- `POST /falar` → `{ "texto": "...", "voz": "pm_alex", "velocidade": 1.0 }` → áudio WAV 24 kHz

A voz pode ser uma voz do modelo ou uma mistura de vozes reais, como `pm_alex*0.7+pm_santa*0.3`.

## Variáveis opcionais

| Variável | Padrão | Para quê |
|---|---|---|
| `VOZ_TOKEN` | (vazio) | Senha exigida nos pedidos. Use em produção. |
| `VOZ_PORTA` / `PORT` | 8880 | Porta do serviço. |
| `VOZ_HOST` | 127.0.0.1 | Endereço em que o serviço escuta. Em servidor, use `0.0.0.0`. |
| `VOZ_ORIGENS` | * | Origens liberadas para o navegador (CORS). |
| `VOZ_LIBERAR_MIN` | 15 | Minutos parado até liberar o modelo da memória. |
| `VOZ_CACHE_MB` | 200 | Tamanho máximo do cache de áudios. |
| `VOZ_TRECHO` | 160 | Caracteres por trecho. Menor = menos memória. |
| `VOZ_THREADS` | até 4 | Núcleos de CPU usados. |

## Testes

```bash
python testes.py
```
