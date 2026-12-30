import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alternar, chavesDaEmpresa, marcaDe } from '../src/lib/umaPorEmpresa.ts';
import { entenderCidade } from '../server/cidades.ts';

test('no máximo 2 da mesma empresa, alternando', () => {
  const l = [
    { nome: 'Smart Fit - Gonzaga', site: 'https://smartfit.com.br/gonzaga' }, { nome: 'Smart Fit Boqueirão', site: 'https://www.smartfit.com.br/boq' }, { nome: 'Smart Fit 3', site: 'https://smartfit.com.br/x' },
    { nome: 'Academia do Zé', site: 'https://ze.com.br' }, { nome: 'Unimed Santos', site: 'https://unimedsantos.com.br' }, { nome: 'Unimed Guarujá', site: 'https://unimedguaruja.com.br' }, { nome: 'Unimed Praia Grande Unidade 2' },
    { nome: 'Corpo Livre', emails: ['contato@corpolivre.com.br'] },
  ];
  assert.deepEqual(alternar(l, ['Santos', 'Guarujá', 'Praia Grande']).map((x) => x.nome), ['Smart Fit - Gonzaga', 'Academia do Zé', 'Unimed Santos', 'Corpo Livre', 'Smart Fit Boqueirão', 'Unimed Guarujá']);
});
test('empresas diferentes do mesmo ramo não se misturam', () => {
  assert.equal(marcaDe('Clínica Odontológica', ['Santos']), ''); assert.equal(marcaDe('Contabilidade Santos Ltda', ['Santos']), '');
  const l = ['Clínica Odontológica', 'Clínica Médica', 'Advocacia Silva', 'Contabilidade Silva', 'Escola Municipal'].map((nome, i) => ({ nome, site: `https://a${i}.wixsite.com/x` }));
  assert.equal(alternar([...l, ...l.map((x, i) => ({ ...x, site: `https://b${i}.wixsite.com` }))]).length, 10);
  assert.deepEqual(chavesDaEmpresa({ nome: 'Clínica', emails: ['a@gmail.com'] }), []);
});
test('entende a cidade escrita errado, com apelido, bairro ou só o estado', () => {
  for (const [q, uf, certo] of [['sao jose dos canpos', '', 'São José dos Campos'], ['bh', '', 'Belo Horizonte'], ['Copacabana, Rio', '', 'Rio de Janeiro'], ['Moema, São Paulo', '', 'São Paulo'], ['Santa Luzia', 'MA', 'Santa Luzia'], ['campina grande', '', 'Campina Grande'], ['santos litoral de sp', '', 'Santos'], ['são berbardo do campo', '', 'São Bernardo do Campo'], ['escritórios em santos', '', 'Santos'], ['belo orizonte', '', 'Belo Horizonte'], ['xapecó', '', 'Chapecó'], ['guarunhos', '', 'Guarulhos']]) assert.equal(entenderCidade(q, uf).lista[0]?.nome, certo, q);
  assert.equal(entenderCidade('Santa Luzia', 'MA').lista[0].uf, 'MA'); assert.equal(entenderCidade('praia grande sc').lista[0].uf, 'SC');
  assert.equal(entenderCidade('qzxwk').certeza, 'nenhuma');
});
