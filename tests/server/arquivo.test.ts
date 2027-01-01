import test from 'node:test'; import assert from 'node:assert/strict';
import { openDb } from '../../server/db.ts'; import { mutateState, putState, readState } from '../../server/state.ts';
import { enxugar, limparApagadas, registerArquivo, trazerDeVolta } from '../../server/arquivo.ts'; import { doMes, mesAnterior, type Guardado } from '../../src/lib/resultado.ts'; import { mergeDocs } from '../../src/lib/merge.ts';
import type { Conversation } from '../../src/store/types';
const DIA = 86_400_000, AGORA = Date.parse('2027-06-20T12:00:00Z');
const conv = (i: number, dias: number, n = 12, x: Partial<Conversation> = {}): Conversation => ({ id: `cv_${i}`, contactName: `Pessoa ${i}`, phone: `5513${990000000 + i}`, stage: i % 5 ? 'novo' : 'fechado', summary: 'Quer limpeza', interest: '', autopilot: true, unread: 0, needsHuman: false, channel: 'whatsapp', updatedAt: new Date(AGORA - dias * DIA).toISOString(), messages: Array.from({ length: n }, (_, k) => ({ id: `m${i}_${k}`, from: k % 2 ? 'agente' as const : 'cliente' as const, text: 'Oi, queria saber o preço da limpeza e se tem horário na quinta à tarde. '.repeat(2), at: new Date(AGORA - dias * DIA + k * 60_000).toISOString() })), ...x });
const novo = (l: Conversation[]) => { const db = openDb(':memory:'); registerArquivo({ add() {} } as never, { db, log() {} } as never); putState(db, 0, { company: {}, conversations: l }); return db; };
const ler = (db: ReturnType<typeof openDb>) => readState(db).data as { conversations: Conversation[]; joeGuardado?: Guardado };

test('um ano de conversas: o documento fica leve, nada se perde e as contas do mês não mudam', () => {
  const l = Array.from({ length: 3000 }, (_, i) => conv(i, i / 20)), db = novo(l), total = l.reduce((n, c) => n + c.messages.length, 0), antes = [0, 1, 2, 3].map((k) => { let m = '2027-06'; for (let j = 0; j < k; j++) m = mesAnterior(m); return [m, doMes({ conversations: l }, m)] as const; });
  const t0 = JSON.stringify(ler(db)).length, n = enxugar(db, AGORA), d = ler(db), t1 = JSON.stringify(d).length;
  assert.ok(n.conversas > 2000 && t1 < t0 / 5 && t1 < 1_100_000, `${t0} -> ${t1}`);
  const aqui = d.conversations.reduce((s, c) => s + c.messages.length, 0), la = (db.prepare('SELECT COUNT(*) n FROM mensagens_guardadas').get() as { n: number }).n; assert.equal(aqui + la, total);
  for (const [m, r] of antes) assert.deepEqual(doMes({ conversations: d.conversations, guardado: d.joeGuardado }, m), r, m);
  enxugar(db, AGORA); enxugar(db, AGORA); for (const [m, r] of antes) assert.deepEqual(doMes({ conversations: ler(db).conversations, guardado: ler(db).joeGuardado }, m), r, `de novo ${m}`);
});

test('empresa pequena não é mexida; quem pediu para parar e quem espera uma pessoa nunca saem do app', () => {
  assert.deepEqual(enxugar(novo([conv(1, 300)]), AGORA), { mensagens: 0, conversas: 0 });
  const l = Array.from({ length: 900 }, (_, i) => conv(i, 20 + i / 10)); l[850].parouEm = '2027-01-01T00:00:00Z'; l[860].needsHuman = true; const db = novo(l); enxugar(db, AGORA); const ids = new Set(ler(db).conversations.map((c) => c.id)); assert.ok(ids.has('cv_850') && ids.has('cv_860') && !ids.has('cv_870'));
});

test('a pessoa volta depois de meses: a conversa volta com nome, etapa e as últimas mensagens', () => {
  const l = Array.from({ length: 900 }, (_, i) => conv(i, 20 + i / 10, 30)), db = novo(l); enxugar(db, AGORA); let c: Conversation | undefined;
  mutateState(db, (d) => { c = trazerDeVolta(db, d, { phone: '551399' + String(0 + 890).padStart(7, '0') }); (d.conversations as Conversation[]).push(c!); });
  assert.equal(c?.id, 'cv_890'); assert.equal(c!.messages.length, 12); assert.equal(c!.antigas, 18); assert.equal(c!.messages.at(-1)!.id, 'm890_29');
  assert.equal((db.prepare("SELECT COUNT(*) n FROM mensagens_guardadas WHERE conv = 'cv_890'").get() as { n: number }).n, 18);
  mutateState(db, (d) => { assert.equal(trazerDeVolta(db, d, { phone: '5511988887777' }), undefined); return false; });
  const r = doMes({ conversations: ler(db).conversations, guardado: ler(db).joeGuardado }, '2027-03'); assert.deepEqual(r, doMes({ conversations: l }, '2027-03'));
});

test('apagou a conversa no app: some também do arquivo', () => {
  const db = novo(Array.from({ length: 300 }, (_, i) => conv(i, i / 20, 40))); enxugar(db, AGORA); const q = () => (db.prepare("SELECT COUNT(*) n FROM mensagens_guardadas WHERE conv = 'cv_3'").get() as { n: number }).n;
  db.prepare("INSERT OR IGNORE INTO mensagens_guardadas VALUES ('cv_3','x','2027-01-01','{}')").run(); assert.ok(q() > 0); mutateState(db, (d) => { d.conversations = (d.conversations as Conversation[]).filter((c) => c.id !== 'cv_3'); }); limparApagadas(db); assert.equal(q(), 0); assert.ok((db.prepare('SELECT COUNT(*) n FROM mensagens_guardadas').get() as { n: number }).n > 0);
});

test('celular com a versão antiga aberta: a mensagem nova entra e as guardadas não voltam', () => {
  const base = { conversations: [conv(1, 1, 30)] }, servidor = { conversations: [{ ...base.conversations[0], messages: base.conversations[0].messages.slice(-10), antigas: 20 }] }, celular = { conversations: [{ ...base.conversations[0], messages: [...base.conversations[0].messages, { id: 'nova', from: 'humano' as const, text: 'oi', at: '2027-06-20T12:00:00Z' }] }] };
  const c = (mergeDocs(celular as never, servidor as never, base as never).conversations as Conversation[])[0]; assert.equal(c.messages.length, 11); assert.equal(c.messages.at(-1)!.id, 'nova'); assert.equal(c.antigas, 20);
});

test('se algo falhar no meio, o documento e o arquivo voltam juntos', () => {
  const db = novo([conv(1, 1)]); assert.throws(() => mutateState(db, (d) => { db.prepare("INSERT INTO mensagens_guardadas VALUES ('a','b','c','d')").run(); d.conversations = []; throw new Error('caiu'); })); assert.equal(ler(db).conversations.length, 1); assert.equal((db.prepare('SELECT COUNT(*) n FROM mensagens_guardadas').get() as { n: number }).n, 0);
});
