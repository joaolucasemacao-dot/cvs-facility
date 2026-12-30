import { copiarTexto } from '../lib/copiar';
import { Espera } from '../components/Espera';
import { n as nm } from '../lib/nomes';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, CheckCircle2, ChevronDown, Copy, ExternalLink, Eye, EyeOff, Info, KeyRound, Send, X, XCircle } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS, AGENT_ORDER, planoCliente } from '../agents/registry';
import { INTEGRATIONS, PRECISA, faltando, integrationById, pegarPedido, type IntegrationDef, type ManualStep, type Situacao } from '../services/integrations';
import { AgentAvatar } from '../components/AgentAvatar';
import { Drawer, Field, toast, confirmDialog } from '../components/ui';
import { cls, nowISO } from '../lib/util';
import { cApi, connectorConf, refreshConnector } from '../services/connector';
import { onConnectorConnected, onConnectorDisconnected } from '../services/sync';
import { useAiOn } from '../lib/ai';
import { ConectarWhatsapp } from '../components/ConectarWhatsapp';
import { useHost } from '../lib/host';
import { chave } from '../lib/espaco';
import type { IntegrationId } from '../store/types';

/** Ilustração simples de um passo: uma "tela" com o botão que a pessoa deve procurar destacado. */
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

/** conexões de toda a equipe usam preto (neutro); as de um agente, a cor dele */
const corDe = (def: IntegrationDef) => (def.agents.length >= 7 ? '#111827' : AGENTS[def.agents[0]].color);

/** Mapa das chaves: qual chave, para quê, onde conseguir, onde colar e quanto custa. */
const MAPA: { id: IntegrationId; chave: string; para: string; onde: string; url?: string; custo: string }[] = [
  { id: 'claude', chave: 'Chave API do cérebro (Claude)', para: 'Os 7 agentes pensarem e conversarem', onde: 'platform.claude.com › API Keys › Create Key', url: 'https://platform.claude.com/settings/keys', custo: 'Pago por uso (créditos). Dentro do Claude não precisa: usa o seu plano.' },
  { id: 'connector', chave: 'Endereço e senha do servidor', para: 'Sincronizar aparelhos e ligar WhatsApp, Instagram, notas e agenda 24 h', onde: 'Render › seu serviço › Environment › CONNECTOR_TOKEN', url: 'https://dashboard.render.com/', custo: 'Plano do Render (mensal).' },
  { id: 'whatsapp', chave: 'Token e chave secreta do WhatsApp', para: nm('Joe atender no WhatsApp oficial'), onde: 'developers.facebook.com (app da empresa) + Gerenciador de Negócios', url: 'https://developers.facebook.com/apps', custo: 'As primeiras 1.000 respostas do mês são grátis; depois a Meta cobra alguns centavos por resposta.' },
  { id: 'instagram', chave: 'Token e ID da conta do Instagram', para: nm('Jesse publicar sozinha no horário'), onde: 'Graph API Explorer da Meta', url: 'https://developers.facebook.com/tools/explorer/', custo: 'Grátis.' },
  { id: 'imagens', chave: 'Chave do Google (Gemini) — opcional', para: nm('Jesse criar imagens quando não houver foto'), onde: 'aistudio.google.com › Get API key', url: 'https://aistudio.google.com/apikey', custo: 'Pago por imagem gerada (preço na página do Google).' },
  { id: 'nfse', chave: 'Token da Focus NFe', para: nm('Hamilton emitir notas com valor fiscal'), onde: 'Painel da Focus NFe › sua empresa › Tokens', url: 'https://focusnfe.com.br/', custo: 'Plano da Focus NFe.' },
];

export function MapaDasChaves({ abrir }: { abrir?: (id: IntegrationId) => void }) {
  return (
    <div className="mapa-chaves">
      {MAPA.map((m, i) => (
        <div key={m.id} className="mapa-linha">
          <span className="step-num" style={{ background: '#111827' }}>{i + 1}</span>
          <div className="grow" style={{ minWidth: 0 }}>
            <b className="small">{m.chave}</b>
            <div className="xsmall text2"><b>Para:</b> {m.para}</div>
            <div className="xsmall text2"><b>Onde conseguir:</b> {m.url ? <a href={m.url} target="_blank" rel="noreferrer">{m.onde} <ExternalLink size={11} /></a> : m.onde}</div>
            <div className="xsmall muted"><b>Custo:</b> {m.custo}</div>
          </div>
          {abrir ? <button type="button" className="btn soft sm" onClick={() => abrir(m.id)}><KeyRound size={14} /> Colar aqui</button>
            : <a className="btn soft sm" href="#/integracoes" onClick={(e) => { e.preventDefault(); void import('../services/integrations').then((x) => x.irParaConexao(m.id)); }}><KeyRound size={14} /> Colar no app</a>}
        </div>
      ))}
    </div>
  );
}

type Chaves = NonNullable<Situacao['chaves']>;
interface Credenciais { paginas?: { privacidade: string; termos: string; exclusao: string } | null; chaves: Chaves; webhookWhatsapp: string | null; webhookInstagram?: string | null; verificacaoInstagram?: string | null }

/** No app do cliente, o Instagram serve só para a Jesse publicar (o Joe atende apenas no WhatsApp): sai tudo o que é do Direct. */
function doCliente(d: IntegrationDef): IntegrationDef {
  if (!planoCliente() || d.id !== 'instagram') return d;
  return { ...d, agents: ['mac'], short: nm('A Jesse publica os posts e stories no horário que você autorizar.'), worksWithout: nm('A Jesse cria as artes e as legendas, e você publica com o botão Compartilhar.'),
    fields: d.fields.filter((f) => f.key !== 'appSecret'), steps: d.steps.slice(0, 5).map((p, i) => (i === 1 ? { ...p, text: 'Em developers.facebook.com, abra o seu app (ou crie um) › Adicionar produto › Instagram › "Configuração da API com login do Instagram". Peça as permissões instagram_business_basic e instagram_business_content_publish.' } : i === 3 ? { ...p, title: 'Copie o ID da conta', text: 'O ID (só números) aparece ao lado da conta na mesma tela: cole em "ID da conta".', ui: 'ID da conta' } : p)),
    requisitos: (s) => d.requisitos(s).filter((r) => !/Joe/.test(r.label)) };
}

/** Tudo o que a tela precisa saber para dizer "pronto" ou "falta". */
function useSituacao() {
  const cerebro = useAiOn();
  const emClaude = useHost((h) => h.sample || h.tts || h.dictation || h.downloads);
  const connector = useApp((s) => s.integrations.connector);
  const servidor = connector.status === 'conectado' && !!connector.fields.url;
  const [cred, setCred] = useState<Credenciais | null>(null);
  const [voz, setVoz] = useState(false);
  const carregar = useCallback(async () => {
    if (!connectorConf()) { setCred(null); return; }
    try { setCred(await cApi<Credenciais>('/api/credenciais')); } catch { setCred(null); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar, servidor]);
  useEffect(() => { void import('../lib/voz').then((m) => m.motorDisponivel()).then((m) => setVoz(!!m)).catch(() => undefined); }, [servidor]);
  const s: Situacao = { cerebro, emClaude, servidor, features: servidor ? connector.info?.features ?? null : null, chaves: cred?.chaves ?? null, voz };
  return { s, cred, recarregar: carregar };
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="copy-row">
      <div className="grow" style={{ minWidth: 0 }}><span className="xsmall muted">{label}</span><code>{value}</code></div>
      <button type="button" className="btn soft sm" onClick={async () => { try { await copiarTexto(value); toast.ok('Copiado.'); } catch { toast.err('Selecione o texto e copie.'); } }}><Copy size={14} /> Copiar</button>
    </div>
  );
}

function Requisitos({ def, s }: { def: IntegrationDef; s: Situacao }) {
  // cliente da revenda: servidor e cérebro já vêm prontos — não mostra (só confunde)
  const reqs = def.requisitos(s).filter((r) => !planoCliente() || !/^Servidor da empresa|^Chave API do cérebro/.test(r.label));
  if (!reqs.length) return <div className="banner good"><CheckCircle2 size={18} /><span className="small">{def.worksWithout}</span></div>;
  const tudo = reqs.every((r) => r.ok);
  return (
    <div className={cls('req-box', tudo ? 'ok' : 'falta')}>
      <b className="small">{tudo ? 'Tudo pronto — está funcionando' : planoCliente() ? `Falta${reqs.filter((r) => !r.ok).length > 1 ? 'm' : ''} ${reqs.filter((r) => !r.ok).length} ${reqs.filter((r) => !r.ok).length > 1 ? 'códigos' : 'código'} para colar` : 'O que falta para funcionar'}</b>
      <ul>
        {reqs.map((r) => (
          <li key={r.label}>{r.ok ? <CheckCircle2 size={17} className="ic-ok" /> : <XCircle size={17} className="ic-falta" />}<span>{r.label}</span>{!r.ok && <span className="chip bad">falta</span>}</li>
        ))}
      </ul>
    </div>
  );
}

function Manual({ def, aberto }: { def: IntegrationDef; aberto: boolean }) {
  const color = corDe(def);
  // cada passo tem "Feito": a pessoa vê onde parou e o que falta (guardado neste aparelho)
  const k = chave(`cvs-passos-${def.id}`);
  const [feitos, setFeitos] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem(k) || '[]') as number[]; } catch { return []; } });
  const marcar = (i: number) => { const n = feitos.includes(i) ? feitos.filter((x) => x !== i) : [...feitos, i]; setFeitos(n); try { localStorage.setItem(k, JSON.stringify(n)); } catch { /* sem espaço */ } };
  const atual = def.steps.findIndex((_, i) => !feitos.includes(i));
  const pct = Math.round((feitos.filter((i) => i < def.steps.length).length / def.steps.length) * 100);
  return (
    <details className="manual" open={aberto}>
      <summary><BookOpen size={18} /> <span className="grow">{def.manual}</span><span className="xsmall muted">{pct}%</span><ChevronDown size={18} className="chev" /></summary>
      <div className="manual-barra" aria-hidden="true"><span style={{ width: `${pct}%`, background: color }} /></div>
      <ol className="manual-passos">
        {def.steps.map((st, i) => {
          const ok = feitos.includes(i);
          return (
            <li key={i} className={cls(ok && 'feito', i === atual && 'atual')} style={i === atual ? { borderColor: color } : undefined}>
              <span className="step-num" style={{ background: ok ? 'var(--good)' : color }}>{ok ? <CheckCircle2 size={16} /> : i + 1}</span>
              <div className="grow">
                <b className="small">{st.title}</b>
                {i === atual && <span className="chip agora" style={{ background: color }}>agora</span>}
                <p className="small text2">{st.text}</p>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  {st.url && <a href={st.url} target="_blank" rel="noreferrer" className="btn soft sm" style={{ textDecoration: 'none' }}>Abrir o site <ExternalLink size={13} /></a>}
                  {st.ui && <span className="chip">Procure: <b>{st.ui}</b></span>}
                  <button type="button" className={cls('btn sm', ok ? 'ghost' : 'primary')} onClick={() => marcar(i)} aria-pressed={ok}>{ok ? 'Desfazer' : <><CheckCircle2 size={14} /> Feito</>}</button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/** Onde a pessoa cola a chave e toca em "Enviar e ativar". */
function ConexaoForm({ def, s, cred, recarregar, abrir }: { def: IntegrationDef; s: Situacao; cred: Credenciais | null; recarregar: () => Promise<void>; abrir: (id: IntegrationId) => void }) {
  const state = useApp((st) => st.integrations[def.id]);
  const chaveLocal = useApp((st) => st.settings.anthropicKey);
  const { setIntegration, setSettings, log, setHamilton } = useApp.getState();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    // só o endereço do servidor volta preenchido; senhas e chaves nunca reaparecem na tela
    setFields(def.id === 'connector' ? { url: state.fields.url ?? '' } : {});
    setResult(null);
  }, [def.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (def.semChave) return null;
  const color = corDe(def);
  const precisaServidor = !!def.needsConnector && !s.servidor;
  const naoPrecisa = def.id === 'claude' && s.emClaude && !s.servidor;
  const foraDoAlcance = s.emClaude && !naoPrecisa && (def.id === 'connector' || !!def.needsConnector || def.id === 'claude' || def.id === 'voz');
  const noServidor = (k?: string) => (k ? s.chaves?.[k] : undefined);
  const mesmaSenha = def.id === 'connector' && s.servidor && fields.url?.trim() === state.fields.url;
  const faltaCampo = def.fields.filter((f) => f.required && !fields[f.key]?.trim() && !noServidor(f.servidor)?.definida && !(f.key === 'token' && mesmaSenha));
  const preenchido = def.fields.some((f) => fields[f.key]?.trim() && !(def.id === 'connector' && f.key === 'url' && fields.url?.trim() === state.fields.url));
  const ativo = def.requisitos(s).length > 0 && faltando(def, s).length === 0;
  const temAlgo = def.id === 'connector' ? s.servidor
    : def.id === 'claude' ? !!chaveLocal || s.chaves?.ANTHROPIC_API_KEY?.origem === 'app'
    : def.fields.some((f) => f.servidor && s.chaves?.[f.servidor]?.origem === 'app');

  const ligarAvisosIg = async () => {
    setBusy(true);
    setResult(null);
    try {
      await cApi('/api/instagram/notificacoes', { method: 'POST' });
      setResult({ ok: true, message: nm('Avisos ligados: quando alguém mandar Direct ou comentar, o Joe responde sozinho.') });
      await refreshConnector().catch(() => undefined);
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };

  const enviar = async () => {
    if (faltaCampo.length) return toast.err(`Preencha: ${faltaCampo.map((m) => m.label).join(', ')}`);
    setBusy(true);
    setResult(null);
    const clean = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]));
    try {
      if (def.id === 'connector') {
        const token = clean.token || state.fields.token || '';
        const r = await def.test!({ url: clean.url, token });
        setResult(r);
        if (r.ok) {
          setIntegration('connector', { status: 'conectado', fields: { url: clean.url, token }, connectedAt: nowISO(), lastError: undefined, ...(r.info ? { info: r.info } : {}) });
          if (r.info?.features.nfse && useApp.getState().hamilton.provider === 'simulador') setHamilton({ provider: 'focusnfe' });
          void onConnectorConnected();
          setFields({ url: clean.url });
          log('system', 'Servidor conectado.');
          toast.ok('Servidor conectado.');
        } else setIntegration('connector', { status: s.servidor ? 'conectado' : 'erro', lastError: r.message });
      } else if (def.id === 'claude') {
        const key = clean.apiKey;
        const r = await def.test!({ apiKey: key });
        if (r.ok && key) {
          if (s.servidor) {
            // vai para o servidor: vale em todos os aparelhos e para o Joe no WhatsApp
            await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { ANTHROPIC_API_KEY: key } }) });
            setSettings({ anthropicKey: '' });
            await refreshConnector();
            await recarregar();
            r.message = 'Chave guardada no servidor. Os 7 agentes estão com inteligência completa, em todos os aparelhos.';
          } else {
            setSettings({ anthropicKey: key });
            r.message = 'Chave ativada. Os 7 agentes estão com inteligência completa neste aparelho.';
          }
          setIntegration('claude', { status: 'conectado', fields: {}, connectedAt: nowISO(), lastError: undefined });
          log('system', 'Chave API do cérebro ativada.');
          setFields({});
          toast.ok('Cérebro ligado!');
        } else if (!r.ok) setIntegration('claude', { status: 'erro', fields: {}, lastError: r.message });
        setResult(r);
      } else {
        const valores = Object.fromEntries(def.fields.filter((f) => f.servidor && clean[f.key]).map((f) => [f.servidor!, clean[f.key]]));
        if (Object.keys(valores).length) {
          await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores }) });
          setFields({});
        }
        await refreshConnector();
        await recarregar();
        const r = def.test ? await def.test({}) : { ok: true, message: 'Pronto.' };
        setResult(r);
        setIntegration(def.id, r.ok ? { status: 'conectado', fields: {}, connectedAt: nowISO(), lastError: undefined } : { status: 'erro', fields: {}, lastError: r.message });
        if (r.ok) { log('system', `${def.name} ativado.`); toast.ok(r.message); }
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  };

  const apagar = async () => {
    if (!(await confirmDialog(def.id === 'connector' ? 'Desconectar o servidor? Os dados continuam neste aparelho, mas param de sincronizar.' : `Apagar as chaves de ${def.name}?`))) return;
    try {
      if (def.id === 'connector') {
        setIntegration('connector', { status: 'desconectado', fields: {}, connectedAt: undefined, info: undefined });
        onConnectorDisconnected();
        setHamilton({ provider: 'simulador', environment: 'homologacao' });
        setFields({});
      } else if (def.id === 'claude') {
        setSettings({ anthropicKey: '' });
        if (s.servidor && s.chaves?.ANTHROPIC_API_KEY?.origem === 'app') await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores: { ANTHROPIC_API_KEY: '' } }) });
        setIntegration('claude', { status: 'desconectado', fields: {} });
      } else {
        const valores = Object.fromEntries(def.fields.filter((f) => f.servidor && s.chaves?.[f.servidor]?.origem === 'app').map((f) => [f.servidor!, '']));
        if (Object.keys(valores).length) await cApi('/api/credenciais', { method: 'PUT', body: JSON.stringify({ valores }) });
        setIntegration(def.id, { status: 'desconectado', fields: {} });
      }
      await refreshConnector();
      await recarregar();
      setResult(null);
      toast.ok('Pronto, apagado.');
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      {naoPrecisa ? (
        <div className="banner good"><CheckCircle2 size={18} /><span className="small"><b>Aqui dentro do Claude não precisa de chave:</b>{nm(" os agentes já pensam pelo seu plano do Claude. A chave API serve para o app instalado fora do Claude e para o Joe responder sozinho no WhatsApp (com o servidor).")}</span></div>
      ) : foraDoAlcance ? (
        <div className="banner"><Info size={18} /><span className="small">Você está usando o app <b>dentro do Claude</b>, que não deixa o app falar com outros sites. Para ativar esta conexão, abra o <b>app instalado</b> (no endereço do seu servidor) e cole a chave lá. O manual abaixo vale do mesmo jeito.</span></div>
      ) : precisaServidor ? (
        <div className="banner"><AlertCircle size={18} /><span className="small grow">Esta conexão passa pelo <b>servidor da empresa</b>. Conecte o servidor primeiro.</span><button type="button" className="btn sm" style={{ background: AGENTS.hamilton.color }} onClick={() => abrir('connector')}>Ir para o servidor</button></div>
      ) : null}

      {def.fields.length > 0 && !naoPrecisa && (
        <div className="col key-area" style={{ gap: 12, ['--agent' as string]: color }}>
          <div className="row" style={{ gap: 8 }}><KeyRound size={18} color={color} /><b>Cole aqui</b></div>
          {def.fields.map((f) => {
            const srv = noServidor(f.servidor);
            const guardada = srv?.definida ? (srv.valor ? `Guardado no servidor: ${srv.valor}` : `✓ Guardada no servidor${srv.fim ? ` (termina em …${srv.fim})` : ''}. Para trocar, cole a nova.`) : null;
            const travado = foraDoAlcance || precisaServidor;
            return (
              <Field key={f.key} label={<>{f.label}{f.required && !srv?.definida ? ' *' : ''}</>} help={guardada ?? <>{f.ondeAchar && <span className="onde-achar">📍 Onde achar: {f.ondeAchar}</span>}{f.help}</>}>
                {f.options ? (
                  <select className="select" value={fields[f.key] ?? srv?.valor ?? ''} disabled={travado} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}>
                    <option value="">Selecione…</option>
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <div className="row" style={{ gap: 6 }}>
                    <input className="input grow" type={f.secret && !show[f.key] ? 'password' : 'text'} autoComplete="off" spellCheck={false} disabled={travado} value={fields[f.key] ?? ''} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })} placeholder={srv?.definida && f.secret ? '•••••••• (já guardada)' : (f.key === 'token' && mesmaSenha) ? '•••••••• (já guardada)' : f.placeholder} />
                    {f.secret && <button type="button" className="icon-btn" onClick={() => setShow({ ...show, [f.key]: !show[f.key] })} aria-label={show[f.key] ? 'Esconder' : 'Mostrar'}>{show[f.key] ? <EyeOff size={16} /> : <Eye size={16} />}</button>}
                  </div>
                )}
              </Field>
            );
          })}
          {def.id === 'connector' && s.servidor && <p className="xsmall muted">Conectado. Para trocar de servidor, cole o novo endereço e a nova senha.</p>}
          {def.id === 'claude' && chaveLocal && <p className="xsmall muted">✓ Já tem uma chave guardada neste aparelho (termina em …{chaveLocal.slice(-4)}). Para trocar, cole a nova.</p>}
        </div>
      )}

      {def.id === 'whatsapp' && s.servidor && cred && (
        <div className="col" style={{ gap: 8 }}>
          <b className="small">Para o passo 6 do manual (copie e cole na Meta)</b>
          {cred.webhookWhatsapp ? <CopyRow label="Endereço do webhook (URL de retorno)" value={cred.webhookWhatsapp} /> : <p className="xsmall muted">O servidor ainda não sabe o próprio endereço (PUBLIC_URL).</p>}
          {cred.chaves.WHATSAPP_VERIFY_TOKEN?.valor && <CopyRow label="Palavra-senha (token de verificação)" value={cred.chaves.WHATSAPP_VERIFY_TOKEN.valor} />}
        </div>
      )}

      {def.id === 'instagram' && !planoCliente() && s.servidor && cred && (
        <div className="col" style={{ gap: 8 }}>
          <b className="small">{nm("Para o passo 6 do manual: o Joe no Direct e nos comentários (copie e cole na Meta)")}</b>
          {cred.webhookInstagram ? <CopyRow label="Endereço do webhook (URL de retorno)" value={cred.webhookInstagram} /> : <p className="xsmall muted">O servidor ainda não sabe o próprio endereço (PUBLIC_URL).</p>}
          {cred.verificacaoInstagram && <CopyRow label="Palavra-senha (token de verificação)" value={cred.verificacaoInstagram} />}
          <button type="button" className="btn soft sm" style={{ alignSelf: 'flex-start' }} disabled={busy || !s.chaves?.INSTAGRAM_TOKEN?.definida} onClick={ligarAvisosIg}>Ligar avisos do Direct e comentários</button>
        </div>
      )}

      {(def.id === 'whatsapp' || def.id === 'instagram') && s.servidor && cred?.paginas && (
        <div className="col" style={{ gap: 8 }}>
          <b className="small">Links que a Meta pede no app (Configurações › Básico)</b>
          <CopyRow label="URL da Política de Privacidade" value={cred.paginas.privacidade} />
          <CopyRow label="URL dos Termos de Serviço" value={cred.paginas.termos} />
          <CopyRow label="URL de instruções de exclusão de dados" value={cred.paginas.exclusao} />
        </div>
      )}

      {result && <div className={cls('banner', result.ok ? 'good' : 'bad')} role="status">{result.ok ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}<span className="small">{result.message}</span></div>}

      {!naoPrecisa && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn lg grow" style={{ background: color }} disabled={busy || foraDoAlcance || precisaServidor} onClick={enviar}>
            {busy ? <Espera id="conexao" segundos={6} texto="Testando" curto /> : <><Send size={18} /> {!def.fields.length ? 'Testar' : preenchido || !ativo ? 'Enviar e ativar' : 'Testar de novo'}</>}
          </button>
          {temAlgo && <button type="button" className="btn ghost lg" disabled={busy} onClick={apagar}>{def.id === 'connector' ? 'Desconectar' : 'Apagar chave'}</button>}
        </div>
      )}
      {def.fields.length > 0 && !naoPrecisa && (
        <p className="xsmall muted">{def.id === 'connector' ? 'A senha do servidor fica guardada só neste aparelho.' : def.id === 'claude' ? 'Com o servidor, a chave fica no servidor (protegida). Sem servidor, fica só neste aparelho.' : 'As chaves vão direto para o seu servidor, guardadas com criptografia. Nunca ficam no celular.'}</p>
      )}
    </div>
  );
}

function StatusLinha({ def, s }: { def: IntegrationDef; s: Situacao }) {
  if (def.semChave) return <span className="chip good"><CheckCircle2 size={12} /> Já funciona</span>;
  const f = faltando(def, s);
  if (!f.length) return <span className="chip good"><CheckCircle2 size={12} /> Funcionando</span>;
  if (planoCliente()) return <span className="chip warn"><KeyRound size={12} /> Falta conectar</span>;
  return <span className="chip bad"><XCircle size={12} /> Falta: {f[0].label.replace(/ \(.*\)$/, '')}{f.length > 1 ? ` +${f.length - 1}` : ''}</span>;
}

function ConexaoCard({ def, s, onOpen }: { def: IntegrationDef; s: Situacao; onOpen: () => void }) {
  const f = faltando(def, s);
  return (
    <button type="button" className={cls('card conexao-card', !planoCliente() && !def.semChave && f.length > 0 && 'com-falta')} onClick={onOpen}>
      <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="row" style={{ gap: 4 }}>{def.agents.filter((a) => !planoCliente() || planoCliente()!.includes(a)).slice(0, 7).map((a) => <AgentAvatar key={a} id={a} size={def.agents.length > 3 ? 24 : 32} />)}</div>
        <StatusLinha def={def} s={s} />
      </div>
      <div>
        <b style={{ fontSize: 16 }}>{def.name}</b>
        <p className="small text2" style={{ marginTop: 4 }}>{def.short}</p>
      </div>
      <span className="small bold row" style={{ gap: 6 }}>{def.semChave ? <><BookOpen size={15} /> Ver como usar</> : f.length ? <><KeyRound size={15} /> {planoCliente() ? 'Conectar, com passo a passo' : 'Colocar a chave e ver o manual'}</> : <><BookOpen size={15} /> Ver detalhes</>}</span>
    </button>
  );
}

export function Integrations() {
  const { s, cred, recarregar } = useSituacao();
  const [open, setOpen] = useState<IntegrationId | null>(null);
  /** a chave API fica na própria tela (Passo 1); as outras abrem o painel lateral */
  const abrir = useCallback((id: IntegrationId) => {
    // cliente da revenda: o WhatsApp é a própria tela, não abre painel
    if (id === 'whatsapp' && planoCliente()) { setOpen(null); window.scrollTo(0, 0); return; }
    if (id !== 'claude') { setOpen(id); return; }
    setOpen(null);
    setTimeout(() => {
      const el = document.getElementById('chave-api');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.querySelector('input')?.focus({ preventScroll: true });
    }, 60);
  }, []);
  useEffect(() => {
    const abrirPedido = () => { const p = pegarPedido(); if (p) abrir(p); };
    abrirPedido();
    window.addEventListener('cvs-abrir-conexao', abrirPedido);
    return () => window.removeEventListener('cvs-abrir-conexao', abrirPedido);
  }, [abrir]);
  const def = open ? doCliente(integrationById(open)) : null;
  const claude = integrationById('claude');

  const plano = planoCliente(); // cliente da revenda: só os agentes dele e só as contas dos canais (cérebro e servidor já vêm incluídos)
  const porAgente = useMemo(() => (plano ?? AGENT_ORDER).map((a) => ({
    a,
    falta: PRECISA[a].filter((id) => !plano || (id !== 'claude' && id !== 'connector')).map((id) => integrationById(id)).filter((d) => faltando(doCliente(d), s).length > 0),
  })), [s.cerebro, s.servidor, s.features, s.chaves]); // eslint-disable-line react-hooks/exhaustive-deps
  const prontos = porAgente.filter((x) => !x.falta.length).length;

  const grupo = (g: IntegrationDef['grupo']) => INTEGRATIONS.filter((d) => d.grupo === g && d.id !== 'claude' && (!plano || (d.id !== 'connector' && (d.id !== 'instagram' || plano.includes('mac')) && d.agents.some((a) => plano.includes(a)))));
  // cliente: o WhatsApp tem o seu cartão grande no topo; aqui só as outras contas (se houver)
  const outrasContas = grupo('agente').filter((d) => d.id !== 'whatsapp');

  return (
    <div className="page">
      <div className="topbar"><div><h1>Conexões</h1><div className="sub">{plano ? (plano.length === 1 && plano[0] === 'joe' ? nm('Tudo o que o Joe precisa para atender sozinho.') : 'As contas que a sua equipe usa para trabalhar sozinha.') : <>Veja o que falta para cada agente, cole a chave e toque em <b>Enviar e ativar</b>. Cada conexão tem um manual “como conseguir”.</>}</div></div></div>

      {plano?.includes('joe') && <div id="whats"><ConectarWhatsapp paginas={cred?.paginas ?? null} onMudou={recarregar} /></div>}

      {!plano && <section className="card">
        <div className="card-title"><h3>{planoCliente()?.length === 1 ? `O que falta para o ${AGENTS[planoCliente()![0]].name}` : 'O que falta para cada agente'}</h3><span className={cls('chip', prontos === porAgente.length ? 'good' : '')}>{planoCliente()?.length === 1 ? (prontos ? 'pronto' : 'falta pouco') : `${prontos} de ${porAgente.length} prontos`}</span></div>
        <div className="falta-lista">
          {porAgente.map(({ a, falta }) => {
            const ag = AGENTS[a];
            return (
              <div key={a} className="falta-linha">
                <AgentAvatar id={a} size={40} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{ag.name}</b> <span className="xsmall muted">{ag.role}</span>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    {falta.length === 0
                      ? <span className="chip good"><CheckCircle2 size={12} /> Pronto para trabalhar</span>
                      : falta.map((d) => (
                        <button type="button" key={d.id} className="chip bad chip-btn" onClick={() => abrir(d.id)}>
                          <XCircle size={12} /> Falta: {d.id === 'claude' ? 'chave API' : d.name.replace(/ \(.*\)$/, '')} <span aria-hidden>›</span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>}

      {!plano && <><details className="card mapa-card mt16" open={prontos === 0 && !s.servidor}>
        <summary><KeyRound size={18} /> <b className="grow">Mapa das chaves: qual é cada uma, onde conseguir e onde colar</b><ChevronDown size={18} className="chev" /></summary>
        <p className="small text2 mt8">Você só precisa das chaves das coisas que vai usar. Toque em <b>Colar aqui</b> para ir direto ao campo certo — cada um tem o passo a passo de como conseguir.</p>
        <div className="mt12"><MapaDasChaves abrir={abrir} /></div>
      </details>

      <h2 className="secao-titulo">Passo 1 · A chave API do cérebro <span className="chip agent">vale para os 7 agentes</span></h2>
      <section className="card" id="chave-api">
        <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="row" style={{ gap: 4 }}>{claude.agents.map((a) => <AgentAvatar key={a} id={a} size={28} />)}</div>
          <StatusLinha def={claude} s={s} />
        </div>
        <p className="small text2 mt8">{claude.short}</p>
        <div className="mt12"><Requisitos def={claude} s={s} /></div>
        <div className="mt16"><ConexaoForm def={claude} s={s} cred={cred} recarregar={recarregar} abrir={abrir} /></div>
        <div className="mt16"><Manual def={claude} aberto={!s.cerebro} /></div>
      </section>

      <h2 className="secao-titulo">Passo 2 · O servidor da empresa</h2>
      <p className="small text2 secao-sub">Precisa dele para o WhatsApp, o Instagram, as notas fiscais e a agenda funcionarem sozinhos, 24 h por dia.</p>
      <div className="grid g2">{grupo('essencial').map((d) => <ConexaoCard key={d.id} def={d} s={s} onOpen={() => abrir(d.id)} />)}</div>

      </>}
      {(!plano || outrasContas.length > 0) && <><h2 className="secao-titulo">{plano ? (plano.includes('joe') ? 'Outras contas' : 'Suas contas') : 'Passo 3 · As contas de cada agente'}</h2>
      <div className="grid g2">{(plano ? outrasContas.map(doCliente) : grupo('agente')).map((d) => <ConexaoCard key={d.id} def={d} s={s} onOpen={() => abrir(d.id)} />)}</div></>}

      {!plano && grupo('extra').length > 0 && <><h2 className="secao-titulo">Extras</h2>
      <div className="grid g2">{grupo('extra').map((d) => <ConexaoCard key={d.id} def={d} s={s} onOpen={() => abrir(d.id)} />)}</div></>}

      {def && def.id !== 'claude' && (
        <Drawer open onClose={() => setOpen(null)}>
          <div style={{ padding: 22 }} className="col">
            <div className="row between">
              <div className="row" style={{ gap: 6 }}>{def.agents.filter((a) => !planoCliente() || planoCliente()!.includes(a)).slice(0, 4).map((a) => <AgentAvatar key={a} id={a} size={30} />)}</div>
              <button type="button" className="icon-btn plain" onClick={() => setOpen(null)} aria-label="Fechar"><X size={20} /></button>
            </div>
            <h2 className="mt16" style={{ fontSize: 22 }}>{def.name}</h2>
            <p className="small text2 mt8">{def.short}</p>
            {def.id === 'whatsapp' && s.servidor && <div className="mt16"><ConectarWhatsapp paginas={cred?.paginas ?? null} onMudou={recarregar} /></div>}
            {(def.id !== 'whatsapp' || !s.servidor) && <><div className="mt16"><Requisitos def={def} s={s} /></div>
            {!def.semChave && <div className="mt16"><ConexaoForm def={def} s={s} cred={cred} recarregar={recarregar} abrir={abrir} /></div>}
            <div className="mt16"><Manual def={def} aberto={!!def.semChave || faltando(def, s).length > 0} /></div></>}
            {!def.semChave && <p className="xsmall muted mt12"><b>Enquanto isso:</b> {def.worksWithout}</p>}
          </div>
        </Drawer>
      )}
    </div>
  );
}

