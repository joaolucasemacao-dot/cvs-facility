# Joe — WhatsApp, Instagram (Direct e comentários) e catálogo com fotos

## O que o Joe faz

| Canal | O que ele faz sozinho | Onde está no código |
|---|---|---|
| WhatsApp (API oficial da Meta) | Responde, tira dúvidas, **envia fotos do catálogo**, **olha a foto que o cliente manda**, marca horário na agenda da Lex | `server/whatsapp.ts`, `server/atendimento.ts`, `server/joe.ts` |
| Direct do Instagram | O mesmo atendimento do WhatsApp (fotos por link público do servidor) | `server/igdm.ts` |
| Comentários dos posts | Responde em público (curto), ignora spam, avisa o dono em reclamação, e chama no Direct quem pergunta preço (resposta privada) | `server/igdm.ts` + `joeComentario` em `server/joe.ts` |
| Simulação no app | Mesmo comportamento, sem custo de mensagens | `src/services/joe.ts` |

O piloto automático nunca desliga sozinho. Desconto ou reclamação viram um alerta para a equipe, e o Joe continua atendendo.

## Catálogo (aba Joe › Catálogo)

- Cada produto tem nome, preço, descrição, apelidos e até 6 fotos.
- Sem preço, o produto é "sob consulta": o Joe nunca inventa valor.
- As fotos são reduzidas para JPEG de até 1600 px, abaixo dos limites do WhatsApp (5 MB) e do Instagram (8 MB).
- Cada foto tem uma descrição (por exemplo, "de frente, cor azul"). Com a IA ligada, o próprio Joe escreve a descrição e o dono confere.
- O Joe escolhe a foto pela descrição.
- Ferramenta `enviar_foto_produto`:
  - Só aceita produtos e fotos que existem no catálogo.
  - Produto sem foto: o Joe avisa o cliente que vai pedir à equipe e chama um responsável.
- A Jesse também usa o catálogo: um pedido que cita um produto usa a foto real dele.

## Como cada envio é feito (documentação oficial da Meta, consultada em developers.facebook.com)

**WhatsApp**
- **Foto:** `POST /{phone-number-id}/media` em multipart (`messaging_product`, `type`, `file`), depois `POST /{phone-number-id}/messages` com `type: image, image: { id, caption }`.
- **Reaproveitamento:** o id da mídia vale 30 dias. Guardamos por 29 (tabela `wa_media`) para não subir a mesma foto de novo.
- **Foto do cliente:** o webhook traz `image.id`. O servidor faz `GET /{media-id}`, recebe a `url`, baixa com o token e mostra a imagem ao Joe. As 3 últimas fotos da conversa entram como imagem para a IA.

**Instagram**
- **Endereço da API:** token `IG…` usa `graph.instagram.com` (login do Instagram); token `EAA…` usa `graph.facebook.com` (Página do Facebook).
- **Direct:** `POST /me/messages` com `{recipient:{id: IGSID}, message:{text}}`. O texto vai em partes de até 1000 bytes.
- **Foto no Direct:** `message.attachments: [{type:'image', payload:{url}}]`. A Meta baixa a foto de `PUBLIC_URL/media/dm….jpg`, uma cópia que é apagada em 3 dias.
- **Comentário:** `POST /{comment-id}/replies` com `{message}`.
- **Resposta privada:** `POST /me/messages` com `{recipient:{comment_id}}`. A Meta permite 1 por comentário, em até 7 dias.
- **Webhook `/webhooks/instagram`:**
  - Verificação por `hub.challenge` e assinatura `X-Hub-Signature-256`.
  - Formatos aceitos: `messaging[]` (Direct) e `comments` (login do Instagram: `field/value`; login do Facebook: `changes[]`).
  - Ecos e comentários da própria conta são ignorados (o Joe nunca responde a si mesmo).
  - Reenvios são descartados.
- **Ligar os avisos:** `POST /{ig-id}/subscribed_apps?subscribed_fields=comments,messages`, pelo botão em Conexões › Instagram.

## Chaves no servidor

Todas podem ser coladas em Conexões:
- `INSTAGRAM_TOKEN` e `INSTAGRAM_USER_ID`.
- Opcionais: `INSTAGRAM_APP_SECRET` e `INSTAGRAM_VERIFY_TOKEN`. Se ficarem vazias, valem as do WhatsApp (mesmo app da Meta).

## Regras da Meta que o Joe respeita

- Só responde até 24 h depois da última mensagem do cliente, tanto no WhatsApp quanto no Direct. Fora disso, o WhatsApp exige mensagem-modelo (template).
- Live: comentários de live não são respondidos.
- O app de teste da Meta só fala com números e contas cadastrados como testadores até ser aprovado (revisão do app).

## Testes

- `tests/server/joe-canais.test.ts`, com 10 testes. Cobre:
  - catálogo e escolha da foto;
  - upload e reaproveitamento da mídia;
  - produto sem foto ou inventado;
  - foto do cliente (download e visão);
  - leitura do webhook do Instagram;
  - divisão em 1000 bytes;
  - assinatura;
  - Direct com foto por link público;
  - comentários (público, privado, spam, a própria conta, canal desligado, resposta manual);
  - ligar os avisos.
- No navegador, com o servidor real e uma Meta falsa: o catálogo sobe, a foto chega ao servidor, o WhatsApp envia imagem e texto, o Direct envia foto e texto, e as conversas aparecem no app.

## O que depende do dono

1. App da Meta com WhatsApp e Instagram, e permissões `instagram_business_manage_messages` e `instagram_business_manage_comments`. Para atender o público em geral, é preciso passar pela revisão da Meta (App Review).
2. Usar o **mesmo número** que já está no app WhatsApp Business do celular: a Meta tem um recurso de "coexistência" para isso, que é configurado no cadastro da Meta. Não foi testado aqui, porque precisa da conta real.

## Revenda: clientes, acesso e notificações

- **Painel Clientes** (`#/clientes`, só o dono do servidor):
  - Escolha os agentes de cada cliente e gere o acesso: link para baixar (`/c/<id>/`), usuário e senha. A mensagem pronta sai com um toque.
  - Senha nova: a anterior para de valer e os aparelhos saem.
  - Suspender: o app do cliente para e o Joe dele deixa de atender (não gasta tokens). Reativar volta com os dados de antes.
  - O painel mostra o gasto de IA do mês em reais, as conversas e se o WhatsApp e o Instagram estão ligados.
- **Cliente:**
  - Abre o link, entra com o usuário e a senha, instala (Android/PC: botão Instalar; iPhone: Safari › Compartilhar › Adicionar à Tela de Início).
  - Configura por áudio (ou texto) e cola as chaves do WhatsApp e do Instagram dele.
  - Usa a chave do Claude do servidor da revenda.
- **Notificações (Web Push):**
  - Avisa quando o Joe marca uma reunião, quando precisa do dono e com um resumo do dia às 19h.
  - No iPhone, só com o app instalado na Tela de Início (iOS 16.4+).
  - As chaves VAPID são criadas sozinhas, uma por espaço.
- **Anúncios:** mensagem vinda de anúncio (Click-to-WhatsApp e Instagram) chega ao Joe com o título do anúncio.
- **Áudios dos clientes** (WhatsApp e Direct): o servidor transcreve com o Gemini (chave do Google em Conexões › Gerador de imagens; modelo em `GEMINI_MODELO_AUDIO`, padrão `gemini-2.5-flash`). Sem a chave, ou se falhar, o Joe pede com educação para a pessoa escrever.
- **Retomada:** quem para de responder no meio da negociação recebe UMA mensagem gentil do Joe depois de 4 h, só das 9h às 20h e dentro das 24 h do WhatsApp. Se não fizer sentido retomar, o Joe não manda nada. Pode ser desligado em Joe › Comentários › Onde o Joe atende sozinho.
- **Créditos por cliente** (painel Clientes › Criar ou Editar cliente): a revenda diz quanto paga por mês em dólar, o cliente recebe um pouco menos em créditos (1 crédito = US$ 0,001). Avisos em 80% e no fim; quando acabam, a inteligência daquele cliente para até a revenda liberar mais ou virar o mês.
