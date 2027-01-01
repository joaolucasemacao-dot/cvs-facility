import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erroClaro } from '../src/lib/erroClaro.ts';

test('erro técnico nunca chega em inglês; aviso em português passa inteiro', () => {
  const tecnicos = ["Cannot read properties of undefined (reading 'links')", 'x is not a function', 'Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'Unexpected token < in JSON at position 0', 'The operation was aborted.', 'signal timed out', 'The quota has been exceeded.', 'Permission denied', "undefined is not an object (evaluating 'a.b')", 'Invalid time value', '', '[object Object]', null, undefined, {}];
  for (const t of tecnicos) { const r = erroClaro(t); assert.match(r, /tente de novo/i, String(t)); assert.doesNotMatch(r, /undefined|fetch|cannot|aborted|object/i); }
  for (const t of ['O CNPJ está errado. Confira os números.', 'Sem créditos neste mês.', 'O WhatsApp recusou a chave.', 'Este arquivo tem mais de 16 MB.']) assert.equal(erroClaro(t), t);
  assert.equal(erroClaro(new Error('Falta o telefone.')), 'Falta o telefone.');
});
