# CVS Facility — regras permanentes do projeto

- **O celular é o maior foco, sempre.** Toda tela nasce para 360 px de largura e só depois ganha versão de computador. Antes de entregar, veja a tela em 369×640 e 390×844, sem rolagem lateral, sem texto cortado e com alvos de toque de 40 px ou mais.
- Público leigo. Português simples, frases curtas, uma decisão por tela, o próximo passo em destaque, tudo o que der já vem preenchido.
- Visual no espírito do Duolingo (botões com base, cartões com contorno, personagens, animação leve), **sem XP, níveis, medalhas ou missões**.
- Espera longa vira uma ceninha com tempo estimado e números reais, nunca só "carregando".
- O cliente da revenda só vê os agentes que contratou (`planoCliente()` / `temNoPlano()`), inclusive nas ilustrações.
- Nunca mostre nome de ícone como texto. Emoji de verdade ou nada.
- Agentes entregam só o que foi pedido, em poucas frases. Nada inventado.
- Prospecção: só e-mails publicados pela própria empresa ou uma lista de quem já conhece o cliente. Toda mensagem leva identificação e a saída ("sair"). Limite de 40 por dia.
- Créditos: 1 crédito = US$ 0,001 (`src/lib/creditos.ts`). Sem créditos, a inteligência do cliente para no servidor.
- Repositório público: nunca grave chaves, senhas ou dados pessoais.

Testes: `npm test`, `npx tsc -b`, `npx tsc -p tsconfig.server.json`, `npm run build`. Logo: `node scripts/logo.mjs`.
