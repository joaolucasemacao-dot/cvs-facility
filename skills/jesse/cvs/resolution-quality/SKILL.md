---
name: resolution-quality
description: Resolução suficiente para o formato.
categoria: I. Revisão de qualidade
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Resolution Quality

Resolução suficiente para o formato.

## Quando ativar
Sempre ativa na etapa de revisão (não depende de palavras do pedido).

## Técnicas
- Ampliação máxima 1,6x sem aviso
- Sem compressão visível

## Critérios de qualidade
- Nítida

## Skills complementares
- Image Upscaling (`image-upscaling`)

## Limitações
Só diz que inspecionou a imagem quando a inspeção visual da IA realmente rodou; sem IA, faz apenas as verificações técnicas.

## Referências técnicas
- Image Generation (Gemini) — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-generation — cópia local em skills/jesse/externas/arnavpuri-designskills/image-generation
