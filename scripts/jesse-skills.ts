// Gera skills/jesse/cvs/<id>/SKILL.md (uma por especialidade) e skills/jesse/REGISTRO.md a partir de src/jesse/biblioteca.ts.
// Uso: npm run jesse:skills
import { mkdirSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { BIBLIOTECA, CATEGORIAS, EXTERNAS, porId } from '../src/jesse/biblioteca.ts';

const RAIZ = 'skills/jesse';
rmSync(`${RAIZ}/cvs`, { recursive: true, force: true });

for (const s of BIBLIOTECA) {
  const pasta = `${RAIZ}/cvs/${s.id}`;
  mkdirSync(pasta, { recursive: true });
  const fontes = s.fontes.map((f) => EXTERNAS.find((e) => e.id === f)).filter(Boolean);
  const md = [
    '---',
    `name: ${s.id}`,
    `description: ${s.descricao.replace(/\n/g, ' ')}`,
    `categoria: ${CATEGORIAS[s.categoria]}`,
    `origem: ${fontes.length ? 'CVS (com regras de skills externas)' : 'CVS'}`,
    'licenca: proprietária CVS Facility (as fontes externas citadas são MIT)',
    '---',
    '',
    `# ${s.nome}`,
    '',
    s.descricao,
    '',
    '## Quando ativar',
    s.gatilhos.length ? `O Visual Skill Router ativa esta especialidade quando o pedido ou o segmento da empresa fala de: ${s.gatilhos.join(', ')}.` : 'Sempre ativa na etapa de revisão (não depende de palavras do pedido).',
    '',
    '## Técnicas',
    ...s.tecnicas.map((t) => `- ${t}`),
    '',
    '## Critérios de qualidade',
    ...s.criterios.map((t) => `- ${t}`),
    '',
    '## Skills complementares',
    ...(s.complementares.length ? s.complementares.map((c) => `- ${porId.get(c)?.nome ?? c} (\`${c}\`)`) : ['- nenhuma']),
    '',
    '## Limitações',
    s.limitacoes,
    '',
    '## Referências técnicas',
    ...(fontes.length ? fontes.map((f) => `- ${f!.nome} — ${f!.repositorio} (${f!.licenca}), ${f!.url}${f!.pasta ? ` — cópia local em skills/jesse/externas/${f!.pasta}` : ''}`) : ['- Desenvolvida pela CVS (não existe pacote público específico).']),
    '',
  ].join('\n');
  writeFileSync(`${pasta}/SKILL.md`, md);
}

const linhas: string[] = [
  '# Registro das skills da Jesse',
  '',
  `Gerado por \`npm run jesse:skills\`. ${BIBLIOTECA.length} especialidades da CVS e ${EXTERNAS.length} fontes externas verificadas.`,
  '',
  '## Skills externas',
  '',
  '| Skill | Origem | URL | Licença | Versão | Dependências | Instalação | Verificação |',
  '|---|---|---|---|---|---|---|---|',
  ...EXTERNAS.map((e) => {
    const ok = !e.pasta || (existsSync(`${RAIZ}/externas/${e.pasta}/SKILL.md`) && statSync(`${RAIZ}/externas/${e.pasta}/SKILL.md`).size > 2000);
    return `| ${e.nome} | ${e.repositorio} | ${e.url} | ${e.licenca} | ${e.commit || '—'} | ${e.dependencias} | ${e.status}${e.pasta && !ok ? ' (ARQUIVO AUSENTE)' : ''} | ${e.verificacao} |`;
  }),
  '',
  '## Especialidades da CVS',
  '',
  '| Especialidade | Categoria | Tipo | Fontes externas | Arquivo |',
  '|---|---|---|---|---|',
  ...BIBLIOTECA.map((s) => `| ${s.nome} | ${CATEGORIAS[s.categoria]} | ${s.fontes.length ? 'CVS + externa' : 'CVS'} | ${s.fontes.map((f) => EXTERNAS.find((e) => e.id === f)?.repositorio).filter((v, i, a) => v && a.indexOf(v) === i).join(', ') || '—'} | skills/jesse/cvs/${s.id}/SKILL.md |`),
  '',
];
writeFileSync(`${RAIZ}/REGISTRO.md`, linhas.join('\n'));
console.log(`OK: ${BIBLIOTECA.length} SKILL.md em ${RAIZ}/cvs e ${RAIZ}/REGISTRO.md`);
