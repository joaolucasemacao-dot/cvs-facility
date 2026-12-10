---
name: image-inpainting
description: Preencher ou corrigir uma área da imagem.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Image Inpainting

Preencher ou corrigir uma área da imagem.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: preencher, corrigir parte, consertar area.

## Técnicas
- Máscara precisa
- Textura e luz do entorno

## Critérios de qualidade
- Sem emendas

## Skills complementares
- Object Removal (`object-removal`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- Image Generation (Gemini) — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-generation — cópia local em skills/jesse/externas/arnavpuri-designskills/image-generation
