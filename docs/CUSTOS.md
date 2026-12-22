# Quanto custa a inteligência da CVS Facility por empresa

Preços oficiais da API do Claude, em dólares por milhão de tokens (entrada / saída):
**Opus 5.5: US$ 4 / 20** · **Sonnet 5.5: US$ 2 / 10** · **Haiku 5.5: US$ 0,10 / 0,50**.
A instrução fixa de cada agente vai em cache (leitura a US$ 0,20/milhão no Opus 5.5).

As vozes **não custam nada**: rodam no próprio aparelho.

## Custo por operação (medido pelo tamanho real das instruções no código)

| Operação | Opus 5.5 | Sonnet 5.5 |
|---|---|---|
| Joe responde 1 mensagem no WhatsApp | US$ 0,031 | US$ 0,016 (Haiku 5.5: ~US$ 0,001) |
| Hamilton emite 1 nota | US$ 0,021 | US$ 0,010 |
| Milton organiza 1 áudio de despesas | US$ 0,021 | US$ 0,010 |
| Lex: 1 pedido (tarefa/agenda) | US$ 0,020 | US$ 0,010 |
| Jesse cria 1 peça (análise + direção de arte + revisão visual; até 2 correções) | US$ 0,06–0,10 | US$ 0,03–0,05 |
| Jesse faz 1 ajuste pedido pelo cliente | US$ 0,03–0,05 | US$ 0,015–0,025 |
| Áudio de boas-vindas (3 min) vira a configuração da equipe | ~US$ 0,05 (uma vez) | ~US$ 0,025 |
| Harvey: 1 consulta / contrato | US$ 0,056 | US$ 0,028 |
| Sherlock: 1 vaga ou triagem | US$ 0,032 | US$ 0,016 |
| Dono conversa com 1 agente (1 fala) | US$ 0,022 | US$ 0,011 |

## Por porte de empresa (26 dias úteis por mês)

| Porte | Volume por dia (exemplo) | Opus 5.5 / mês | Sonnet 5.5 / mês |
|---|---|---|---|
| Pequena (1–3 pessoas) | 40 mensagens do Joe, 5 notas, 2 posts, 10 falas do dono | ~US$ 46 | ~US$ 23 |
| Média (5–15 pessoas) | 150 mensagens do Joe, 20 notas, 4 posts, 25 falas | ~US$ 161 | ~US$ 80 |
| Grande (20+ pessoas) | 500 mensagens do Joe, 80 notas, 8 posts, 50 falas | ~US$ 512 | ~US$ 256 |

O **Joe no WhatsApp é ~70% do custo**. Em Ajustes › Cérebro dos agentes dá para colocar só o Joe no Sonnet 5.5 (metade do preço) ou no **Haiku 5.5** (cerca de 40 vezes mais barato que o Opus) e manter o resto no Opus.

| Porte | Tudo Opus | Agentes Opus + Joe Sonnet | Agentes Opus + Joe Haiku | **Tudo Haiku (padrão atual)** |
|---|---|---|---|---|
| Pequena | ~US$ 46 | ~US$ 30 | ~US$ 15 | **~US$ 1,20** |
| Média | ~US$ 161 | ~US$ 105 | ~US$ 51 | **~US$ 4** |
| Grande | ~US$ 512 | ~US$ 333 | ~US$ 163 | **~US$ 13** |

Desde esta versão, **todos os agentes vêm no Haiku 5.5** (Ajustes › Cérebro dos agentes para trocar). Estimativa feita pelos preços por token; o Haiku conta o mesmo texto com cerca de 30% mais tokens, então considere uns 30% a mais.

O Haiku é bom para atendimento simples (preço, horário, marcar). Para negociação difícil, prefira Sonnet ou Opus.

O estúdio novo da Jesse custa cerca do dobro por peça que o post antigo (são 2 chamadas com imagem em vez de 1). Mesmo assim, com 2 a 8 peças por dia, isso soma só US$ 3 a 20 por mês.

## Outros custos fixos

- Servidor (Render, plano sempre ligado): mensalidade do Render.
- WhatsApp (regra da Meta desde 01/10/2026): cada número tem 1.000 respostas grátis por mês. Da 1.001ª em diante, a Meta cobra por resposta entregue (US$ 0,0068 para clientes no Brasil na tabela de julho/2026; confira a tabela atual), direto no cartão da conta da Meta da empresa. Sem cartão, ela para de entregar depois das 1.000. Receber mensagem é grátis.
- Notas fiscais: plano da Focus NFe.
- Dentro do Claude (link do artifact): cada pessoa usa o próprio plano do Claude — sem custo de API para você, mas sem WhatsApp 24 h.

## Acompanhar de verdade

Ajustes › **Consumo de IA** mostra o gasto real de hoje, do mês e a projeção (inclui o Joe no WhatsApp quando o servidor está ligado).
Ajustes › **Painel do dono** (protegido por PIN) mostra, para cada empresa cliente: quanto paga, o gasto de IA (medido no servidor dela ou estimado pelo porte), os outros custos, o lucro e a margem. Mostra também o gasto por agente e um simulador de "quanto cobrar".

Imagens geradas pelo Google (opcional) são cobradas por imagem. O preço está na página de preços do Gemini; informe o valor no Painel do dono.
Use os números reais das primeiras semanas de cada cliente para ajustar o preço.
