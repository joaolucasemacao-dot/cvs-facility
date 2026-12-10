---
name: background-replacement
description: Troca de fundo mantendo luz e sombra coerentes.
categoria: F. Tratamento de imagem
origem: CVS (com regras de skills externas)
licenca: proprietária CVS Facility (as fontes externas citadas são MIT)
---

# Background Replacement

Troca de fundo mantendo luz e sombra coerentes.

## Quando ativar
O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: trocar fundo, fundo novo, mudar o fundo, substituir fundo.

## Técnicas
- Recorte limpo de bordas (cabelo, fios)
- Luz do fundo igual à do objeto
- Sombra de contato

## Critérios de qualidade
- Integração crível

## Skills complementares
- Background Removal (`background-removal`)
- Object Relighting (`object-relighting`)

## Limitações
Edições pesadas (remover/trocar objeto, ampliar fundo) dependem do gerador de imagens configurado; no aparelho, só ajustes de luz, cor, recorte e enquadramento.

## Referências técnicas
- Image Treatment — ArnavPuri/designskills (MIT), https://github.com/ArnavPuri/designskills/tree/main/skills/image-treatment — cópia local em skills/jesse/externas/arnavpuri-designskills/image-treatment
