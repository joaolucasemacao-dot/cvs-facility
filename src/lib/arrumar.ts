// Conserta os dados da empresa quando chegam (do servidor, de uma cópia ou de uma versão antiga do app):
// campo obrigatório que falta, vem nulo ou do tipo errado ganha um valor neutro. Assim nenhuma tela cai por um item estragado.
// Devolve o MESMO objeto quando está tudo certo (o normal), para não redesenhar nem reenviar nada à toa.
type Rec = Record<string, unknown>;
type Molde = Record<string, unknown>;
const ANTES = '2026-01-01T00:00:00.000Z'; // data neutra: nunca conta como "de hoje"
const MSG: Molde = { from: 'sistema', text: '', at: ANTES };
const MOLDES: Record<string, Molde> = {
  activity: { agent: 'system', text: '', at: ANTES },
  approvals: { agent: 'joe', type: '', title: 'Pedido', detail: '', payload: {}, status: 'recusado', createdAt: ANTES },
  conversations: { contactName: 'Sem nome', phone: '', messages: [], stage: 'novo', summary: '', interest: '', autopilot: false, unread: 0, updatedAt: ANTES, needsHuman: false, channel: 'simulacao' },
  events: { title: 'Compromisso', start: '2026-01-01T09:00', durationMin: 60, source: 'manual', status: 'confirmado', createdAt: ANTES },
  tasks: { title: 'Tarefa', status: 'todo', priority: 'media', createdAt: ANTES },
  transactions: { type: 'despesa', description: 'Sem descrição', category: 'Outros', amount: 0, date: '2026-01-01', recurrence: 'unica', status: 'pendente', source: 'manual', createdAt: ANTES },
  charges: { customer: 'Cliente', phone: '', description: '', amount: 0, due: '2026-01-01', status: 'aberta', createdAt: ANTES },
  economias: { titulo: 'Economia', valor: 0, mensal: false, de: 'gastos', at: ANTES },
  posts: { format: 'feed', sourceKey: '', look: 'cinema', headline: '', subline: '', caption: '', hashtags: [], altText: '', status: 'rascunho', createdAt: ANTES },
  documents: { name: 'Documento', category: 'Outros', fileKey: '', mime: '', size: 0, uploadedAt: ANTES },
  harveyChat: { role: 'assistant', text: '', at: ANTES },
  jobs: { title: 'Vaga', description: '', requirements: '', salary: '', type: 'CLT', platforms: [], status: 'rascunho', createdAt: ANTES },
  candidates: { jobId: '', name: 'Sem nome', phone: '', email: '', source: '', stage: 'novo', resume: '', createdAt: ANTES },
  employees: { name: 'Sem nome', role: '', phone: '', email: '', admission: '', contract: 'CLT', active: true, notes: '' },
  customers: { name: 'Sem nome', document: '', email: '', cep: '', street: '', number: '', district: '', city: '', uf: '', ibgeCode: '', createdAt: ANTES },
  services: { name: 'Serviço', nationalCode: '', lc116Item: '', cnae: '', issRate: 0, description: '', defaultValue: 0 },
  sales: { customerId: '', serviceId: '', amount: 0, date: '2026-01-01', description: '', createdAt: ANTES },
  invoices: { ref: '', customerId: '', serviceId: '', amount: 0, issRate: 0, issValue: 0, issWithheld: false, deductions: 0, cbsValue: 0, ibsValue: 0, description: '', competence: '2026-01-01', status: 'rascunho', environment: 'homologacao', issues: [], approvedByOwner: false, createdAt: ANTES, history: [] },
  produtos: { nome: 'Produto', descricao: '', apelidos: '', fotos: [], ativo: true, createdAt: ANTES },
  comentarios: { commentId: '', mediaId: '', username: '', fromId: '', texto: '', at: ANTES, status: 'ignorado' },
  esperaAgenda: { convId: '', nome: 'Sem nome', phone: '', data: '', periodo: 'qualquer', assunto: '', duracaoMin: 60, criadoEm: ANTES },
  avisosJoe: { tipo: 'retorno', nome: '', phone: '', texto: '', em: ANTES, estado: 'feito', ref: '' },
};
const TREINO: Molde = { createdAt: ANTES, title: '', transcript: '', durationSec: 0, active: true };
const DENTRO: Record<string, Record<string, Molde>> = {
  conversations: { messages: MSG }, produtos: { fotos: { key: '', legenda: '' } },
  invoices: { issues: { field: '', message: '', level: 'aviso' }, history: { at: ANTES, text: '' } },
};
const EQUIPE = new Set(['hamilton', 'joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'espiao', 'system']);
const eObj = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);

function valor(v: unknown, certo: unknown): unknown {
  if (Array.isArray(certo)) return Array.isArray(v) ? v : [];
  if (eObj(certo)) return eObj(v) ? v : {};
  if (typeof v === typeof certo && (typeof v !== 'number' || Number.isFinite(v))) return v;
  if (typeof certo === 'number' && typeof v === 'string' && v.trim() && Number.isFinite(+v)) return +v;
  if (typeof certo === 'string' && typeof v === 'number') return String(v);
  return certo;
}
function item(x: Rec, molde: Molde, dentro?: Record<string, Molde>): Rec {
  let r = x;
  for (const [k, certo] of Object.entries(molde)) {
    let v = valor(x[k], certo);
    if (dentro?.[k]) v = lista(v, dentro[k], undefined, `${String(x.id ?? 'x')}_`);
    else if (Array.isArray(certo) && (v as unknown[]).some((y) => y === null || y === undefined)) v = (v as unknown[]).filter((y) => y !== null && y !== undefined);
    if (k === 'agent' && !EQUIPE.has(v as string)) v = certo; // agente que não existe derrubaria a tela
    if (v !== x[k]) { if (r === x) r = { ...x }; r[k] = v; }
  }
  return r;
}
function lista(v: unknown, molde: Molde, dentro?: Record<string, Molde>, pre = 'x_'): Rec[] {
  if (!Array.isArray(v)) return [];
  let mudou = false;
  const comId = !('field' in molde) && !('text' in molde && !('from' in molde) && !('role' in molde) && !('agent' in molde)) && !('legenda' in molde);
  const out: Rec[] = [];
  v.forEach((x, i) => {
    if (!eObj(x)) { mudou = true; return; }
    let y = item(x, molde, dentro);
    if (comId && typeof y.id !== 'string') y = { ...y, id: y.id === undefined || y.id === null ? `${pre}${i}` : String(y.id) };
    if (y !== x) mudou = true;
    out.push(y);
  });
  return mudou ? out : v as Rec[];
}

/** `padroes`: os valores de fábrica dos blocos únicos (empresa, Hamilton, marca), quando quem chama os tem */
export function arrumar<T extends Rec>(doc: T, padroes: Record<string, Rec> = {}): T {
  let r: Rec = doc;
  const por = (k: string, v: unknown) => { if (v !== doc[k]) { if (r === doc) r = { ...doc }; r[k] = v; } };
  for (const [k, molde] of Object.entries(MOLDES)) {
    if (!(k in doc) || doc[k] === undefined) continue;
    let l = lista(doc[k], molde, DENTRO[k], `${k}_`);
    // nota sem situação, mas com número: já saiu. Nunca pode voltar a rascunho e ser emitida de novo.
    if (k === 'invoices' && l !== doc[k] && Array.isArray(doc[k])) l = l.map((n) => { const o = (doc[k] as Rec[]).find((z) => z?.id === n.id); return n.status === 'rascunho' && (n.number || n.accessKey) && o?.status !== 'rascunho' ? { ...n, status: 'autorizada' } : n; });
    por(k, l);
  }
  for (const [k, molde] of [['training', TREINO], ['teamChat', MOLDES.harveyChat]] as const) {
    const t = doc[k]; if (t === undefined) continue;
    if (!eObj(t)) { por(k, {}); continue; }
    let n: Rec = t;
    for (const [a, l] of Object.entries(t)) { const x = lista(l, molde, undefined, `${k}_${a}_`); if (x !== l) { if (n === t) n = { ...t }; n[a] = x; } }
    por(k, n);
  }
  for (const [k, p] of Object.entries(padroes)) {
    if (!(k in doc) || doc[k] === undefined) continue;
    const o = eObj(doc[k]) ? doc[k] as Rec : {}; let n: Rec = doc[k] as Rec;
    for (const [c, certo] of Object.entries(p)) if (certo !== null && certo !== undefined && (o[c] === null || o[c] === undefined || !eObj(doc[k]))) { if (n === doc[k]) n = { ...o }; n[c] = certo; }
    por(k, n);
  }
  return r as T;
}
