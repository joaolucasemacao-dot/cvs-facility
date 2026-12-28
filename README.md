# CVS Facility

Plataforma de gestão com uma equipe de agentes de IA. Cada agente é um "funcionário virtual" com sua cor:

| Agente | Área | Cor |
|---|---|---|
| **Hamilton** | Fiscal: emite as NFS-e com um comando | vermelho |
| **Joe** | Vendas no WhatsApp; marca reuniões direto na agenda da Lex | verde |
| **Jesse** | Social media: transforma as fotos do dia em posts e stories | roxo |
| **Milton** | Financeiro: despesas por áudio, extrato do banco, caixa e projeções | dourado |
| **Lex** | Operações: agenda sem conflito, tarefas e prazos | laranja |
| **Harvey** | Jurídico: consultas, cofre de documentos, contratos | azul-escuro |
| **Sherlock** | RH: vagas, triagem de candidatos, comunicados à equipe | ciano |

São duas partes no mesmo projeto:

- **App (PWA)**: instala no celular (Android e iPhone) e no notebook, e funciona offline.
- **CVS Connector**: o servidor da empresa. Ele:
  - sincroniza os aparelhos;
  - deixa o Joe atender o WhatsApp 24 h, mesmo com o app fechado;
  - publica no Instagram no horário;
  - emite notas fiscais de verdade;
  - entrega a agenda no calendário do celular;
  - guarda a chave do Claude com segurança.

O servidor também entrega o app: **um único endereço** serve para tudo.

---

## Colocar no ar (Render — recomendado)

1. **Coloque o código no GitHub.** Crie um repositório privado (ex.: `cvs-facility`) e envie esta pasta.
2. **Crie o serviço.** Em [render.com](https://render.com), clique em **New › Blueprint** e escolha o repositório. O arquivo `render.yaml` já configura:
   - o plano Starter (sempre ligado);
   - 1 GB de disco para os dados;
   - o fuso de São Paulo;
   - uma senha forte gerada para o servidor.
3. **Espere o deploy** (uns 3 minutos) e copie o endereço `https://….onrender.com`.
4. **Pegue a senha.** Abra o serviço › **Environment** › `CONNECTOR_TOKEN` › ícone do olho, e copie.
5. **Instale o app.** Abra o endereço no celular › menu › **Instalar app** / **Adicionar à Tela de Início**.
6. **Conecte o app ao servidor.** No app, vá em **Integrações › CVS Connector**, cole o endereço e a senha, e toque em **Testar e conectar**.
7. **Ligue cada serviço pelo próprio app.** Abra **Conexões**: cada agente mostra o que falta (ex.: "Falta: chave API"). Cole a chave no campo e toque em **Enviar e ativar** — ela vai para o servidor, guardada com criptografia, e passa a valer na hora em todos os aparelhos. Cada conexão tem o manual "Como conseguir". Se preferir, as mesmas chaves ainda podem ir em **Environment** no Render (as variáveis abaixo); a chave enviada pelo app tem prioridade.

Outros aparelhos: na primeira tela, toque em **Já uso em outro aparelho** e use o mesmo endereço e a mesma senha.

### Variáveis do servidor

| Variável | Para quê |
|---|---|
| `CONNECTOR_TOKEN` | Senha do servidor. Mínimo de 24 caracteres; o Render gera. |
| `ANTHROPIC_API_KEY` | Cérebro dos agentes (Claude). |
| `WHATSAPP_TOKEN` | Token permanente do WhatsApp (usuário do sistema da Meta). |
| `WHATSAPP_PHONE_NUMBER_ID` | ID do número do Joe. |
| `WHATSAPP_APP_SECRET` | Chave secreta do app da Meta (valida as mensagens recebidas). |
| `WHATSAPP_VERIFY_TOKEN` | Palavra-senha que você inventa; a mesma vai no webhook da Meta. |
| `INSTAGRAM_TOKEN` | Token de longa duração do Instagram. |
| `INSTAGRAM_USER_ID` | ID da conta profissional do Instagram. |
| `INSTAGRAM_APP_SECRET` | (opcional) Chave secreta do app do Instagram, para o Joe no Direct e nos comentários. Vazio = usa `WHATSAPP_APP_SECRET`. |
| `INSTAGRAM_VERIFY_TOKEN` | (opcional) Palavra-senha do webhook do Instagram. Vazio = usa a do WhatsApp. |
| `INSTAGRAM_GRAPH_BASE` | (opcional) Força o endereço da API do Instagram. Padrão: token `IG…` → graph.instagram.com; token `EAA…` → graph.facebook.com. |
| `FOCUS_TOKEN` | Token da Focus NFe. Comece pelo de homologação. |
| `FOCUS_AMBIENTE` | `homologacao` (padrão) ou `producao`. |
| `FOCUS_CAMPOS_EXTRAS` | Campos que o seu município exigir na NFS-e, em JSON. O contador informa. |
| `PUBLIC_URL` | Endereço público do servidor. No Render é automático; preencha só em outra hospedagem. |
| `TZ` | Fuso da empresa (padrão `America/Sao_Paulo`). |

**Webhook do WhatsApp** (no app da Meta › WhatsApp › Configuração):

- URL: `https://SEU-ENDEREÇO/webhooks/whatsapp`
- Token de verificação: o valor de `WHATSAPP_VERIFY_TOKEN`
- Assine o campo `messages`

### Outras hospedagens

O `Dockerfile` funciona no Railway, Fly.io ou numa VPS. Monte um volume em `/data`, onde ficam os dados, e defina as variáveis acima.

---

## Rodar no computador

Precisa do Node.js 22.13 ou mais novo.

```bash
npm install
```

Só o app, para desenvolver:

```bash
npm run dev
```

App + servidor juntos (copie `.env.example` para `.env` e preencha):

```bash
npm run build
```

```bash
node --env-file=.env --experimental-strip-types --disable-warning=ExperimentalWarning server/index.ts
```

Testes (app e servidor):

```bash
npm test
```

Testes do serviço de voz:

```bash
cd voz && python testes.py
```

---

---

## Voz dos agentes (Kokoro TTS)

Os agentes respondem em texto e, ao mesmo tempo, **falam a resposta**.

- **De fábrica:** a voz vem **ligada e automática**. O alto-falante na barra lateral (ou no topo, no celular) silencia.
- **Ajustes › Vozes e áudio:**
  - ligar ou desligar;
  - automático ou só ao tocar em ouvir;
  - a voz de cada agente, com botão para ouvir;
  - velocidade e volume;
  - restaurar o padrão.
- **Player:** pausar, continuar, parar e volume. Nunca tocam duas respostas ao mesmo tempo.
- **Perguntar ao agente:** botão no topo de cada agente, ou no "Falar com a equipe". Ex.: *"Joe, você conseguiu algum cliente hoje?"*

- **Conversar com o agente:** botão "Conversar com…" no topo de cada agente, ou "Falar com a equipe". O agente responde e, quando sabe, **faz o pedido** (Lex anota e marca, Milton lança e cobra, Jesse cria posts, Sherlock abre vagas), mostrando o que fez com um botão **Desfazer**.

**Motor:** Kokoro-82M (hexgrad, Apache 2.0). Sem chave de API e sem custo por áudio.

**Vozes de cada agente** (misturas das vozes reais do modelo; `tom` abaixo de 1 deixa a voz mais grave). A tabela fica em `src/lib/vozesAgentes.ts`:

| Agente | Voz | Tom medido |
|---|---|---|
| Hamilton | `pm_santa*0.5+am_onyx*0.5`, tom 0,94 | ~100 Hz (grave) |
| Harvey | `pm_alex*0.6+am_onyx*0.4`, tom 0,95 | ~103 Hz (grave) |
| Joe | `pm_alex*0.8+am_puck*0.2` | ~128 Hz (masculina, comercial) |
| Milton | `pm_santa*0.75+bm_george*0.25` | ~134 Hz (masculina, madura) |
| Sherlock | `pm_alex` | ~136 Hz (masculina, leve) |
| Lex | `pf_dora*0.75+af_nicole*0.25` | ~163 Hz (feminina) |
| Jesse | `pf_dora*0.8+af_heart*0.2` | ~179 Hz (feminina) |

**Onde a voz roda (o app escolhe sozinho, nesta ordem):**

1. **Serviço de voz** (mais rápido): no computador, `voz/iniciar-voz.bat` (Windows) ou `voz/iniciar-voz.sh` — o app no mesmo computador usa `http://127.0.0.1:8880`; no app publicado, o Connector repassa (`/api/voz`) ao serviço em `VOZ_URL`/`VOZ_TOKEN` (ex.: um Space grátis do Hugging Face, veja `voz/README.md`).
2. **No próprio aparelho (padrão):** o modelo roda no navegador em WebAssembly, até dentro do Claude. Na primeira vez baixa ~110 MB (fica guardado); depois fala sem servidor. Os arquivos são gerados por `npm run voz:navegador` (o build do Render e o Dockerfile já fazem isso). A pronúncia usa o dicionário `voz/navegador/dic-ptbr.json` (45 mil palavras) e regras para o resto (`src/lib/fonetica.ts`).
3. **Voz do Claude:** só se as duas acima não estiverem disponíveis.

O app publicado nunca tenta acessar o `localhost` de ninguém.

## CVS Digital Twin

O clone digital do dono, com o rosto e a voz dele, que participa de reuniões. Fica no app em **Início → CVS Digital Twin**, e o Joe
agenda pelo WhatsApp. O clone sempre avisa que é uma inteligência artificial e só entra em reuniões depois de testado e aprovado.

O trabalho pesado roda em outra máquina, o **Motor de Reuniões** (`server/motor` e `motor/`). Sem ele, o resto da CVS funciona igual.

- [Instalar o servidor dos clones](docs/gemeo/INSTALAR.md)
- [Conversa por vídeo em tempo real: diagnóstico, Nuance Labs e personagens](docs/gemeo/CONVERSA.md)
- [Qualidade medida do rosto e da voz](docs/gemeo/QUALIDADE.md)
- [Meet, Zoom e Teams: o que dá e o que não dá](docs/gemeo/PLATAFORMAS.md)
- [Auditoria: problemas e correções](docs/gemeo/AUDITORIA.md)

## Consumo de IA e custo

Em **Ajustes › Consumo de IA** o app mostra os tokens usados hoje e no mês, o custo estimado (US$ e R$, com a cotação que você informar) e a projeção do mês — incluindo o Joe no WhatsApp quando o servidor está ligado (`GET /api/consumo`). Dentro do Claude, os agentes usam o plano do Claude de quem está usando (sem cobrança por token).

**Painel do dono** (`#/dono`, protegido por PIN, só neste aparelho): para cada empresa cliente mostra quanto ela paga, o gasto de IA, os outros custos, o lucro e a margem. O gasto de IA é medido no servidor da empresa (`/api/consumo`) ou estimado pelo porte. Também mostra o gasto por agente (o servidor anota quem pediu, por exemplo `app:mac` ou `joe-whatsapp`), um simulador de "quanto cobrar" e o catálogo técnico das skills da Jesse. Detalhes em `docs/CUSTOS.md`.

**Todos os agentes no Haiku 5.5 por padrão** (o mais econômico; quem já usava o app foi passado para o Haiku automaticamente). Dá para trocar em Ajustes › Cérebro dos agentes. Dentro do Claude, o app usa o modelo rápido do plano.

**Joe nunca sai do piloto automático sozinho**: desconto, reclamação ou pedido para falar com alguém viram só um alerta ("Joe pediu um responsável"), e ele continua atendendo ("Vou ver aqui com um responsável e já te retorno"). Se a IA falhar, o servidor tenta de novo e, em último caso, manda ao cliente uma resposta educada e avisa o dono. Só o dono desliga o piloto automático.

**Personalizar os agentes por áudio**: depois do áudio da empresa, cada agente faz as perguntas dele, criadas pela IA para o tipo de negócio. Joe: preços, desconto, pagamento, tom, dúvidas frequentes, o que nunca dizer, quando chamar alguém. Harvey faz perguntas simples. As respostas faladas viram as instruções de cada um. O Joe só fecha com todas as perguntas respondidas ou marcadas como "não se aplica". No fim, o dono confirma que revisou e responde pelas regras que passou. Fica em Ajustes para refazer.

**Joe no Haiku 5.5**: em Ajustes › Cérebro dos agentes. É cerca de 40 vezes mais barato que o Opus e bom para atendimento simples. O servidor não manda o parâmetro de *fallback* para esse modelo, porque o Haiku não o aceita.

## Áudio de boas-vindas

Logo depois dos dados da empresa, o onboarding mostra só um microfone e o texto "Explique como é a sua empresa", com mínimo de 3 minutos. Enquanto a pessoa fala, aparecem lembretes do que falta: serviços e preços, WhatsApp, gastos, horário, Instagram, equipe, cobrança e cuidados legais. No fim, a IA monta a configuração (`src/services/configAudio.ts`), que o dono revisa antes de salvar:
- um resumo que todos os agentes leem;
- as instruções de cada agente;
- o horário;
- os gastos fixos (o Milton lança);
- o estilo da marca (a Jesse guarda);
- o que ficou faltando.

Sem IA, a fala é separada por assunto com regras (`src/lib/explicacao.ts`). O Hamilton não é configurado por aqui.

## Jesse — estúdio de criação

Visual Skill Router, 123 especialidades (mais 15 de revisão), skills externas verificadas (MIT), direção de arte, compositor com tipografia embutida, revisão técnica e visual, versões, aprovação e publicação só com autorização. Gerador de imagens opcional: Google Gemini pelo servidor, com a variável `GEMINI_API_KEY` ou pela tela Conexões. Tudo documentado em **`docs/JESSE.md`**. O registro das skills está em `skills/jesse/REGISTRO.md`; para gerar os `SKILL.md` de novo, use `npm run jesse:skills`.

## Como funciona por dentro

- **Sincronização**:
  - Cada aparelho envia as mudanças ao servidor 1,5 s depois de mexer e busca as novidades a cada 20 s.
  - Se dois aparelhos mudarem ao mesmo tempo, a mesclagem em três vias (`src/lib/merge.ts`) junta tudo: o que um lado apagou continua apagado, e nenhuma mensagem de cliente se perde.
  - Fotos, áudios e documentos também sobem para o servidor, e o outro aparelho baixa quando precisa.
- **Joe no servidor** (`server/joe.ts`):
  - Usa o mesmo prompt, os mesmos treinamentos e as mesmas regras de agenda do app (`src/lib/schedule.ts`).
  - Espera 3 s para juntar mensagens seguidas do cliente.
  - Fica quieto quando o dono assume a conversa.
  - Mensagens repetidas pela Meta são ignoradas.
- **Hamilton / NFS-e** (`server/nfse.ts`):
  - Cada nota tem uma referência única. Antes de emitir, o servidor consulta a referência; se a nota já existe, devolve a mesma e **nunca emite duas vezes**.
  - Se a prefeitura demorar, a nota fica "processando" e o app confere sozinho depois.
  - Se o app e o servidor estiverem em ambientes diferentes (homologação × produção), a emissão é bloqueada.
- **Instagram** (`server/instagram.ts`):
  - O servidor guarda a arte e a publica no horário.
  - Em caso de falha, tenta mais duas vezes e avisa o dono.
- **Agenda** (`server/calendar.ts`):
  - Gera um link secreto `.ics`, que o Google Agenda e o iPhone assinam.
  - Inclui lembrete 30 min antes de cada compromisso.
- **IA** (`server/aiproxy.ts`):
  - O app usa o SDK oficial da Anthropic apontando para o servidor, que coloca a chave.
  - A chave nunca fica no celular.
- **Extrato** (`src/lib/statement.ts`):
  - Lê OFX e CSV dos bancos brasileiros e sugere a categoria.
  - Não importa duas vezes o mesmo lançamento.
- **Dados**:
  - **No aparelho:** os cadastros ficam em `localStorage`, e as fotos, áudios e documentos em IndexedDB.
  - **No servidor:** tudo fica num SQLite em `DATA_DIR`.

## Segurança das notas fiscais

- Cada nota é **validada antes de sair** e **revalidada** no momento da transmissão. A validação confere:
  - CNPJ/CPF com dígito verificador;
  - código IBGE;
  - código de tributação nacional e item da LC 116;
  - ISS entre 2% e 5%;
  - valores e datas;
  - duplicidade;
  - limite do MEI.
- O Hamilton começa no modo **Manual** e em **homologação**. O **Automático** só libera depois de 10 notas aprovadas por você.
- O certificado digital A1 fica na Focus NFe, nunca no celular.

## Arte dos personagens

1. Salve as imagens em `public/agents/`, quadradas, 512×512 ou mais (ex.: `hamilton.png`).
2. Em `src/agents/registry.ts`, troque `image: null` por `image: './agents/hamilton.png'`.

## Limites honestos

- **WhatsApp:** passadas 24 h da última mensagem do cliente, a Meta só permite responder com modelo (template) aprovado.
- **Notas fiscais:** cada município pode exigir campos próprios na NFS-e. Teste em homologação e use `FOCUS_CAMPOS_EXTRAS` se o contador indicar.
- **Plataformas de vagas** (LinkedIn, Indeed, Catho) não liberam publicação automática sem contrato de parceria. O Sherlock entrega o texto pronto para colar.
- **Open Finance** exige contrato com um agregador (Pluggy, Belvo). Até lá, o Milton importa o extrato em OFX/CSV.
- **Joe:** no WhatsApp ele lê texto. Para áudio, ele pede ao cliente para escrever.
- **Jesse:** dentro do Claude (artifact) não há gerador de imagens: as artes usam as fotos do cliente ou ficam tipográficas. Sem a IA ligada, a análise das fotos e a revisão visual não acontecem, e o app diz isso claramente. A skill "Graphic Designer" (agentskills.codes) não foi instalada: o site estava bloqueado na rede onde o app foi montado.
- **Áudio de boas-vindas:** transformar fala em texto depende do navegador (Chrome) ou do ditado do Claude. Em navegadores sem isso, a pessoa escreve.
