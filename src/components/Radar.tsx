// O que o agente já viu sozinho: no máximo três avisos por vez, cada um com o que fazer.
import { useMemo, useState } from 'react';
import { AlertTriangle, Check, CircleAlert, ShieldAlert, Sparkles } from 'lucide-react';
import type { AgentId } from '../agents/registry';
import { radar, type Aviso, type Dados } from '../lib/radar';
import { baseDe, saberDoRamo } from '../lib/baseDoRamo';
import type { Golpe } from '../lib/golpes';
import { toYMD } from '../lib/dates';
import { cashBalance } from '../services/finn';
import { useApp } from '../store/store';
import { confirmDialog, toast } from './ui';

export function Radar({ id }: { id: AgentId }) {
  const s = useApp(), [todos, setTodos] = useState(false), hoje = toYMD(new Date());
  const avisos = useMemo(() => { try { return radar(id, { ...(s as unknown as Dados), saldo: cashBalance() }, hoje); } catch { return []; } }, [id, hoje, s.events, s.tasks, s.transactions, s.charges, s.documents, s.employees, s.jobs, s.candidates, s.company]); // eslint-disable-line react-hooks/exhaustive-deps
  const tem = { op: s.events.length + s.tasks.length, finn: s.transactions.length + s.charges.length, harvey: s.documents.length + s.employees.length, sherlock: s.jobs.length + s.employees.length }[id as 'op'] ?? 0;
  const dica = baseDe(s.company.segment) ? saberDoRamo(id, s.company.segment) : '';
  const fazer = async (a: Aviso) => { const f = a.faz!; if (f.tipo !== 'valor' && !(await confirmDialog(`${a.porque} Apagar?`))) return; const st = useApp.getState(); if (f.tipo === 'apagar-lancamento') st.removeTransaction(f.id); else if (f.tipo === 'apagar-tarefa') st.removeTask(f.id); else st.updateTransaction(f.id, { amount: f.valor }); toast.ok('Pronto, corrigido.'); };
  if (!tem && !dica) return null;
  const vis = todos ? avisos : avisos.slice(0, 3);
  return <section className="card rd" aria-label="O que eu já conferi">
    {tem > 0 && (vis.length ? <ul>{vis.map((a) => <li key={a.id} className={a.nivel}>{a.nivel === 'bom' ? <Sparkles size={20} aria-hidden /> : a.nivel === 'alto' ? <CircleAlert size={20} aria-hidden /> : <AlertTriangle size={20} aria-hidden />}<div><b>{a.titulo}</b><p>{a.porque}</p>{a.faz && <button className="btn soft sm" onClick={() => void fazer(a)}>{a.botao}</button>}</div></li>)}</ul> : <p className="rd-ok"><Check size={20} aria-hidden /> Conferi tudo. Nada errado por aqui.</p>)}
    {avisos.length > 3 && <button className="btn ghost sm rd-mais" onClick={() => setTodos(!todos)}>{todos ? 'Mostrar menos' : `Ver mais ${avisos.length - 3}`}</button>}
    {dica && <details className="rd-dica"><summary>O que eu sei sobre {s.company.segment.toLowerCase()}</summary><p>{dica}</p></details>}
  </section>;
}
export const AvisoGolpe = ({ g }: { g: Golpe }) => <div className="rd-golpe" role="alert"><ShieldAlert size={22} aria-hidden /><div><b>Parece golpe: {g.nome}</b><p>{g.faca}</p></div></div>;
