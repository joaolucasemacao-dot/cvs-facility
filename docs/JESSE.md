# Jesse — estúdio de criação visual

A Jesse funciona como uma diretora criativa. Ela analisa o pedido e as imagens, escolhe as especialidades certas, cria a peça, revisa e corrige. Depois apresenta para aprovação e só publica com autorização explícita do cliente.

## Arquitetura (o que já existia e o que entrou)

| Parte | Onde | Observação |
|---|---|---|
| Agente Jesse (id interno `mac`) | `src/agents/prompts.ts` (`MAC_PROMPT`), `src/pages/agents/Mac.tsx` | Mesma identidade de antes; a tela ganhou o estúdio. |
| Inteligência (texto e visão) | `src/lib/ai.ts` | Claude pela chave API, pelo servidor ou pelo plano do Claude (dentro do claude.ai). |
| **Roteador de skills (Visual Skill Router)** | `src/jesse/roteador.ts` | Lê o pedido e o segmento e escolhe até ~10 especialidades. |
| **Biblioteca de especialidades** | `src/jesse/biblioteca.ts` → `skills/jesse/cvs/<id>/SKILL.md` | 123 especialidades pedidas (o "3D Billboard" aparece em A e E e é um módulo só) + 15 verificadores de revisão. |
| **Skills externas** | `skills/jesse/externas/` | Cópias verificadas (MIT). O registro completo está em `skills/jesse/REGISTRO.md`. |
| **Direção de arte + memória da marca** | `src/jesse/estudio.ts` | Plano de conceito, layout, tipografia, paleta, luz, enquadramento e textos. A memória da marca é consultada antes de cada peça. |
| **Compositor** | `src/jesse/compositor.ts` | Desenha no canvas do próprio aparelho: 8 layouts, 6 pares de fontes (embutidas, licença OFL), reenquadramento pelo ponto de interesse e contraste medido. |
| **Gerador de imagens (opcional)** | `server/imagem.ts` | Google Gemini pelo servidor (chave só no servidor). A imagem vem sempre sem texto. |
| **Revisão** | `src/jesse/estudio.ts` (`produzirVersao`) + `src/jesse/regras.ts` | Revisão técnica sempre (contraste, texto cortado, resolução, números inventados). Revisão visual pela IA quando há IA: notas de 0 a 10. Até 3 desenhos. |
| **Versões, aprovação, publicação** | `Post.versoes`, `aprovarArte`, `scheduleOnInstagram` | Aprovar a arte e autorizar a publicação são passos separados. O status "publicado" vem do retorno real do Instagram. |
| Anexos | Tela "Criar" (fotos e referências), Marca (logo, referências) | As fotos ficam no aparelho; só a análise vai para a IA. |
| Exportação | `exportarFormato` | Feed 4:5 e 1:1, Story, TikTok, YouTube, LinkedIn, Pinterest, Outdoor (prévia 3:1), Flyer A5, Capa de revista. PNG ou JPEG. |

Skills orientam o comportamento; ferramentas e modelos executam. A biblioteca não depende de nenhum provedor: as instruções das especialidades valem com qualquer modelo de imagem.

## Fluxo obrigatório

1. **Recebimento**: o cliente fala ou escreve o pedido e pode anexar fotos e referências.
2. **Análise**: com IA, cada foto é analisada de verdade (objetos, pessoas, cores, luz, enquadramento, logos e textos, estilo, uso possível, ponto de interesse, se está adequada). Sem IA, as cores da referência são medidas e a Jesse avisa que a análise de composição precisa da IA.
3. **Planejamento**: o roteador escolhe as especialidades e a direção artística; a IA (ou o modo básico) monta o plano.
4. **Geração**: usa a foto do cliente; se não houver foto, o gerador configurado; depois, as fotos do negócio; por último, uma peça tipográfica.
5. **Composição**: a tipografia é desenhada por código, então o português sai correto, com acentos.
6. **Revisão**: a revisão técnica roda sempre e a visual roda quando há IA. Erro grave impede a aprovação automática. A Jesse corrige só o necessário e redesenha, até 3 vezes.
7. **Apresentação**: a peça aparece com o que foi criado, o formato, se passou na revisão e quais arquivos existem.
8. **Aprovação**: a Jesse pergunta "Gostou dessa versão? Posso encaminhar para publicação ou deseja algum ajuste?" e oferece os botões Aprovar arte, Pedir ajuste, Gerar outra versão e Salvar imagem.
9. **Publicação**: só com o botão "Publicar no Instagram" e a confirmação na tela, ou quando o cliente autoriza na conversa e confirma na tela. Sem Instagram conectado, a Jesse avisa e oferece o arquivo final.

## O que a Jesse nunca faz

- Publicar sem autorização explícita.
- Dizer que publicou: quem confirma é o Instagram.
- Inventar preço, desconto, prazo, telefone, resultado ou estatística. A revisão compara cada número da arte e da legenda com o pedido e o cadastro e remove o que não veio do cliente.
- Dizer que "olhou a imagem" quando a revisão visual da IA não rodou.
- Trocar o logo, o produto ou a pessoa reais por versões inventadas.

## Testes (10 cenários)

| Cenário | Onde é testado |
|---|---|
| 1. Clínica, clareamento, com logo e foto | `tests/jesse.test.ts` (roteador) + navegador (`jesse.cjs`) |
| 2. Academia, promoção | roteador + navegador |
| 3. Restaurante, prato | roteador + navegador |
| 4. Imobiliária, imóvel | roteador + navegador |
| 5. Moda, campanha editorial | roteador + navegador (capa de revista) |
| 6. Imagem de referência | roteador + navegador |
| 7. Alteração numa peça já criada | `alteracaoDemo` + navegador (com e sem IA) |
| 8. Pedir publicação sem Instagram conectado | navegador: não publica e avisa |
| 9. Pedido sem aprovação | navegador: continua esperando aprovação |
| 10. Autorização explícita de publicação | `tests/server/instagram.test.ts` (publicação real pelo servidor) + ferramenta `autorizar_publicacao` (exige arte aprovada e confirmação na tela) |

## Custos

Com IA, cada peça faz 1 chamada de análise e plano (com a foto) e 1 de revisão visual, com até mais 2 se precisar corrigir. O prompt de planejamento tem cerca de 10 mil caracteres (~2,5 mil tokens), porque só as especialidades escolhidas entram. No Opus 5.5, isso dá cerca de US$ 0,06 a 0,10 por peça. Dentro do Claude, a peça usa o plano do cliente e não gera custo por token. A imagem gerada pelo Google é cobrada à parte, por imagem.
