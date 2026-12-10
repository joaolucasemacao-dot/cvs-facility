---
name: anatomical-accuracy
description: Mãos, rostos, dentes e corpos corretos.
categoria: I. Revisão de qualidade
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Anatomical Accuracy

Mãos, rostos, dentes e corpos corretos.

## Quando ativar
Sempre ativa na etapa de revisão (não depende de palavras do pedido).

## Técnicas
- Conta dedos
- Simetria de olhos
- Dentes naturais

## Critérios de qualidade
- Anatomia correta

## Skills complementares
- AI Artifact Detection (`ai-artifact-detection`)

## Limitações
Só diz que inspecionou a imagem quando a inspeção visual da IA realmente rodou; sem IA, faz apenas as verificações técnicas.

## Referências técnicas
- Image (Marketing Visuals) — coreyhaines31/marketingskills (MIT), https://github.com/coreyhaines31/marketingskills/tree/main/skills/image — cópia local em skills/jesse/externas/coreyhaines31-marketingskills/image
