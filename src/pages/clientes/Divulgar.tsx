// Divulgação dos clientes da revenda: um carrossel por empresa e anúncio para todas de uma vez, com o total na tela.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Megaphone, Sparkles } from 'lucide-react';
import { Fita, LevarCarrossel, LigarAnuncios } from '../../components/Carrossel';
import { soltarConfete } from '../../components/Confete';
import { Espera } from '../../components/Espera';
import { Field, Modal, confirmDialog, toast } from '../../components/ui';
import { paletaOk } from '../../jesse/estudio';
import { aiReady } from '../../lib/ai';
import { erroDaVerba, lerCidade } from '../../lib/anuncios';
import type { DadosCarrossel } from '../../lib/carrossel';
import { FERRAMENTAS, FERRAMENTA_IDS, type FerramentaId } from '../../lib/ferramentas';
import { cls, money } from '../../lib/util';
import { anunciar, ligarConta, paginasDaConta, pausarTodos, useAnuncios, type Escolha } from '../../services/anuncios';
import { fazerCarrossel, type Pronto } from '../../services/carrossel';
import { cApi } from '../../services/connector';
import { EscolherVerba, LinhaAnuncio } from '../../components/Anuncio';

export interface PerfilResumo { faz: string; cidade: string; uf: string; pagina: string; whats: string; segmento: string; instagram: string; vende: string[]; cores: unknown; fechados: number }
export interface Empresa { id: string; nome: string; empresa: string; ativo: boolean; perfil: PerfilResumo }

const dados = (c: Empresa): DadosCarrossel => ({ nome: c.empresa || c.nome, faz: c.perfil.faz, segmento: c.perfil.segmento, cidade: c.perfil.cidade, vende: c.perfil.vende });
const opcoes = (c: Empresa) => ({ cores: paletaOk(c.perfil.cores) ? c.perfil.cores : null, handle: c.perfil.instagram });
const guardarPerfil = (id: string, p: Partial<Pick<PerfilResumo, 'faz' | 'cidade' | 'uf' | 'pagina'>>) => cApi(`/api/clientes/${id}`, { method: 'PUT', body: JSON.stringify({ perfil: p }) });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const tempoArte = () => (aiReady() ? 14 : 2);

/** as ferramentas que o cliente vai ter, além dos agentes */
export function EscolherFerramentas({ valor, onChange }: { valor: FerramentaId[]; onChange: (v: FerramentaId[]) => void }) {
  const todas = valor.length === FERRAMENTA_IDS.length;
  return (
    <div className="pv-fer">
      <button type="button" className={cls('chip combo', todas && 'sim')} aria-pressed={todas} onClick={() => onChange(todas ? [] : [...FERRAMENTA_IDS])}>{todas ? 'Tirar todas' : 'Todas as ferramentas'}</button>
      {FERRAMENTAS.map((f) => { const on = valor.includes(f.id); return (
        <button type="button" key={f.id} role="checkbox" aria-checked={on} className={cls('pv-ferr', on && 'sim')} onClick={() => onChange(FERRAMENTA_IDS.filter((x) => (x === f.id ? !on : valor.includes(x))))}>
          <span aria-hidden>{f.emoji}</span><span className="grow"><b>{f.nome}</b><small>{f.faz}</small></span><i aria-hidden>{on && <Check size={15} />}</i>
        </button>); })}
    </div>
  );
}

/** quem é a empresa, em três linhas */
export function ResumoEmpresa({ c, onEditar }: { c: Empresa; onEditar: () => void }) {
  const p = c.perfil, onde = [p.cidade, p.uf].filter(Boolean).join(', ');
  return (
    <button type="button" className="pv-resumo" onClick={onEditar} aria-label={`Editar o resumo de ${c.nome}`}>
      <p>{p.faz || p.segmento || 'Toque para contar o que esta empresa faz.'}</p>
      <span>{onde ? `📍 ${onde}` : '📍 Falta a cidade'}</span>
      {p.vende.length > 0 && <span>🛍️ {p.vende.slice(0, 3).map((v) => v.split(' · ')[0]).join(', ')}{p.vende.length > 3 ? ` e mais ${p.vende.length - 3}` : ''}</span>}
      {p.fechados > 0 && <span>🤝 {p.fechados} {p.fechados === 1 ? 'venda fechada' : 'vendas fechadas'}</span>}
    </button>
  );
}

export function EditarResumo({ c, onClose, onSalvo }: { c: Empresa; onClose: () => void; onSalvo: () => void }) {
  const [faz, setFaz] = useState(c.perfil.faz), [cidade, setCidade] = useState([c.perfil.cidade, c.perfil.uf].filter(Boolean).join(', ')), [busy, setBusy] = useState(false);
  const salvar = async () => { setBusy(true); try { await guardarPerfil(c.id, { faz: faz.trim(), ...lerCidade(cidade) }); toast.ok('Guardado.'); onSalvo(); } catch (e) { toast.err(msg(e)); } finally { setBusy(false); } };
  return (
    <Modal open onClose={onClose} title={c.nome} footer={<button className="btn primary verde grande" disabled={busy} onClick={() => void salvar()}>Guardar</button>}>
      <div className="col" style={{ gap: 14 }}>
        <Field label="O que a empresa faz?"><textarea className="textarea" rows={3} maxLength={200} value={faz} onChange={(e) => setFaz(e.target.value)} placeholder="Ex.: Pizza no forno a lenha, com entrega" /></Field>
        <Field label="Cidade e estado"><input className="input grande" maxLength={60} value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" /></Field>
        <p className="fe-nota">É com isto que eu monto o carrossel e o anúncio. O que o cliente contar no app dele aparece aqui sozinho.</p>
      </div>
    </Modal>
  );
}

/** um toque: o carrossel de uma empresa, pronto para postar */
export function CarrosselDe({ c, onClose, onEditar }: { c: Empresa; onClose: () => void; onEditar: () => void }) {
  const [p, setP] = useState<Pronto | null>(null), [erro, setErro] = useState('');
  useEffect(() => { let vivo = true; void fazerCarrossel(dados(c), { ...opcoes(c), capaIA: true }).then((x) => { if (vivo) setP(x); }).catch((e) => { if (vivo) setErro(msg(e)); }); return () => { vivo = false; }; }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open onClose={onClose} title={`Carrossel · ${c.nome}`} footer={p ? <LevarCarrossel p={p} nome={c.nome} /> : undefined}>
      {erro ? <p className="fe-erro">{erro}</p> : !p ? <Espera id="carrossel" segundos={tempoArte() + 2} texto="Criando o carrossel" /> : <div className="col" style={{ gap: 14 }}>
        <Fita p={p} /><div className="fe-balao">{p.legenda}</div>
        {!c.perfil.faz && !c.perfil.vende.length && <button type="button" className="pr-link" onClick={onEditar}>Conte o que a empresa faz e ele fica bem melhor</button>}
      </div>}
    </Modal>
  );
}

/** faz os carrosséis de todas e mostra uma embaixo da outra */
export function CarrosselTodos({ lista, onClose }: { lista: Empresa[]; onClose: () => void }) {
  const [feitos, setFeitos] = useState<{ c: Empresa; p: Pronto }[]>([]), [falhou, setFalhou] = useState<string[]>([]), [abre, setAbre] = useState('');
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; void (async () => { for (const c of lista) { if (!vivo.current) return; try { const p = await fazerCarrossel(dados(c), opcoes(c)); if (vivo.current) setFeitos((x) => (x.some((y) => y.c.id === c.id) ? x : [...x, { c, p }])); } catch { if (vivo.current) setFalhou((x) => [...x, c.nome]); } } })(); return () => { vivo.current = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const n = feitos.length + falhou.length, fim = n >= lista.length;
  return (
    <Modal open onClose={onClose} title="Carrossel para todos">
      <div className="col" style={{ gap: 14 }}>
        {!fim && <Espera id="carrossel-todos" segundos={tempoArte() * lista.length} progresso={n / lista.length} texto={`${n} de ${lista.length} prontos`} />}
        {feitos.map(({ c, p }) => <section key={c.id} className="pv-feito"><button type="button" onClick={() => setAbre(abre === c.id ? '' : c.id)} aria-expanded={abre === c.id}><img src={p.urls[0]} alt="" /><span className="grow"><b>{c.nome}</b><small>{p.titulo}</small></span><ChevronDown size={19} /></button>{abre === c.id && <div className="col" style={{ gap: 12 }}><Fita p={p} /><LevarCarrossel p={p} nome={c.nome} /></div>}</section>)}
        {falhou.length > 0 && <p className="fe-erro">Não deu para fazer: {falhou.join(', ')}.</p>}
      </div>
    </Modal>
  );
}

const liso = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
type Etapa = 'escolher' | 'artes' | 'conferir' | 'enviando' | 'fim';

/** anunciar para todas: escolhe quem, quanto e confere o total antes de gastar qualquer coisa */
export function AnunciarTodos({ lista, onClose, onMudou }: { lista: Empresa[]; onClose: () => void; onMudou: () => void }) {
  const [etapa, setEtapa] = useState<Etapa>('escolher'), [v, setV] = useState({ porDia: 10, dias: 7 }), [paginas, setPaginas] = useState<Escolha[] | null>(null), [erro, setErro] = useState('');
  const [info, setInfo] = useState(() => Object.fromEntries(lista.map((c) => [c.id, { cidade: [c.perfil.cidade, c.perfil.uf].filter(Boolean).join(', '), pagina: c.perfil.pagina }])));
  const [fora, setFora] = useState<string[]>([]), [abre, setAbre] = useState(''), [artes, setArtes] = useState<Record<string, Pronto>>({}), [res, setRes] = useState<{ id: string; ok: boolean; m: string }[]>([]);
  useEffect(() => { void paginasDaConta().then((l) => {
    setPaginas(l);
    // mesma empresa, mesmo nome: já vem marcada (e aparece na tela para conferir)
    setInfo((x) => Object.fromEntries(Object.entries(x).map(([id, i]) => { const c = lista.find((y) => y.id === id)!; return [id, i.pagina ? i : { ...i, pagina: l.find((p) => [c.nome, c.empresa].some((n) => n && liso(n) === liso(p.nome)))?.id ?? '' }]; })));
  }).catch((e) => { setErro(msg(e)); setPaginas([]); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const falta = (id: string) => (!lerCidade(info[id].cidade).uf ? 'Falta a cidade com o estado' : !info[id].pagina ? 'Falta a Página do Facebook' : '');
  const prontas = useMemo(() => lista.filter((c) => !fora.includes(c.id) && !falta(c.id)), [lista, fora, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const nomePagina = (id: string) => paginas?.find((p) => p.id === id)?.nome ?? 'Página escolhida';
  const vao = etapa === 'escolher' ? prontas : prontas.filter((c) => artes[c.id]), total = v.porDia * v.dias * vao.length;

  const criarArtes = async () => {
    setEtapa('artes'); setErro('');
    for (const c of prontas) {
      try {
        const i = info[c.id], l = lerCidade(i.cidade);
        if (i.pagina !== c.perfil.pagina || l.cidade !== c.perfil.cidade || l.uf !== c.perfil.uf) await guardarPerfil(c.id, { ...l, pagina: i.pagina });
        const p = await fazerCarrossel({ ...dados(c), cidade: l.cidade }, { ...opcoes(c), formato: 'feed11' });
        setArtes((x) => ({ ...x, [c.id]: p }));
      } catch (e) { setErro(`${c.nome}: ${msg(e)}`); }
    }
    setEtapa('conferir');
  };
  const enviar = async () => {
    setEtapa('enviando');
    const r: typeof res = [];
    for (const c of vao) {
      try { await anunciar(artes[c.id], { ...v, ...lerCidade(info[c.id].cidade), nome: c.nome, cliente: c.id }); r.push({ id: c.id, ok: true, m: 'No ar. A Meta confere antes de mostrar.' }); }
      catch (e) { r.push({ id: c.id, ok: false, m: msg(e) }); }
      setRes([...r]);
    }
    if (r.some((x) => x.ok)) soltarConfete(80);
    setEtapa('fim'); onMudou();
  };
  const parado = etapa === 'artes' || etapa === 'enviando';
  return (
    <Modal open onClose={parado ? () => undefined : onClose} title={etapa === 'conferir' ? 'Confira antes' : etapa === 'fim' ? 'Pronto' : 'Anunciar para todos'}
      footer={etapa === 'escolher' ? <button className="btn primary verde grande" disabled={!prontas.length || !!erroDaVerba(v) || !paginas} onClick={() => void criarArtes()}>{prontas.length ? `Criar ${prontas.length} ${prontas.length === 1 ? 'anúncio' : 'anúncios'}` : 'Complete uma empresa'}</button>
        : etapa === 'conferir' ? <button className="btn primary verde grande" disabled={!vao.length} onClick={() => void enviar()}><Megaphone size={18} /> Pôr no ar · até {money(total)}</button>
        : etapa === 'fim' ? <button className="btn primary verde grande" onClick={onClose}>Fechar</button> : undefined}>
      <div className="col" style={{ gap: 16 }}>
        {etapa === 'escolher' && <>
          {!paginas && <Espera id="paginas-meta" segundos={3} texto="Buscando as Páginas" />}
          <div className="fe-lista">{lista.map((c) => { const f = falta(c.id), on = !fora.includes(c.id) && !f; return (
            <div key={c.id} className="pv-quem">
              <button type="button" role="checkbox" aria-checked={on} aria-label={`Anunciar ${c.nome}`} className={cls('pv-marca', on && 'sim')} disabled={!!f} onClick={() => setFora((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))}><i>{on && <Check size={16} />}</i></button>
              <button type="button" className="pv-abre" aria-expanded={abre === c.id} onClick={() => setAbre(abre === c.id ? '' : c.id)}><b>{c.nome}</b><small className={cls(f && 'falta')}>{f || `${info[c.id].cidade} · ${nomePagina(info[c.id].pagina)}`}</small></button>
              {abre === c.id && <div className="pv-dentro"><Field label="Cidade e estado"><input className="input grande" maxLength={60} value={info[c.id].cidade} onChange={(e) => setInfo({ ...info, [c.id]: { ...info[c.id], cidade: e.target.value } })} placeholder="Ex.: Santos, SP" /></Field>
                <div className="field"><span>Página do Facebook dele</span>{paginas?.length ? <select className="select" aria-label="Página do Facebook" value={info[c.id].pagina} onChange={(e) => setInfo({ ...info, [c.id]: { ...info[c.id], pagina: e.target.value } })}><option value="">Escolher…</option>{paginas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select> : <p className="fe-nota">Nenhuma Página na sua conta. O cliente precisa dar acesso à Página dele no Gerenciador de Negócios.</p>}</div></div>}
            </div>); })}</div>
          <EscolherVerba v={v} set={setV} vezes={Math.max(1, prontas.length)} />
          <p className="fe-nota">⚠️ Este valor sai do <b>seu</b> cartão na Meta, não do cartão do cliente.</p>
        </>}
        {etapa === 'artes' && <Espera id="anuncios-artes" segundos={tempoArte() * prontas.length} progresso={Object.keys(artes).length / Math.max(1, prontas.length)} texto={`${Object.keys(artes).length} de ${prontas.length} artes prontas`} />}
        {etapa === 'conferir' && vao.map((c) => <section key={c.id} className="pv-feito aberto"><div className="row between" style={{ gap: 10 }}><span><b>{c.nome}</b><small>{info[c.id].cidade} · {nomePagina(info[c.id].pagina)}</small></span><button type="button" className="pr-link" onClick={() => setFora([...fora, c.id])}>Tirar</button></div><Fita p={artes[c.id]} /></section>)}
        {etapa === 'conferir' && <p className="fe-total"><b>{money(total)}</b><small>é o máximo: {vao.length} × {money(v.porDia)} × {v.dias} dias</small></p>}
        {etapa === 'enviando' && <Espera id="anuncios-envio" segundos={15 * vao.length} progresso={res.length / Math.max(1, vao.length)} texto={`${res.length} de ${vao.length} no ar`} />}
        {etapa === 'fim' && <div className="fe-lista">{res.map((r) => <div key={r.id} className="fe-linha"><span aria-hidden style={{ fontSize: 22 }}>{r.ok ? '✅' : '⚠️'}</span><span className="grow"><b>{lista.find((c) => c.id === r.id)?.nome}</b><small>{r.m}</small></span></div>)}</div>}
        {erro && <p className="fe-erro">{erro}</p>}
      </div>
    </Modal>
  );
}

/** os dois botões grandes do painel e o que está no ar */
const LEMBRA = 'cvs-demo-anuncios';
export function Divulgar({ lista, onMudou, demo }: { lista: Empresa[]; onMudou: () => void; demo?: boolean }) {
  const an = useAnuncios(), ativas = lista.filter((c) => c.ativo);
  const [abre, setAbre] = useState<'' | 'carrossel' | 'anuncio' | 'conta' | 'lista'>(''), [busy, setBusy] = useState(false);
  // o servidor grátis esquece a conta quando dorme: este aparelho devolve
  useEffect(() => { const k = demo && an.lido && !an.ligado ? localStorage.getItem(LEMBRA) : null; if (k) void ligarConta(JSON.parse(k)).then(an.ver).catch(() => localStorage.removeItem(LEMBRA)); }, [demo, an.lido]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ativas.length) return null;
  const noAr = an.lista.filter((a) => a.estado === 'ativo'), gasto = an.lista.reduce((s, a) => s + a.gasto, 0), conv = an.lista.reduce((s, a) => s + a.conversas, 0);
  const pausar = async () => {
    if (!await confirmDialog(`Pausar ${noAr.length === 1 ? 'o anúncio que está' : `os ${noAr.length} anúncios que estão`} no ar? Eles param de gastar na hora.`, { okLabel: 'Pausar' })) return;
    setBusy(true); try { const r = await pausarTodos(); await an.ver(); if (r.falhou.length) toast.err(`Não consegui pausar: ${r.falhou.join(', ')}. Pause no Gerenciador de Anúncios.`); else toast.ok('Tudo pausado.'); } catch (e) { toast.err(msg(e)); } finally { setBusy(false); }
  };
  return (
    <section className="pv-divulgar">
      <div className="pv-dois">
        <button type="button" onClick={() => setAbre('carrossel')}><Sparkles size={24} /><b>Carrossel para todos</b><small>{ativas.length} {ativas.length === 1 ? 'empresa' : 'empresas'}</small></button>
        <button type="button" className="ads" onClick={() => setAbre(an.ligado ? 'anuncio' : 'conta')}><Megaphone size={24} /><b>Anunciar para todos</b><small>{an.ligado ? 'você vê o total antes' : 'ligue a conta (1 vez)'}</small></button>
      </div>
      {an.lista.length > 0 && <button type="button" className="fe-extra" aria-expanded={abre === 'lista'} onClick={() => setAbre(abre === 'lista' ? '' : 'lista')}><span aria-hidden>📣</span><span className="grow"><b>{noAr.length} no ar · {money(gasto)} gastos</b><small>{conv ? `${conv} ${conv === 1 ? 'pessoa chamou' : 'pessoas chamaram'} no WhatsApp` : 'Toque para ver cada um'}</small></span><ChevronDown size={19} /></button>}
      {abre === 'lista' && <><div className="fe-lista">{an.lista.slice(0, 60).map((a) => <LinhaAnuncio key={a.id} a={a} onMudou={() => void an.ver()} />)}</div>{noAr.length > 0 && <button className="btn ghost grande" disabled={busy} onClick={() => void pausar()}>Pausar todos</button>}</>}
      {abre === 'carrossel' && <CarrosselTodos lista={ativas} onClose={() => setAbre('')} />}
      {abre === 'anuncio' && <AnunciarTodos lista={ativas} onClose={() => setAbre('')} onMudou={() => { void an.ver(); onMudou(); }} />}
      {abre === 'conta' && <LigarAnuncios revenda onClose={() => setAbre('')} onPronto={(token, conta) => { if (demo) { try { localStorage.setItem(LEMBRA, JSON.stringify({ token, conta })); } catch { /* sem espaço */ } } void an.ver(); setAbre('anuncio'); }} />}
    </section>
  );
}
