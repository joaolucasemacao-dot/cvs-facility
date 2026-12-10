# Quanto custa a inteligência da CVS Facility por empresa

Preços oficiais da API do Claude, em dólares por milhão de tokens (entrada / saída):
**Opus 5.5: US$ 4 / 20** · **Sonnet 5.5: US$ 2 / 10** · **Haiku 5.5: US$ 0,10 / 0,50**.
A instrução fixa de cada agente vai em cache (leitura a US$ 0,20/milhão no Opus 5.5).

As vozes **não custam nada**: rodam no próprio aparelho.

## Custo por operação (medido pelo tamanho real das instruções no código)

| Operação | Opus 5.5 | Sonnet 5.5 |
|---|---|---|
| Joe responde 1 mensagem no WhatsApp | US$ 0,031 | US$ 0,016 |
| Hamilton emite 1 nota | US$ 0,021 | US$ 0,010 |
| Milton organiza 1 áudio de despesas | US$ 0,021 | US$ 0,010 |
| Lex: 1 pedido (tarefa/agenda) | US$ 0,020 | US$ 0,010 |
| Jesse cria 1 post (foto analisada) | US$ 0,030 | US$ 0,015 |
| Harvey: 1 consulta / contrato | US$ 0,056 | US$ 0,028 |
| Sherlock: 1 vaga ou triagem | US$ 0,032 | US$ 0,016 |
| Dono conversa com 1 agente (1 fala) | US$ 0,022 | US$ 0,011 |

## Por porte de empresa (26 dias úteis por mês)

| Porte | Volume por dia (exemplo) | Opus 5.5 / mês | Sonnet 5.5 / mês |
|---|---|---|---|
| Pequena (1–3 pessoas) | 40 mensagens do Joe, 5 notas, 2 posts, 10 falas do dono | ~US$ 46 | ~US$ 23 |
| Média (5–15 pessoas) | 150 mensagens do Joe, 20 notas, 4 posts, 25 falas | ~US$ 161 | ~US$ 80 |
| Grande (20+ pessoas) | 500 mensagens do Joe, 80 notas, 8 posts, 50 falas | ~US$ 512 | ~US$ 256 |

O **Joe no WhatsApp é ~70% do custo**. Em Ajustes › Cérebro dos agentes dá para colocar só o Joe no Sonnet 5.5 (metade do preço) e manter o resto no Opus.

## Outros custos fixos

- Servidor (Render, plano sempre ligado): mensalidade do Render.
- WhatsApp: responder o cliente em até 24 h é grátis; a Meta cobra as mensagens que a empresa inicia.
- Notas fiscais: plano da Focus NFe.
- Dentro do Claude (link do artifact): cada pessoa usa o próprio plano do Claude — sem custo de API para você, mas sem WhatsApp 24 h.

## Acompanhar de verdade

Ajustes › **Consumo de IA** mostra o gasto real de hoje, do mês e a projeção (inclui o Joe no WhatsApp quando o servidor está ligado).
Use os números reais das primeiras semanas de cada cliente para ajustar o preço.
