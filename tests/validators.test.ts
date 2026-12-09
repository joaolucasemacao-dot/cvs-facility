import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidCPF, isValidCNPJ, formatDocument, isValidCEP, isValidEmail, isValidPhoneBR, isValidIBGE, isValidNationalServiceCode } from '../src/lib/validators.ts';

test('CPF', () => {
  assert.equal(isValidCPF('529.982.247-25'), true);
  assert.equal(isValidCPF('52998224725'), true);
  assert.equal(isValidCPF('529.982.247-24'), false);
  assert.equal(isValidCPF('111.111.111-11'), false);
  assert.equal(isValidCPF('123'), false);
});

test('CNPJ', () => {
  assert.equal(isValidCNPJ('11.222.333/0001-81'), true);
  assert.equal(isValidCNPJ('11222333000182'), false);
  assert.equal(isValidCNPJ('00000000000000'), false);
});

test('formatação', () => {
  assert.equal(formatDocument('52998224725'), '529.982.247-25');
  assert.equal(formatDocument('11222333000181'), '11.222.333/0001-81');
});

test('CEP, e-mail, telefone, IBGE, código nacional', () => {
  assert.equal(isValidCEP('01310-100'), true);
  assert.equal(isValidCEP('0131010'), false);
  assert.equal(isValidEmail('a@b.com.br'), true);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidPhoneBR('(11) 98765-4321'), true);
  assert.equal(isValidPhoneBR('123'), false);
  assert.equal(isValidIBGE('3550308'), true);
  assert.equal(isValidIBGE('355030'), false);
  assert.equal(isValidNationalServiceCode('040101'), true);
  assert.equal(isValidNationalServiceCode('4011'), false);
});
