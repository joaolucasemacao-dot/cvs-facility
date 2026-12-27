import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Copy, Radio, Share2 } from 'lucide-react';
import { Empty, Field, Modal, Spinner, confirmDialog, toast } from '../../components/ui';
import { go } from '../../components/router';
import { ESTADOS, PLATAFORMAS, gemeo, paraCampo, quando, viva, type Painel, type Resposta, type Reuniao } from '../../services/clone';

const FUSOS = ['America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco', 'America/Noronha', 'Europe/Lisbon', 'America/New_York', 'UTC'];
const MODOS = [['autonomo', 'Conduz sozinho'], ['participar', 'Participa e pede sua aprovação'], ['ouvir', 'Só escuta e resume']] as const;
const mostrar = (e: HTMLElement | null) => e?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); // fora do componente: só rola quando o aviso aparece
const novoPedido = () => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function Agendar({ painel, aberto, fechar, feito, mudar }: { painel: Painel; aberto: boolean; fechar: () => void; feito: () => void; mudar?: Reuniao | null }) {
  const servem = painel.clones.filter((c) => c.estado === 'aprovado' && c.ativo && !c.revogadoEm), fusos = [...new Set([painel.fuso, Intl.DateTimeFormat().resolvedOptions().timeZone, ...FUSOS])];
  const inicial = () => ({ clone: servem[0]?.id ?? '', titulo: '', agora: false, quando: paraCampo(Math.ceil((Date.now() + 3600_000) / 1800_000) * 1800_000, painel.fuso), minutos: 60, link: '', modo: 'autonomo', fuso: painel.fuso });
  const [f, setF] = useState(inicial), [r, setR] = useState<Resposta | null>(null), [indo, setIndo] = useState(false), [pedido, setPedido] = useState(novoPedido);
  useEffect(() => { if (aberto) { setR(null); setPedido(novoPedido()); setF(mudar ? { ...inicial(), clone: mudar.clone, titulo: mudar.titulo, quando: paraCampo(mudar.inicio, mudar.fuso), fuso: mudar.fuso, minutos: Math.round((mudar.fim - mudar.inicio) / 60_000) } : inicial()); } }, [aberto]); // eslint-disable-line
  const mandar = async (outra: Partial<typeof f> = {}) => {
    const d = { ...f, ...outra }; setF(d); setIndo(true);
    try {
      const x = mudar ? await gemeo.reagendar(mudar.id, d.quando, d.fuso, d.minutos) : await gemeo.agendar({ clone: d.clone, titulo: d.titulo, ...(d.agora ? {} : { quando: d.quando }), minutos: d.minutos, link: d.link.trim(), modo: d.modo, fuso: d.fuso, pedido });
      setR(x); if (x.aceita || x.pendente) feito(); else setPedido(novoPedido());
    } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); }
  };
  const mudo = (k: Partial<typeof f>) => { setF({ ...f, ...k }); setR(null); };
  const ok = r?.aceita ? r.reuniao : null;
  return (
    <Modal open={aberto} onClose={fechar} title={mudar ? 'Mudar o horário' : 'Mandar o clone para uma reunião'}
      footer={ok || (r && !r.aceita && r.pendente) ? <button className="btn primary" onClick={fechar}>Entendi</button> : <><button className="btn ghost" onClick={fechar}>Cancelar</button><button className="btn primary" disabled={indo || !f.clone} onClick={() => void mandar()}>{indo && <Spinner />} {mudar ? 'Mudar horário' : f.agora ? 'Mandar agora' : 'Agendar'}</button></>}>
      {ok ? <Combinado r={ok} aviso={r?.aceita ? r.aviso : undefined} /> : (
        <div className="stack">
          {!servem.length && !mudar && <div className="banner">Nenhum clone aprovado e ativo. Aprove na sala de testes e ligue o clone primeiro.</div>}
          {!mudar && <>
            {servem.length > 1 && <Field label="Qual clone vai?"><select className="select" value={f.clone} onChange={(e) => mudo({ clone: e.target.value })}>{servem.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>}
            <Field label="Assunto"><input className="input" value={f.titulo} maxLength={120} placeholder="Ex.: Proposta do condomínio Sol" onChange={(e) => mudo({ titulo: e.target.value })} /></Field>
            <Field label="Link da reunião" help="Meet, Zoom ou Teams. Deixe em branco para eu criar uma sala da CVS e te dar o link."><input className="input" value={f.link} inputMode="url" placeholder="Cole o link aqui" onChange={(e) => mudo({ link: e.target.value })} /></Field>
            <label className="cl-caixa"><input type="checkbox" checked={f.agora} onChange={(e) => mudo({ agora: e.target.checked })} /><span className="small">A reunião é agora</span></label>
          </>}
          <div className="grid g2">
            {!f.agora && <Field label="Dia e hora"><input className="input" type="datetime-local" value={f.quando} onChange={(e) => mudo({ quando: e.target.value })} /></Field>}
            <Field label="Duração"><select className="select" value={f.minutos} onChange={(e) => mudo({ minutos: Number(e.target.value) })}>{[...new Set([15, 30, 45, 60, 90, 120, 180, f.minutos])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutos` : `${m / 60} hora${m > 60 ? 's' : ''}`}</option>)}</select></Field>
            {!f.agora && <Field label="Fuso horário"><select className="select" value={f.fuso} onChange={(e) => mudo({ fuso: e.target.value })}>{fusos.map((x) => <option key={x}>{x}</option>)}</select></Field>}
            {!mudar && <Field label="O que ele faz"><select className="select" value={f.modo} onChange={(e) => mudo({ modo: e.target.value })}>{MODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>}
          </div>
          {r && !r.aceita && (
            <div ref={mostrar} className={`banner ${r.pendente ? '' : 'bad'}`} role="alert"><div className="grow"><b>{r.pendente ? 'Ainda não está agendada' : 'Não agendei'}</b><p>{r.motivo}</p>
              <div className="row wrap mt8">
                {r.livre ? <button className="btn sm ghost" onClick={() => void mandar({ quando: paraCampo(r.livre!, f.fuso), agora: false })}>Usar {quando(r.livre, f.fuso)}</button> : null}
                {!mudar && r.outros?.map((o) => <button key={o.id} className="btn sm ghost" onClick={() => void mandar({ clone: o.id })}>Mandar {o.nome}</button>)}
              </div></div></div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** o que falta para o clone chegar lá, dito com todas as letras */
function Combinado({ r, aviso }: { r: Reuniao; aviso?: string }) {
  return (
    <div className="stack">
      <div className="banner good"><b>{viva(r) ? 'O clone está indo para a sala.' : 'Agendado.'}</b></div>
      <p><b>{r.titulo}</b><br />{quando(r.inicio, r.fuso)} · {r.cloneNome} · {PLATAFORMAS[r.plataforma] ?? r.plataforma}</p>
      {aviso && <div className="banner">{aviso}</div>}
      <ComoEntra r={r} />
    </div>
  );
}
export function ComoEntra({ r }: { r: Reuniao }) {
  if (r.entrada === 'sala') return <div><p className="small text2">Mande este link para quem vai participar. Abre em qualquer celular, sem instalar nada:</p><div className="row mt8"><input className="input grow" readOnly value={r.convidar} onFocus={(e) => e.target.select()} /><Copiar texto={r.convidar} /></div></div>;
  if (r.entrada === 'ponte') return <p className="small text2">Ele pede para entrar pelo link na hora marcada. Se houver sala de espera, alguém precisa aceitá-lo.</p>;
  return <div className="banner"><div><b>No {PLATAFORMAS[r.plataforma]} ele não entra sozinho.</b><p>Essa plataforma não libera a entrada direta de um clone. Alguém que esteja na reunião, num computador, abre “Levar para a reunião” e compartilha a aba do clone.</p></div></div>;
}
const Copiar = ({ texto }: { texto: string }) => <button className="icon-btn" aria-label="Copiar link" onClick={() => void navigator.clipboard.writeText(texto).then(() => toast.ok('Link copiado.'), () => toast.err('Não consegui copiar. Selecione o link e copie.'))}><Copy size={18} /></button>;

export async function levar(r: Reuniao) {
  // a aba precisa abrir no mesmo toque, antes de o servidor responder, senão o navegador bloqueia
  const aba = window.open('about:blank', '_blank');
  try {
    const e = await gemeo.entrada(r.id, 'ponte'), url = new URL('sala.html', r.convidar.split('#')[0]);
    url.hash = `ponte=${encodeURIComponent(e.token)}&em=${encodeURIComponent(e.url)}&assistida=1`;
    if (aba) { aba.opener = null; aba.location.href = url.href; } else toast.err('O navegador bloqueou a nova aba. Libere pop-ups para este site.');
  } catch (e) { aba?.close(); toast.err((e as Error).message); }
}

export function Reunioes({ painel, recarregar }: { painel: Painel; recarregar: () => void }) {
  const [l, setL] = useState<Reuniao[] | null>(null), [erro, setErro] = useState(''), [aberto, setAberto] = useState(false), [mudar, setMudar] = useState<Reuniao | null>(null);
  const carregar = useCallback(() => gemeo.reunioes(Date.now() - 90 * 86400_000, Date.now() + 400 * 86400_000).then((x) => { setL(x); setErro(''); }, (e: Error) => setErro(e.message)), []);
  useEffect(() => { void carregar(); const t = setInterval(() => { if (!document.hidden) void carregar(); }, 8000); return () => clearInterval(t); }, [carregar]);
  const agora = (l ?? []).filter(viva), depois = (l ?? []).filter((r) => r.estado === 'agendada').sort((a, b) => a.inicio - b.inicio), antes = (l ?? []).filter((r) => !viva(r) && r.estado !== 'agendada');
  const cancelar = async (r: Reuniao) => { if (await confirmDialog(`Cancelar “${r.titulo}”? O clone não vai participar.`)) await gemeo.cancelar(r.id).then(() => { toast.ok('Reunião cancelada.'); void carregar(); }, (e: Error) => toast.err(e.message)); };
  const linha = (r: Reuniao, resto?: React.ReactNode) => (
    <li key={r.id}><div className="grow"><div className="row wrap"><b>{r.titulo}</b><span className={`chip ${ESTADOS[r.estado].tom}`}>{ESTADOS[r.estado].nome}</span></div><div className="small muted">{quando(r.inicio, r.fuso)} · {r.cloneNome} · {PLATAFORMAS[r.plataforma] ?? r.plataforma}{r.origem === 'whatsapp' ? ' · pedida pelo WhatsApp' : ''}</div>{r.motivo && !viva(r) && <div className="small text2">{r.motivo}</div>}
      <div className="row wrap mt8">{resto}</div></div></li>
  );
  return (
    <div className="stack">
      <div className="row between wrap"><h2 style={{ fontSize: 21 }}>Reuniões</h2><button className="btn primary" onClick={() => { setMudar(null); setAberto(true); }}><CalendarPlus size={18} /> Mandar para uma reunião</button></div>
      {erro && <div className="banner bad">{erro}</div>}
      {painel.pendentes.map((p) => <div key={p.id} className="banner"><div className="grow"><b>Ainda não agendada: {p.titulo || 'Reunião'}</b>{p.inicio ? ` (${quando(p.inicio, painel.fuso)})` : ''}<p>O servidor das reuniões estava fora do ar. Continuo tentando e aviso.</p></div><button className="btn sm ghost" onClick={() => void gemeo.desistir(p.id).then(recarregar, (e: Error) => toast.err(e.message))}>Desistir</button></div>)}
      {!l && !erro ? <div className="card row"><Spinner /> Carregando…</div> : (
        <>
          {agora.length > 0 && <div className="card"><h3 style={{ fontSize: 17 }}>Agora</h3><ul className="cl-lista">{agora.map((r) => linha(r, <><button className="btn sm primary" onClick={() => go(`/clone/reuniao/${r.id}`)}><Radio size={16} /> Acompanhar</button>{r.entrada === 'assistida' && <button className="btn sm ghost" onClick={() => void levar(r)}><Share2 size={16} /> Levar para a reunião</button>}</>))}</ul></div>}
          <div className="card"><h3 style={{ fontSize: 17 }}>Próximas</h3>{depois.length ? <ul className="cl-lista">{depois.map((r) => linha(r, <><button className="btn sm ghost" onClick={() => go(`/clone/reuniao/${r.id}`)}>Abrir</button><button className="btn sm ghost" onClick={() => { setMudar(r); setAberto(true); }}>Mudar horário</button><button className="btn sm danger" onClick={() => void cancelar(r)}>Cancelar</button></>))}</ul> : <Empty icon={<CalendarPlus size={22} />} title="Nada marcado" text="Agende aqui, ou mande o link para o Joe no WhatsApp." />}</div>
          {antes.length > 0 && <div className="card"><h3 style={{ fontSize: 17 }}>Histórico</h3><ul className="cl-lista">{antes.slice(0, 40).map((r) => linha(r, <button className="btn sm ghost" onClick={() => go(`/clone/reuniao/${r.id}`)}>{r.ata ? 'Ver resumo' : 'Ver detalhes'}</button>))}</ul></div>}
        </>
      )}
      <Agendar painel={painel} aberto={aberto} mudar={mudar} fechar={() => setAberto(false)} feito={() => { void carregar(); recarregar(); }} />
    </div>
  );
}
