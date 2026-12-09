import { useRef } from 'react';
import { Download, Upload, Trash2, Building2, Brain, Database, Volume2 } from 'lucide-react';
import { AGENTS, agentList, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { useHost } from '../lib/host';
import { VOICES, speakAs, voiceOf, type Voice } from '../lib/voices';
import { useApp, DEFAULT_MODEL } from '../store/store';
import { Field, toast, confirmDialog } from '../components/ui';
import { downloadBlob, nowISO, onlyDigits } from '../lib/util';
import { clearBlobs } from '../lib/blobs';
import { formatDocument, isValidCNPJ, isValidEmail, isValidIBGE, UFS } from '../lib/validators';
import { loadExampleData } from '../services/seed';
import { brainWhere, useAiOn } from '../lib/ai';
import type { TaxRegime } from '../store/types';

export function CompanyForm() {
  const c = useApp((s) => s.company);
  const setCompany = useApp((s) => s.setCompany);
  const cnpjOk = !c.cnpj || isValidCNPJ(c.cnpj);
  const lookupCnpj = async () => {
    if (!isValidCNPJ(c.cnpj)) return;
    try {
      const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${onlyDigits(c.cnpj)}`);
      if (!r.ok) return;
      const d = await r.json();
      setCompany({
        name: c.name || d.razao_social || '', tradeName: c.tradeName || d.nome_fantasia || '', city: c.city || d.municipio || '', uf: c.uf || d.uf || '',
        ibgeCode: c.ibgeCode || (d.codigo_municipio_ibge ? String(d.codigo_municipio_ibge) : ''),
        address: c.address || [d.logradouro, d.numero, d.bairro].filter(Boolean).join(', '),
      });
      toast.ok('Dados do CNPJ preenchidos automaticamente.');
    } catch { /* sem internet — preenchimento manual */ }
  };
  return (
    <div className="grid g2">
      <Field label="Nome fantasia"><input className="input" value={c.tradeName} onChange={(e) => setCompany({ tradeName: e.target.value })} placeholder="Ex.: Clínica Vitta" /></Field>
      <Field label="Razão social"><input className="input" value={c.name} onChange={(e) => setCompany({ name: e.target.value })} /></Field>
      <Field label="CNPJ" error={!cnpjOk ? 'CNPJ inválido' : null} help={c.cnpj && cnpjOk ? '✓ Válido — buscamos os dados na Receita' : undefined}>
        <input className="input" inputMode="numeric" value={formatDocument(c.cnpj)} onChange={(e) => setCompany({ cnpj: onlyDigits(e.target.value).slice(0, 14) })} onBlur={lookupCnpj} />
      </Field>
      <Field label="Ramo de atividade"><input className="input" value={c.segment} onChange={(e) => setCompany({ segment: e.target.value })} placeholder="Ex.: Clínica odontológica" /></Field>
      <Field label="Regime tributário">
        <select className="select" value={c.regime} onChange={(e) => setCompany({ regime: e.target.value as TaxRegime })}>
          <option value="mei">MEI</option><option value="simples">Simples Nacional</option><option value="presumido">Lucro Presumido</option><option value="real">Lucro Real</option>
        </select>
      </Field>
      <Field label="Inscrição municipal"><input className="input" value={c.inscricaoMunicipal} onChange={(e) => setCompany({ inscricaoMunicipal: e.target.value })} /></Field>
      <Field label="Cidade / UF"><div className="row"><input className="input grow" value={c.city} onChange={(e) => setCompany({ city: e.target.value })} /><select className="select" style={{ width: 90 }} value={c.uf} onChange={(e) => setCompany({ uf: e.target.value })}><option value="" />{UFS.map((u) => <option key={u}>{u}</option>)}</select></div></Field>
      <Field label="Código IBGE do município" error={c.ibgeCode && !isValidIBGE(c.ibgeCode) ? '7 dígitos' : null} help="Preenchido pelo CNPJ. Ex.: São Paulo = 3550308"><input className="input" inputMode="numeric" value={c.ibgeCode} onChange={(e) => setCompany({ ibgeCode: onlyDigits(e.target.value).slice(0, 7) })} /></Field>
      <Field label="Endereço" className="span2"><input className="input" value={c.address} onChange={(e) => setCompany({ address: e.target.value })} /></Field>
      <Field label="Seu nome"><input className="input" value={c.owner} onChange={(e) => setCompany({ owner: e.target.value })} /></Field>
      <Field label="WhatsApp da empresa"><input className="input" inputMode="tel" value={c.phone} onChange={(e) => setCompany({ phone: e.target.value })} /></Field>
      <Field label="E-mail" error={c.email && !isValidEmail(c.email) ? 'E-mail inválido' : null}><input className="input" type="email" value={c.email} onChange={(e) => setCompany({ email: e.target.value })} /></Field>
      <Field label="Instagram"><input className="input" value={c.instagram} onChange={(e) => setCompany({ instagram: e.target.value })} placeholder="@suaempresa" /></Field>
    </div>
  );
}

/** Vozes: ouça cada uma e escolha a de cada agente (voz do Claude). */
function VoicesCard() {
  const voices = useApp((s) => s.settings.voices);
  const tts = useHost((h) => h.tts);
  const { setSettings } = useApp.getState();
  const hello = (id: AgentId) => `Oi! Eu sou ${AGENTS[id].name}, ${AGENTS[id].role.toLowerCase()} da equipe CVS Facility. Pode contar comigo.`;
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Volume2 size={18} /> Vozes dos agentes</h3><span className="hint">Toque em ouvir e escolha</span></div>
      {!tts && <p className="small text2" style={{ marginBottom: 12 }}>As vozes funcionam com o app aberto <b>dentro do Claude</b>, no Chrome do computador ou no app do Claude para computador.</p>}
      <div className="col" style={{ gap: 10 }}>
        {agentList().map((a) => (
          <div key={a.id} className="row" style={{ gap: 10 }}>
            <AgentAvatar id={a.id} size={34} />
            <b className="small" style={{ width: 80 }}>{a.name}</b>
            <select className="select grow" value={voiceOf(a.id)} onChange={(e) => setSettings({ voices: { ...(voices ?? {}), [a.id]: e.target.value as Voice } })}>
              {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
            <button className="btn ghost sm" disabled={!tts} onClick={async () => { const err = await speakAs(a.id, hello(a.id), `test-${a.id}`); if (err) toast.err(err); }}><Volume2 size={14} /> Ouvir</button>
          </div>
        ))}
      </div>
      <p className="xsmall muted mt12">O Claude tem 4 vozes. Em português, algumas podem soar parecidas — ouça e escolha a que mais combina com cada agente.</p>
    </div>
  );
}

export function SettingsPage() {
  const settings = useApp((s) => s.settings);
  useAiOn();
  const aiWhere = brainWhere();
  const { setSettings, resetAll } = useApp.getState();
  const file = useRef<HTMLInputElement>(null);

  const exportData = () => {
    const raw = localStorage.getItem('cvs-facility-v1') ?? '{}';
    const data = JSON.parse(raw);
    if (data.state?.settings) data.state.settings.anthropicKey = '';
    if (data.state?.integrations) for (const k of Object.keys(data.state.integrations)) data.state.integrations[k].fields = {};
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `cvs-facility-backup-${nowISO().slice(0, 10)}.json`);
    toast.ok('Cópia exportada (sem chaves de API, por segurança).');
  };
  const importData = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!data.state) throw new Error();
      const key = settings.anthropicKey;
      localStorage.setItem('cvs-facility-v1', JSON.stringify(data));
      await useApp.persist.rehydrate();
      if (key) setSettings({ anthropicKey: key });
      toast.ok('Dados importados.');
    } catch { toast.err('Arquivo inválido.'); }
  };

  return (
    <div className="page">
      <div className="topbar"><div><h1>Ajustes</h1><div className="sub">Dados da empresa, cérebro dos agentes e seus dados.</div></div></div>
      <div className="stack">
        <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><Building2 size={18} /> Empresa</h3><span className="hint">Usado por todos os agentes e nas notas fiscais</span></div><CompanyForm /></div>
        <div className="card">
          <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Brain size={18} /> Cérebro dos agentes</h3><a href="#/integracoes" className="small bold" style={{ textDecoration: 'none' }}>Conectar chave</a></div>
          <div className="grid g2">
            <Field label="Modelo" help="Recomendado: Claude Opus 5.5">
              <select className="select" value={settings.model} onChange={(e) => setSettings({ model: e.target.value })}>
                <option value={DEFAULT_MODEL}>Claude Opus 5.5 (recomendado)</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (mais rápido)</option>
              </select>
            </Field>
            <Field label="Status"><div className="input row" style={{ background: 'var(--surface-2)' }}>{aiWhere === 'aparelho' ? '● Conectado (chave neste aparelho)' : aiWhere === 'servidor' ? '● Conectado (chave no servidor)' : aiWhere === 'plano' ? '● Usando o seu plano do Claude' : '○ Modo demonstração'}</div></Field>
          </div>
        </div>
        <VoicesCard />
        <div className="card">
          <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Database size={18} /> Seus dados</h3></div>
          <div className="row wrap" style={{ gap: 10 }}>
            <button className="btn ghost" onClick={exportData}><Download size={16} /> Exportar cópia de segurança</button>
            <button className="btn ghost" onClick={() => file.current?.click()}><Upload size={16} /> Importar cópia</button>
            <input ref={file} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = ''; }} />
            <button className="btn ghost" onClick={async () => { if (await confirmDialog('Carregar dados de exemplo (Clínica Vitta)? Eles serão somados aos atuais.')) { loadExampleData(); toast.ok('Exemplo carregado.'); } }}>Carregar exemplo</button>
            <button className="btn danger" onClick={async () => { if (await confirmDialog('Apagar TODOS os dados deste aparelho? Essa ação não pode ser desfeita.')) { await clearBlobs(); resetAll(); toast.ok('Tudo apagado.'); } }}><Trash2 size={16} /> Apagar tudo</button>
          </div>
          <p className="xsmall muted mt12">Fotos, áudios e documentos ficam no armazenamento interno do app neste aparelho. A cópia de segurança leva os cadastros e lançamentos.</p>
        </div>
        <p className="xsmall muted" style={{ textAlign: 'center' }}>CVS Facility · versão 1.1 · <a href="#/privacidade">Privacidade e LGPD</a></p>
      </div>
    </div>
  );
}
