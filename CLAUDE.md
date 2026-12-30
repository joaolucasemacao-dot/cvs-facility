# CVS Facility — regras permanentes do projeto

- **O celular é o maior foco, sempre.** Toda tela nasce para 360 px de largura e só depois ganha versão de computador. Antes de entregar, veja a tela em 369×640 e 390×844, sem rolagem lateral, sem texto cortado e com alvos de toque de 40 px ou mais.
- Público leigo. Português simples, frases curtas, uma decisão por tela, o próximo passo em destaque, tudo o que der já vem preenchido.
- Visual no espírito do Duolingo (botões com base, cartões com contorno, personagens, animação leve), **sem XP, níveis, medalhas ou missões**.
- **Toda espera mostra uma estimativa de tempo.** Use `<Espera>` (`src/components/Espera.tsx`), que aprende o tempo real. Espera longa vira uma ceninha com números reais, nunca só "carregando".
- O cliente da revenda só vê os agentes que contratou (`planoCliente()` / `temNoPlano()`), inclusive nas ilustrações. Única exceção: o Sherlock é o rosto da Prospecção em todos os planos.
- Nunca mostre nome de ícone como texto. Emoji de verdade ou nada.
- Agentes entregam só o que foi pedido, em poucas frases. Nada inventado.
- Sherlock da Prospecção: em 3D (`public/sherlock`, tocado por `src/components/SherlockVivo.tsx`). Durante a busca ele anda sem parar; só para um instante para comemorar quando acha.
- Envio da prospecção: "Entrar com o Google" (`server/google.ts`, só a permissão de enviar) e um botão que aprova e envia todas. Ver uma por uma é opcional. A senha de app (SMTP) é o segundo caminho, porque servidor grátis bloqueia.
- Prospecção: só e-mails publicados pela própria empresa ou uma lista de quem já conhece o cliente. Toda mensagem leva identificação e a saída ("sair"). Limite de 40 por dia. O e-mail é detalhado e profissional, montado com o que a empresa contou no começo (`src/lib/prospeccao.ts`).
- Ferramentas do cliente (`src/lib/ferramentas.ts`): a revenda escolhe em Clientes. Tela nova só abre com `temFerramenta()`. Tudo funciona sem IA e melhora com ela.
- O Joe só fala do serviço da empresa (`src/lib/escopo.ts`): conta, tradução, receita e afins não são resolvidos, nem "antes de marcar".
- Site do cliente: `src/lib/site.ts` (molde e conferência), `src/lib/siteVisuais.ts` (8 visuais), `src/services/site.ts` (criar e mudar), `server/loja.ts` (serve em `/s/<nome>`), `server/dominios.ts` (pedido de .com.br: pedido → avisou → pago → noar; a revenda recebe e liga em Clientes). Número que não está nos dados da empresa nunca entra no site.
- Extrato: OFX e CSV por regra; PDF e foto pela inteligência (`src/services/lerExtrato.ts`). A segunda olhada recebe só o total por empresa que cobra, sem Pix.
- Um áudio configura todos os agentes e as ferramentas (`src/services/configAudio.ts`, `src/lib/falaDados.ts`). O que a empresa compra nunca vira produto à venda. O Hamilton guarda só o que o dono disse; imposto nunca sai do áudio.
- Tráfego pago: gasta dinheiro de verdade. O total aparece antes, o servidor confere o valor confirmado, sempre tem teto e "pausar todos".
- Créditos: 1 crédito = US$ 0,001 (`src/lib/creditos.ts`). Sem créditos, a inteligência do cliente para no servidor.
- Repositório público: nunca grave chaves, senhas ou dados pessoais.

Testes: `npm test`, `npx tsc -b`, `npx tsc -p tsconfig.server.json`, `npm run build`. Logo: `node scripts/logo.mjs`.
