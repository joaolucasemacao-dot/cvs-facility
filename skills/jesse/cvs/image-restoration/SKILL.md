---
name: image-restoration
description: Restauração de fotos antigas ou danificadas.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Image Restoration

Restauração de fotos antigas ou danificadas.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: restaurar, foto antiga, foto velha, rasgada.

## Técnicas
- Remove riscos e manchas
- Recupera contraste
- Não inventa detalhes do rosto

## Critérios de qualidade
- Fiel ao original

## Skills complementares
- Image Upscaling (`image-upscaling`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- AI Graphic Design — designrique/ai-graphic-design-skill (MIT), https://github.com/designrique/ai-graphic-design-skill — cópia local em skills/jesse/externas/designrique-ai-graphic-design
