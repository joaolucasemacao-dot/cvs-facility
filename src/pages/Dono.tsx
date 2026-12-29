// Painel do dono da CVS: quanto cada empresa e cada agente gasta, quanto cada empresa paga, lucro e margem.
// Fica só neste aparelho (não vai para o servidor da empresa) e abre com um PIN.
import { Espera } from '../components/Espera';
import { n } from '../lib/nomes';
import { useEffect, useMemo, useState } from 'react';
import { Crown, Lock, Plus, RefreshCw, Trash2, Server, Smartphone, Calculator, BookOpen, ExternalLink } from 'lucide-react';
import { Empty, Field, Modal, Tabs, toast, confirmDialog } from '../components/ui';
import { custoUS, lerConsumoDe, type LinhaConsumo } from '../lib/consumo';
import { connectorConf, cleanUrl } from '../services/connector';
import { NOME_ORIGEM, NOME_PERFIL, agenteDaOrigem, estimativaMensalUS, familiaDe, precoParaMargem, resultado, type EmpresaDono, type Familia, type Perfil } from '../lib/dono';
import { useApp } from '../store/store';
import { uid } from '../lib/util';
import { BIBLIOTECA, CATEGORIAS, EXTERNAS, type Categoria } from '../jesse/biblioteca';

const CHAVE = 'cvs-dono-dados';
const CHAVE_PIN = 'cvs-dono-pin';
interface Dados { cotacao: number; custoImagemUS: number; empresas: EmpresaDono[] }
const lerDados = (): Dados => {
  try { const d = JSON.parse(localStorage.getItem(CHAVE) ?? ''); if (d && Array.isArray(d.empresas)) return { cotacao: 5.5, custoImagemUS: 0, ...d }; } catch { /* primeira vez */ }
  return { cotacao: Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5'), custoImagemUS: 0, empresas: [] };
};
async function hash(pin: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cvs-dono|${pin}`));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}
const reais = (v: number) => (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

function Cadeado({ onOk }: { onOk: () => void }) {
  const tem = !!localStorage.getItem(CHAVE_PIN);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const entrar = async () => {
    if (!tem) {
      if (!/^\d{4,8}$/.test(pin)) return toast.err('Use de 4 a 8 números.');
      if (pin !== pin2) return toast.err('Os dois PINs não batem.');
      localStorage.setItem(CHAVE_PIN, await hash(pin));
      toast.ok('PIN criado. Guarde bem: ele protege o painel do dono.');
      return onOk();
    }
    if ((await hash(pin)) === localStorage.getItem(CHAVE_PIN)) onOk();
    else toast.err('PIN errado.');
  };
  return (
    <div className="card" style={{ maxWidth: 420, margin: '40px auto' }}>
      <div className="col" style={{ gap: 12, alignItems: 'center', textAlign: 'center' }}>
        <Lock size={28} />
        <h2 style={{ fontSize: 20 }}>Painel do dono</h2>
        <p className="small text2">{tem ? 'Digite o seu PIN.' : 'Crie um PIN para que só você veja custos, mensalidades e lucro. Ele fica só neste aparelho.'}</p>
        <input className="input num" type="password" inputMode="numeric" autoComplete="off" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void entrar()} />
        {!tem && <input className="input num" type="password" inputMode="numeric" autoComplete="off" placeholder="Repita o PIN" value={pin2} onChange={(e) => setPin2(e.target.value)} />}
        <button className="btn primary" onClick={() => void entrar()}>{tem ? 'Entrar' : 'Criar PIN e entrar'}</button>
      </div>
    </div>
  );
}

interface Calculo { custoUS: number; porAgente: Record<string, number>; imagens: number; fonte: string; erro?: string }

async function calcular(e: EmpresaDono, custoImagemUS: number): Promise<Calculo> {
  const mes = mesAtual();
  if (e.fonte === 'estimativa') {
    return { custoUS: estimativaMensalUS(e.perfil ?? 'pequena', e.modeloAgentes ?? 'haiku', e.modeloJoe ?? 'haiku'), porAgente: {}, imagens: 0, fonte: 'Estimativa pelo porte' };
  }
  let linhas: LinhaConsumo[];
  try {
    const conf = e.fonte === 'este-aparelho' ? connectorConf() : e.url && e.token ? { url: cleanUrl(e.url), token: e.token } : null;
    if (e.fonte === 'servidor' && !conf) return { custoUS: 0, porAgente: {}, imagens: 0, fonte: 'Servidor', erro: 'Falta o endereço ou o token do servidor.' };
    linhas = (await lerConsumoDe(conf, e.fonte === 'este-aparelho')).linhas;
  } catch (err) {
    return { custoUS: 0, porAgente: {}, imagens: 0, fonte: 'Servidor', erro: err instanceof Error ? err.message : String(err) };
  }
  const doMes = linhas.filter((l) => l.dia.startsWith(mes));
  const porAgente: Record<string, number> = {};
  let imagens = 0;
  for (const l of doMes) {
    const ag = agenteDaOrigem(l.origem);
    // Muse tem preço fixo por imagem (US$ 0,01); Google: o valor por imagem informado aqui
    const c = ag === 'mac-imagem' && !/^muse-image/.test(l.modelo) ? l.chamadas * custoImagemUS : custoUS(l);
    if (ag === 'mac-imagem') imagens += l.chamadas;
    porAgente[ag] = (porAgente[ag] ?? 0) + c;
  }
  return { custoUS: Object.values(porAgente).reduce((a, b) => a + b, 0), porAgente, imagens, fonte: e.fonte === 'este-aparelho' ? 'Medido (esta empresa)' : 'Medido (servidor da empresa)' };
}

function EditarEmpresa({ e, onSalvar, onFechar }: { e: EmpresaDono; onSalvar: (e: EmpresaDono) => void; onFechar: () => void }) {
  const [d, setD] = useState(e);
  const num = (v: string) => Number(v.replace(/\./g, '').replace(',', '.')) || 0;
  return (
    <Modal open onClose={onFechar} title={e.nome ? `Editar ${e.nome}` : 'Nova empresa cliente'}
      footer={<><button className="btn ghost" onClick={onFechar}>Cancelar</button><button className="btn primary" onClick={() => { if (!d.nome.trim()) return toast.err('Dê um nome.'); onSalvar(d); }}>Salvar</button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Nome da empresa"><input className="input" value={d.nome} onChange={(x) => setD({ ...d, nome: x.target.value })} /></Field>
        <div className="grid g2">
          <Field label="Quanto ela paga por mês (R$)"><input className="input num" inputMode="decimal" defaultValue={d.mensalidade ? String(d.mensalidade).replace('.', ',') : ''} onBlur={(x) => setD({ ...d, mensalidade: num(x.target.value) })} placeholder="ex.: 497" /></Field>
          <Field label="Outros custos por mês (R$)" help="Servidor, plano de notas, WhatsApp…"><input className="input num" inputMode="decimal" defaultValue={d.outrosCustos ? String(d.outrosCustos).replace('.', ',') : ''} onBlur={(x) => setD({ ...d, outrosCustos: num(x.target.value) })} placeholder="ex.: 60" /></Field>
        </div>
        <Field label="De onde vem o gasto de IA">
          <select className="select" value={d.fonte} onChange={(x) => setD({ ...d, fonte: x.target.value as EmpresaDono['fonte'] })}>
            <option value="servidor">Medido no servidor da empresa (mais preciso)</option>
            <option value="este-aparelho">É a empresa aberta neste aparelho</option>
            <option value="estimativa">Estimativa pelo porte (ainda não tem servidor)</option>
          </select>
        </Field>
        {d.fonte === 'servidor' && (
          <div className="grid g2">
            <Field label="Endereço do servidor"><input className="input" inputMode="url" value={d.url ?? ''} onChange={(x) => setD({ ...d, url: x.target.value })} placeholder="https://cvs-empresa.onrender.com" /></Field>
            <Field label="Token do servidor"><input className="input" type="password" autoComplete="off" value={d.token ?? ''} onChange={(x) => setD({ ...d, token: x.target.value })} /></Field>
          </div>
        )}
        {d.fonte === 'estimativa' && (
          <div className="grid g3">
            <Field label="Porte"><select className="select" value={d.perfil ?? 'pequena'} onChange={(x) => setD({ ...d, perfil: x.target.value as Perfil })}>{(Object.keys(NOME_PERFIL) as Perfil[]).map((p) => <option key={p} value={p}>{NOME_PERFIL[p]}</option>)}</select></Field>
            <Field label="Modelo dos agentes"><select className="select" value={d.modeloAgentes ?? 'haiku'} onChange={(x) => setD({ ...d, modeloAgentes: x.target.value as Familia })}><option value="haiku">Haiku</option><option value="sonnet">Sonnet</option><option value="opus">Opus</option></select></Field>
            <Field label={n("Modelo do Joe")}><select className="select" value={d.modeloJoe ?? 'haiku'} onChange={(x) => setD({ ...d, modeloJoe: x.target.value as Familia })}><option value="opus">Opus</option><option value="sonnet">Sonnet</option><option value="haiku">Haiku</option></select></Field>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Simulador({ cotacao }: { cotacao: number }) {
  const [perfil, setPerfil] = useState<Perfil>('media');
  const [ag, setAg] = useState<Familia>('haiku');
  const [joe, setJoe] = useState<Familia>('haiku');
  const [outros, setOutros] = useState(60);
  const [margem, setMargem] = useState(70);
  const custo = estimativaMensalUS(perfil, ag, joe) * cotacao + outros;
  return (
    <div className="card">
      <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Calculator size={18} /> Quanto cobrar</h3><span className="hint">estimativa — confira depois com o gasto medido</span></div>
      <div className="grid g3">
        <Field label="Porte"><select className="select" value={perfil} onChange={(e) => setPerfil(e.target.value as Perfil)}>{(Object.keys(NOME_PERFIL) as Perfil[]).map((p) => <option key={p} value={p}>{NOME_PERFIL[p]}</option>)}</select></Field>
        <Field label="Modelo dos agentes"><select className="select" value={ag} onChange={(e) => setAg(e.target.value as Familia)}><option value="haiku">Haiku 5.5</option><option value="sonnet">Sonnet 5.5</option><option value="opus">Opus 5.5</option></select></Field>
        <Field label={n("Modelo do Joe")}><select className="select" value={joe} onChange={(e) => setJoe(e.target.value as Familia)}><option value="opus">Opus 5.5</option><option value="sonnet">Sonnet 5.5</option><option value="haiku">Haiku 5.5</option></select></Field>
        <Field label="Outros custos (R$/mês)"><input className="input num" inputMode="decimal" value={outros} onChange={(e) => setOutros(Number(e.target.value) || 0)} /></Field>
        <Field label="Margem que você quer (%)"><input className="input num" inputMode="numeric" value={margem} onChange={(e) => setMargem(Math.min(95, Math.max(0, Number(e.target.value) || 0)))} /></Field>
      </div>
      <div className="grid g3 mt12">
        <div className="consumo-box"><span className="xsmall muted">Custo por mês</span><b>{reais(custo)}</b><span className="xsmall muted">IA {reais(custo - outros)} + outros {reais(outros)}</span></div>
        <div className="consumo-box"><span className="xsmall muted">Cobre pelo menos</span><b>{reais(precoParaMargem(custo, margem / 100))}</b><span className="xsmall muted">para {margem}% de margem</span></div>
        <div className="consumo-box"><span className="xsmall muted">Lucro por empresa</span><b>{reais(precoParaMargem(custo, margem / 100) - custo)}</b><span className="xsmall muted">por mês</span></div>
      </div>
    </div>
  );
}

function CatalogoSkills() {
  const [cat, setCat] = useState<Categoria | 'externas'>('externas');
  return (
    <div className="col" style={{ gap: 12 }}>
      <p className="small text2">{n("Área técnica: o cliente nunca vê esta lista. A Jesse escolhe sozinha só as especialidades de cada pedido (Visual Skill Router). Detalhes em docs/JESSE.md.")}</p>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className={`chip chip-btn ${cat === 'externas' ? 'agent' : ''}`} onClick={() => setCat('externas')}>Skills externas ({EXTERNAS.length})</button>
        {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <button key={c} className={`chip chip-btn ${cat === c ? 'agent' : ''}`} onClick={() => setCat(c)}>{CATEGORIAS[c]} ({BIBLIOTECA.filter((s) => s.categoria === c).length})</button>)}
      </div>
      {cat === 'externas' ? (
        <div className="grid g2">
          {EXTERNAS.map((x) => (
            <div key={x.id} className="catalogo-skill">
              <div className="row between" style={{ gap: 8 }}><b className="small">{x.nome}</b><span className={`chip ${x.status === 'instalada' ? 'good' : x.status === 'não instalada' ? 'bad' : ''}`}>{x.status}</span></div>
              <span className="xsmall muted">{x.repositorio} · licença {x.licenca}{x.commit ? ` · versão ${x.commit}` : ''}</span>
              <span className="xsmall">{x.verificacao}</span>
              <span className="xsmall text2">Uso na CVS: {x.uso}</span>
              <span className="xsmall muted">Dependências: {x.dependencias}</span>
              <a className="xsmall row" style={{ gap: 4 }} href={x.url} target="_blank" rel="noreferrer"><ExternalLink size={12} /> {x.url.replace('https://', '')}</a>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid g2">
          {BIBLIOTECA.filter((s) => s.categoria === cat).map((s) => (
            <div key={s.id} className="catalogo-skill">
              <div className="row between" style={{ gap: 8 }}><b className="small">{s.nome}</b><span className="chip">{s.fontes.length ? 'CVS + externa' : 'CVS'}</span></div>
              <span className="xsmall text2">{s.descricao}</span>
              {s.gatilhos.length > 0 && <span className="xsmall muted">Ativa com: {s.gatilhos.slice(0, 6).join(', ')}</span>}
              {s.fontes.length > 0 && <span className="xsmall muted">Baseada em: {s.fontes.map((f) => EXTERNAS.find((x) => x.id === f)?.repositorio).filter((v, i, a) => v && a.indexOf(v) === i).join(', ')}</span>}
              <span className="xsmall muted">Arquivo: skills/jesse/cvs/{s.id}/SKILL.md</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DonoPage() {
  const [aberto, setAberto] = useState(false);
  const [tab, setTab] = useState<'lucro' | 'agentes' | 'cobrar' | 'skills'>('lucro');
  const [dados, setDados] = useState<Dados>(lerDados);
  const [calc, setCalc] = useState<Record<string, Calculo>>({});
  const [carregando, setCarregando] = useState(false);
  const [editar, setEditar] = useState<EmpresaDono | null>(null);
  const empresaAberta = useApp((s) => s.company.tradeName || s.company.name);
  const modeloJoe = useApp((s) => s.settings.modeloJoe || s.settings.model);
  const salvar = (d: Dados) => { setDados(d); localStorage.setItem(CHAVE, JSON.stringify(d)); };
  // primeira vez: já cadastra a empresa aberta neste aparelho
  useEffect(() => {
    if (!aberto || dados.empresas.length) return;
    salvar({ ...dados, empresas: [{ id: uid('em_'), nome: empresaAberta || 'Esta empresa', mensalidade: 0, outrosCustos: 0, fonte: 'este-aparelho' }] });
  }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  const atualizar = async () => {
    setCarregando(true);
    const r: Record<string, Calculo> = {};
    for (const e of dados.empresas) r[e.id] = await calcular(e, dados.custoImagemUS);
    setCalc(r);
    setCarregando(false);
  };
  useEffect(() => { if (aberto) void atualizar(); }, [aberto, dados]); // eslint-disable-line react-hooks/exhaustive-deps

  const linhas = useMemo(() => dados.empresas.map((e) => ({ e, c: calc[e.id], r: resultado(e, (calc[e.id]?.custoUS ?? 0) * dados.cotacao) })), [dados, calc]);
  const total = linhas.reduce((a, x) => ({ receita: a.receita + x.r.receita, custo: a.custo + x.r.custo, lucro: a.lucro + x.r.lucro }), { receita: 0, custo: 0, lucro: 0 });
  const porAgente = useMemo(() => {
    const t: Record<string, number> = {};
    for (const x of linhas) for (const [k, v] of Object.entries(x.c?.porAgente ?? {})) t[k] = (t[k] ?? 0) + v;
    return Object.entries(t).sort((a, b) => b[1] - a[1]);
  }, [linhas]);

  if (!aberto) return <div className="page"><Cadeado onOk={() => setAberto(true)} /></div>;
  return (
    <div className="page">
      <div className="row between wrap" style={{ gap: 10 }}>
        <h1 className="row" style={{ gap: 10, fontSize: 24 }}><Crown size={24} /> Painel do dono</h1>
        <div className="row" style={{ gap: 8 }}>
          <label className="row xsmall" style={{ gap: 6 }}>US$ 1 = R$ <input className="input num" style={{ width: 76, height: 34 }} inputMode="decimal" defaultValue={String(dados.cotacao).replace('.', ',')} onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (v > 0) salvar({ ...dados, cotacao: v }); }} /></label>
          <button className="btn ghost sm" disabled={carregando} onClick={() => void atualizar()}>{carregando ? <Espera id="contas-dono" segundos={3} texto="Somando" curto /> : <><RefreshCw size={14} /> Atualizar</>}</button>
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'lucro', label: 'Lucro por empresa' }, { id: 'agentes', label: 'Gasto por agente' }, { id: 'cobrar', label: 'Quanto cobrar' }, { id: 'skills', label: n('Skills da Jesse') }]} />
      <div className="mt16">
        {tab === 'lucro' && (
          <div className="col" style={{ gap: 14 }}>
            <div className="grid g3">
              <div className="consumo-box"><span className="xsmall muted">Receita do mês</span><b>{reais(total.receita)}</b><span className="xsmall muted">{dados.empresas.length} empresa(s)</span></div>
              <div className="consumo-box"><span className="xsmall muted">Custo do mês</span><b>{reais(total.custo)}</b><span className="xsmall muted">IA + outros custos</span></div>
              <div className="consumo-box"><span className="xsmall muted">Lucro do mês</span><b style={{ color: total.lucro < 0 ? 'var(--bad)' : undefined }}>{reais(total.lucro)}</b><span className="xsmall muted">margem {pct(total.receita ? total.lucro / total.receita : null)}</span></div>
            </div>
            <div className="card">
              <div className="card-title"><h3>Empresas</h3><button className="btn soft sm" onClick={() => setEditar({ id: uid('em_'), nome: '', mensalidade: 0, outrosCustos: 0, fonte: 'servidor' })}><Plus size={14} /> Adicionar empresa</button></div>
              {!dados.empresas.length ? <Empty icon={<Crown size={22} />} title="Nenhuma empresa" /> : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="table">
                    <thead><tr><th>Empresa</th><th>Paga</th><th>IA no mês</th><th>Outros</th><th>Lucro</th><th>Margem</th><th /></tr></thead>
                    <tbody>
                      {linhas.map(({ e, c, r }) => (
                        <tr key={e.id}>
                          <td><b className="small">{e.nome}</b><div className="xsmall muted row" style={{ gap: 4 }}>{e.fonte === 'estimativa' ? <Calculator size={11} /> : e.fonte === 'servidor' ? <Server size={11} /> : <Smartphone size={11} />}{c?.erro ? <span style={{ color: 'var(--bad)' }}>{c.erro}</span> : c?.fonte ?? '…'}</div></td>
                          <td className="num">{e.mensalidade ? reais(r.receita) : <button className="btn ghost sm" onClick={() => setEditar(e)}>informar</button>}</td>
                          <td className="num">{c ? reais(r.custoIA) : '…'}</td>
                          <td className="num">{reais(r.outros)}</td>
                          <td className="num" style={{ color: r.lucro < 0 ? 'var(--bad)' : undefined }}>{reais(r.lucro)}</td>
                          <td><span className={`chip ${r.margem === null ? '' : r.margem >= 0.5 ? 'good' : r.margem >= 0.2 ? '' : 'bad'}`}>{pct(r.margem)}{r.margem !== null && r.margem < 0.2 ? ' · baixa' : ''}</span></td>
                          <td className="row" style={{ gap: 4 }}>
                            <button className="btn ghost sm" onClick={() => setEditar(e)}>Editar</button>
                            <button className="icon-btn sm plain" aria-label="Remover" onClick={async () => { if (await confirmDialog(`Tirar ${e.nome} do painel?`)) salvar({ ...dados, empresas: dados.empresas.filter((x) => x.id !== e.id) }); }}><Trash2 size={14} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="xsmall muted mt12">"Medido" vem do consumo real de tokens (preços oficiais: Opus 5.5 US$ 4/20, Sonnet 5.5 US$ 2/10, Haiku 5.5 US$ 0,10/0,50 por milhão). "Estimativa" usa o porte da empresa. Dentro do Claude (plano), os agentes não geram custo por token. O plano de notas fiscais (Focus NFe) e o servidor entram em "Outros".</p>
            </div>
          </div>
        )}
        {tab === 'agentes' && (
          <div className="card">
            <div className="card-title"><h3>Gasto por agente no mês</h3><span className="hint">todas as empresas medidas</span></div>
            {!porAgente.length ? <Empty icon={<Crown size={22} />} title="Ainda sem consumo medido" text="O gasto aparece quando os agentes usam a chave da API (app instalado ou servidor)." /> : (
              <table className="table">
                <thead><tr><th>Agente</th><th>Custo</th><th>Parte</th></tr></thead>
                <tbody>
                  {porAgente.map(([k, v]) => {
                    const tot = porAgente.reduce((a, x) => a + x[1], 0) || 1;
                    return <tr key={k}><td>{NOME_ORIGEM[k] ?? k}</td><td className="num">{reais(v * dados.cotacao)}</td><td><div className="row" style={{ gap: 8 }}><div style={{ height: 8, width: `${Math.max(2, (v / tot) * 160)}px`, borderRadius: 4, background: 'var(--ink)' }} /><span className="xsmall">{Math.round((v / tot) * 100)}%</span></div></td></tr>;
                  })}
                </tbody>
              </table>
            )}
            <div className="row wrap mt12" style={{ gap: 10 }}>
              <label className="row xsmall" style={{ gap: 6 }}>{n("Custo por imagem gerada pela Jesse (US$) ")}<input className="input num" style={{ width: 80, height: 34 }} inputMode="decimal" defaultValue={String(dados.custoImagemUS).replace('.', ',')} onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (v >= 0) salvar({ ...dados, custoImagemUS: v }); }} /></label>
              <span className="xsmall muted grow">{n("O Google cobra por imagem; confira o valor no painel de cobrança do Google e informe aqui. Joe no WhatsApp desta empresa: ")}{familiaDe(modeloJoe || 'opus')}.</span>
            </div>
          </div>
        )}
        {tab === 'cobrar' && <Simulador cotacao={dados.cotacao} />}
        {tab === 'skills' && <div className="card"><div className="card-title"><h3 className="row" style={{ gap: 8 }}><BookOpen size={18} />{n(" Catálogo técnico da Jesse")}</h3><span className="hint">{BIBLIOTECA.length} especialidades + {EXTERNAS.filter((x) => x.status !== 'não instalada').length} skills externas instaladas</span></div><CatalogoSkills /></div>}
      </div>
      {editar && <EditarEmpresa e={editar} onFechar={() => setEditar(null)} onSalvar={(e) => { const existe = dados.empresas.some((x) => x.id === e.id); salvar({ ...dados, empresas: existe ? dados.empresas.map((x) => (x.id === e.id ? e : x)) : [...dados.empresas, e] }); setEditar(null); toast.ok('Salvo.'); }} />}
    </div>
  );
}
