import { Espera } from '../../components/Espera';
import { n as nm } from '../../lib/nomes';
import { useEffect, useMemo, useState } from 'react';
import {
  Plus, Lock, ShieldCheck, Zap, Hand, FileText, AlertTriangle, CheckCircle2, XCircle, Clock, Printer, Pencil, Trash2, Users, Package, Receipt, Search, Lightbulb, ExternalLink, Download, Mail,
} from 'lucide-react';
import { falar } from '../../lib/voz';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { FiscalCustomer, FiscalService, HamiltonMode, Invoice, InvoiceStatus } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, CommandBar } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Tabs, toast, confirmDialog } from '../../components/ui';
import {
  canGoAutomatic, cancelInvoice, findCustomerByName, fiscalSummary, hasErrors, interpretCommand,
  invoiceForSale, processBatch, salesForPeriod, validateInvoice, baixarXml, explicarErro, enviarPorEmail, prontidaoFiscal,
} from '../../services/hamilton';
import { takePendingCommand } from '../../services/command';
import { getPapelNome, podeAlterar, podeEmitirNotas } from '../../services/connector';
import { friendlyError } from '../../lib/ai';
import { cls, downloadBlob, money, nowISO, onlyDigits, parseMoneyInput, plural } from '../../lib/util';
import { fmtDate, fmtShort, toYMD } from '../../lib/dates';
import { formatCEP, formatDocument, isValidCEP, isValidDocument, isValidEmail, UFS } from '../../lib/validators';

type Tab = 'emitir' | 'notas' | 'clientes' | 'servicos' | 'treinar';

const STATUS: Record<InvoiceStatus, { label: string; cls: string; icon: JSX.Element }> = {
  rascunho: { label: 'Rascunho', cls: '', icon: <FileText size={12} /> },
  aguardando_aprovacao: { label: 'Aguardando você', cls: 'warn', icon: <Clock size={12} /> },
  processando: { label: 'Transmitindo', cls: 'agent', icon: <span className="spinner" style={{ width: 10, height: 10, borderWidth: 2 }} /> },
  autorizada: { label: 'Autorizada', cls: 'good', icon: <CheckCircle2 size={12} /> },
  rejeitada: { label: 'Rejeitada', cls: 'bad', icon: <XCircle size={12} /> },
  cancelada: { label: 'Cancelada', cls: '', icon: <XCircle size={12} /> },
};

export function StatusChip({ s, issues, simulada }: { s: InvoiceStatus; issues?: Invoice['issues']; simulada?: boolean }) {
  const st = STATUS[s];
  if (s === 'rascunho' && issues && hasErrors(issues)) return <span className="chip bad"><AlertTriangle size={12} />Corrigir</span>;
  if (s === 'autorizada' && simulada) return <span className="chip warn" title="Não foi enviada à prefeitura"><AlertTriangle size={12} />Simulação</span>;
  return <span className={cls('chip', st.cls)}>{st.icon}{st.label}</span>;
}

// ------------------------------------------------------------------ modos
function ModePanel() {
  const h = useApp((s) => s.hamilton);
  const company = useApp((s) => s.company);
  const setHamilton = useApp((s) => s.setHamilton);
  const unlocked = canGoAutomatic();
  const modes: { id: HamiltonMode; name: string; desc: string; icon: JSX.Element }[] = [
    { id: 'manual', name: 'Manual', desc: 'Você aprova nota por nota.', icon: <Hand size={18} /> },
    { id: 'supervisionado', name: 'Supervisionado', desc: 'Você aprova o lote inteiro com um toque.', icon: <ShieldCheck size={18} /> },
    { id: 'automatico', name: 'Automático', desc: nm('Hamilton emite sozinho, sem aprovação.'), icon: <Zap size={18} /> },
  ];
  const pct = Math.min(100, (h.approvedCount / Math.max(1, h.approvalsRequired)) * 100);
  return (
    <div className="card">
      <div className="card-title"><h3>{nm("Como o Hamilton trabalha")}</h3><span className={cls('chip', h.environment === 'producao' ? 'bad' : 'warn')}>{h.environment === 'producao' ? 'Produção — com valor fiscal' : 'Homologação — testes'}</span></div>
      <div className="grid g3">
        {modes.map((m) => {
          const locked = m.id === 'automatico' && !unlocked;
          const active = h.mode === m.id;
          return (
            <button
              key={m.id}
              disabled={locked}
              onClick={() => { setHamilton({ mode: m.id }); toast.ok(`Modo ${m.name} ativado.`); }}
              className="card tight flat"
              style={{ textAlign: 'left', cursor: locked ? 'not-allowed' : 'pointer', borderColor: active ? 'var(--agent)' : undefined, background: active ? 'var(--agent-soft)' : undefined, opacity: locked ? 0.6 : 1, boxShadow: active ? '0 0 0 3px color-mix(in srgb, var(--agent) 18%, transparent)' : undefined }}
            >
              <div className="row between"><span className="row bold" style={{ gap: 8, color: active ? 'var(--agent)' : undefined }}>{m.icon}{m.name}</span>{locked && <Lock size={15} color="var(--muted)" />}</div>
              <p className="xsmall text2 mt8">{m.desc}</p>
            </button>
          );
        })}
      </div>
      <div className="mt16">
        <div className="row between small"><span className="text2">Confiança: notas aprovadas por você e autorizadas</span><b className="num" style={{ whiteSpace: 'nowrap' }}>{h.approvedCount} / {h.approvalsRequired}</b></div>
        <div className="progress mt8"><i style={{ width: `${pct}%` }} /></div>
        <p className="xsmall muted mt8">{unlocked ? 'Modo automático liberado. Você pode voltar ao manual quando quiser.' : plural(`Aprove mais ${h.approvalsRequired - h.approvedCount} nota(s) `) + `para liberar o modo automático. Faça os testes em homologação.`}</p>
      </div>
      <div className="divider" />
      <div className="row between wrap" style={{ gap: 10 }}>
        <div className="small text2">Ambiente de emissão</div>
        <div className="tabs">
          <button className={cls('tab', h.environment === 'homologacao' && 'active')} onClick={() => setHamilton({ environment: 'homologacao' })}>Homologação (teste)</button>
          <button
            className={cls('tab', h.environment === 'producao' && 'active')}
            onClick={async () => {
              if (h.provider === 'simulador') return toast.err('Conecte um emissor de NFS-e em Conexões antes de emitir com valor fiscal.');
              if (!company.cnpj) return toast.err('Cadastre o CNPJ da empresa em Ajustes.');
              if (await confirmDialog('Em produção as notas têm VALOR FISCAL e vão para a prefeitura. Confirmar a mudança?', { okLabel: 'Ir para produção' })) setHamilton({ environment: 'producao' });
            }}
          >Produção</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ nota: visualizar
function InvoiceView({ inv, onClose }: { inv: Invoice | null; onClose: () => void }) {
  const company = useApp((s) => s.company);
  const customers = useApp((s) => s.customers);
  const services = useApp((s) => s.services);
  const live = useApp((s) => s.invoices.find((i) => i.id === inv?.id)) ?? inv;
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [emailPara, setEmailPara] = useState<string | null>(null);
  if (!live) return null;
  const c = customers.find((x) => x.id === live.customerId);
  const s = services.find((x) => x.id === live.serviceId);
  const issues = live.status === 'rascunho' || live.status === 'rejeitada' ? validateInvoice(live) : live.issues;
  return (
    <Modal open={!!inv} onClose={onClose} wide agent="hamilton" title={live.number ? `NFS-e nº ${live.number}` : 'Nota fiscal'}
      footer={
        <>
          {live.status === 'autorizada' && !live.simulada && podeEmitirNotas() && <button className="btn danger" onClick={() => setCancelling(true)}>Cancelar nota</button>}
          {live.status === 'autorizada' && <button className="btn ghost" onClick={() => window.print()} title="Resumo para conferência; o documento oficial é o PDF (DANFSe) do emissor"><Printer size={16} /> Imprimir resumo</button>}
          {(live.status === 'rascunho' || live.status === 'rejeitada') && podeEmitirNotas() && (
            <button className="btn agent" disabled={busy || hasErrors(issues)} onClick={async () => {
              setBusy(true);
              const r = await processBatch([live.id]);
              setBusy(false);
              toast.ok(r.emitted ? 'Nota autorizada!' : r.awaiting ? 'Enviada para sua aprovação.' : 'Verifique os erros.');
            }}>{busy ? <Espera id="nota" segundos={20} texto="Emitindo" curto /> : <><Receipt size={16} /> Emitir</>}</button>
          )}
        </>
      }>
      <div className="col" style={{ gap: 14 }}>
        <div className="row wrap" style={{ gap: 8 }}><StatusChip s={live.status} issues={issues} simulada={live.simulada} />{live.rejectionReason && <span className="small" style={{ color: 'var(--bad)' }}>{live.rejectionReason}</span>}</div>
        {live.rejectionReason && <div className="banner" style={{ padding: '8px 12px' }}><Lightbulb size={16} /><span className="small grow"><b>O que fazer:</b> {explicarErro(live.rejectionReason)}</span></div>}
        {live.simulada && <div className="banner bad" style={{ padding: '8px 12px' }}><AlertTriangle size={16} /><span className="small grow">Esta nota é uma <b>simulação</b>: não foi enviada à prefeitura e não tem valor fiscal. Para emitir de verdade, conecte o emissor em Conexões › Emissor de notas fiscais.</span></div>}
        {live.status === 'autorizada' && !live.simulada && (
          <div className="row wrap" style={{ gap: 8 }}>
            {live.danfseUrl ? <a className="btn soft sm" href={live.danfseUrl} target="_blank" rel="noreferrer"><FileText size={14} /> PDF oficial (DANFSe)</a> : <span className="xsmall muted">O emissor ainda não devolveu o PDF oficial.</span>}
            {live.portalUrl && <a className="btn ghost sm" href={live.portalUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Ver no portal nacional</a>}
            {podeAlterar() && emailPara === null && <button className="btn ghost sm" onClick={() => setEmailPara(customers.find((x) => x.id === live.customerId)?.email ?? '')}><Mail size={14} /> Enviar por e-mail</button>}
            {live.temXml && <button className="btn ghost sm" onClick={async () => { const r = await baixarXml(live); if (r.ok && r.blob) downloadBlob(r.blob, `nfse-${live.number}.xml`); else toast.err(r.message); }}><Download size={14} /> XML</button>}
          </div>
        )}
        {issues.length > 0 && live.status !== 'autorizada' && (
          <div className="col" style={{ gap: 6 }}>
            {issues.map((i, k) => (
              <div key={k} className={cls('banner', i.level === 'erro' ? 'bad' : '')} style={{ padding: '8px 12px' }}>
                <AlertTriangle size={16} /><span className="small grow">{i.message}</span>
                {i.field === 'duplicidade' && (
                  <button className="btn ghost sm" onClick={async () => {
                    if (!(await confirmDialog('Confirma que é OUTRO atendimento (não é a mesma nota repetida)?', { okLabel: 'Sim, é outro atendimento' }))) return;
                    useApp.getState().upsertInvoice({ ...live, allowDuplicate: true, history: [...live.history, { at: nowISO(), text: 'Você confirmou que não é duplicada.' }] });
                  }}>Não é duplicada</button>
                )}
              </div>
            ))}
          </div>
        )}
        {emailPara !== null && (
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input grow" style={{ minWidth: 220 }} value={emailPara} onChange={(e) => setEmailPara(e.target.value)} placeholder="email@cliente.com (separe vários por vírgula)" aria-label="E-mails" />
            <button className="btn soft sm" disabled={busy} onClick={async () => { setBusy(true); const r = await enviarPorEmail(live, emailPara.split(',')); setBusy(false); if (r.ok) { toast.ok(r.message); setEmailPara(null); } else toast.err(r.message); }}><Mail size={14} /> Enviar</button>
            <button className="btn ghost sm" onClick={() => setEmailPara(null)}>Cancelar</button>
          </div>
        )}
        <div className="doc-preview print-area">
          <div className="head">
            <div>
              <b style={{ fontSize: 15 }}>DANFSe — Documento Auxiliar da NFS-e</b>
              <div className="lbl" style={{ marginTop: 4 }}>{company.city}/{company.uf}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="lbl">Número</div><b>{live.number ?? '—'}</b>
              <div className="lbl" style={{ marginTop: 4 }}>Competência</div><div>{fmtShort(live.competence)}/{live.competence.slice(0, 4)}</div>
            </div>
          </div>
          {live.environment === 'homologacao' && <div className="watermark" style={{ marginBottom: 10 }}>AMBIENTE DE HOMOLOGAÇÃO — SEM VALOR FISCAL</div>}
          {live.status === 'cancelada' && <div className="watermark" style={{ marginBottom: 10 }}>NOTA CANCELADA</div>}
          {live.simulada && <div className="watermark" style={{ marginBottom: 10 }}>SIMULAÇÃO — NÃO FOI ENVIADA À PREFEITURA</div>}
          <div className="lbl" style={{ marginBottom: 8 }}>Resumo para conferência — o documento oficial é o DANFSe do emissor.</div>
          <div className="box"><div className="lbl">Prestador</div><b>{company.name || company.tradeName}</b><div>CNPJ {formatDocument(company.cnpj)} · IM {company.inscricaoMunicipal || '—'}</div><div>{company.address}</div></div>
          <div className="box"><div className="lbl">Tomador</div><b>{c?.name}</b><div>{c ? `${c.document.length === 11 ? 'CPF' : 'CNPJ'} ${formatDocument(c.document)}` : ''}{c?.email ? ` · ${c.email}` : ''}</div><div>{c?.street ? `${c.street}, ${c.number} — ${c.district}, ${c.city}/${c.uf} · CEP ${formatCEP(c.cep)}` : ''}</div></div>
          <div className="box"><div className="lbl">Serviço</div><b>{s?.name}</b><div>Cód. tributação nacional {s?.nationalCode} · LC 116 item {s?.lc116Item}{s?.cnae ? ` · CNAE ${s.cnae}` : ''}</div><p style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{live.description}</p></div>
          <div className="box">
            <div className="grid g3" style={{ gap: 8 }}>
              <div><div className="lbl">Valor do serviço</div><b>{money(live.amount)}</b></div>
              <div><div className="lbl">Deduções</div>{money(live.deductions)}</div>
              <div><div className="lbl">ISS {live.issRate}%{live.issWithheld ? ' (retido)' : ''}</div>{money(live.issValue)}</div>
              {(live.cbsValue > 0 || live.ibsValue > 0) && <><div><div className="lbl">CBS (informativo)</div>{money(live.cbsValue)}</div><div><div className="lbl">IBS (informativo)</div>{money(live.ibsValue)}</div></>}
              <div><div className="lbl">Valor líquido</div><b>{money(live.amount - (live.issWithheld ? live.issValue : 0))}</b></div>
            </div>
          </div>
          {live.accessKey && <div className="box"><div className="lbl">Chave de acesso</div><div className="code" style={{ border: 0, padding: 0, background: 'none' }}>{live.accessKey}</div><div className="lbl" style={{ marginTop: 6 }}>Código de verificação</div><b>{live.verificationCode}</b></div>}
        </div>
        <div>
          <div className="small bold">Histórico</div>
          <div className="timeline mt8">
            {live.history.slice().reverse().map((h, i) => (
              <div key={i} className="t-item" style={{ padding: '4px 0' }}><span className="t-dot" style={{ background: 'var(--agent)', width: 8, height: 8 }} /><div className="small"><span className="muted xsmall">{new Date(h.at).toLocaleString('pt-BR')}</span> — {h.text}</div></div>
            ))}
          </div>
        </div>
        {cancelling && (
          <div className="card flat tight">
            <Field label="Justificativa do cancelamento" help="Mínimo de 15 caracteres. Ex.: serviço não prestado, valor emitido errado."><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="row mt12"><button className="btn danger" disabled={busy} onClick={async () => { setBusy(true); const r = await cancelInvoice(live.id, reason); setBusy(false); if (r.ok) { toast.ok(r.message); setCancelling(false); } else toast.err(r.message); }}>Confirmar cancelamento</button><button className="btn ghost" onClick={() => setCancelling(false)}>Voltar</button></div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ nova venda / nota avulsa
function SaleModal({ open, onClose, prefill }: { open: boolean; onClose: () => void; prefill?: { customerId?: string; amount?: number; customerName?: string } }) {
  const customers = useApp((s) => s.customers);
  const services = useApp((s) => s.services);
  const addSale = useApp((s) => s.addSale);
  const [customerId, setCustomerId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(toYMD(new Date()));
  const [description, setDescription] = useState('');
  const [newCustomer, setNewCustomer] = useState(false);
  useEffect(() => {
    if (!open) return;
    setCustomerId(prefill?.customerId ?? customers[0]?.id ?? '');
    setServiceId(services[0]?.id ?? '');
    setAmount(prefill?.amount ? String(prefill.amount).replace('.', ',') : services[0] ? String(services[0].defaultValue).replace('.', ',') : '');
    setDate(toYMD(new Date()));
    setDescription(services[0]?.description ?? '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const svc = services.find((s) => s.id === serviceId);
  const value = parseMoneyInput(amount);
  const ok = customerId && serviceId && value > 0 && description.trim().length >= 10 && date <= toYMD(new Date());
  return (
    <>
      <Modal open={open && !newCustomer} onClose={onClose} agent="hamilton" title="Nova venda para faturar"
        footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!ok} onClick={() => { addSale({ customerId, serviceId, amount: value, date, description: description.trim() }); toast.ok(nm('Venda registrada. Hamilton vai faturar.')); onClose(); }}>Salvar venda</button></>}>
        {!services.length ? <div className="banner">Cadastre pelo menos um serviço na aba Serviços.</div> : (
          <div className="grid g2">
            <Field label="Cliente (tomador)" className="span2" help={prefill?.customerName && !prefill.customerId ? `"${prefill.customerName}" não está cadastrado — cadastre para continuar.` : undefined}>
              <div className="row">
                <select className="select grow" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">Selecione…</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name} — {formatDocument(c.document)}</option>)}
                </select>
                <button type="button" className="icon-btn" onClick={() => setNewCustomer(true)} aria-label="Novo cliente"><Plus size={18} /></button>
              </div>
            </Field>
            <Field label="Serviço">
              <select className="select" value={serviceId} onChange={(e) => { setServiceId(e.target.value); const s = services.find((x) => x.id === e.target.value); if (s) { setAmount(String(s.defaultValue).replace('.', ',')); setDescription(s.description); } }}>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Valor (R$)" error={amount && !(value > 0) ? 'Valor inválido' : null} help={value > 0 && svc ? `ISS ${svc.issRate}% = ${money((value * svc.issRate) / 100)}` : undefined}>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
            </Field>
            <Field label="Data do serviço" error={date > toYMD(new Date()) ? 'Não pode ser no futuro' : null}><input className="input" type="date" value={date} max={toYMD(new Date())} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Descrição na nota" className="span2" error={description && description.trim().length < 10 ? 'Mínimo 10 caracteres' : null}><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          </div>
        )}
      </Modal>
      <CustomerModal open={newCustomer} initial={prefill?.customerName ? { name: prefill.customerName } as FiscalCustomer : undefined} onClose={(id) => { setNewCustomer(false); if (id) setCustomerId(id); }} />
    </>
  );
}

// ------------------------------------------------------------------ cliente
export function CustomerModal({ open, onClose, initial }: { open: boolean; onClose: (createdId?: string) => void; initial?: FiscalCustomer }) {
  const addCustomer = useApp((s) => s.addCustomer);
  const updateCustomer = useApp((s) => s.updateCustomer);
  const empty = { name: '', document: '', email: '', cep: '', street: '', number: '', district: '', city: '', uf: '', ibgeCode: '' };
  const [f, setF] = useState(empty);
  const [cepBusy, setCepBusy] = useState(false);
  useEffect(() => { if (open) setF({ ...empty, ...(initial || {}) }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const docOk = isValidDocument(f.document);
  const emailOk = !f.email || isValidEmail(f.email);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const lookupCep = async () => {
    if (!isValidCEP(f.cep)) return;
    setCepBusy(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${onlyDigits(f.cep)}/json/`);
      const d = await r.json();
      if (d.erro) toast.err('CEP não encontrado.');
      else setF((p) => ({ ...p, street: d.logradouro || p.street, district: d.bairro || p.district, city: d.localidade, uf: d.uf, ibgeCode: d.ibge }));
    } catch { toast.err('Não consegui consultar o CEP agora. Preencha manualmente.'); }
    setCepBusy(false);
  };
  const ok = f.name.trim().length >= 3 && docOk && emailOk;
  const save = () => {
    const data = { ...f, document: onlyDigits(f.document), cep: onlyDigits(f.cep), name: f.name.trim(), email: f.email.trim() };
    if (initial?.id) { updateCustomer(initial.id, data); onClose(); }
    else onClose(addCustomer(data));
    toast.ok('Cliente salvo.');
  };
  return (
    <Modal open={open} onClose={() => onClose()} agent="hamilton" title={initial?.id ? 'Editar cliente' : 'Novo cliente (tomador)'}
      footer={<><button className="btn ghost" onClick={() => onClose()}>Cancelar</button><button className="btn agent" disabled={!ok} onClick={save}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Nome / Razão social" className="span2"><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="CPF ou CNPJ" error={f.document && !docOk ? 'Documento inválido — confira os números' : null} help={docOk ? '✓ Documento válido' : undefined}>
          <input className={cls('input', f.document && !docOk && 'invalid')} inputMode="numeric" value={f.document} onChange={set('document')} onBlur={() => docOk && setF({ ...f, document: formatDocument(f.document) })} />
        </Field>
        <Field label="E-mail (para enviar a nota)" error={!emailOk ? 'E-mail inválido' : null}><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="CEP" help={cepBusy ? 'Buscando…' : 'Preenche o endereço sozinho'}><input className="input" inputMode="numeric" value={f.cep} onChange={set('cep')} onBlur={lookupCep} /></Field>
        <Field label="Número"><input className="input" value={f.number} onChange={set('number')} /></Field>
        <Field label="Rua" className="span2"><input className="input" value={f.street} onChange={set('street')} /></Field>
        <Field label="Bairro"><input className="input" value={f.district} onChange={set('district')} /></Field>
        <Field label="Cidade / UF">
          <div className="row"><input className="input grow" value={f.city} onChange={set('city')} /><select className="select" style={{ width: 90 }} value={f.uf} onChange={set('uf')}><option value="" />{UFS.map((u) => <option key={u}>{u}</option>)}</select></div>
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ serviço
function ServiceModal({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: FiscalService }) {
  const addService = useApp((s) => s.addService);
  const updateService = useApp((s) => s.updateService);
  const regime = useApp((s) => s.company.regime);
  const empty = { name: '', nationalCode: '', lc116Item: '', cnae: '', issRate: '2', description: '', defaultValue: '' };
  const [f, setF] = useState(empty);
  useEffect(() => { if (open) setF(initial ? { ...initial, issRate: String(initial.issRate), defaultValue: String(initial.defaultValue).replace('.', ',') } : empty); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const rate = Number(f.issRate.replace(',', '.'));
  const codeOk = /^\d{6}$/.test(onlyDigits(f.nationalCode));
  const itemOk = /^\d{1,2}\.\d{2}$/.test(f.lc116Item.trim());
  const rateOk = regime === 'mei' || (rate >= 2 && rate <= 5);
  const ok = f.name.trim() && codeOk && itemOk && rateOk && f.description.trim().length >= 10;
  const save = () => {
    const data = { name: f.name.trim(), nationalCode: onlyDigits(f.nationalCode), lc116Item: f.lc116Item.trim(), cnae: onlyDigits(f.cnae), issRate: rate || 0, description: f.description.trim(), defaultValue: parseMoneyInput(f.defaultValue) };
    if (initial) updateService(initial.id, data); else addService(data);
    toast.ok('Serviço salvo.');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} agent="hamilton" title={initial ? 'Editar serviço' : 'Novo serviço'}
      footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!ok} onClick={save}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Nome do serviço" className="span2"><input className="input" value={f.name} onChange={set('name')} placeholder="Ex.: Consulta de avaliação" /></Field>
        <Field label="Item da LC 116" error={f.lc116Item && !itemOk ? 'Formato 4.12' : null} help="Seu contador informa. Ex.: 4.12 (odontologia)"><input className="input" value={f.lc116Item} onChange={set('lc116Item')} placeholder="4.12" /></Field>
        <Field label="Código de tributação nacional" error={f.nationalCode && !codeOk ? '6 dígitos' : null} help="cTribNac. Ex.: 041201"><input className="input" inputMode="numeric" value={f.nationalCode} onChange={set('nationalCode')} placeholder="041201" /></Field>
        <Field label="CNAE (opcional)" help="7 dígitos"><input className="input" inputMode="numeric" value={f.cnae} onChange={set('cnae')} /></Field>
        <Field label="Alíquota de ISS (%)" error={!rateOk ? 'Deve estar entre 2% e 5% (LC 116)' : null} help={regime === 'mei' ? 'MEI: ISS já está no DAS' : undefined}><input className="input" inputMode="decimal" value={f.issRate} onChange={set('issRate')} /></Field>
        <Field label="Valor padrão (R$)"><input className="input" inputMode="decimal" value={f.defaultValue} onChange={set('defaultValue')} /></Field>
        <Field label="Descrição padrão na nota" className="span2" error={f.description && f.description.trim().length < 10 ? 'Mínimo 10 caracteres' : null}><textarea className="textarea" value={f.description} onChange={set('description')} /></Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ página
function Prontidao() {
  useApp((s) => s.invoices.length + s.services.length + (s.integrations.connector.info?.checkedAt ?? '') + s.company.cnpj + s.hamilton.environment);
  const itens = prontidaoFiscal();
  const faltam = itens.filter((i) => !i.ok).length;
  const [aberto, setAberto] = useState(faltam > 0);
  return (
    <div className={cls('card', 'prontidao', faltam ? '' : 'ok')} style={{ marginBottom: 12 }}>
      <button type="button" className="row prontidao-topo" onClick={() => setAberto((x) => !x)} aria-expanded={aberto}>
        {faltam ? <AlertTriangle size={18} color="#b45309" /> : <ShieldCheck size={18} color="var(--good)" />}
        <b className="grow">{faltam ? `Para emitir notas de verdade faltam ${faltam} ite${faltam > 1 ? 'ns' : 'm'}` : 'Pronto para emitir notas de verdade'}</b>
        <span className="xsmall muted">{aberto ? 'fechar' : 'ver'}</span>
      </button>
      {aberto && (
        <ul className="prontidao-lista">
          {itens.map((i) => <li key={i.texto} className={i.ok ? 'ok' : ''}>{i.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}<span className="grow">{i.texto}{!i.ok && i.ajuda ? <span className="muted"> — {i.ajuda}</span> : null}</span>{!i.ok && i.link && <a className="xsmall" href={i.link}>abrir</a>}</li>)}
        </ul>
      )}
    </div>
  );
}

export function HamiltonPage() {
  const [tab, setTab] = useState<Tab>('emitir');
  const sales = useApp((s) => s.sales);
  const invoices = useApp((s) => s.invoices);
  const customers = useApp((s) => s.customers);
  const services = useApp((s) => s.services);
  const company = useApp((s) => s.company);
  const mode = useApp((s) => s.hamilton.mode);
  const removeSale = useApp((s) => s.removeSale);
  const removeCustomer = useApp((s) => s.removeCustomer);
  const removeService = useApp((s) => s.removeService);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [view, setView] = useState<Invoice | null>(null);
  const [saleModal, setSaleModal] = useState<{ open: boolean; prefill?: { customerId?: string; amount?: number; customerName?: string } }>({ open: false });
  const [custModal, setCustModal] = useState<{ open: boolean; initial?: FiscalCustomer }>({ open: false });
  const [svcModal, setSvcModal] = useState<{ open: boolean; initial?: FiscalService }>({ open: false });
  const [filter, setFilter] = useState('');
  const [fStatus, setFStatus] = useState<'' | InvoiceStatus | 'simulada' | 'corrigir'>('');
  const [fPeriodo, setFPeriodo] = useState<'' | 'mes' | 'mes_passado' | 'ano'>('');
  useApp((s) => s.hamilton.approvedCount);
  const summary = fiscalSummary();

  const pendingSales = useMemo(() => salesForPeriod('todas'), [sales, invoices]); // eslint-disable-line react-hooks/exhaustive-deps
  const companyReady = company.cnpj && company.ibgeCode && company.city;

  const runBatch = async (saleIds: string[]) => {
    if (!saleIds.length) return toast.info('Nenhuma venda pendente nesse período.');
    setBusy(true);
    setProgress('Preparando e validando as notas…');
    try {
      const invs = saleIds.map((id) => invoiceForSale(sales.find((s) => s.id === id)!));
      const r = await processBatch(invs.map((i) => i.id), { onProgress: (d, t) => setProgress(`Transmitindo ${d} de ${t}…`) });
      const parts: string[] = [];
      if (r.emitted) parts.push(`${r.emitted} autorizada(s)`);
      if (r.awaiting) parts.push(`${r.awaiting} aguardando sua aprovação`);
      if (r.rejected) parts.push(`${r.rejected} rejeitada(s)`);
      if (r.blocked) parts.push(`${r.blocked} com dados para corrigir`);
      (r.blocked || r.rejected ? toast.err : toast.ok)(nm(`Hamilton: ${parts.join(', ') || 'nada a fazer'}.`));
      setSelected(new Set());
      if (r.blocked || r.rejected) setTab('notas');
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const onCommand = async (text: string) => {
    setBusy(true);
    setAnswer(null);
    try {
      const cmd = await interpretCommand(text);
      setAnswer(cmd.resposta);
      if (cmd.acao !== 'consultar') void falar('hamilton', cmd.resposta, `ham-${Date.now()}`, { auto: true });
      if (cmd.acao === 'emitir_lote') {
        const list = salesForPeriod(cmd.periodo, cmd.cliente);
        setBusy(false);
        await runBatch(list.map((s) => s.id));
      } else if (cmd.acao === 'emitir_avulsa' && cmd.avulsa) {
        const c = findCustomerByName(cmd.avulsa.tomador_nome);
        setSaleModal({ open: true, prefill: { customerId: c?.id, amount: cmd.avulsa.valor, customerName: cmd.avulsa.tomador_nome } });
      } else if (cmd.acao === 'consultar') {
        const txt = `${cmd.resposta}\nEste mês: ${plural(`${summary.monthCount} nota(s) autorizada(s)`)}, ${money(summary.monthValue)}. Pendentes para faturar: ${pendingSales.length}. Aguardando aprovação: ${summary.awaiting}.`;
        setAnswer(txt);
        void falar('hamilton', txt.replace(/\(s\)/g, 's'), `ham-${Date.now()}`, { auto: true });
      }
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const cmd = takePendingCommand('hamilton');
    if (cmd) onCommand(cmd);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => { const n = new Set(selected); n.has(id) ? n.delete(id) : n.add(id); setSelected(n); };
  const hojeYmd = toYMD(new Date());
  const mesPassado = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return toYMD(d).slice(0, 7); })();
  const filteredInvoices = invoices.filter((i) => {
    if (fStatus === 'simulada' ? !i.simulada : fStatus === 'corrigir' ? !(i.status === 'rejeitada' || (i.status === 'rascunho' && hasErrors(i.issues))) : fStatus && (i.status !== fStatus || (fStatus === 'autorizada' && i.simulada))) return false;
    if (fPeriodo === 'mes' && !i.competence.startsWith(hojeYmd.slice(0, 7))) return false;
    if (fPeriodo === 'mes_passado' && !i.competence.startsWith(mesPassado)) return false;
    if (fPeriodo === 'ano' && !i.competence.startsWith(hojeYmd.slice(0, 4))) return false;
    if (!filter) return true;
    const c = customers.find((x) => x.id === i.customerId);
    return `${c?.name} ${c?.document} ${i.number} ${i.description}`.toLowerCase().includes(filter.toLowerCase());
  });

  return (
    <AgentScope agent="hamilton" className="page">
      <AgentHero id="hamilton" stats={[
        { label: 'notas hoje', value: summary.today },
        { label: 'faturado no mês', value: money(summary.monthValue) },
        { label: 'aguardando você', value: summary.awaiting },
        { label: 'para corrigir', value: summary.blocked + summary.rejected },
      ]} />

      {!companyReady && (
        <a href="#/ajustes" className="banner bad" style={{ textDecoration: 'none', marginBottom: 16 }}>
          <AlertTriangle size={18} /><span className="grow">Para emitir notas, complete os dados fiscais da empresa (CNPJ, cidade e código IBGE) em Ajustes.</span>
        </a>
      )}

      <Tabs value={tab} onChange={setTab} items={[
        { id: 'emitir', label: 'Emitir', count: pendingSales.length },
        { id: 'notas', label: 'Notas', count: summary.blocked + summary.rejected },
        { id: 'clientes', label: 'Clientes' },
        { id: 'servicos', label: 'Serviços' },
        { id: 'treinar', label: 'Treinar por áudio' },
      ]} />

      <div className="mt16 stack">
        {tab === 'emitir' && (
          <>
            <Prontidao />
            {!podeEmitirNotas() && <div className="banner" style={{ marginBottom: 12 }}><Lock size={16} /><span className="small grow">Você entrou como <b>{getPapelNome()}</b>: pode ver e preparar, mas emitir e cancelar notas é só para o dono ou para quem cuida do fiscal.</span></div>}
            <div className="card">
              <div className="card-title"><h3>{nm("Dê um comando ao Hamilton")}</h3><span className="hint">Fale ou escreva</span></div>
              <CommandBar placeholder={nm("Ex.: emite as notas de hoje")} onSubmit={onCommand} busy={busy} />
              <div className="row wrap mt12" style={{ gap: 6 }}>
                {['Emite as notas de hoje', 'Emite todas as pendentes', 'Faz uma nota de 250 reais para Mariana Alves Costa', 'Quantas notas emiti este mês?'].map((s) => (
                  <button key={s} className="chip" onClick={() => onCommand(s)} disabled={busy}>{s}</button>
                ))}
              </div>
              {progress && <div className="banner info mt12"><Espera id="nota" segundos={20} texto={progress.replace(/…$/, '')} className="colada" /></div>}
              {answer && !progress && <div className="banner info mt12" style={{ whiteSpace: 'pre-wrap' }}><Receipt size={18} /><span className="grow">{answer}</span><SpeakButton agent="hamilton" text={answer} id="ham-answer" /></div>}
            </div>

            <div className="card">
              <div className="card-title">
                <h3>Vendas para faturar</h3>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn ghost sm" onClick={() => setSaleModal({ open: true })}><Plus size={16} /> Venda</button>
                  <button className="btn agent sm" disabled={busy || !pendingSales.length} onClick={() => runBatch(selected.size ? [...selected] : pendingSales.map((s) => s.id))}>
                    <Receipt size={16} /> {selected.size ? `Faturar ${selected.size}` : 'Faturar todas'}
                  </button>
                </div>
              </div>
              <p className="xsmall muted" style={{ marginTop: -6, marginBottom: 10 }}>
                Modo {mode === 'manual' ? 'manual: cada nota vai para sua aprovação' : mode === 'supervisionado' ? 'supervisionado: o lote vai para uma única aprovação' : nm('automático: o Hamilton emite na hora')}. Notas com qualquer erro são bloqueadas antes de sair.
              </p>
              {!pendingSales.length ? (
                <Empty icon={<CheckCircle2 size={24} />} title="Tudo faturado" text="Registre vendas aqui ou deixe que cheguem pelas integrações." />
              ) : (
                <div className="list">
                  {pendingSales.map((s) => {
                    const c = customers.find((x) => x.id === s.customerId);
                    const sv = services.find((x) => x.id === s.serviceId);
                    const inv = invoices.find((i) => i.id === s.invoiceId);
                    return (
                      <div key={s.id} className="list-item">
                        <button className={cls('checkbox', selected.has(s.id) && 'on')} onClick={() => toggle(s.id)} aria-label="Selecionar">{selected.has(s.id) && <CheckCircle2 size={14} />}</button>
                        <div className="grow">
                          <div className="small bold ellipsis">{c?.name ?? 'Cliente removido'}</div>
                          <div className="xsmall muted ellipsis">{sv?.name} · {fmtShort(s.date)}{inv?.status === 'rejeitada' ? ' · rejeitada antes' : ''}</div>
                        </div>
                        {inv && <StatusChip s={inv.status} issues={inv.issues} />}
                        <b className="num small">{money(s.amount)}</b>
                        <button className="icon-btn sm plain" onClick={async () => (await confirmDialog('Remover esta venda?')) && removeSale(s.id)} aria-label="Remover"><Trash2 size={14} /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <ModePanel />
          </>
        )}

        {tab === 'notas' && (
          <div className="card">
            <div className="card-title">
              <h3>Notas fiscais</h3>
              <div className="search busca-larga" style={{ width: 260 }}><Search size={16} /><input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Cliente, CPF ou número" /></div>
            </div>
            <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
              <select className="select" style={{ width: 'auto' }} value={fPeriodo} onChange={(e) => setFPeriodo(e.target.value as typeof fPeriodo)} aria-label="Período">
                <option value="">Todo o período</option><option value="mes">Este mês</option><option value="mes_passado">Mês passado</option><option value="ano">Este ano</option>
              </select>
              <select className="select" style={{ width: 'auto' }} value={fStatus} onChange={(e) => setFStatus(e.target.value as typeof fStatus)} aria-label="Situação">
                <option value="">Todas as situações</option><option value="autorizada">Autorizadas</option><option value="processando">Transmitindo</option><option value="aguardando_aprovacao">Aguardando você</option><option value="corrigir">Para corrigir / rejeitadas</option><option value="cancelada">Canceladas</option><option value="simulada">Simulações</option>
              </select>
              <span className="xsmall muted" style={{ alignSelf: 'center' }}>{plural(`${filteredInvoices.length} nota(s)`)}</span>
            </div>
            {!filteredInvoices.length ? <Empty icon={<FileText size={24} />} title="Nenhuma nota ainda" text={nm("Use a aba Emitir ou fale com o Hamilton.")} /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Nº</th><th>Cliente</th><th className="hide-mobile">Competência</th><th className="right">Valor</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {filteredInvoices.map((i) => {
                      const c = customers.find((x) => x.id === i.customerId);
                      return (
                        <tr key={i.id} style={{ cursor: 'pointer' }} onClick={() => setView(i)}>
                          <td className="num bold">{i.number ?? '—'}</td>
                          <td><div className="ellipsis" style={{ maxWidth: 220 }}>{c?.name}</div>{i.environment === 'homologacao' && <span className="xsmall muted">homologação</span>}</td>
                          <td className="hide-mobile">{fmtDate(i.competence)}</td>
                          <td className="right num">{money(i.amount)}</td>
                          <td><StatusChip s={i.status} issues={i.issues} simulada={i.simulada} /></td>
                          <td className="right">{(i.status === 'rascunho' || i.status === 'rejeitada') && podeEmitirNotas() && !hasErrors(validateInvoice(i)) && (
                            <button className="btn agent sm" onClick={async (e) => { e.stopPropagation(); const r = await processBatch([i.id]); toast.ok(r.emitted ? 'Autorizada!' : r.awaiting ? 'Enviada para aprovação.' : 'Verifique a nota.'); }}>Emitir</button>
                          )}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'clientes' && (
          <div className="card">
            <div className="card-title"><h3>Clientes (tomadores)</h3><button className="btn agent sm" onClick={() => setCustModal({ open: true })}><Plus size={16} /> Cliente</button></div>
            {!customers.length ? <Empty icon={<Users size={24} />} title="Nenhum cliente" text="Cadastre quem recebe as notas. O CPF/CNPJ é conferido na hora." /> : (
              <div className="list">
                {customers.map((c) => (
                  <div key={c.id} className="list-item">
                    <div className="grow"><div className="small bold">{c.name}</div><div className="xsmall muted">{formatDocument(c.document)}{c.email ? ` · ${c.email}` : ' · sem e-mail'}</div></div>
                    {!isValidDocument(c.document) && <span className="chip bad">Documento inválido</span>}
                    <button className="icon-btn sm plain" onClick={() => setCustModal({ open: true, initial: c })} aria-label="Editar"><Pencil size={14} /></button>
                    <button className="icon-btn sm plain" onClick={async () => (await confirmDialog(`Remover ${c.name}?`)) && removeCustomer(c.id)} aria-label="Remover"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'servicos' && (
          <div className="card">
            <div className="card-title"><h3>Catálogo de serviços</h3><button className="btn agent sm" onClick={() => setSvcModal({ open: true })}><Plus size={16} /> Serviço</button></div>
            {!services.length ? <Empty icon={<Package size={24} />} title="Nenhum serviço" text="Cadastre seus serviços com os códigos fiscais que o contador te passar." /> : (
              <div className="list">
                {services.map((s) => (
                  <div key={s.id} className="list-item">
                    <div className="grow"><div className="small bold">{s.name}</div><div className="xsmall muted">LC 116 {s.lc116Item} · cTribNac {s.nationalCode} · ISS {s.issRate}%</div></div>
                    <b className="small num">{money(s.defaultValue)}</b>
                    <button className="icon-btn sm plain" onClick={() => setSvcModal({ open: true, initial: s })} aria-label="Editar"><Pencil size={14} /></button>
                    <button className="icon-btn sm plain" onClick={async () => (await confirmDialog(`Remover ${s.name}?`)) && removeService(s.id)} aria-label="Remover"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'treinar' && <AudioTrainer agent="hamilton" />}
      </div>

      <InvoiceView inv={view} onClose={() => setView(null)} />
      <SaleModal open={saleModal.open} prefill={saleModal.prefill} onClose={() => setSaleModal({ open: false })} />
      <CustomerModal open={custModal.open} initial={custModal.initial} onClose={() => setCustModal({ open: false })} />
      <ServiceModal open={svcModal.open} initial={svcModal.initial} onClose={() => setSvcModal({ open: false })} />
    </AgentScope>
  );
}
