import test from 'node:test'; import assert from 'node:assert/strict';
import { ehRepetido } from '../src/lib/toqueDuplo.ts';
test('o segundo toque no mesmo lugar não conta; tocar em outro botão, ou depois, conta', () => {
  const a = { t: 1000, x: 100, y: 500 };
  assert.equal(ehRepetido(null, a), false); assert.equal(ehRepetido(a, { t: 1180, x: 103, y: 502 }), true);
  assert.equal(ehRepetido(a, { t: 1180, x: 100, y: 560 }), false); assert.equal(ehRepetido(a, { t: 1500, x: 100, y: 500 }), false);
});
