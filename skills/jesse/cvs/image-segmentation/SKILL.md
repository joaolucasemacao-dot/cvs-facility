---
name: image-segmentation
description: Separar pessoa, produto e fundo em camadas.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Image Segmentation

Separar pessoa, produto e fundo em camadas.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: separar, camadas, segmentar.

## Técnicas
- Máscaras por elemento
- Bordas refinadas

## Critérios de qualidade
- Bordas limpas

## Skills complementares
- Background Removal (`background-removal`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- Image Treatment — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-treatment — cópia local em skills/jesse/externas/arnavpuri-designskills/image-treatment
