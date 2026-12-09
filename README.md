# CVS Facility

Plataforma de gestão com uma equipe de agentes de IA. Cada agente é um "funcionário virtual" com sua cor:

| Agente | Área | Cor |
|---|---|---|
| **Hamilton** | Fiscal: emite as NFS-e com um comando | vermelho |
| **Joe** | Vendas no WhatsApp; marca reuniões direto na agenda do OP | verde |
| **Mac** | Social media: transforma as fotos do dia em posts e stories | roxo |
| **Finn** | Financeiro: despesas por áudio, extrato do banco, caixa e projeções | dourado |
| **OP** | Operações: agenda sem conflito, tarefas e prazos | laranja |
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
7. **Ligue cada serviço.** Preencha as variáveis abaixo em **Environment**; o Render reinicia sozinho. Cada card de Integrações tem o passo a passo com ilustrações.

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

---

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
- **Open Finance** exige contrato com um agregador (Pluggy, Belvo). Até lá, o Finn importa o extrato em OFX/CSV.
- **Joe:** no WhatsApp ele lê texto. Para áudio, ele pede ao cliente para escrever.
