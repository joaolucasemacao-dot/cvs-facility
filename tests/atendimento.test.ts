import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATENDIMENTO_PADRAO, aplicarOrdens, fichaDaFala, instrucoesDoAtendimento, lerAtendimento, ordensDoDono, somarFicha } from '../src/lib/atendimento.ts';
import { limparNome, trocarNomes } from '../src/lib/nomes.ts';
import { respostaBasica, type EntradaBasica } from '../src/lib/respostaBasica.ts';
import { agendaDeDias } from '../src/lib/schedule.ts';

const agora = new Date(2026, 11, 21, 9, 0); // segunda-feira
const cfg = lerAtendimento({ ficha: {
  servicos: 'Corte masculino: R$ 45\nBarba: R$ 30\nCorte + barba: R$ 65', funciona: 'O corte leva uns 40 minutos e já inclui a lavagem.',
  pagamento: 'Pix, dinheiro e cartão em até 3x.', diferenciais: 'Temos 10 anos no bairro.', nunca: 'Nunca dar desconto.' }, faq: [{ id: '1', pergunta: 'Vocês atendem criança?', resposta: 'Atendemos crianças a partir de 3 anos' }] });
function conversa(extra: Partial<EntradaBasica> = {}) {
  let conv: any = { id: 'c1', contactName: 'Bia Souza', phone: '', messages: [], stage: 'novo', summary: '', interest: '', autopilot: true, unread: 0, updatedAt: '', needsHuman: false, channel: 'simulacao' };
  const marcados: string[] = [];
  const diga = (text: string) => {
    conv.messages.push({ id: `m${conv.messages.length}`, from: 'cliente', text, at: '' });
    const r = respostaBasica({ conv, company: { tradeName: 'Barbearia do Zé', openHour: '09:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5], address: 'Rua A, 10', sobre: '' } as never, events: [], cfg, produtos: [], treinos: [], nome: { nome: 'Ana', genero: 'a' }, agora, marcar: (d, h) => { marcados.push(`${d} ${h}`); return { ok: true }; }, ...extra });
    conv = { ...conv, ...r.patch, messages: [...conv.messages, { id: `a${conv.messages.length}`, from: 'agente', text: r.text, at: '' }] };
    return r.text;
  };
  return { diga, marcados, get conv() { return conv; } };
}

test('outro dia é outro dia: nunca repete a oferta', () => {
  const c = conversa();
  const a = c.diga('Oi, quero marcar um horário');
  assert.match(a, /Aqui é a Ana, da Barbearia do Zé/);
  assert.match(a, /21 de dezembro/);
  const b = c.diga('tem pra outro dia?');
  assert.doesNotMatch(b, /21 de dezembro|22 de dezembro/);
  const d = c.diga('e outro dia sem ser esses?');
  assert.doesNotMatch(d, /2[1234] de dezembro/);
  assert.equal(new Set([a, b, d]).size, 3);
  assert.match(c.diga('e no sábado?'), /sábado, 26 de dezembro a gente não atende/i);
  const s = c.diga('semana que vem de tarde');
  assert.match(s, /28 de dezembro/); assert.doesNotMatch(s, /às 9h/);
});

test('marca, confirma e responde o endereço', () => {
  const c = conversa();
  assert.match(c.diga('tem quarta às 10h?'), /23 de dezembro, às 10h/);
  assert.match(c.diga('pode ser'), /Marcado, Bia.*23 de dezembro, às 10h.*Rua A, 10/);
  assert.deepEqual(c.marcados, ['2026-12-23 10:00']);
});

test('preço obedece a regra escolhida', () => {
  assert.match(conversa().diga('Quanto custa o corte?'), /Corte masculino: R\$ 45/);
  assert.match(conversa({ cfg: { ...cfg, preco: 'ideia' } }).diga('Quanto custa a barba?'), /a partir de R\$.30/);
  const c = conversa({ cfg: { ...cfg, preco: 'reuniao' } });
  const x = c.diga('Quanto custa o corte?'), y = c.diga('mas me diz o valor'), z = c.diga('qual o preço?');
  for (const t of [x, y, z]) assert.doesNotMatch(t, /\d/);
  assert.equal(new Set([x, y, z]).size, 3);
});

test('dúvidas: usa a ficha e as respostas certas; o que não sabe, chama a equipe', () => {
  const c = conversa();
  assert.match(c.diga('como funciona o corte?'), /40 minutos/);
  assert.match(c.diga('aceita cartão?'), /3x/);
  assert.match(c.diga('atendem criança?'), /a partir de 3 anos/);
  assert.match(c.diga('vocês fazem luzes platinadas?'), /equipe/);
  assert.equal(c.conv.needsHuman, true);
  assert.match(c.diga('tá caro, vou pensar'), /10 anos/);
});

test('ordens do dono valem em toda resposta', () => {
  for (const o of ['Sempre que ele responder uma pergunta, fale te amo', 'sempre que responder uma pergunta é pra falar "te amo"', 'Em toda resposta diga te amo.', 'Termine toda mensagem com te amo']) {
    const c = conversa({ treinos: [o] });
    for (const p of ['oi', 'quanto custa a barba?', 'aceita pix?', 'tem horário amanhã?', 'fazem luzes?']) assert.match(c.diga(p), /te amo/i, `${o} → ${p}`);
  }
  const v = ordensDoDono(['Chame o cliente de meu querido. Cumprimente com "Paz e bem!". Nunca dar desconto.']);
  assert.equal(v.chamarDe, 'meu querido'); assert.equal(v.saudacao, 'Paz e bem!'); assert.equal(v.fim.length, 0);
  assert.equal(aplicarOrdens('Marcado, Bia!', v, 'Bia', false), 'Marcado, meu querido!');
  assert.deepEqual(ordensDoDono(['Atendemos de segunda a sexta. A gente responde rápido e o cliente sempre volta. O corte custa 45 reais.']), { inicio: [], fim: [], chamarDe: '', saudacao: '' });
});

test('nomes escolhidos trocam o texto com o artigo certo', () => {
  const nomes = { joe: { nome: 'Ana', genero: 'a' as const } };
  assert.equal(trocarNomes('Teste o Joe. O Joe fala do Joe para o Joe; ao Joe, pelo Joe e pro Joe. Joe!', nomes), 'Teste a Ana. A Ana fala da Ana para a Ana; à Ana, pela Ana e pra Ana. Ana!');
  assert.equal(trocarNomes('#/agente/joe e joe.webp com a Jesse', nomes), '#/agente/joe e joe.webp com a Jesse');
  assert.equal(trocarNomes('O Joe e a Lex', { joe: { nome: 'Lex', genero: 'a' }, op: { nome: 'Bia', genero: 'a' } }), 'A Lex e a Bia');
  assert.equal(limparNome('  ana <b>paula  '), 'Ana bpaula'); assert.equal(limparNome('123'), '');
});

test('ficha: separa a fala, soma sem repetir e vai para as instruções', () => {
  const f = fichaDaFala('A gente é uma barbearia. O corte custa 45 reais. Aceitamos pix e cartão. Nunca dar desconto sem falar comigo. Entregamos produtos em Santos.');
  assert.match(f.servicos!, /45 reais/); assert.match(f.pagamento!, /pix/); assert.match(f.nunca!, /desconto/); assert.match(f.entrega!, /Santos/);
  assert.equal(somarFicha({ servicos: 'A' }, { servicos: 'A' }).servicos, 'A'); assert.equal(somarFicha({ servicos: 'A' }, { servicos: 'B' }).servicos, 'A\nB');
  assert.match(instrucoesDoAtendimento({ ...ATENDIMENTO_PADRAO, preco: 'reuniao' }), /NÃO informe valores/);
  assert.deepEqual(lerAtendimento({ preco: 'x', duracaoMin: 3 }), ATENDIMENTO_PADRAO);
});

test('agenda de vários dias', () => {
  const a = agendaDeDias({ openHour: '09:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5] }, [], '2026-12-25', 5, 60, agora);
  assert.deepEqual(a.dias.map((d) => d.aberto), [true, false, false, true, true]);
  assert.equal(agendaDeDias({ openHour: '09:00', closeHour: '18:00', workDays: [1] }, [], '2026-12-22', 2, 60, agora).proximos_com_vaga[0].data, '2026-12-28');
});
