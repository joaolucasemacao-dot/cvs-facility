import { test } from 'node:test';
import assert from 'node:assert/strict';
import { algarismos, entenderFala } from '../src/lib/entenderFala.ts';
import { ordensDoDono } from '../src/lib/atendimento.ts';
import { Cortador, TAXA, juntarDitado, limparFala, paraWav, reduzir } from '../src/lib/audioFala.ts';

test('números falados viram algarismos', () => {
  assert.equal(algarismos('mil duzentos e cinquenta reais, um corte, vinte e cinco, cento e vinte, uma hora, dois mil e quinhentos'), '1250 reais, um corte, 25, 120, 1 hora, 2500');
});

test('fala com pontuação: preços, horário, endereço, jeito e ordem', () => {
  const e = entenderFala('Oi, então, a gente é a Barbearia do Zé, fica na Rua das Flores, número 120, em Santos. O corte masculino custa 45 reais, a barba é 30, e o corte com barba sai por 65 reais. A gente atende de terça-sábado, das nove da manhã às sete da noite. Domingo e segunda a gente não abre. Pode pagar no pix ou no cartão. O Joe tem que falar de um jeito descontraído, pode usar emoji. Ele nunca pode dar desconto sem falar comigo. Se o cliente reclamar, me chama na hora. Ah, e sempre que ele responder alguém, é pra falar tamo junto no final.');
  assert.equal(e.nome, 'Barbearia do Zé'); assert.equal(e.endereco, 'Rua das Flores, 120, em Santos');
  assert.deepEqual(e.horario, { abre: '09:00', fecha: '19:00', dias: [2, 3, 4, 5, 6] });
  assert.equal(e.ficha.servicos, 'Corte masculino: R$ 45\nBarba: R$ 30\nCorte com barba: R$ 65');
  assert.equal(e.tom, 'divertido'); assert.equal(e.emojis, true); assert.match(e.ficha.nunca!, /desconto/); assert.match(e.ficha.chamar!, /me chama/);
  assert.deepEqual(ordensDoDono([e.texto]).fim, ['tamo junto']);
});

test('ditado sem ponto nenhum também é entendido', () => {
  const e = entenderFala('a gente é uma pizzaria se chama Forno Bom fica na avenida brasil 300 no centro a gente abre todos os dias menos segunda das seis da tarde até as onze da noite a pizza grande custa cinquenta e nove reais a média é quarenta e cinco e o refrigerante de dois litros doze reais a gente entrega no centro a taxa de entrega é sete reais aceita pix cartão e dinheiro nunca prometa entrega em menos de quarenta minutos se o cliente perguntar se tem pizza sem glúten fala que ainda não tem quando reclamarem me chama');
  assert.equal(e.nome, 'Forno Bom');
  assert.deepEqual(e.horario, { abre: '18:00', fecha: '23:00', dias: [0, 2, 3, 4, 5, 6] });
  assert.equal(e.ficha.servicos, 'Pizza grande: R$ 59\nMédia: R$ 45\nRefrigerante de 2 litros: R$ 12');
  assert.deepEqual(e.faq, [{ pergunta: 'Tem pizza sem glúten?', resposta: 'Ainda não tem.' }]);
  assert.match(e.ficha.nunca!, /40 minutos/); assert.equal(e.objetivo, 'vender');
});

test('dias soltos, duração, "a partir de" e regra de preço', () => {
  const e = entenderFala('Somos a Clínica Vitta. Atendemos segunda, quarta e sexta das oito e meia às dezoito horas. O clareamento custa novecentos reais e o implante a partir de mil e oitocentos. Cada consulta dura uma hora e meia. Fale de um jeito profissional, sem emoji. Não passe o preço do implante antes da avaliação.');
  assert.deepEqual(e.horario, { abre: '08:30', fecha: '18:00', dias: [1, 3, 5] });
  assert.equal(e.ficha.servicos, 'Clareamento: R$ 900\nImplante: a partir de R$ 1.800');
  assert.equal(e.duracao, 90); assert.equal(e.tom, 'profissional'); assert.equal(e.emojis, false); assert.equal(e.preco, '');
  assert.equal(entenderFala('Nunca passe o preço pelo WhatsApp.').preco, 'reuniao'); assert.equal(entenderFala('Pode passar o preço para o cliente.').preco, 'falar');
  assert.deepEqual(entenderFala('Abrimos de segunda a sexta das 8 às 18 e sábado das 8 às 12. Cobro 45 reais no corte e 30 na barba. O aluguel é 2000 reais.').horario, { abre: '08:00', fecha: '18:00', dias: [1, 2, 3, 4, 5, 6] });
  assert.equal(entenderFala('Cobro 45 reais no corte e 30 na barba. O aluguel é 2000 reais.').ficha.servicos, 'Corte: R$ 45\nBarba: R$ 30');
  assert.deepEqual(entenderFala('Gosto de música.').horario, {});
});

test('áudio: corta no silêncio, limpa frases inventadas e junta o ditado do Android', () => {
  const p: number[] = [], c = new Cortador((x) => p.push(x.length / TAXA));
  const fala = new Float32Array(TAXA).fill(0.1), mudo = new Float32Array(TAXA);
  for (let i = 0; i < 14; i++) c.receber(fala);
  c.receber(mudo); for (let i = 0; i < 3; i++) c.receber(fala); c.cortar(); for (let i = 0; i < 40; i++) c.receber(mudo); c.cortar();
  assert.deepEqual(p, [15, 3]); assert.equal(c.voz, 17);
  assert.equal(limparFala('Legendas pela comunidade Amara.org'), ''); assert.equal(limparFala('Obrigado.'), ''); assert.equal(limparFala(' O corte custa 45 reais. '), 'O corte custa 45 reais.');
  assert.equal(juntarDitado(['o corte', 'o corte custa', 'o corte custa 45', 'e a barba 30']), 'o corte custa 45 e a barba 30');
  assert.equal(reduzir(new Float32Array(4800), 48000).length, 1600); assert.equal(paraWav(new Float32Array(10)).length, 64);
});
