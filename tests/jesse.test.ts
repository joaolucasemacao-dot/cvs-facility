import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { BIBLIOTECA, CATEGORIAS, EXTERNAS, porId } from '../src/jesse/biblioteca.ts';
import { FORMATOS, rotear } from '../src/jesse/roteador.ts';
import { alteracaoDemo, encurtar, numerosInventados } from '../src/jesse/regras.ts';
import { contraste, lumHex } from '../src/jesse/cores.ts';
import type { PlanoArte } from '../src/store/types.ts';

const ids = (r: ReturnType<typeof rotear>) => r.skills.map((s) => s.id);

test('biblioteca: 124 especialidades pedidas + verificadores, sem ids repetidos e com conteúdo completo', () => {
  const semRevisao = BIBLIOTECA.filter((s) => s.categoria !== 'revisao');
  // 124 itens da lista (o "3D Billboard" aparece em A e em E e é um módulo só)
  assert.equal(semRevisao.length, 123);
  assert.equal(new Set(BIBLIOTECA.map((s) => s.id)).size, BIBLIOTECA.length);
  assert.ok(BIBLIOTECA.filter((s) => s.categoria === 'revisao').length >= 15);
  for (const s of BIBLIOTECA) {
    assert.ok(s.nome && s.descricao && s.limitacoes, s.id);
    assert.ok(s.tecnicas.length >= 1 && s.criterios.length >= 1, s.id);
    assert.ok(CATEGORIAS[s.categoria], s.id);
    if (s.categoria !== 'revisao') assert.ok(s.gatilhos.length >= 1, `${s.id} sem gatilho`);
    for (const c of s.complementares) assert.ok(porId.has(c), `${s.id} cita complementar inexistente: ${c}`);
    for (const f of s.fontes) assert.ok(EXTERNAS.some((e) => e.id === f), `${s.id} cita fonte inexistente: ${f}`);
  }
});

test('skills externas: cada instalada existe no disco, não está vazia e tem licença', () => {
  for (const e of EXTERNAS) {
    assert.match(e.url, /^https:\/\//, e.id);
    if (e.status === 'não instalada') continue;
    const pasta = `skills/jesse/externas/${e.pasta}`;
    const skill = `${pasta}/SKILL.md`;
    assert.ok(existsSync(skill), `${skill} não existe`);
    assert.ok(statSync(skill).size > 2000, `${skill} está vazio ou incompleto`);
    assert.match(readFileSync(skill, 'utf8'), /^---\s*\nname:/m, `${skill} sem cabeçalho de skill`);
    const lic = `skills/jesse/externas/${e.pasta.split('/')[0]}/LICENSE`;
    assert.ok(existsSync(lic), `${lic} não existe`);
    assert.match(readFileSync(lic, 'utf8'), /MIT License/);
  }
  // nada de scripts externos instalados
  for (const e of EXTERNAS.filter((x) => x.pasta)) {
    for (const ext of ['py', 'sh']) assert.ok(!existsSync(`skills/jesse/externas/${e.pasta}/generate.${ext}`));
  }
});

test('TESTE 1 — clínica odontológica, clareamento: roteador escolhe as especialidades certas', () => {
  const r = rotear({ pedido: 'Jesse, preciso de um post para minha clínica odontológica divulgando clareamento dental.', segmentoEmpresa: 'Odontologia', temFotos: true, temLogo: true });
  assert.equal(r.segmento?.id, 'odonto');
  assert.equal(r.formato, 'feed45');
  assert.equal(r.publico, 'potenciais pacientes');
  for (const id of ['dental-branding', 'dental-advertising', 'healthcare-photography', 'advertising-creative', 'instagram-feed-design', 'typography-composition', 'lighting-correction', 'photorealistic-rendering', 'visual-qa']) {
    assert.ok(ids(r).includes(id), `faltou ${id}`);
  }
  assert.ok(r.skills.length <= 12, 'carrega só o necessário');
  assert.equal(r.skills[r.skills.length - 1].id, 'visual-qa');
});

test('TESTE 2 — academia, promoção: estilo forte e especialidade de promoção', () => {
  const r = rotear({ pedido: 'Faz uma publicação da promoção de matrícula da academia', segmentoEmpresa: '' });
  assert.equal(r.segmento?.id, 'fitness');
  assert.equal(r.objetivo, 'promocao');
  assert.ok(ids(r).includes('fitness-advertising'));
  assert.ok(ids(r).includes('promotional-design'));
  assert.equal(r.direcao.id, 'contemporary-graphic');
});

test('TESTE 3 — restaurante, prato: fotografia de comida', () => {
  const r = rotear({ pedido: 'Quero divulgar nosso novo prato de risoto', segmentoEmpresa: 'Restaurante italiano' });
  assert.equal(r.segmento?.id, 'restaurante');
  assert.ok(ids(r).includes('food-photography'));
  assert.ok(ids(r).includes('food-styling'));
});

test('TESTE 4 — imobiliária, imóvel', () => {
  const r = rotear({ pedido: 'post do apartamento de 3 quartos no Centro', segmentoEmpresa: 'Imobiliária' });
  assert.equal(r.segmento?.id, 'imobiliaria');
  assert.ok(ids(r).includes('real-estate-photography'));
});

test('TESTE 5 — marca de roupas, campanha editorial', () => {
  const r = rotear({ pedido: 'campanha editorial da nova coleção de inverno', segmentoEmpresa: 'Loja de roupas' });
  assert.equal(r.segmento?.id, 'moda');
  assert.equal(r.direcao.id, 'editorial-design');
  assert.ok(ids(r).includes('fashion-campaign'));
});

test('TESTE 6 — referência enviada: moodboard e fidelidade à referência', () => {
  const r = rotear({ pedido: 'faz parecido com essa referência', segmentoEmpresa: 'Barbearia', temReferencia: true });
  assert.ok(ids(r).includes('moodboard'));
  assert.ok(ids(r).includes('reference-fidelity'));
});

test('formatos: pedido de story, YouTube e pedido explícito de estilo', () => {
  assert.equal(rotear({ pedido: 'cria um story avisando do feriado' }).formato, 'story');
  assert.equal(rotear({ pedido: 'thumbnail para o youtube' }).formato, 'youtube');
  assert.equal(rotear({ pedido: 'post minimalista da clínica', segmentoEmpresa: 'Odontologia' }).direcao.id, 'minimalist-design');
  assert.equal(FORMATOS.story.w, 1080); assert.equal(FORMATOS.story.h, 1920);
  assert.equal(FORMATOS.feed45.h, 1350); assert.equal(FORMATOS.youtube.w, 1280);
});

const PLANO: PlanoArte = {
  formato: 'feed45', layout: 'foto-cheia', fontes: 'editorial', paleta: { fundo: '#F3F6F6', texto: '#0F3B3E', acento: '#2E8B8B' },
  titulo: 'Sorria com confiança', apoio: 'Clareamento dental', chamada: 'Agende sua avaliação', selo: '', look: 'clean',
  foco: { x: 0.5, y: 0.4 }, posicaoTexto: 'base', fotoKey: 'ph_1', fotoOrigem: 'cliente', conceito: 'x', direcao: 'minimal-luxury',
};

test('TESTE 7 — alteração: muda só o que foi pedido e preserva o resto', () => {
  const r = alteracaoDemo('troca o fundo para azul', PLANO);
  assert.equal(r.plano.paleta.fundo, '#1F3A5F');
  assert.equal(r.plano.titulo, PLANO.titulo);
  assert.equal(r.plano.apoio, PLANO.apoio);
  // a foto cobria tudo: para o fundo azul aparecer, a arte passa a ter foto + painel
  assert.equal(r.plano.layout, 'dividido');
  assert.equal(r.plano.fotoKey, PLANO.fotoKey);
  assert.equal(alteracaoDemo('fundo azul', { ...PLANO, layout: 'minimal' }).plano.layout, 'minimal', 'onde o fundo já aparece, o layout fica igual');
  // texto continua legível depois da troca de fundo
  assert.ok(contraste(lumHex(r.plano.paleta.fundo), lumHex(r.plano.paleta.texto)) >= 4.5);
  const t = alteracaoDemo('muda o título para "Seu melhor sorriso"', PLANO);
  assert.equal(t.plano.titulo, 'Seu melhor sorriso');
  assert.equal(t.plano.paleta.fundo, PLANO.paleta.fundo);
  const tira = alteracaoDemo('tira a linha de apoio', PLANO);
  assert.equal(tira.plano.apoio, '');
  assert.equal(tira.plano.titulo, PLANO.titulo);
  const nada = alteracaoDemo('hmm não sei', PLANO);
  assert.deepEqual(nada.plano, PLANO);
});

test('revisão: números que o cliente não informou são pegos', () => {
  assert.deepEqual(numerosInventados('Clareamento por R$ 399', 'post de clareamento'), ['R$ 399']);
  assert.deepEqual(numerosInventados('Clareamento com 20% off', 'promoção de clareamento com 20% de desconto'), []);
  assert.deepEqual(numerosInventados('Ligue (11) 98765-4321', 'post da clínica telefone 11987654321'), []);
  assert.deepEqual(numerosInventados('Mais de 500 sorrisos', 'post da clínica'), ['500']);
  assert.deepEqual(numerosInventados('Sorria com confiança', ''), []);
});

test('encurtar título que não coube', () => {
  assert.equal(encurtar('Seu sorriso mais bonito começa aqui hoje'), 'Seu sorriso mais bonito começa');
  assert.equal(encurtar('Sorria'), 'Sorria');
});

import { ILUSTRAS, ilustraDoPedido } from '../src/jesse/ilustras.ts';
import { assuntoDoPedido, copiaBasica, legendaBasica, seloDoPedido, tirarNumero } from '../src/jesse/regras.ts';

test('modo básico: o pedido vira título de verdade (sem repetir "faz um post...") e o selo só usa o que foi dito', () => {
  assert.equal(assuntoDoPedido('Jesse, preciso de um post para minha clínica odontológica divulgando clareamento dental.'), 'clareamento dental');
  assert.equal(assuntoDoPedido('Faz uma publicação da promoção de matrícula da academia com 30% de desconto até sexta', 'promocao'), 'matrícula');
  assert.equal(assuntoDoPedido('campanha editorial da nova coleção de inverno da loja de roupas'), 'nova coleção de inverno');
  assert.equal(assuntoDoPedido('story avisando que fecharemos no feriado de natal'), 'fecharemos no feriado de Natal');
  assert.equal(assuntoDoPedido('thumbnail para o youtube: 5 cuidados com o sorriso'), '5 cuidados com o sorriso');
  assert.equal(assuntoDoPedido('faz um post parecido com essa referência, barbearia'), '');
  assert.equal(seloDoPedido('promoção com 30% de desconto até sexta'), '30% OFF · Até sexta');
  assert.equal(seloDoPedido('post do clareamento'), '');
  const c = copiaBasica('Jesse, cria um post do clareamento dental', 'odonto', 'publicidade', 'Clínica Vitta');
  assert.deepEqual(c, { titulo: 'Clareamento dental', apoio: 'Sorria com confiança', selo: '' });
  const longo = copiaBasica('Quero divulgar nosso novo prato de risoto de cogumelos no restaurante', 'restaurante', 'lancamento', 'Casa');
  assert.equal(longo.titulo, 'Novo prato de risoto de cogumelos');
  assert.deepEqual(numerosInventados([c.titulo, c.apoio, c.selo].join(' '), 'Jesse, cria um post do clareamento dental'), []);
});

test('preço inventado sai do título sem deixar palavra solta', () => {
  assert.equal(tirarNumero('Clareamento por R$ 399', 'R$ 399'), 'Clareamento');
  assert.equal(tirarNumero('Clareamento a partir de R$ 399 hoje', 'R$ 399'), 'Clareamento hoje');
  assert.equal(tirarNumero('Mais de 500 sorrisos', '500'), 'Mais sorrisos');
  assert.equal(tirarNumero('Sorria com 20% off', '20%'), 'Sorria');
});

test('cada especialidade tem o seu SKILL.md gerado e o registro existe', () => {
  for (const s of BIBLIOTECA) {
    const f = `skills/jesse/cvs/${s.id}/SKILL.md`;
    assert.ok(existsSync(f), `${f} não existe (rode npm run jesse:skills)`);
    assert.match(readFileSync(f, 'utf8'), new RegExp(`^---\\nname: ${s.id}\\n`));
  }
  assert.ok(existsSync('skills/jesse/REGISTRO.md'));
});

test('preço vira selo e sai do título; recado aos clientes fica limpo; legenda fala do pedido', () => {
  assert.equal(assuntoDoPedido('Vestido novo por 120 reais'), 'Vestido novo');
  assert.equal(seloDoPedido('Vestido novo por 120 reais'), 'R$ 120');
  assert.equal(seloDoPedido('tênis de 200 por 149,90 até sábado'), 'R$ 149,90 · Até sábado');
  assert.equal(assuntoDoPedido('tênis de 200 por 149,90 até sábado'), 'tênis');
  assert.equal(seloDoPedido('manicure por 35'), 'R$ 35'); assert.equal(seloDoPedido('aberto por 2 dias'), '');
  assert.equal(assuntoDoPedido('Quero avisar que na semana do dia das mães todas as clientes ganham hidratação'), 'na semana do Dia das Mães todas as clientes ganham hidratação');
  assert.equal(assuntoDoPedido('post minimalista de unhas em gel'), 'unhas em gel');
  assert.equal(seloDoPedido('5 cuidados com o sorriso'), '');
  assert.equal(assuntoDoPedido('feliz natal para os clientes'), 'feliz Natal');
  const l = legendaBasica({ titulo: 'Vestido novo', apoio: 'Vista sua história', selo: 'R$ 120', segmento: 'moda', empresa: 'Loja da Ana', endereco: 'Rua A, 10', variacao: 0, objetivo: 'promocao', chamada: 'Garanta o seu' });
  assert.match(l, /Vestido novo por R\$ 120!/); assert.match(l, /Loja da Ana/); assert.match(l, /Rua A, 10/);
});
test('ilustração combina com o assunto; sem assunto, com o segmento', () => {
  assert.equal(ilustraDoPedido('Vestido novo por 120 reais', 'moda'), 'dress');
  assert.equal(ilustraDoPedido('Clareamento com desconto', 'odonto'), 'tooth');
  assert.equal(ilustraDoPedido('bom dia, pessoal', 'pet'), 'paw-prints');
  const prontas = JSON.parse(readFileSync(new URL('../src/jesse/ilustras.json', import.meta.url), 'utf8'));
  for (const i of ILUSTRAS) assert.ok(prontas[i], `falta a ilustração ${i}`);
});
