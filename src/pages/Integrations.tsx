import { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, ExternalLink, Eye, EyeOff, Plug, X, AlertCircle, Clock } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS } from '../agents/registry';
import { INTEGRATIONS, type IntegrationDef, type ManualStep } from '../services/integrations';
import { AgentAvatar } from '../components/AgentAvatar';
import { Drawer, Field, toast, confirmDialog } from '../components/ui';
import { cls, nowISO } from '../lib/util';
import { connectorConf } from '../services/connector';
import { onConnectorConnected, onConnectorDisconnected } from '../services/sync';
import type { IntegrationId } from '../store/types';

/** Serviços que vivem no servidor: aparecem ligados quando o servidor informa. */
const SERVER_FEATURE: Partial<Record<IntegrationId, 'whatsapp' | 'instagram' | 'nfse' | 'agenda' | 'ia'>> = { whatsapp: 'whatsapp', instagram: 'instagram', nfse: 'nfse', calendar: 'agenda' };

/** Ilustração simples de cada passo: uma "tela" com o botão que a pessoa deve procurar destacado. */
export function StepIllustration({ step, n, color }: { step: ManualStep; n: number; color: string }) {
  return (
    <svg viewBox="0 0 320 150" width="100%" role="img" aria-label={`Ilustração: ${step.ui ?? step.title}`} style={{ borderRadius: 16, background: '#f5f6f8', border: '1px solid #eceef2' }}>
      <rect x="16" y="14" width="288" height="122" rx="12" fill="#fff" stroke="#e5e7eb" />
      <circle cx="32" cy="28" r="4" fill="#f87171" /><circle cx="44" cy="28" r="4" fill="#fbbf24" /><circle cx="56" cy="28" r="4" fill="#34d399" />
      <rect x="72" y="22" width="150" height="12" rx="6" fill="#f1f2f4" />
      <rect x="32" y="50" width="60" height="8" rx="4" fill="#e5e7eb" />
      <rect x="32" y="66" width="120" height="8" rx="4" fill="#eef0f3" />
      <rect x="32" y="82" width="96" height="8" rx="4" fill="#eef0f3" />
      <rect x="170" y="48" width="118" height="60" rx="10" fill="#f8f9fb" stroke="#eceef2" />
      {(() => {
        const raw = step.ui ?? 'Continuar';
        const label = raw.length > 24 ? raw.slice(0, 23) + '…' : raw;
        const w = Math.min(200, 28 + label.length * 7.2);
        const x = Math.max(110, 272 - w);
        return (
          <g>
            <rect x={x} y={92} width={w} height="28" rx="14" fill={color} />
            <text x={x + w / 2} y={110} fontSize="12" fontWeight="700" fill="#fff" textAnchor="middle" fontFamily="Inter, Arial" textLength={label.length * 7.2 > w - 24 ? w - 24 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
          </g>
        );
      })()}
      <circle cx="286" cy="118" r="18" fill="none" stroke={color} strokeWidth="2.5" strokeDasharray="4 3" />
      <circle cx="30" cy="118" r="12" fill={color} /><text x="30" y="122" fontSize="12" fontWeight="800" textAnchor="middle" fill="#fff" fontFamily="Inter, Arial">{n}</text>
    </svg>
  );
}

function IntegrationDrawer({ def, onClose }: { def: IntegrationDef | null; onClose: () => void }) {
  const state = useApp((s) => (def ? s.integrations[def.id] : null));
  const settings = useApp((s) => s.settings);
  const { setIntegration, setSettings, log, setHamilton } = useApp.getState();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    if (!def) return;
    const base = { ...(state?.fields ?? {}) };
    if (def.id === 'claude' && settings.anthropicKey) base.apiKey = settings.anthropicKey;
    setFields(base);
    setResult(null);
  }, [def?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!def || !state) return null;
  const color = AGENTS[def.agents[0]].color;
  const missing = def.fields.filter((f) => f.required && !fields[f.key]?.trim());

  const needsServer = def.needsConnector && !connectorConf();

  const connect = async () => {
    if (missing.length) return toast.err(`Preencha: ${missing.map((m) => m.label).join(', ')}`);
    setBusy(true);
    const clean = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]));
    const r = def.test ? await def.test(clean) : { ok: true, message: 'Pronto.' };
    setResult(r);
    if (r.ok) {
      setIntegration(def.id, { status: 'conectado', fields: clean, connectedAt: nowISO(), lastError: undefined, ...(r.info ? { info: r.info } : {}) });
      if (def.id === 'claude') setSettings({ anthropicKey: clean.apiKey || '' });
      if (def.id === 'connector') {
        if (r.info?.features.nfse && useApp.getState().hamilton.provider === 'simulador') setHamilton({ provider: 'focusnfe' });
        void onConnectorConnected();
      }
      log('system', `${def.name} conectado.`);
      toast.ok(r.message);
    } else {
      setIntegration(def.id, { status: 'erro', fields: clean, lastError: r.message });
    }
    setBusy(false);
  };
  const disconnect = async () => {
    if (!(await confirmDialog(`Desconectar ${def.name}?${def.id === 'connector' ? ' Os dados continuam neste aparelho, mas param de sincronizar.' : ''}`))) return;
    setIntegration(def.id, { status: 'desconectado', fields: {}, connectedAt: undefined, info: undefined });
    if (def.id === 'claude') setSettings({ anthropicKey: '' });
    if (def.id === 'connector') {
      onConnectorDisconnected();
      setHamilton({ provider: 'simulador', environment: 'homologacao' });
    }
    setFields({});
    toast.ok('Desconectado.');
  };

  return (
    <Drawer open onClose={onClose}>
      <div style={{ padding: 22 }}>
        <div className="row between">
          <div className="row" style={{ gap: 6 }}>{def.agents.slice(0, 4).map((a) => <AgentAvatar key={a} id={a} size={30} />)}</div>
          <button className="icon-btn plain" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </div>
        <h2 className="mt16" style={{ fontSize: 22 }}>{def.name}</h2>
        <p className="small text2 mt8">{def.short}</p>
        <div className="banner info mt12" style={{ ['--agent-soft' as string]: '#f1f5f9' }}><Clock size={16} /><span className="small">{def.worksWithout}</span></div>

        <h3 className="mt24 row" style={{ fontSize: 16, gap: 8 }}><BookOpen size={18} /> Passo a passo</h3>
        <div className="col mt12" style={{ gap: 18 }}>
          {def.steps.map((s, i) => (
            <div key={i} className="col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <span className="step-num" style={{ background: color }}>{i + 1}</span>
                <div className="grow">
                  <b className="small">{s.title}</b>
                  <p className="small text2" style={{ marginTop: 2 }}>{s.text}</p>
                  {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="small bold row" style={{ gap: 4, color, marginTop: 4, textDecoration: 'none' }}>Abrir site <ExternalLink size={13} /></a>}
                </div>
              </div>
              <StepIllustration step={s} n={i + 1} color={color} />
            </div>
          ))}
        </div>

        {needsServer && (
          <div className="banner mt24"><AlertCircle size={18} /><span className="small grow">Esta integração roda no servidor. Conecte primeiro o <b>CVS Connector</b>.</span></div>
        )}
        {def.fields.length > 0 && <>
        <h3 className="mt24" style={{ fontSize: 16 }}>Seus dados</h3>
        <div className="col mt12" style={{ gap: 12 }}>
          {def.fields.map((f) => (
            <Field key={f.key} label={<>{f.label}{f.required ? ' *' : ''}</>} help={f.help}>
              {f.options ? (
                <select className="select" value={fields[f.key] ?? ''} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}>
                  <option value="">Selecione…</option>
                  {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <div className="row" style={{ gap: 6 }}>
                  <input className="input grow" type={f.secret && !show[f.key] ? 'password' : 'text'} autoComplete="off" value={fields[f.key] ?? ''} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })} placeholder={f.placeholder} />
                  {f.secret && <button type="button" className="icon-btn" onClick={() => setShow({ ...show, [f.key]: !show[f.key] })} aria-label="Mostrar">{show[f.key] ? <EyeOff size={16} /> : <Eye size={16} />}</button>}
                </div>
              )}
            </Field>
          ))}
        </div>
        </>}
        {result && <div className={cls('banner mt12', result.ok ? 'good' : 'bad')}>{result.ok ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}<span className="small">{result.message}</span></div>}
        <div className="row mt16" style={{ gap: 8 }}>
          {def.test && <button className="btn lg grow" style={{ background: color }} disabled={busy || needsServer} onClick={connect}>{busy ? <span className="spinner" /> : <Plug size={18} />} {def.fields.length ? 'Testar e conectar' : 'Testar'}</button>}
          {state.status !== 'desconectado' && <button className="btn ghost lg" onClick={disconnect}>Desconectar</button>}
        </div>
        <p className="xsmall muted mt12">{def.needsConnector ? 'Os tokens desta integração ficam só no servidor — nunca no celular.' : 'Chaves e tokens ficam guardados somente neste aparelho. Nunca compartilhe com ninguém.'}</p>
      </div>
    </Drawer>
  );
}

export function Integrations() {
  const integrations = useApp((s) => s.integrations);
  const [open, setOpen] = useState<IntegrationDef | null>(null);
  const statusChip = (id: IntegrationDef['id']) => {
    const st = integrations[id].status;
    const feat = SERVER_FEATURE[id];
    const serverOn = feat && connectorConf() && integrations.connector.info?.features[feat];
    if (st === 'conectado' || serverOn) return <span className="chip good"><CheckCircle2 size={12} /> {st === 'conectado' ? 'Conectado' : 'Ligado no servidor'}</span>;
    if (st === 'configurado') return <span className="chip agent">Configurado</span>;
    if (st === 'erro') return <span className="chip bad"><AlertCircle size={12} /> Com erro</span>;
    return <span className="chip">Não conectado</span>;
  };
  return (
    <div className="page">
      <div className="topbar"><div><h1>Integrações</h1><div className="sub">Conecte suas contas. Cada card tem um manual passo a passo — toque para abrir.</div></div></div>
      <div className="grid g2">
        {INTEGRATIONS.map((d) => (
          <button key={d.id} className="card agent-card" style={{ textAlign: 'left', border: d.essential ? `2px solid ${AGENTS.hamilton.color}` : undefined }} onClick={() => setOpen(d)}>
            <div className="row between">
              <div className="row" style={{ gap: 4 }}>{d.agents.slice(0, 7).map((a) => <AgentAvatar key={a} id={a} size={d.agents.length > 3 ? 26 : 34} />)}</div>
              {statusChip(d.id)}
            </div>
            <div>
              <div className="row" style={{ gap: 8 }}><b style={{ fontSize: 16.5 }}>{d.name}</b>{d.essential && <span className="chip bad">Comece por aqui</span>}{d.phase === 2 && <span className="chip">Parcial</span>}</div>
              <p className="small text2 mt8" style={{ marginTop: 4 }}>{d.short}</p>
            </div>
            <span className="small bold row" style={{ gap: 6 }}><BookOpen size={15} /> Ver manual e conectar</span>
          </button>
        ))}
      </div>
      <IntegrationDrawer def={open} onClose={() => setOpen(null)} />
    </div>
  );
}
