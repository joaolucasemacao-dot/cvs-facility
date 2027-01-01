import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { contraste, coresOk, dadosDoSite, lerSite, mudarBasico, renderSite, siteBasico, vestir, type SiteSpec } from '../src/lib/site.ts';
import { acharTema, ENFEITES, faixaDe, LETRAS, TEMAS, temasPara } from '../src/lib/siteTemas.ts';
import { VISUAIS } from '../src/lib/siteVisuais.ts';
import { fichaDe } from '../src/lib/siteFichas.ts';
import { acervoDe, misturar, termosDeFoto } from '../src/lib/fotosLivres.ts';

const estado = (c: object = {}, produtos: object[] = []) => ({ company: { name: 'Casa Azul', tradeName: 'Casa Azul', segment: 'Restaurante', phone: '13999990000', city: 'Santos', uf: 'SP', fotos: ['f1', 'f2', 'f3', 'f4'], ...c }, brand: { logoKey: 'lg' }, produtos }) as never;
const como = { foto: (k: string) => `/foto/${k}`, desenho: () => '', fonte: (f: string) => `/fontes/${f}.woff2`, zap: () => '/zap' };

test('todo estilo tem cores que dá para ler, letra no lugar e enfeite que existe', () => {
  assert.ok(TEMAS.length >= 25); assert.equal(new Set(TEMAS.map((t) => t.id)).size, TEMAS.length); assert.equal(new Set(TEMAS.map((t) => t.nome)).size, TEMAS.length);
  for (const t of TEMAS) {
    for (const c of t.cores) { assert.ok(coresOk(c), `${t.id} ${JSON.stringify(c)}`); assert.ok(contraste(c.papel, c.tinta) >= 7, t.id); }
    assert.ok(VISUAIS.some((v) => v.id === t.visual), t.id); if (t.letra) assert.ok(LETRAS[t.letra]); if (t.enfeite) assert.ok(ENFEITES.includes(t.enfeite), t.id);
    for (const f of t.fotos ?? []) assert.ok(acervoDe(f).length, `${t.id}: ${f}`);
  }
  for (const l of Object.values(LETRAS)) for (const [, a] of l.fontes) assert.ok(existsSync(new URL(`../public/fontes/${a}.woff2`, import.meta.url)), a);
  for (const v of VISUAIS) for (const c of v.paletas) assert.ok(coresOk(c), v.id);
});
test('o estilo é entendido do jeito que a pessoa fala', () => {
  for (const [fala, nome] of [['eu quero um site mais italiano', 'Italiano'], ['cara de cantina', 'Italiano'], ['bem elegante, com luxo', 'Luxo'], ['estilo fazenda', 'Rústico'], ['de praia', 'Praia'], ['moderno e limpo', 'Moderno'], ['retrô dos anos 70', 'Retrô'], ['uma coisa japonesa', 'Japonês'], ['simples', 'Minimalista']]) assert.equal(acharTema(fala)?.nome, nome, fala);
  for (const nada of ['quero azul', 'mude o título', 'bem azulzinho', 'quero as cores em verde', '']) assert.equal(acharTema(nada), undefined, nada);
  assert.equal(temasPara('Imobiliária')[0].id, 'imobiliario'); assert.equal(temasPara('Clínica odontológica')[0].id, 'saude'); assert.ok(temasPara('coisa que ninguém conhece').length >= 4);
});
test('pedir um estilo muda visual, letra e enfeite; pedir uma cor muda só a cor', () => {
  const d = dadosDoSite(estado()), s = lerSite({}, siteBasico(d));
  const a = mudarBasico('quero um site mais italiano', s, d)!; assert.equal(a.site.tema, 'Italiano'); assert.equal(a.site.letra, 'cantina'); assert.equal(a.site.enfeite, 'toalha'); assert.equal(a.site.titulo, s.titulo);
  const b = mudarBasico('quero as cores em azul', a.site, d)!; assert.equal(b.site.tema, 'Italiano'); assert.notEqual(b.site.cores.marca, a.site.cores.marca);
  assert.equal(mudarBasico('tire o enfeite', a.site, d)!.site.enfeite, undefined);
  const c = mudarBasico('mude o título para "Massa fresca italiana"', a.site, d)!; assert.equal(c.site.titulo, 'Massa fresca italiana');
});
test('o estilo aguenta ser guardado, lido de novo e estragado por alguém', () => {
  const d = dadosDoSite(estado()), base = siteBasico(d), s = vestir(base, TEMAS[0]);
  assert.deepEqual(lerSite(JSON.parse(JSON.stringify(s)), base), { ...s, desenho: s.desenho });
  const ruim = lerSite({ ...s, letra: 'x"><script>', enfeite: '__proto__', tema: '<b>oi</b>' } as unknown as SiteSpec, base); assert.equal(ruim.letra, undefined); assert.equal(ruim.enfeite, undefined);
  for (const t of TEMAS) { const h = renderSite(vestir(base, t), d, como); assert.ok(!/<script|javascript:|https?:\/\/(?!www\.google|instagram)[^"]*"/.test(h.replace(/xmlns="[^"]*"/g, '')), t.id); assert.ok(!/undefined|NaN/.test(h), t.id); assert.equal((h.match(/class="faixa"/g) ?? []).length, t.enfeite ? 2 : 0, t.id); }
  assert.equal(faixaDe('nao-existe', 0), '');
});
test('imóvel vira ficha só com o que está escrito', () => {
  const f = fichaDe({ nome: 'Casa no Gonzaga', preco: 980000, descricao: 'À venda, 4 quartos, 2 suítes, 3 vagas, 1.320 m², piscina e jardim' }, 'Imobiliária')!;
  assert.deepEqual(f.itens.map((x) => x.texto), ['4 quartos', '2 suítes', '3 vagas', '1.320 m²']); assert.equal(f.selo, 'Venda'); assert.equal(f.resto, 'Piscina e jardim');
  const g = fichaDe({ nome: 'Studio', preco: 1900, descricao: 'Aluguel, um quarto, 34 m²' }, 'Corretor de imóveis')!; assert.equal(g.modo, 'al'); assert.deepEqual(g.itens.map((x) => x.texto), ['1 quarto', '34 m²']);
  const c = fichaDe({ nome: 'Onix', preco: 62000, descricao: '2019/2020, 45.000 km, automático, flex, único dono' }, 'Loja de carros')!; assert.deepEqual(c.itens.map((x) => x.texto), ['2019/2020', '45.000 km', 'Automático', 'Flex']); assert.equal(c.resto, 'Único dono');
  assert.equal(fichaDe({ nome: 'Corte', preco: 50, descricao: '' }, 'Barbearia'), null); assert.equal(fichaDe({ nome: 'Óleo', preco: 50, descricao: '' }, 'Oficina de carros'), null);
  const d = dadosDoSite(estado({ segment: 'Imobiliária' }, [['Casa', 'à venda, 3 quartos'], ['Apê', 'para alugar, 2 quartos'], ['Sala', 'aluguel'], ['Cobertura', 'à venda']].map(([nome, descricao], i) => ({ id: `p${i}`, nome, descricao, preco: 1000, ativo: true, fotos: [] }))));
  const h = renderSite(siteBasico(d), d, como); assert.match(h, /Comprar/); assert.match(h, /R\$ 1\.000 por mês/); assert.match(h, /3 quartos/);
});
test('todo ramo comum acha fotos no acervo, e as que existem estão no lugar', () => {
  for (const r of ['Imobiliária', 'Cantina italiana', 'Encanador', 'Empresa de limpeza', 'Lava-jato', 'Transportadora', 'Escola infantil', 'Casa de repouso', 'Pousada', 'Loja de celular', 'Ótica', 'Serralheria', 'Igreja', 'Ateliê de costura', 'Academia de natação', 'Papelaria', 'Concessionária', 'Jardinagem', 'Segurança eletrônica', 'Ar-condicionado', 'Floricultura', 'Contador']) { const l = misturar(termosDeFoto(r, [])); assert.ok(l.length >= 3, `${r}: ${l.length}`); for (const x of l) assert.ok(existsSync(new URL(`../public/fotos-livres/${x}.webp`, import.meta.url)), x); }
});
test('cada ramo fala do próprio negócio', async () => {
  const { ramoDe } = await import('../src/lib/site.ts'); const t = (s: string) => ramoDe({ segmento: s, nome: 'X', sobre: '' }).titulo;
  assert.match(t('Imobiliária'), /endereço/); assert.match(t('Loja de carros seminovos'), /carro/); assert.match(t('Oficina mecânica de carros'), /^(?!.*próximo carro)/); assert.match(t('Advocacia'), /Clareza/); assert.match(t('Arquitetura'), /Espaços/); assert.match(t('Fotógrafo'), /Fotos/); assert.match(t('Barbearia'), /Corte/);
});
