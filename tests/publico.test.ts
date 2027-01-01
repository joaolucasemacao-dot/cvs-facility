import test from 'node:test';
import assert from 'node:assert/strict';
import { faltamParaMeta, foneOk, lerLista, numerosDoFollowUp, pessoasDoGrupo, preencherTexto, textoDaCobranca } from '../src/lib/publico.ts';
import { existsSync } from 'node:fs';
import acervo from '../src/lib/acervo.json' with { type: 'json' };
import { acervoDe, termosDeFoto } from '../src/lib/fotosLivres.ts';
import type { AvisoJoe, CalendarEvent, Conversation } from '../src/store/types.ts';

const agora = new Date('2026-06-10T15:00:00'), ha = (d: number) => new Date(agora.getTime() - d * 864e5).toISOString();
const conv = (id: string, phone: string, dias: number, p: Partial<Conversation> = {}, ult: 'cliente' | 'agente' = 'agente') => ({ id, contactName: id, phone, stage: 'qualificado', interest: 'Clareamento', channel: 'whatsapp', updatedAt: ha(dias), messages: [{ id: 'a', from: 'cliente', text: 'oi', at: ha(dias) }, ...(ult === 'agente' ? [{ id: 'b', from: 'agente', text: 'olá', at: ha(dias) }] : [])], ...p }) as Conversation;

test('Para quem: cada grupo traz as pessoas certas', () => {
  const l = [conv('Ana', '5511988887777', 3), conv('Bia', '5511988886666', 2, {}, 'cliente'), conv('Caio', '5511988885555', 5, { stage: 'fechado' }), conv('Davi', '5511988884444', 90, { stage: 'fechado' }), conv('Eva', '5511988883333', 4, { stage: 'reuniao' }), conv('Fabi', '5511988882222', 4, { stage: 'reuniao' }), conv('Parou', '5511988881111', 4, { parouEm: ha(1) }), conv('Teste', '5511988880000', 4, { channel: 'simulacao' }), conv('Ana de novo', '11988887777', 6)];
  const ev = [{ id: 'e', status: 'confirmado', phone: '11988882222', start: '2026-06-12T10:00:00' }] as CalendarEvent[], n = (g: Parameters<typeof pessoasDoGrupo>[0]) => pessoasDoGrupo(g, l, ev, agora).map((p) => p.nome);
  assert.deepEqual(n('naocomprou'), ['Bia', 'Ana', 'Eva']); assert.deepEqual(n('sumiu'), ['Ana']); assert.deepEqual(n('marcou'), ['Eva']); assert.deepEqual(n('comprou'), ['Caio', 'Davi']); assert.deepEqual(n('antigo'), ['Davi']);
  assert.equal(pessoasDoGrupo('sumiu', l, ev, agora)[0].aberta, false);
});
test('Mensagem: troca nome, assunto e empresa, e fica certa sem eles', () => {
  const t = 'Oi, {nome}! Você perguntou sobre {assunto} aqui na {empresa}.';
  assert.equal(preencherTexto(t, { nome: 'Ana Lima', assunto: 'Clareamento' }, 'Clínica X'), 'Oi, Ana! Você perguntou sobre clareamento aqui na Clínica X.');
  assert.equal(preencherTexto(t, { nome: '+55 11 98888-7777', assunto: '' }, ''), 'Oi! Você falou com a gente aqui.');
});
test('Lista colada: lê nome e número de qualquer jeito, sem repetir', () => {
  const l = lerLista('Ana Lima 11 99999-0000\n(21) 98888-7777 - Bruno\n+55 11 99999-0000 Ana\nsem numero\n123');
  assert.deepEqual(l.map((p) => [p.nome, p.phone]), [['Ana Lima', '5511999990000'], ['Bruno', '5521988887777']]);
  assert.ok(foneOk('(11) 99999-0000') && !foneOk('9999-0000'));
});
test('Cobrança: diz o valor, a data e o Pix', () => {
  const t = textoDaCobranca({ customer: 'Ana Lima', amount: 180, description: 'limpeza', due: '2026-06-05' }, 'Clínica X', 'a@b.com', 'Clínica X Ltda', '2026-06-10');
  assert.match(t, /Oi, Ana!.*R\$ 180,00 \(limpeza\) venceu em 05\/06/); assert.match(t, /Pix: a@b\.com\nEm nome de Clínica X Ltda/);
  assert.match(textoDaCobranca({ customer: 'Ana', amount: 1, description: '', due: '2026-06-10' }, '', '', '', '2026-06-10'), /vence hoje/);
});
test('Números: quem respondeu conta só se falou depois da mensagem', () => {
  const av = (ref: string, em: string) => ({ id: ref + em, ref, tipo: 'retorno', nome: ref, phone: '', texto: '', em, estado: 'enviado' }) as AvisoJoe;
  const c = [conv('Ana', '1', 1, { stage: 'fechado' }), conv('Bia', '2', 9)];
  assert.deepEqual(numerosDoFollowUp([av('Ana', ha(3)), av('Ana', ha(2)), av('Bia', ha(3)), av('Velha', ha(50))], c, agora), { mandadas: 2, responderam: 1, compraram: 1 });
});
test('Nota do Google: quantas notas 5 faltam', () => {
  const x = faltamParaMeta(4.5, 100)!; assert.equal(x.meta, 4.6); assert.equal(x.faltam, 12); assert.ok((450 + 5 * x.faltam) / (100 + x.faltam) >= 4.55 - 1e-9);
  assert.equal(faltamParaMeta(5, 10), null); assert.equal(faltamParaMeta(4, 0), null); assert.equal(faltamParaMeta(4.9, 50)!.meta, 5);
});
test('Fotos: o ramo vira busca em inglês', () => {
  assert.equal(termosDeFoto('Clínica odontológica', [])[0], 'dentist'); assert.equal(termosDeFoto('Loja', ['Pizza grande'])[0], 'pizza oven'); assert.equal(termosDeFoto('xyz', []).length, 3);
});
test('Acervo: todo ramo tem 3 fotos ou mais, e os arquivos existem', () => {
  for (const [k, l] of Object.entries(acervo)) { assert.ok(l.length >= 3, k); for (const i of l) assert.ok(existsSync(new URL(`../public/fotos-livres/${i}.webp`, import.meta.url)), i); }
  for (const r of ['Pizzaria', 'Clínica odontológica', 'Barbearia', 'Salão de beleza', 'Advocacia', 'Oficina mecânica', 'Loja de roupas', 'Academia', 'Restaurante', 'Pet shop', 'Imobiliária', 'Floricultura']) assert.ok(acervoDe(termosDeFoto(r, [])[0]).length >= 3, r);
  assert.deepEqual(acervoDe('toString'), []);
});
