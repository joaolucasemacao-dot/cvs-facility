import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conferir } from '../src/sala/conferir.ts';
import { resumir, type Relatorio } from '../src/sala/relatorio.ts';

const base: Relatorio = { motor: 'cvs', segundos: 90, minhas: 4, dela: 5, abriu: 900, primeiraFala: 2100, microfone: true, resposta: resumir([1000, 1100]), corteVoz: resumir([500]), corteBotao: null, juntos: 1, quedas: 0, volta: null, voltaForcada: null, atraso: resumir([40]), perda: resumir([0]), tapado: resumir([0]), sincronia: resumir([20]), quadros: resumir([25]), largura: 1280, altura: 720, travou: 0, etapas: {}, celular: false, erro: null } as unknown as Relatorio;
const de = (r: Partial<Relatorio>, sim = {}) => Object.fromEntries(conferir({ ...base, ...r }, sim).map((i) => [i.nome, i.veredito]));

test('o do meio, com número par, é a média dos dois do centro', () => {
  assert.deepEqual(resumir([5001, 1120]), { n: 2, meio: 3060.5, pior: 5001, menor: 1120 });
  assert.equal(resumir([3, 1, 2])?.meio, 2);
  assert.equal(resumir([null, undefined, Number.NaN]), null);
});

test('o que não foi medido nunca aparece como aprovado', () => {
  const v = de({ resposta: null, corteVoz: null, sincronia: null, quadros: null, juntos: 0 });
  for (const k of ['Interrupção', 'Escuta enquanto fala', 'Tempo de resposta', 'Reconexão', 'Conversa longa', 'Memória do contexto', 'Celular', 'Português do Brasil', 'Sincronia do som com a imagem', 'Conexão de vídeo']) assert.equal(v[k], 'sem_medida', k);
});

test('resposta lenta, erro e queda sem volta reprovam', () => {
  const v = de({ resposta: resumir([3000]), erro: 'caiu', quedas: 1 });
  assert.equal(v['Tempo de resposta'], 'falhou'); assert.equal(v['Erros e encerramento'], 'falhou'); assert.equal(v['Reconexão'], 'falhou');
  assert.equal(de({ motor: 'nuance' })['Português do Brasil'], 'falhou');
});
