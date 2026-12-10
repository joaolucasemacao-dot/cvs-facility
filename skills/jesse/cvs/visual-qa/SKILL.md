---
name: visual-qa
description: Revisão final da peça antes de mostrar ao cliente.
categoria: I. Revisão de qualidade
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Visual Quality Assurance

Revisão final da peça antes de mostrar ao cliente.

## Quando ativar
Sempre ativa na etapa de revisão (não depende de palavras do pedido).

## Técnicas
- Notas de 0 a 10 nos 10 critérios
- Erro grave bloqueia a aprovação automática
- Corrige e refaz (até 2 tentativas)

## Critérios de qualidade
- Nada vai ao cliente com erro grave conhecido

## Skills complementares
- AI Artifact Detection (`ai-artifact-detection`)
- Typography Accuracy (`typography-accuracy`)
- Commercial Readiness (`commercial-readiness`)

## Limitações
Só diz que inspecionou a imagem quando a inspeção visual da IA realmente rodou; sem IA, faz apenas as verificações técnicas.

## Referências técnicas
- Design Critique — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/design-critique — cópia local em skills/jesse/externas/arnavpuri-designskills/design-critique
