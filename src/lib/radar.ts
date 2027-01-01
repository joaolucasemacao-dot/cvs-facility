// O radar de cada agente: olha os dados e aponta o que está errado, esquecido ou chegando. Contas simples, sem IA, sempre com o que fazer.
import type { CalendarEvent, Candidate, Charge, Company, Employee, Job, LegalDoc, Task, Transaction } from '../store/types';

export interface Aviso { id: string; nivel: 'alto' | 'medio' | 'bom'; titulo: string; porque: string; botao?: string; rota?: string; faz?: { tipo: 'apagar-lancamento' | 'apagar-tarefa' | 'valor'; id: string; valor?: number } }
export interface Dados { events: CalendarEvent[]; tasks: Task[]; transactions: Transaction[]; charges: Charge[]; documents: LegalDoc[]; employees: Employee[]; jobs: Job[]; candidates: Candidate[]; company: Pick<Company, 'openHour' | 'closeHour' | 'workDays'>; saldo?: number }
const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const rs = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const dias = (de: string, ate: string) => Math.round((Date.parse(`${ate.slice(0, 10)}T12:00:00Z`) - Date.parse(`${de.slice(0, 10)}T12:00:00Z`)) / 864e5);
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const soma = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const s = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** feriados nacionais (os fixos e os que andam com a Páscoa) */
export function feriado(ymd: string): string {
  const a = Number(ymd.slice(0, 4)), f: Record<string, string> = { '01-01': 'Ano Novo', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho', '09-07': 'Independência', '10-12': 'Nossa Senhora Aparecida', '11-02': 'Finados', '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
  if (f[ymd.slice(5)]) return f[ymd.slice(5)];
  const g = a % 19, c = Math.floor(a / 100), h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30, i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11)), j = (a + Math.floor(a / 4) + i + 2 - c + Math.floor(c / 4)) % 7, l = i - j, m = 3 + Math.floor((l + 40) / 44), d = l + 28 - 31 * Math.floor(m / 4), p = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return ({ [soma(p, -2)]: 'Sexta-feira Santa', [soma(p, -47)]: 'Carnaval', [soma(p, 60)]: 'Corpus Christi' } as Record<string, string>)[ymd] ?? '';
}

export function radarLex(d: Dados, hoje: string): Aviso[] {
  const out: Aviso[] = [], vivos = d.events.filter((e) => e.status === 'confirmado' && e.start.slice(0, 10) >= hoje).sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < vivos.length; i++) { const a = vivos[i - 1], b = vivos[i]; if (a.start.slice(0, 10) === b.start.slice(0, 10) && min(a.start.slice(11)) + a.durationMin > min(b.start.slice(11))) out.push({ id: `cf-${a.id}-${b.id}`, nivel: 'alto', titulo: `Dois compromissos juntos em ${br(b.start)}`, porque: `${a.title} (${a.start.slice(11, 16)}) ainda não terminou quando começa ${b.title} (${b.start.slice(11, 16)}). Mude um dos dois.` }); }
  for (const e of vivos) { const dia = e.start.slice(0, 10), h = feriado(dia), ab = d.company.openHour, fe = d.company.closeHour;
    if (h && dias(hoje, dia) <= 45) out.push({ id: `fe-${e.id}`, nivel: 'medio', titulo: `${h} no dia de ${e.title}`, porque: `É ${br(dia)}. Confirme se vai abrir.` });
    else if (ab && fe && (min(e.start.slice(11)) < min(ab) || min(e.start.slice(11)) + e.durationMin > (min(fe) <= min(ab) ? min(fe) + 1440 : min(fe)))) out.push({ id: `ho-${e.id}`, nivel: 'medio', titulo: `${e.title} está fora do horário`, porque: `Marcado para ${br(dia)} às ${e.start.slice(11, 16)}. Vocês abrem das ${ab} às ${fe}.` }); }
  const ab = d.tasks.filter((t) => t.status !== 'done'), atr = ab.filter((t) => t.due && t.due < hoje).sort((a, b) => a.due!.localeCompare(b.due!));
  if (atr.length) out.push({ id: 'atr', nivel: 'alto', titulo: s(atr.length, 'tarefa atrasada', 'tarefas atrasadas'), porque: `A mais antiga é "${atr[0].title}", de ${br(atr[0].due!)}. Faça hoje ou mude a data.` });
  const vistos = new Map<string, Task>(); for (const t of ab) { const k = sem(t.title); const o = vistos.get(k); if (k.length > 5 && o && (o.due ?? '') === (t.due ?? '')) out.push({ id: `dt-${t.id}`, nivel: 'medio', titulo: 'Tarefa repetida', porque: `"${t.title}" foi anotada duas vezes.`, botao: 'Apagar a repetida', faz: { tipo: 'apagar-tarefa', id: t.id } }); else vistos.set(k, t); }
  const am = soma(hoje, 1), semFone = vivos.filter((e) => e.start.startsWith(am) && e.contactName && !e.phone); if (semFone.length) out.push({ id: 'fone', nivel: 'medio', titulo: 'Falta o telefone de quem vem amanhã', porque: `${semFone.map((e) => e.contactName).slice(0, 3).join(', ')}: sem telefone não dá para confirmar.` });
  const sem7 = vivos.filter((e) => dias(hoje, e.start) <= 1 && !e.presenca && e.phone); if (sem7.length) out.push({ id: 'conf', nivel: 'medio', titulo: `Confirme ${s(sem7.length, 'presença', 'presenças')}`, porque: `${sem7.slice(0, 3).map((e) => `${e.contactName || e.title} às ${e.start.slice(11, 16)}`).join(', ')}. Uma mensagem na véspera evita falta.` });
  return out;
}
export function radarMilton(d: Dados, hoje: string): Aviso[] {
  const out: Aviso[] = [], t = d.transactions, unicos = new Map<string, Transaction>();
  for (const x of [...t].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) { const k = `${x.type}|${x.amount}|${x.date}|${sem(x.description)}|${x.recurrence}`, o = unicos.get(k);
    if (o && !(o.importId && x.importId)) out.push({ id: `du-${x.id}`, nivel: 'alto', titulo: 'Lançamento repetido', porque: `${x.description}, ${rs(x.amount)} em ${br(x.date)}, aparece duas vezes. Isso muda o seu saldo.`, botao: 'Apagar o repetido', faz: { tipo: 'apagar-lancamento', id: x.id } }); else unicos.set(k, x); }
  // valor com um zero a mais ou a menos: compara com o mesmo gasto de antes
  const grupos = new Map<string, Transaction[]>(); for (const x of t) { const k = `${x.type}|${sem(x.description)}`; grupos.set(k, [...(grupos.get(k) ?? []), x]); }
  for (const g of grupos.values()) { if (g.length < 3) continue; const u = [...g].sort((a, b) => b.date.localeCompare(a.date))[0], r = g.filter((x) => x !== u).map((x) => x.amount).sort((a, b) => a - b), m = r[Math.floor(r.length / 2)], q = u.amount / m;
    if (dias(u.date, hoje) <= 45 && (Math.abs(q - 10) < 2.5 || Math.abs(q - 100) < 25 || Math.abs(q - 0.1) < 0.025)) out.push({ id: `ze-${u.id}`, nivel: 'alto', titulo: 'Confira este valor', porque: `${u.description} costuma ser perto de ${rs(m)}, mas está ${rs(u.amount)}. Parece um zero a mais ou a menos.`, botao: `Corrigir para ${rs(q > 1 ? u.amount / (q > 50 ? 100 : 10) : u.amount * 10)}`, faz: { tipo: 'valor', id: u.id, valor: Math.round((q > 1 ? u.amount / (q > 50 ? 100 : 10) : u.amount * 10) * 100) / 100 } }); }
  const venc = t.filter((x) => x.type === 'despesa' && x.status === 'pendente' && x.recurrence === 'unica' && x.date < hoje); if (venc.length) out.push({ id: 'venc', nivel: 'alto', titulo: `${s(venc.length, 'conta vencida', 'contas vencidas')}: ${rs(venc.reduce((a, x) => a + x.amount, 0))}`, porque: `${venc.slice(0, 3).map((x) => `${x.description} (${br(x.date)})`).join(', ')}. Pague ou marque como paga.` });
  const sem7 = t.filter((x) => x.type === 'despesa' && x.status === 'pendente' && x.recurrence === 'unica' && x.date >= hoje && dias(hoje, x.date) <= 7), tot = sem7.reduce((a, x) => a + x.amount, 0);
  if (sem7.length) out.push({ id: 'sem', nivel: d.saldo !== undefined && tot > d.saldo ? 'alto' : 'medio', titulo: `${rs(tot)} para pagar em 7 dias`, porque: d.saldo !== undefined && tot > d.saldo ? `O caixa tem ${rs(d.saldo)}. Faltam ${rs(tot - d.saldo)}: cobre quem está devendo antes.` : sem7.slice(0, 3).map((x) => `${x.description} (${br(x.date)})`).join(', ') + '.' });
  const atr = d.charges.filter((c) => c.status !== 'paga' && c.due < hoje); if (atr.length) out.push({ id: 'rec', nivel: 'medio', titulo: `${rs(atr.reduce((a, c) => a + c.amount, 0))} atrasados para receber`, porque: `${atr.slice(0, 3).map((c) => c.customer).join(', ')}. Mande a cobrança hoje.` });
  const mes = hoje.slice(0, 7), ant = [1, 2, 3].map((k) => { const x = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 1 - k, 15)); return x.toISOString().slice(0, 7); });
  const cat = new Map<string, number>(); for (const x of t) if (x.type === 'despesa' && x.recurrence === 'unica' && x.date.startsWith(mes) && x.date <= hoje) cat.set(x.category, (cat.get(x.category) ?? 0) + x.amount);
  for (const [c, v] of cat) { const h = ant.map((m) => t.filter((x) => x.type === 'despesa' && x.recurrence === 'unica' && x.category === c && x.date.startsWith(m)).reduce((a, x) => a + x.amount, 0)); if (h.some((x) => !x)) continue; const md = h.reduce((a, x) => a + x, 0) / 3; if (v > md * 1.4 && v - md > 200) out.push({ id: `cr-${c}`, nivel: 'medio', titulo: `${c} subiu ${Math.round((v / md - 1) * 100)}%`, porque: `Já foram ${rs(v)} este mês. A média dos últimos três é ${rs(md)}.` }); }
  return out;
}
export function radarHarvey(d: Dados, hoje: string): Aviso[] {
  const out: Aviso[] = [];
  for (const x of d.documents) { if (x.expiresAt && x.expiresAt < hoje) out.push({ id: `ve-${x.id}`, nivel: 'alto', titulo: `${x.name} venceu`, porque: `Venceu em ${br(x.expiresAt)}. Renove ou troque pelo novo no cofre.` }); else if (x.expiresAt && dias(hoje, x.expiresAt) <= 30) out.push({ id: `pv-${x.id}`, nivel: 'medio', titulo: `${x.name} vence em ${s(dias(hoje, x.expiresAt), 'dia', 'dias')}`, porque: 'Comece a renovação agora para não ficar sem.' }); }
  const semData = d.documents.filter((x) => !x.expiresAt && /contrato|alvara|licen|certifica|seguro/.test(sem(x.name))); if (semData.length) out.push({ id: 'sd', nivel: 'medio', titulo: 'Documento sem data de vencimento', porque: `${semData.slice(0, 2).map((x) => x.name).join(', ')}. Com a data, eu aviso 30 dias antes.` });
  for (const e of d.employees.filter((x) => x.active && /^\d{4}-\d{2}-\d{2}/.test(x.admission))) { const c = dias(e.admission, hoje);
    if (e.contract === 'CLT' && c >= 75 && c < 90) out.push({ id: `ex-${e.id}`, nivel: 'alto', titulo: `A experiência de ${e.name.split(' ')[0]} acaba em ${s(90 - c, 'dia', 'dias')}`, porque: 'O máximo são 90 dias. Decida antes, ou o contrato vira definitivo (CLT, art. 445).' });
    if (e.contract === 'Estágio' && c >= 690 && c <= 800) out.push({ id: `es-${e.id}`, nivel: 'alto', titulo: `O estágio de ${e.name.split(' ')[0]} chega a 2 anos`, porque: `O limite é ${br(soma(e.admission, 730))}. Depois disso vira vínculo de emprego (Lei 11.788/2008).` });
    if (e.contract === 'PJ' && /ponto|horario fixo|todo dia|segunda a sexta/.test(sem(e.notes ?? ''))) out.push({ id: `pj-${e.id}`, nivel: 'medio', titulo: `${e.name.split(' ')[0]} é PJ com horário fixo`, porque: 'Isso pode ser visto como emprego. Ajuste o contrato ou registre.' }); }
  return out;
}
const PROIBIDO: [RegExp, string][] = [[/boa aparencia/, 'boa aparência'], [/\b(ate|maximo|entre)\s+\d{2}\s*(anos)?\s*(e \d{2}\s*)?anos|\bjovem\b/, 'idade'], [/\b(sexo|somente|apenas|so)\s+(feminin|masculin|mulher|homem|homens|mulheres)/, 'sexo'], [/solteir|casad[oa]s?\b|sem filhos/, 'estado civil ou filhos'], [/evangelic|catolic|\bcrist[ao]\b/, 'religião'], [/teste de gravidez/, 'teste de gravidez']];
export const vagaProibida = (texto: string): string[] => { const t = sem(texto); return PROIBIDO.filter(([r]) => r.test(t)).map(([, n]) => n); };
export function radarSherlock(d: Dados, hoje: string): Aviso[] {
  const out: Aviso[] = [];
  for (const j of d.jobs.filter((x) => x.status !== 'encerrada')) { const p = vagaProibida(`${j.title} ${j.description} ${j.requirements}`); if (p.length) out.push({ id: `pr-${j.id}`, nivel: 'alto', titulo: `A vaga de ${j.title} tem exigência proibida`, porque: `Tire ${p.join(' e ')}. A lei não deixa escolher por isso e a empresa pode ser processada (Lei 9.029/1995 e CLT, art. 373-A).` });
    else if (j.status === 'aberta' && dias(j.createdAt, hoje) >= 10 && !d.candidates.some((c) => c.jobId === j.id)) out.push({ id: `vz-${j.id}`, nivel: 'medio', titulo: `${j.title}: ninguém em ${dias(j.createdAt, hoje)} dias`, porque: j.salary ? 'Divulgue de novo e peça indicação para a equipe.' : 'Vaga sem salário recebe menos gente. Coloque o valor e divulgue de novo.' }); }
  const par = d.candidates.filter((c) => c.stage === 'novo' && dias(c.createdAt, hoje) >= 3); if (par.length) out.push({ id: 'par', nivel: 'medio', titulo: `${s(par.length, 'candidato espera', 'candidatos esperam')} resposta`, porque: `${par.slice(0, 3).map((c) => c.name.split(' ')[0]).join(', ')}. Gente boa aceita outra vaga em poucos dias.` });
  const vis = new Map<string, Candidate>(); for (const c of d.candidates) { const k = `${c.jobId}|${(c.phone || '').replace(/\D/g, '').slice(-8) || sem(c.name)}`; if (vis.has(k)) out.push({ id: `cd-${c.id}`, nivel: 'medio', titulo: `${c.name} está duas vezes na mesma vaga`, porque: 'Apague um dos cadastros para não chamar a pessoa duas vezes.' }); else vis.set(k, c); }
  for (const e of d.employees.filter((x) => x.active && x.contract === 'CLT' && /^\d{4}-\d{2}-\d{2}/.test(x.admission))) { const c = dias(e.admission, hoje), anos = Math.floor(c / 365.25); if (anos >= 1) { const passou = c - Math.round(anos * 365.25); if (passou >= 270 && passou <= 364) out.push({ id: `fr-${e.id}`, nivel: 'medio', titulo: `Férias de ${e.name.split(' ')[0]}: o prazo está acabando`, porque: `Confira se já saiu de férias. Depois de ${br(soma(e.admission, Math.round((anos + 1) * 365.25)))}, paga em dobro (CLT, art. 137).` }); } if (/-/.test(e.admission) && c > 0 && e.admission.slice(5) === hoje.slice(5)) out.push({ id: `an-${e.id}`, nivel: 'bom', titulo: `${e.name.split(' ')[0]} completa ${s(Math.round(c / 365.25), 'ano', 'anos')} de casa hoje`, porque: 'Uma mensagem sua vale muito.' }); }
  return out;
}
const ORDEM = { alto: 0, medio: 1, bom: 2 };
export function radar(agente: string, d: Dados, hoje: string): Aviso[] {
  const f = ({ op: radarLex, finn: radarMilton, harvey: radarHarvey, sherlock: radarSherlock } as Record<string, typeof radarLex>)[agente];
  const v = new Set<string>(); return f ? f(d, hoje).filter((a) => !v.has(a.id) && v.add(a.id)).sort((a, b) => ORDEM[a.nivel] - ORDEM[b.nivel]) : [];
}
