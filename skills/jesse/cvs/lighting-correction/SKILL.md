---
name: lighting-correction
description: Correção de luz: sombras duras, contraluz, foto escura.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Lighting Correction

Correção de luz: sombras duras, contraluz, foto escura.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: luz, iluminacao, escuro, contraluz, sombra.

## Técnicas
- Recupera sombras sem lavar
- Equilibra realces
- Mantém a direção da luz

## Critérios de qualidade
- Luz natural e coerente

## Skills complementares
- Image Enhancement (`image-enhancement`)
- Lighting Realism (`lighting-realism`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- Image Treatment — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-treatment — cópia local em skills/jesse/externas/arnavpuri-designskills/image-treatment
