---
name: object-removal
description: Remoção de objetos indesejados.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Object Removal

Remoção de objetos indesejados.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: remover objeto, tirar objeto, apagar, remover pessoa.

## Técnicas
- Preenchimento com textura do entorno
- Verifica repetição de padrões

## Critérios de qualidade
- Sem marcas de remoção

## Skills complementares
- Image Inpainting (`image-inpainting`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- Image Treatment — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-treatment — cópia local em skills/jesse/externas/arnavpuri-designskills/image-treatment
