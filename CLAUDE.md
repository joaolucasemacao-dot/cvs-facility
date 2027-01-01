# CVS Facility — regras permanentes do projeto

- **O celular é o maior foco, sempre.** Toda tela nasce para 360 px de largura e só depois ganha versão de computador. Antes de entregar, veja a tela em 369×640 e 390×844, sem rolagem lateral, sem texto cortado e com alvos de toque de 40 px ou mais.
- Público leigo. Português simples, frases curtas, uma decisão por tela, o próximo passo em destaque, tudo o que der já vem preenchido.
- Visual sério e bonito: fundo branco, linhas finas de 1px, cantos de 12 a 16px, azul-escuro `#0f1b2d` e verde `--verde`, sem sombra dura, sem confete. Ícones finos do `lucide-react` (`<Ic e="…" />` troca o emoji dos dados pelo desenho), **nunca emoji na tela**. Sem XP, níveis, medalhas ou missões. O celular fica mais bonito que o notebook.
- **Toda espera mostra uma estimativa de tempo.** Use `<Espera>` (`src/components/Espera.tsx`), que aprende o tempo real. Espera longa vira uma ceninha com números reais, nunca só "carregando".
- O cliente da revenda só vê os agentes que contratou (`planoCliente()` / `temNoPlano()`), inclusive nas ilustrações. Exceções (`ROSTO_FIXO`): Sherlock na Prospecção e na Cibersegurança, Milton em Cortar gastos, Lex em Avaliações.
- Nunca mostre nome de ícone como texto. Emoji de verdade ou nada.
- Agentes entregam só o que foi pedido, em poucas frases. Nada inventado.
- Sherlock da Prospecção: desenho 2D andando em uma linha só, com a lupa (`src/components/SherlockAnda.tsx`). Sem cenário e sem 3D. Anda sem parar durante a busca.
- Joe: profissional, no máximo 2 frases por mensagem, responde só o que perguntaram (`respostaCurta` em `src/lib/limites.ts` garante). Rápido: junta as mensagens por 1,2 s.
- Prospecção: no máximo 2 contatos por empresa, alternando (`src/lib/umaPorEmpresa.ts`); a cidade é entendida mesmo com erro (`server/cidades.ts`).
- Prospecção acha empresas no mapa aberto e no cadastro aberto do CNPJ (`noCadastro`, só ativas e sem MEI). O e-mail vem sempre do site da própria empresa, nunca de lista.
- Cibersegurança: site dos outros recebe só a verificação do que é público. `/admin`, `/.env` e parecidos só depois da prova de dono (código no site). Só leitura, nunca explora falha, nunca guarda nem mostra o segredo achado.
- Desativar uma empresa no painel para tudo: app, API, Joe, IA e site.
- Quem entra pelo painel (`ehRevenda()`) tem app próprio: Início = Suas empresas, com menu Empresas, Divulgar, +, Ligações e Ajustes. O app dos agentes fica só em Ajustes › Meus agentes. Nunca misturar com a tela do cliente.
- Envio da prospecção: "Entrar com o Google" (`server/google.ts`, só a permissão de enviar) e um botão que aprova e envia todas. Ver uma por uma é opcional. A senha de app (SMTP) é o segundo caminho, porque servidor grátis bloqueia.
- Prospecção: só e-mails publicados pela própria empresa ou uma lista de quem já conhece o cliente. Toda mensagem leva identificação e a saída ("sair"). Limite de 40 por dia. O e-mail é detalhado e profissional, montado com o que a empresa contou no começo (`src/lib/prospeccao.ts`).
- Ferramentas do cliente (`src/lib/ferramentas.ts`): a revenda escolhe em Clientes. Tela nova só abre com `temFerramenta()`. Tudo funciona sem IA e melhora com ela.
- O Joe só fala do serviço da empresa (`src/lib/escopo.ts`): conta, tradução, receita e afins não são resolvidos, nem "antes de marcar".
- Site do cliente: `src/lib/site.ts` (molde e conferência), `src/lib/siteVisuais.ts` (8 visuais), `src/services/site.ts` (criar e mudar), `server/loja.ts` (serve em `/s/<nome>`), `server/dominios.ts` (pedido de .com.br: pedido → avisou → pago → noar; a revenda recebe e liga em Clientes). Número que não está nos dados da empresa nunca entra no site.
- Extrato: OFX e CSV por regra; PDF e foto pela inteligência (`src/services/lerExtrato.ts`). A segunda olhada recebe só o total por empresa que cobra, sem Pix.
- Um áudio configura todos os agentes e as ferramentas (`src/services/configAudio.ts`, `src/lib/falaDados.ts`). O que a empresa compra nunca vira produto à venda. O Hamilton guarda só o que o dono disse; imposto nunca sai do áudio.
- Tráfego pago: gasta dinheiro de verdade. O total aparece antes, o servidor confere o valor confirmado, sempre tem teto e "pausar todos".
- Créditos: 1 crédito = US$ 0,001 (`src/lib/creditos.ts`). Sem créditos, a inteligência do cliente para no servidor.
- **Espião** (`espiao`, tema preto-marrom): agente pago à parte. **Ele faz tudo; a pessoa só diz o que vende.** Resume o pedido (`resumirPedido`), busca no servidor (`server/espiao.ts`), recomenda ("Achei legal para a sua clínica"), e a Jesse já deixa a arte. Nunca mandar a pessoa até a biblioteca da Meta. A API oficial não traz os anúncios comuns do Brasil: quem busca é um serviço de terceiros (`ANUNCIOS_BRASIL_KEY`, chave da revenda), com a API oficial de reserva; nada de raspar a Meta por conta própria, e a tela diz isso. A foto do anúncio passa pelo servidor. Sem chave no servidor de demonstração, mostra exemplo com aviso. Nunca afirmar gasto, venda ou lucro de um anúncio. Inspira, nunca copia texto ou marca.
- **Nada só na aparência:** o que depende de uma chave aparece em Ligações, em "Faltam N ligações" (`FaltaLigar`), com o que deixa de funcionar sem ela. Exemplo é sempre marcado como exemplo.
- **Joe sozinho** (`src/lib/rotinaJoe.ts` puro, `server/rotinas.ts` de minuto em minuto): follow-up, lembrete de horário, lista de espera e cobrança. Horário comercial, uma mensagem por assunto (o id do aviso garante), limite por dia, nada para quem pediu para parar. Fora de 24 h só com modelo aprovado (`server/wamodelos.ts`); senão a mensagem fica pronta para um toque. Cobrança sem ameaça, e o Joe nunca dá baixa: quem confirma o dinheiro é o dono.
- **Google Maps** (`server/mapa.ts`, tela `/mapa`): API oficial (Places). Não guardar nome, telefone nem endereço, só o código de quem já foi chamado. Primeira mensagem para desconhecido sai do WhatsApp da pessoa, uma por vez: nunca disparo automático.
- **Avaliações**: com o Google Maps ligado, o agente acha a empresa e traz as últimas avaliações sozinho (`/api/avaliacoes`, até 5, limite do Google). O texto delas nunca é guardado, só o código do lugar e a marca de respondida. Print e link colado são o segundo caminho.
- **Mandar agora** (`src/lib/publico.ts` puro, `src/components/Envio.tsx`, `POST /api/joe/mandar`): follow-up, cobrança e pedido de avaliação usam o mesmo caminho: para quem, o que dizer, mandar, resultado com números. Uma vez por dia por pessoa e assunto. Fora das 24 horas só modelo aprovado; sem isso, um toque abre o WhatsApp da pessoa.
- **Meu site**: no mínimo 3 fotos (`MIN_FOTOS`) para criar e para ir ao ar. Cada foto tem um papel (abertura, sobre, frase, galeria). Fotos livres vêm do Openverse, só CC0 e domínio público (`server/fotos.ts`), nunca do Google Imagens.
- **Cibersegurança**: nota só cai de verdade com falha alta ou média; detalhe (cabeçalho faltando) tira no máximo 5 pontos. Nunca mostrar relatório inventado para um endereço digitado, nem na demonstração.
- **Skills do GitHub**: as regras resumidas ficam em `src/lib/skills.ts`; crédito e licença em `docs/skills.md`. Skill nova: conferir a licença, resumir em poucas linhas, citar lá.
- Repositório público: nunca grave chaves, senhas ou dados pessoais.

Testes: `npm test`, `npx tsc -b`, `npx tsc -p tsconfig.server.json`, `npm run build`. Logo: `node scripts/logo.mjs`.
