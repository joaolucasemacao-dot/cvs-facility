---
name: ai-artifact-detection
description: Procura sinais de imagem artificial.
categoria: I. Revisão de qualidade
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# AI Artifact Detection

Procura sinais de imagem artificial.

## Quando ativar
Sempre ativa na etapa de revisão (não depende de palavras do pedido).

## Técnicas
- Pele plástica, mãos deformadas, dentes irreais
- Objetos fundidos ou duplicados
- Textos deformados
- Saturação exagerada

## Critérios de qualidade
- Sem aparência genérica de IA

## Skills complementares
- Anatomical Accuracy (`anatomical-accuracy`)
- Object Integrity (`object-integrity`)

## Limitações
Só diz que inspecionou a imagem quando a inspeção visual da IA realmente rodou; sem IA, faz apenas as verificações técnicas.

## Referências técnicas
- Image (Marketing Visuals) — coreyhaines31/marketingskills (MIT), https://github.com/coreyhaines31/marketingskills/tree/main/skills/image — cópia local em skills/jesse/externas/coreyhaines31-marketingskills/image
