import { Espera } from '../../components/Espera';
import { temNoPlano } from '../../agents/registry';
import { n } from '../../lib/nomes';
import { useEffect, useState } from 'react';
import { FileUp, Plus, Trash2, Sparkles, Wallet, TrendingUp, TrendingDown, PiggyBank, MessageCircle, CheckCircle2, AlertTriangle, Mic } from 'lucide-react';
import { falar } from '../../lib/voz';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { Transaction, TxCategory } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, MicButton } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Stat, Tabs, toast, confirmDialog } from '../../components/ui';
import { CashflowChart, HBars } from '../../components/Charts';
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, cashBalance, cashSeries, chargesSummary, extractTransactions, financialAdvice, monthTotals,
  toTransaction, ym, type ExtractedTx,
} from '../../services/finn';
import { takePendingCommand } from '../../services/command';
import { parseStatement, type StatementLine } from '../../lib/statement';
import { friendlyError } from '../../lib/ai';
import { cls, money, parseMoneyInput, waLink, plural } from '../../lib/util';
import { fmtShort, toYMD } from '../../lib/dates';

const REC_LABEL: Record<Transaction['recurrence'], string> = { unica: 'Única', mensal: 'Mensal', semanal: 'Semanal', anual: 'Anual' };

/** Importa o extrato do banco (OFX ou CSV): mostra tudo para conferir e ignora o que já foi importado. */
function StatementImport({ onDone }: { onDone: () => void }) {
  const transactions = useApp((s) => s.transactions);
  const { addTransactions, log } = useApp.getState();
  const [rows, setRows] = useState<(StatementLine & { keep: boolean; dup: boolean })[] | null>(null);
  const [fileName, setFileName] = useState('');
  const known = new Set(transactions.map((t) => t.importId).filter(Boolean));
  const read = async (f: File) => {
    try {
      const buf = await f.arrayBuffer();
      // bancos brasileiros às vezes exportam em Latin-1: tenta UTF-8 e cai para Windows-1252
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf);
      const lines = parseStatement(f.name, text);
      if (!lines.length) return toast.err('Não encontrei lançamentos neste arquivo.');
      setFileName(f.name);
      setRows(lines.map((l) => ({ ...l, dup: known.has(l.importId), keep: !known.has(l.importId) })));
    } catch (e) {
      toast.err(e instanceof Error ? e.message : 'Não consegui ler o arquivo.');
    }
  };
  const upd = (i: number, p: Partial<StatementLine & { keep: boolean }>) => setRows((r) => r && r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const save = () => {
    const chosen = (rows ?? []).filter((r) => r.keep && !r.dup);
    addTransactions(chosen.map((r) => ({ type: r.type, description: r.description, category: r.category, amount: r.amount, date: r.date, recurrence: 'unica' as const, status: 'pago' as const, source: 'extrato' as const, importId: r.importId })));
    log('finn', n(plural(`Milton importou ${chosen.length} lançamento(s) do extrato.`)), '#/agente/finn');
    toast.ok(plural(`${chosen.length} lançamento(s) importado(s).`));
    setRows(null);
    onDone();
  };
  const dups = rows?.filter((r) => r.dup).length ?? 0;
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><FileUp size={18} /> Importar extrato do banco</h3><span className="hint">OFX ou CSV</span></div>
      {!rows ? (
        <div className="col" style={{ gap: 12 }}>
          <p className="small text2">No app ou internet banking, procure <b>Extrato › Exportar</b> e baixe em <b>OFX</b> (Money) — ou CSV. Depois escolha o arquivo aqui. Você confere tudo antes de salvar, e o que já foi importado é ignorado.</p>
          <label className="btn agent" style={{ alignSelf: 'flex-start' }}><FileUp size={16} /> Escolher arquivo<input type="file" accept=".ofx,.csv,.txt,application/x-ofx,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>
        </div>
      ) : (
        <>
          <div className="banner info"><CheckCircle2 size={18} /> {plural(`${rows.length} lançamento(s)`)} em {fileName}.{dups ? n(` ${dups} já estavam no Milton e foram desmarcados.`) : ''} Confira as categorias e salve.</div>
          <div className="table-wrap mt12">
            <table className="table stack-mobile">
              <thead><tr><th /><th>Data</th><th>Descrição</th><th>Categoria</th><th className="right">Valor</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.importId + i} style={{ opacity: r.keep ? 1 : 0.45 }}>
                    <td data-label="" className="cell-check"><button className={cls('checkbox', r.keep && 'on')} disabled={r.dup} onClick={() => upd(i, { keep: !r.keep })} aria-label="Incluir">{r.keep && <CheckCircle2 size={14} />}</button></td>
                    <td data-label="Data">{fmtShort(r.date)}{r.dup && <div className="xsmall muted">já importado</div>}</td>
                    <td data-label="Descrição" className="cell-wide"><span className="small">{r.description}</span></td>
                    <td data-label="Categoria"><select className="select" style={{ height: 38 }} value={r.category} onChange={(e) => upd(i, { category: e.target.value as TxCategory })}>{(r.type === 'receita' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c}>{c}</option>)}</select></td>
                    <td data-label="Valor" className="right num" style={{ color: r.type === 'receita' ? 'var(--good)' : undefined, fontWeight: 600 }}>{r.type === 'receita' ? '+' : '−'} {money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row mt12" style={{ justifyContent: 'flex-end', gap: 8 }}><button className="btn ghost" onClick={() => setRows(null)}>Descartar</button><button className="btn agent" disabled={!rows.some((r) => r.keep && !r.dup)} onClick={save}>Salvar {rows.filter((r) => r.keep && !r.dup).length} lançamento(s)</button></div>
        </>
      )}
    </div>
  );
}

function ExplainByAudio({ onDone }: { onDone?: () => void }) {
  const addTransactions = useApp((s) => s.addTransactions);
  const log = useApp((s) => s.log);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<(ExtractedTx & { keep: boolean })[] | null>(null);

  const analyze = async (t = text) => {
    if (!t.trim()) return;
    setBusy(true);
    try {
      const r = await extractTransactions(t);
      if (!r.length) toast.info('Não encontrei valores. Fale o nome da despesa e quanto custa, ex.: "aluguel 3 mil todo mês dia 5".');
      setItems(r.map((x) => ({ ...x, keep: x.valor > 0 })));
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  useEffect(() => { const c = takePendingCommand('finn'); if (c) { setText(c); analyze(c); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    const ok = (items ?? []).filter((i) => i.keep && i.valor > 0);
    if (!ok.length) return toast.err('Nada selecionado com valor.');
    addTransactions(ok.map(toTransaction));
    log('finn', n(plural(`Milton registrou ${ok.length} lançamento(s) a partir do seu áudio.`)), '#/agente/finn');
    toast.ok(`${ok.length} lançamento(s) salvos.`);
    setItems(null);
    setText('');
    onDone?.();
  };
  const upd = (i: number, p: Partial<ExtractedTx & { keep: boolean }>) => setItems((list) => list!.map((x, k) => (k === i ? { ...x, ...p } : x)));

  return (
    <div className="card">
      <div className="card-title"><h3><Mic size={18} style={{ verticalAlign: -3 }} /> Explique suas despesas e receitas</h3></div>
      <div className="grid g2" style={{ alignItems: 'center' }}>
        <div className="col" style={{ alignItems: 'center', textAlign: 'center' }}>
          <MicButton onResult={(r) => { if (r.transcript) { setText(r.transcript); analyze(r.transcript); } }} label="Toque e fale cada despesa" />
          <p className="xsmall muted">Ex.: "Pago 3.500 de aluguel todo mês dia 5, 900 de luz, a contadora é 600 por mês e gastei 1.200 em material hoje."</p>
        </div>
        <div className="col">
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="…ou escreva aqui" />
          <button className="btn agent" disabled={busy || !text.trim()} onClick={() => analyze()}>{busy ? <Espera id="contas" segundos={12} texto="Organizando" curto /> : <><Sparkles size={16} />{n(" Milton, organiza isso")}</>}</button>
        </div>
      </div>
      {items && (
        <div className="mt16">
          <div className="banner info"><CheckCircle2 size={18} />{n(" Confira o que o Milton entendeu. Corrija o que precisar e salve — nada é lançado sem sua confirmação.")}</div>
          <div className="table-wrap mt12">
            <table className="table stack-mobile">
              <thead><tr><th /><th>Descrição</th><th>Tipo</th><th>Categoria</th><th>Recorrência</th><th>Dia</th><th>Situação</th><th className="right">Valor</th></tr></thead>
              <tbody>
                {items.map((x, i) => (
                  <tr key={i} style={{ opacity: x.keep ? 1 : 0.45 }}>
                    <td data-label="" className="cell-check"><button className={cls('checkbox', x.keep && 'on')} onClick={() => upd(i, { keep: !x.keep })} aria-label="Incluir">{x.keep && <CheckCircle2 size={14} />}</button></td>
                    <td data-label="Descrição" className="cell-wide"><input className="input" style={{ height: 38, minWidth: 160 }} value={x.descricao} onChange={(e) => upd(i, { descricao: e.target.value })} />{x.precisa_confirmar && <div className="xsmall" style={{ color: 'var(--warn)' }}><AlertTriangle size={11} /> confirme</div>}</td>
                    <td data-label="Tipo"><select className="select" style={{ height: 38 }} value={x.tipo} onChange={(e) => upd(i, { tipo: e.target.value as ExtractedTx['tipo'], categoria: e.target.value === 'receita' ? 'Vendas de serviços' : 'Outras despesas' })}><option value="despesa">Despesa</option><option value="receita">Receita</option></select></td>
                    <td data-label="Categoria"><select className="select" style={{ height: 38 }} value={x.categoria} onChange={(e) => upd(i, { categoria: e.target.value as TxCategory })}>{(x.tipo === 'receita' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c}>{c}</option>)}</select></td>
                    <td data-label="Recorrência"><select className="select" style={{ height: 38 }} value={x.recorrencia} onChange={(e) => upd(i, { recorrencia: e.target.value as Transaction['recurrence'] })}>{Object.entries(REC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                    <td data-label="Dia"><input className="input" style={{ height: 38, width: 64 }} inputMode="numeric" value={x.dia_vencimento ?? ''} onChange={(e) => upd(i, { dia_vencimento: e.target.value ? Math.min(31, Math.max(1, Number(e.target.value) || 1)) : null })} /></td>
                    <td data-label="Situação">{x.recorrencia === 'unica'
                      ? <button className={cls('chip', x.ja_pago === false ? 'warn' : 'good')} onClick={() => upd(i, { ja_pago: x.ja_pago === false })}>{x.ja_pago === false ? (x.tipo === 'receita' ? 'A receber' : 'A pagar') : (x.tipo === 'receita' ? 'Recebido' : 'Pago')}</button>
                      : <span className="xsmall muted">todo período</span>}</td>
                    <td data-label="Valor" className="right"><input className="input num" style={{ height: 38, width: 120, textAlign: 'right' }} inputMode="decimal" defaultValue={String(x.valor).replace('.', ',')} onBlur={(e) => upd(i, { valor: parseMoneyInput(e.target.value) })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row mt12" style={{ justifyContent: 'flex-end' }}><button className="btn ghost" onClick={() => setItems(null)}>Descartar</button><button className="btn agent" onClick={save}>Salvar {items.filter((i) => i.keep).length} lançamento(s)</button></div>
        </div>
      )}
    </div>
  );
}

function TxModal({ open, onClose, type }: { open: boolean; onClose: () => void; type: 'receita' | 'despesa' }) {
  const addTransactions = useApp((s) => s.addTransactions);
  const [f, setF] = useState({ description: '', category: '' as TxCategory | '', amount: '', date: toYMD(new Date()), recurrence: 'unica' as Transaction['recurrence'], status: 'pago' as Transaction['status'] });
  useEffect(() => { if (open) setF({ description: '', category: type === 'receita' ? 'Vendas de serviços' : 'Outras despesas', amount: '', date: toYMD(new Date()), recurrence: 'unica', status: 'pago' }); }, [open, type]);
  const value = parseMoneyInput(f.amount);
  const ok = f.description.trim() && value > 0 && f.category;
  return (
    <Modal open={open} onClose={onClose} agent="finn" title={type === 'receita' ? 'Nova receita' : 'Nova despesa'}
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!ok} onClick={() => { addTransactions([{ type, description: f.description.trim(), category: f.category as TxCategory, amount: value, date: f.date, recurrence: f.recurrence, status: f.status, source: 'manual' }]); toast.ok('Lançamento salvo.'); onClose(); }}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Descrição" className="span2"><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Valor (R$)"><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0,00" /></Field>
        <Field label="Categoria"><select className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as TxCategory })}>{(type === 'receita' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Data / vencimento"><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Recorrência"><select className="select" value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value as Transaction['recurrence'] })}>{Object.entries(REC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Situação"><select className="select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Transaction['status'] })}><option value="pago">{type === 'receita' ? 'Recebido' : 'Pago'}</option><option value="pendente">Pendente</option></select></Field>
      </div>
    </Modal>
  );
}

function ChargeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const addCharge = useApp((s) => s.addCharge);
  const [f, setF] = useState({ customer: '', phone: '', description: '', amount: '', due: toYMD(new Date()) });
  const value = parseMoneyInput(f.amount);
  return (
    <Modal open={open} onClose={onClose} agent="finn" title="Nova cobrança"
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!f.customer.trim() || !(value > 0)} onClick={() => { addCharge({ customer: f.customer.trim(), phone: f.phone, description: f.description.trim(), amount: value, due: f.due, status: 'aberta' }); toast.ok('Cobrança criada.'); setF({ customer: '', phone: '', description: '', amount: '', due: toYMD(new Date()) }); onClose(); }}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Cliente"><input className="input" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} /></Field>
        <Field label="WhatsApp"><input className="input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Referente a" className="span2"><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Valor (R$)"><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Vencimento"><input className="input" type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function FinnPage() {
  const [tab, setTab] = useState<'visao' | 'despesas' | 'receitas' | 'extrato' | 'cobrancas' | 'treinar'>(() => (sessionStorage.getItem('cvs-pending-command')?.includes('"agent":"finn"') ? 'despesas' : 'visao'));
  const transactions = useApp((s) => s.transactions);
  const charges = useApp((s) => s.charges);
  const company = useApp((s) => s.company);
  const openingBalance = useApp((s) => s.openingBalance);
  const { removeTransaction, updateTransaction, updateCharge, removeCharge, patch } = useApp.getState();
  const [modal, setModal] = useState<'receita' | 'despesa' | null>(null);
  const [chargeModal, setChargeModal] = useState(false);
  const [advice, setAdvice] = useState<string | null>(null);
  const [adviceBusy, setAdviceBusy] = useState(false);
  const now = new Date();
  const cur = monthTotals(ym(now), transactions);
  const series = cashSeries();
  const balance = cashBalance();
  const ch = chargesSummary();
  const today = toYMD(now);
  const cats = [...cur.byCat.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  useEffect(() => {
    charges.forEach((c) => { if (c.status === 'aberta' && c.due < today) updateCharge(c.id, { status: 'atrasada' }); });
  }, [charges, today, updateCharge]);

  const runAdvice = async () => {
    setAdviceBusy(true);
    try { const t = await financialAdvice(); setAdvice(t); void falar('finn', t, 'finn-advice', { auto: true }); } catch (e) { toast.err(friendlyError(e)); }
    setAdviceBusy(false);
  };

  const list = (type: 'receita' | 'despesa') => {
    const rows = transactions.filter((t) => t.type === type).sort((a, b) => b.date.localeCompare(a.date));
    return (
      <div className="card">
        <div className="card-title"><h3>{type === 'receita' ? 'Receitas' : 'Despesas'}</h3><button className="btn agent sm" onClick={() => setModal(type)}><Plus size={16} /> Adicionar</button></div>
        {!rows.length ? <Empty icon={<Wallet size={24} />} title="Nenhum lançamento" text={type === 'despesa' ? 'Explique suas despesas em áudio acima.' : temNoPlano('hamilton') ? n('Receitas também entram sozinhas quando o Hamilton emite notas em produção.') : 'Toque em Adicionar para lançar a primeira.'} /> : (
          <div className="list">
            {rows.map((t) => (
              <div key={t.id} className="list-item linha-larga">
                <div className="grow">
                  <div className="small bold ellipsis">{t.description}</div>
                  <div className="xsmall muted">{t.category} · {REC_LABEL[t.recurrence]}{t.recurrence === 'unica' ? ` · ${fmtShort(t.date)}` : ` · desde ${fmtShort(t.date)}`}{t.source === 'audio' ? ' · por áudio' : t.source === 'hamilton' ? n(' · via Hamilton') : t.source === 'extrato' ? ' · extrato' : ''}</div>
                </div>
                {t.recurrence === 'unica' && (
                  <button className={cls('chip', t.status === 'pago' ? 'good' : 'warn')} onClick={() => updateTransaction(t.id, { status: t.status === 'pago' ? 'pendente' : 'pago' })}>
                    {t.status === 'pago' ? (type === 'receita' ? 'Recebido' : 'Pago') : 'Pendente'}
                  </button>
                )}
                <b className="num small" style={{ color: type === 'receita' ? 'var(--good)' : undefined }}>{type === 'receita' ? '+' : '−'} {money(t.amount)}</b>
                <button className="icon-btn sm plain" onClick={async () => (await confirmDialog('Excluir lançamento?')) && removeTransaction(t.id)} aria-label="Excluir"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <AgentScope agent="finn" className="page">
      <AgentHero id="finn" stats={[
        { label: 'saldo em caixa', value: money(balance) },
        { label: 'lucro do mês', value: money(cur.profit) },
        { label: 'a receber atrasado', value: money(ch.overdueValue) },
      ]}>
        <button className="btn white" onClick={() => setTab('despesas')}><Mic size={18} /> Explicar despesas em áudio</button>
      </AgentHero>
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'visao', label: 'Visão geral' }, { id: 'despesas', label: 'Despesas' }, { id: 'receitas', label: 'Receitas' }, { id: 'extrato', label: 'Extrato' },
        { id: 'cobrancas', label: 'Cobranças', count: ch.overdueCount }, { id: 'treinar', label: 'Treinar por áudio' },
      ]} />
      <div className="mt16 stack">
        {tab === 'visao' && (
          <>
            {!transactions.length && <div className="banner info"><Mic size={18} /><span className="grow">{n("Comece mandando um áudio explicando cada despesa da empresa. O Milton organiza tudo sozinho.")}</span><button className="btn agent sm" onClick={() => setTab('despesas')}>Gravar agora</button></div>}
            <div className="grid g4">
              <Stat label="Saldo em caixa" icon={<PiggyBank size={15} />} value={money(balance)} delta={`Saldo inicial ${money(openingBalance)}`} />
              <Stat label="Receitas do mês" icon={<TrendingUp size={15} />} value={money(cur.income)} />
              <Stat label="Despesas do mês" icon={<TrendingDown size={15} />} value={money(cur.expense)} />
              <Stat label="Lucro do mês" value={money(cur.profit)} tone={cur.profit >= 0 ? 'good' : 'bad'} delta={cur.income ? `Margem ${Math.round((cur.profit / cur.income) * 100)}%` : '—'} />
            </div>
            <div className="grid g3">
              <div className="card span2">
                <div className="card-title"><h3>Fluxo de caixa e projeção</h3><span className="hint">* próximos 3 meses projetados</span></div>
                <CashflowChart data={series.map((s) => ({ label: s.label, a: s.income, b: s.expense, projected: s.projected }))} />
                <details className="mt8"><summary className="xsmall muted" style={{ cursor: 'pointer' }}>Ver em tabela</summary>
                  <div className="rola"><table className="table mt8"><thead><tr><th>Mês</th><th className="right">Receitas</th><th className="right">Despesas</th><th className="right">Resultado</th></tr></thead>
                    <tbody>{series.map((s) => <tr key={s.month}><td>{s.label}{s.projected ? ' (proj.)' : ''}</td><td className="right num">{money(s.income)}</td><td className="right num">{money(s.expense)}</td><td className="right num" style={{ color: s.profit < 0 ? 'var(--bad)' : undefined }}>{money(s.profit)}</td></tr>)}</tbody></table></div>
                </details>
              </div>
              <div className="card">
                <div className="card-title"><h3>Despesas por categoria</h3><span className="hint">este mês</span></div>
                {cats.length ? <HBars data={cats.slice(0, 7)} /> : <Empty icon={<Wallet size={22} />} title="Sem despesas no mês" />}
              </div>
            </div>
            <div className="card">
              <div className="card-title"><h3 className="row" style={{ gap: 6 }}>{n("O que o Milton recomenda")}{advice && <SpeakButton agent="finn" text={advice} id="finn-advice" />}</h3><button className="btn agent sm" onClick={runAdvice} disabled={adviceBusy}>{adviceBusy ? <Espera id="conselho" segundos={20} texto="Analisando" curto /> : <><Sparkles size={16} /> Analisar agora</>}</button></div>
              {advice ? <p className="small" style={{ whiteSpace: 'pre-line' }}>{advice}</p> : <p className="small muted">{n("Toque em \"Analisar agora\" para o Milton olhar seus números e dizer o que fazer esta semana.")}</p>}
            </div>
            <div className="card tight row between wrap">
              <span className="small text2">Saldo inicial do caixa (quanto havia na conta quando começou a usar o app)</span>
              <input key={openingBalance} className="input num" style={{ width: 180 }} inputMode="decimal" defaultValue={String(openingBalance).replace('.', ',')} onBlur={(e) => { const v = parseMoneyInput(e.target.value); if (v !== openingBalance) { patch({ openingBalance: v }); toast.ok('Saldo inicial atualizado.'); } }} />
            </div>
          </>
        )}
        {tab === 'despesas' && (<><ExplainByAudio />{list('despesa')}</>)}
        {tab === 'receitas' && list('receita')}
        {tab === 'extrato' && <StatementImport onDone={() => setTab('visao')} />}
        {tab === 'cobrancas' && (
          <div className="card">
            <div className="card-title"><h3>Cobranças</h3><button className="btn agent sm" onClick={() => setChargeModal(true)}><Plus size={16} /> Cobrança</button></div>
            <p className="small muted" style={{ marginTop: -6, marginBottom: 10 }}>Em aberto: {money(ch.openValue)} · Atrasado: {money(ch.overdueValue)}</p>
            {!charges.length ? <Empty icon={<Wallet size={24} />} title="Nenhuma cobrança" /> : (
              <div className="list">
                {charges.map((c) => {
                  const text = `Olá, ${c.customer.split(' ')[0]}! Tudo bem? Aqui é da ${company.tradeName || company.name}. Passando para lembrar do pagamento de ${money(c.amount)} referente a ${c.description || 'nossos serviços'}, com vencimento em ${fmtShort(c.due)}. Qualquer dúvida estou à disposição!`;
                  return (
                    <div key={c.id} className="list-item linha-larga">
                      <div className="grow"><div className="small bold">{c.customer}</div><div className="xsmall muted">{c.description} · vence {fmtShort(c.due)}</div></div>
                      <span className={cls('chip', c.status === 'paga' ? 'good' : c.status === 'atrasada' ? 'bad' : 'warn')}>{c.status === 'paga' ? 'Paga' : c.status === 'atrasada' ? 'Atrasada' : 'Em aberto'}</span>
                      <b className="num small">{money(c.amount)}</b>
                      {c.status !== 'paga' && c.phone && <a className="icon-btn sm" href={waLink(c.phone, text)} target="_blank" rel="noreferrer" title="Cobrar no WhatsApp"><MessageCircle size={14} /></a>}
                      {c.status !== 'paga' && <button className="btn soft sm" onClick={() => {
                        updateCharge(c.id, { status: 'paga' });
                        useApp.getState().addTransactions([{ type: 'receita', description: `${c.customer}${c.description ? ` — ${c.description}` : ''}`, category: 'Vendas de serviços', amount: c.amount, date: toYMD(new Date()), recurrence: 'unica', status: 'pago', source: 'manual' }]);
                        toast.ok(`Recebimento de ${money(c.amount)} lançado nas receitas.`);
                      }}>Recebi</button>}
                      <button className="icon-btn sm plain" onClick={async () => (await confirmDialog('Excluir cobrança?')) && removeCharge(c.id)} aria-label="Excluir"><Trash2 size={14} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {tab === 'treinar' && <AudioTrainer agent="finn" />}
      </div>
      <TxModal open={!!modal} type={modal ?? 'despesa'} onClose={() => setModal(null)} />
      <ChargeModal open={chargeModal} onClose={() => setChargeModal(false)} />
    </AgentScope>
  );
}
