import { copiarTexto } from '../../lib/copiar';
import { Radar } from '../../components/Radar';
import { Espera } from '../../components/Espera';
import { n } from '../../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { planoCliente } from '../../agents/registry';
import { Send, Upload, FileText, Trash2, ScanSearch, ExternalLink, Download, Copy, Scale, FolderLock, Eraser } from 'lucide-react';
import { falar } from '../../lib/voz';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { DocCategory, LegalDoc } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, MicButton } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Tabs, toast, confirmDialog } from '../../components/ui';
import { askHarvey, CONTRACT_TEMPLATES, draftContract, LEGAL_SOURCES, reviewDocument } from '../../services/harvey';
import { takePendingCommand } from '../../services/command';
import { aiReady, friendlyError } from '../../lib/ai';
import { putBlob, deleteBlob, blobUrl } from '../../lib/blobs';
import { cls, downloadBlob, nowISO, uid } from '../../lib/util';
import { fmtDate, toYMD } from '../../lib/dates';
import { irParaConexao } from '../../services/integrations';

const CATS: DocCategory[] = ['Contratos', 'Trabalhista', 'Contratação', 'Societário', 'Fiscal', 'Clientes', 'Outros'];

function NeedsBrain() {
  if (planoCliente()) return <div className="banner info"><Scale size={18} /><span className="grow">{n("A inteligência do Harvey ainda não foi ligada. Enquanto isso, consulte a lei oficial na aba ")}<b>Legislação</b>.</span></div>;
  return (
    <div className="banner info"><Scale size={18} /><span className="grow">{n("O Harvey precisa do cérebro dos agentes conectado para analisar casos com segurança. Enquanto isso, consulte a legislação oficial na aba ")}<b>Legislação</b>.</span><a href="#/integracoes" className="btn agent sm" onClick={(e) => { e.preventDefault(); irParaConexao('claude'); }}>Conectar</a></div>
  );
}

function Consult() {
  const chat = useApp((s) => s.harveyChat);
  const patch = useApp((s) => s.patch);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (chat.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [chat.length, busy]);
  const ask = async (text = q) => {
    const t = text.trim();
    if (!t) return;
    setQ('');
    const userMsg = { id: uid('h_'), role: 'user' as const, text: t, at: nowISO() };
    patch({ harveyChat: [...useApp.getState().harveyChat, userMsg] });
    setBusy(true);
    try {
      const answer = await askHarvey(t);
      const hid = uid('h_');
      patch({ harveyChat: [...useApp.getState().harveyChat, { id: hid, role: 'assistant', text: answer, at: nowISO() }] });
      void falar('harvey', answer, hid, { auto: true });
    } catch (e) {
      toast.err(friendlyError(e));
    }
    setBusy(false);
  };
  useEffect(() => { const c = takePendingCommand('harvey'); if (c) ask(c); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card">
      <div className="card-title"><h3>{n("Consulte o Harvey")}</h3>{chat.length > 0 && <button className="btn ghost sm" onClick={async () => { if (await confirmDialog('Limpar a conversa?')) patch({ harveyChat: [] }); }}><Eraser size={14} /> Limpar</button>}</div>
      {!aiReady() && !planoCliente() && <NeedsBrain />}
      <p className="xsmall muted mt8">{n("O Harvey orienta com base na legislação brasileira, mas não substitui um(a) advogado(a) inscrito(a) na OAB. Para demissões, processos, contratos de valor alto ou qualquer prazo legal, confirme com um profissional.")}</p>
      <div className="chat plain mt12" style={{ minHeight: 300 }}>
        {!chat.length && (
          <div className="col" style={{ gap: 8, alignSelf: 'center', textAlign: 'center', maxWidth: 520, margin: 'auto' }}>
            <p className="small muted">Conte o que aconteceu, por áudio ou texto. Exemplos:</p>
            {['O cliente comprou pela internet e quer devolver. Sou obrigado a aceitar?', 'Meu funcionário é PJ, mas cumpre horário. Tem risco?', 'Preciso de autorização para postar foto de cliente?'].map((s) => (
              <button key={s} className="chip" style={{ whiteSpace: 'normal', textAlign: 'left' }} onClick={() => ask(s)}>{s}</button>
            ))}
          </div>
        )}
        {chat.map((m) => <div key={m.id} className={cls('bubble', m.role === 'user' ? 'out' : 'in')} style={{ maxWidth: '88%' }}>{m.text}{m.role !== 'user' && <div className="row end" style={{ marginTop: 4 }}><SpeakButton agent="harvey" text={m.text} id={m.id} /></div>}</div>)}
        {busy && <div className="bubble in"><Espera id="harvey" segundos={20} texto={n("Harvey está analisando a legislação")} curto /></div>}
        <div ref={end} />
      </div>
      <div className="composer">
        <MicButton size="sm" onResult={(r) => r.transcript && ask(r.transcript)} />
        <textarea className="textarea grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Conte o caso…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} />
        <button className="icon-btn agent" style={{ width: 46, height: 46 }} onClick={() => ask()} disabled={busy} aria-label="Enviar"><Send size={18} /></button>
      </div>
      <p className="xsmall muted mt8">{n("O Harvey orienta com base na legislação brasileira. Para processos, valores altos ou prazos correndo, procure um advogado inscrito na OAB.")}</p>
    </div>
  );
}

function Vault() {
  const docs = useApp((s) => s.documents);
  const { addDocument, removeDocument, updateDocument, log } = useApp.getState();
  const [upload, setUpload] = useState<File | null>(null);
  const [meta, setMeta] = useState({ category: 'Contratos' as DocCategory, person: '', expiresAt: '' });
  const [filter, setFilter] = useState<DocCategory | 'Todos'>('Todos');
  const [view, setView] = useState<LegalDoc | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const today = toYMD(new Date());

  const save = async () => {
    if (!upload) return;
    let fileKey = ''; try { fileKey = await putBlob(upload, 'doc_'); } catch { toast.err('Não coube na memória do celular. Apague algum arquivo e tente de novo.'); return; }
    addDocument({ name: upload.name, category: meta.category, fileKey, mime: upload.type || 'application/octet-stream', size: upload.size, person: meta.person || undefined, expiresAt: meta.expiresAt || undefined });
    log('harvey', n(`Harvey guardou "${upload.name}" em ${meta.category}.`));
    toast.ok('Documento guardado no cofre.');
    setUpload(null);
  };
  const analyze = async (d: LegalDoc) => {
    setBusy(d.id);
    try {
      const a = await reviewDocument(d);
      updateDocument(d.id, { analysis: a });
      setView({ ...d, analysis: a });
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(null);
  };
  const open = async (d: LegalDoc) => { const u = await blobUrl(d.fileKey); if (u) window.open(u, '_blank'); else toast.err('Arquivo não encontrado neste aparelho.'); };
  const list = docs.filter((d) => filter === 'Todos' || d.category === filter);

  return (
    <div className="card">
      <div className="card-title"><h3><FolderLock size={18} style={{ verticalAlign: -3 }} /> Cofre de documentos</h3><button className="btn agent sm" onClick={() => input.current?.click()}><Upload size={15} /> Guardar documento</button></div>
      <input ref={input} type="file" hidden accept=".pdf,image/*,.txt,.doc,.docx" onChange={(e) => { const f = e.target.files?.[0]; if (f) setUpload(f); e.target.value = ''; }} />
      <div className="row wrap" style={{ gap: 6 }}>
        {(['Todos', ...CATS] as const).map((c) => <button key={c} className={cls('chip', filter === c && 'agent')} onClick={() => setFilter(c)}>{c} {c !== 'Todos' && `(${docs.filter((d) => d.category === c).length})`}</button>)}
      </div>
      <div className="mt12">
        {!list.length ? <Empty icon={<FileText size={24} />} title="Cofre vazio" text="Guarde contratos, documentos de funcionários, alvarás e certidões. Ficam salvos neste aparelho." /> : (
          <div className="list">
            {list.map((d) => (
              <div key={d.id} className="list-item hv-doc">
                <FileText size={20} color="var(--agent)" />
                <div className="grow">
                  <div className="small bold">{d.name}</div>
                  <div className="xsmall muted">{d.category}{d.person ? ` · ${d.person}` : ''} · {fmtDate(d.uploadedAt.slice(0, 10))} · {(d.size / 1024).toFixed(0)} KB</div>
                </div>
                {d.expiresAt && <span className={cls('chip', d.expiresAt < today ? 'bad' : 'warn')}>{d.expiresAt < today ? 'Vencido' : `Vence ${fmtDate(d.expiresAt)}`}</span>}
                {d.analysis && <button className="chip agent" onClick={() => setView(d)}>Ver análise</button>}
                <button className="btn soft sm" disabled={!!busy} onClick={() => analyze(d)}>{busy === d.id ? <Espera id="contrato-ler" segundos={30} texto="Lendo" curto /> : <><ScanSearch size={14} /> Analisar</>}</button>
                <button className="icon-btn sm" onClick={() => open(d)} aria-label="Abrir"><ExternalLink size={14} /></button>
                <button className="icon-btn sm plain" onClick={async () => { if (await confirmDialog('Excluir documento?')) { deleteBlob(d.fileKey); removeDocument(d.id); } }} aria-label="Excluir"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      <Modal open={!!upload} onClose={() => setUpload(null)} agent="harvey" title="Guardar no cofre" footer={<><button className="btn ghost" onClick={() => setUpload(null)}>Cancelar</button><button className="btn agent" onClick={save}>Guardar</button></>}>
        <p className="small"><b>{upload?.name}</b></p>
        <div className="grid g2 mt12">
          <Field label="Categoria"><select className="select" value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value as DocCategory })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Pessoa/empresa relacionada"><input className="input" value={meta.person} onChange={(e) => setMeta({ ...meta, person: e.target.value })} placeholder="Ex.: Renata Gomes" /></Field>
          <Field label="Vencimento (opcional)" help={n("Harvey avisa quando estiver vencido")}><input className="input" type="date" value={meta.expiresAt} onChange={(e) => setMeta({ ...meta, expiresAt: e.target.value })} /></Field>
        </div>
      </Modal>
      <Modal open={!!view} onClose={() => setView(null)} wide agent="harvey" title={`Análise: ${view?.name}`}>
        <p className="md small">{view?.analysis}</p>
      </Modal>
    </div>
  );
}

function Contracts() {
  const [kind, setKind] = useState(CONTRACT_TEMPLATES[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const { addDocument } = useApp.getState();
  const gen = async () => {
    setBusy(true);
    try { setDraft(await draftContract(kind.ask, details)); } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  const toVault = async () => {
    const blob = new Blob([draft], { type: 'text/plain' });
    const fileKey = await putBlob(blob, 'doc_');
    addDocument({ name: `${kind.name} — rascunho.txt`, category: 'Contratos', fileKey, mime: 'text/plain', size: blob.size });
    toast.ok('Rascunho guardado no cofre.');
  };
  return (
    <div className="grid g2">
      <div className="card col" style={{ gap: 14 }}>
        <div className="card-title" style={{ marginBottom: 0 }}><h3>Redigir contrato</h3></div>
        {!aiReady() && <NeedsBrain />}
        <p className="xsmall muted">{n("Modelos gerados pelo Harvey são um ponto de partida: revise valores, prazos e nomes, e peça a um(a) advogado(a) para validar antes de assinar.")}</p>
        <div className="row wrap" style={{ gap: 6 }}>{CONTRACT_TEMPLATES.map((t) => <button key={t.id} className={cls('chip', kind.id === t.id && 'agent')} onClick={() => setKind(t)}>{t.name}</button>)}</div>
        <Field label="Detalhes (fale ou escreva)" help="Partes, valores, prazos, o que não pode faltar."><textarea className="textarea" style={{ minHeight: 140 }} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
        <div className="row"><MicButton size="sm" onResult={(r) => r.transcript && setDetails((d) => `${d} ${r.transcript}`.trim())} /><button className="btn agent grow" disabled={busy || !aiReady()} onClick={gen}>{busy ? <Espera id="contrato" segundos={40} texto="Redigindo" curto /> : 'Gerar contrato'}</button></div>
      </div>
      <div className="card">
        <div className="card-title"><h3>Rascunho</h3>{draft && <div className="row" style={{ gap: 6 }}><button className="icon-btn sm" onClick={() => { void copiarTexto(draft).then(() => toast.ok('Copiado.'), () => toast.err('Não deu para copiar. Segure o dedo no texto e copie.')); }} aria-label="Copiar"><Copy size={14} /></button><button className="icon-btn sm" onClick={() => downloadBlob(new Blob([draft], { type: 'text/plain;charset=utf-8' }), `${kind.name}.txt`)} aria-label="Baixar"><Download size={14} /></button><button className="btn soft sm" onClick={toVault}>Guardar no cofre</button></div>}</div>
        {draft ? <textarea className="textarea" style={{ minHeight: 420, fontSize: 13.5 }} value={draft} onChange={(e) => setDraft(e.target.value)} /> : <Empty icon={<FileText size={24} />} title="Nenhum rascunho" text={n("Escolha o tipo, conte os detalhes e o Harvey redige.")} />}
      </div>
    </div>
  );
}

export function HarveyPage() {
  const [tab, setTab] = useState<'consulta' | 'cofre' | 'contratos' | 'leis' | 'treinar'>('consulta');
  const docs = useApp((s) => s.documents);
  const today = toYMD(new Date());
  return (
    <AgentScope agent="harvey" className="page">
      <AgentHero id="harvey" stats={[
        { label: 'documentos no cofre', value: docs.length },
        { label: 'vencidos', value: docs.filter((d) => d.expiresAt && d.expiresAt < today).length },
        { label: 'analisados', value: docs.filter((d) => d.analysis).length },
      ]} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'consulta', label: 'Consultar' }, { id: 'cofre', label: 'Cofre', count: docs.filter((d) => d.expiresAt && d.expiresAt < today).length }, { id: 'contratos', label: 'Contratos' }, { id: 'leis', label: 'Legislação' }, { id: 'treinar', label: 'Treinar por áudio' }]} />
      {tab === 'consulta' && <div className="mt16"><Radar id="harvey" /></div>}
      <div className="mt16">
        {tab === 'consulta' && <Consult />}
        {tab === 'cofre' && <Vault />}
        {tab === 'contratos' && <Contracts />}
        {tab === 'leis' && (
          <div className="card">
            <div className="card-title"><h3>Legislação oficial (Planalto)</h3><span className="hint">Fonte primária, sempre atualizada</span></div>
            <div className="grid g2">
              {LEGAL_SOURCES.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="card tight flat row" style={{ textDecoration: 'none', gap: 12 }}>
                  <Scale size={18} color="var(--agent)" /><span className="grow small bold">{l.name}</span><ExternalLink size={14} color="var(--muted)" />
                </a>
              ))}
            </div>
          </div>
        )}
        {tab === 'treinar' && <AudioTrainer agent="harvey" />}
      </div>
    </AgentScope>
  );
}
