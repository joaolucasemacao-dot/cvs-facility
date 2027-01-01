import test from 'node:test';
import assert from 'node:assert/strict';
import { coresDe, coresOk, contraste, dadosDoSite, lerSite, mudarBasico, renderSite, siteBasico, slugDe, zapDe } from '../src/lib/site.ts';
import { VISUAIS } from '../src/lib/siteVisuais.ts';

const estado = (extra: Record<string, unknown> = {}) => ({
  company: { name: 'Clínica <Sorriso>', tradeName: 'Clínica <Sorriso>', segment: 'Clínica odontológica', phone: '(13) 99999-0000', city: 'Santos', uf: 'SP', openHour: '09:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5] },
  produtos: [{ id: 'p', nome: 'Limpeza "completa"', preco: 180, descricao: '<script>alert(1)</script>', ativo: true }], ferramentas: { dizem: [{ nome: 'Ana', texto: 'Adorei <b>' }] }, ...extra,
});
const como = { foto: (k: string) => `/f/${k}`, desenho: () => '/d.svg', fonte: (f: string) => `/fontes/${f}.woff2`, zap: () => 'https://wa.me/5513999990000' };

test('Site: página inteira, sem deixar passar código de quem escreve', () => {
  const d = dadosDoSite(estado()), h = renderSite(siteBasico(d), d, como);
  assert.match(h, /^<!doctype html>/i); assert.match(h, /viewport/); assert.match(h, /wa\.me\/5513999990000/); assert.match(h, /180/);
  assert.ok(!h.includes('<script>alert(1)') && !h.includes('<Sorriso>') && !h.includes('Adorei <b>'));
  assert.ok(h.includes('Adorei'));
});

test('Site: todos os visuais e paletas têm letra legível', () => {
  assert.equal(VISUAIS.length, 11);
  for (const v of VISUAIS) for (const c of v.paletas) { assert.ok(coresOk(c), `${v.id} ${c.marca}`); assert.ok(contraste(c.papel, c.tinta) >= 4.5); }
  for (const cor of ['#ffff00', '#000000', '#ffffff', '#1e88e5']) assert.ok(coresOk(coresDe(cor, VISUAIS[0].paletas[0])), cor);
});

test('Site: o que vem estragado cai no básico', () => {
  const d = dadosDoSite(estado()), b = siteBasico(d);
  for (const x of [null, 5, 'a', {}, { visual: 'nada', cores: { papel: 'red' }, ordem: ['x'], fotos: 3, passos: 'oi' }]) assert.doesNotThrow(() => renderSite(lerSite(x, b), d, como));
  assert.equal(lerSite({ visual: 'nada' }, b).visual, b.visual); assert.ok(coresOk(lerSite({ cores: { papel: '"><script>' } }, b).cores));
});

test('Site: mudanças ditas sem inteligência', () => {
  const d = dadosDoSite(estado()), b = siteBasico(d);
  assert.match(renderSite(mudarBasico('mude o título para "Sorria sem medo"', b, d)!.site, d, como), /Sorria sem medo/);
  assert.notDeepEqual(mudarBasico('quero azul', b, d)?.site.cores, b.cores);
  assert.ok(!mudarBasico('tire as dúvidas', b, d)!.site.ordem.includes('duvidas'));
  assert.equal(mudarBasico('xyz qwe', b, d), null);
  assert.equal(slugDe('Pão & Cia. São João'), 'pao-cia-sao-joao'); assert.equal(zapDe('(13) 99999-0000'), '5513999990000'); assert.equal(zapDe('123'), '');
});

test('Site: cada foto tem um papel, e ele funciona com 3', () => {
  const d = dadosDoSite(estado({ company: { ...estado().company, sobre: 'Atendemos a família toda no centro de Santos há anos.', fotos: ['f1', 'f2', 'f3', 'f4'] } })), h = renderSite(siteBasico(d), d, como);
  assert.match(h, /class="sobre cf"/); assert.match(h, /class="frase"/); assert.match(h, /href="#sobre"/);
  for (const k of ['f1', 'f2', 'f3', 'f4']) assert.ok(h.includes(`/f/${k}`), k);
  assert.ok(lerSite({ ordem: ['produtos', 'onde'] }, siteBasico(d)).ordem.includes('destaque'), 'site antigo ganha a frase com foto');
  assert.ok(!lerSite({ ordem: ['produtos', 'onde'], destaque: 'Oi' }, siteBasico(d)).ordem.includes('destaque'), 'quem tirou continua sem');
});
