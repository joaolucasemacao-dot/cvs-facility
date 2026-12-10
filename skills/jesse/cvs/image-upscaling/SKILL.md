---
name: image-upscaling
description: Ampliação de foto pequena para o formato final.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Image Upscaling

Ampliação de foto pequena para o formato final.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: ampliar, aumentar resolucao, foto pequena, pixelada, baixa resolucao.

## Técnicas
- Avisa quando a foto é pequena demais para o formato
- Ampliação suave sem inventar textura em logos

## Critérios de qualidade
- Sem pixelização visível

## Skills complementares
- Resolution Quality (`resolution-quality`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- AI Graphic Design — designrique/ai-graphic-design-skill (MIT), https://github.com/designrique/ai-graphic-design-skill — cópia local em skills/jesse/externas/designrique-ai-graphic-design
