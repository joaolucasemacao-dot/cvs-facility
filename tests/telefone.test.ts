import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ehCelular, mostrarFone, normPhone, samePhone } from '../src/lib/telefone.ts';
import { isValidPhoneBR } from '../src/lib/validators.ts';
import { waLink } from '../src/lib/util.ts';

test('o mesmo celular escrito de 10 jeitos é sempre o mesmo número', () => {
  for (const t of ['13999998888', '(13) 99999-8888', '+55 13 99999-8888', '5513999998888', '013999998888', '0 13 99999-8888', '015 13 99999-8888', '0055 13 99999-8888', '+55 (13) 9 9999.8888', ' 13 99999 8888 ']) {
    assert.equal(normPhone(t), '5513999998888', t); assert.ok(isValidPhoneBR(t), t); assert.ok(ehCelular(t), t); assert.equal(mostrarFone(t), '(13) 99999-8888', t); assert.match(waLink(t, 'oi'), /wa\.me\/5513999998888\?/);
  }
  assert.equal(normPhone('(55) 99999-8888'), '5555999998888', 'DDD 55 (Santa Maria) não é o código do Brasil');
  assert.equal(normPhone('(13) 3333-4444'), '551333334444'); assert.equal(mostrarFone('1333334444'), '(13) 3333-4444');
});
test('número de outro país não vira número do Brasil', () => {
  assert.equal(normPhone('+1 305 555 0123'), '13055550123'); assert.equal(normPhone('13055550123'), '13055550123'); assert.equal(normPhone('+351 912 345 678'), '351912345678'); assert.equal(normPhone('+4712345678'), '4712345678');
  assert.equal(mostrarFone('+13055550123'), '+13055550123'); assert.equal(isValidPhoneBR('+1 305 555 0123'), false); assert.ok(samePhone('+13055550123', '13055550123'));
});
test('número incompleto ou inventado não passa', () => {
  for (const t of ['', 'abc', '99999-8888', '999998888', '13 99999', '00 99999-8888', '139999988887777', '13 0999-8888']) assert.equal(isValidPhoneBR(t), false, t);
  assert.equal(samePhone('', ''), false); assert.equal(samePhone('5511999998888', '5513999998888'), false); assert.ok(samePhone('551399998888', '13999998888'), 'WhatsApp às vezes tira o 9');
});
