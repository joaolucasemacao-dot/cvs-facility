import assert from 'node:assert/strict';
import test from 'node:test';
import { calcular, type Medido } from '../../server/motor/capacidade.ts';

const servidor = (id: string, rosto?: Medido['rosto'], saindo = false) => ({ id, nome: id, vagas: 1, saindo, medido: { rosto } });
const gerado = { tipo: 'gerado', versao: 'pro', ritmo: 0.8, cabem: 1 } as const, simples = { tipo: 'simples', motivo: 'sem placa de vídeo ligada (GEMEO_ROSTO_URL)' } as const;

test('o painel diz qual rosto a próxima conversa terá, e por quê', () => {
  assert.equal(calcular([servidor('a', gerado)], [], 0).rosto.tipo, 'gerado');
  const so = calcular([servidor('a', simples)], [], 0).rosto;
  assert.equal(so.tipo, 'simples');
  assert.match(so.texto, /sem placa de vídeo/);
  assert.match(calcular([servidor('a', gerado), servidor('b', simples)], [], 0).rosto.texto, /em parte dos servidores/);
  assert.equal(calcular([servidor('a', gerado, true), servidor('b', simples)], [], 0).rosto.tipo, 'simples'); // quem está saindo não conta
  assert.equal(calcular([servidor('a')], [], 0).rosto.tipo, null); // servidor antigo, que não informa
});
