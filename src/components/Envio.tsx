// O caminho de toda mensagem que sai por ordem do dono: para quem, o que dizer, mandar agora. Serve ao follow-up, à cobrança e às avaliações.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ContactRound, MessageCircle, Plus, Send, X } from 'lucide-react';
import { aiReady, friendlyError } from '../lib/ai';
import { foneOk, lerLista, preencherTexto, TEXTO_NOVO, type Pessoa } from '../lib/publico';
import { normPhone, samePhone } from '../lib/telefone';
import { cls, waLink } from '../lib/util';
import { atualizar, escreverParaCada, mandarUma, marcarMandada, type Carta, type Saida, type TipoEnvio } from '../services/envio';
import { useApp } from '../store/store';
import { Espera } from './Espera';
import { confirmDialog, Field, toast } from './ui';

const LIMITE = 30;
const faz = (d: number) => (d <= 0 ? 'falou hoje' : d === 1 ? 'falou ontem' : `há ${d} dias`);
const fone = (p: string) => { const n = normPhone(p).slice(2); return n ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : ''; };
interface Contato { name?: string[]; tel?: string[] }

export function Envio({ tipo, titulo, pessoas, texto: padrao, prontas, objetivo, link, onSaiu, onFim }: { tipo: TipoEnvio; titulo: string; pessoas: Pessoa[]; /** modelo com {nome}, {assunto} e {empresa} */ texto: string; /** mensagens que já vêm escritas (cobrança) */ prontas?: Carta[]; /** liga a escrita pessoa por pessoa */ objetivo?: string; link?: string; /** esta já saiu */ onSaiu?: (id: string) => void; onFim: () => void }) {
  const empresa = useApp((s) => s.company.tradeName || s.company.name), jaTem = prontas ?? pessoas;
  const [novas, setNovas] = useState<Pessoa[]>([]), todos = useMemo(() => [...novas, ...jaTem], [novas, jaTem]);
  const [sim, setSim] = useState<Set<string>>(() => new Set(jaTem.slice(0, LIMITE).map((p) => p.id))), [passo, setPasso] = useState<'quem' | 'texto' | 'indo' | 'fim'>(prontas ? 'texto' : 'quem');
  const [texto, setTexto] = useState(padrao), [cada, setCada] = useState<Map<string, string>>(new Map()), [escrevendo, setEscrevendo] = useState(false), [feitas, setFeitas] = useState<Saida[]>([]), [mais, setMais] = useState(false), vivo = useRef(true);
  useEffect(() => { vivo.current = true; window.scrollTo(0, 0); return () => { vivo.current = false; }; }, [passo]);
  const vao = todos.filter((p) => sim.has(p.id)), de = (p: Pessoa) => cada.get(p.id) ?? (p as Carta).texto ?? preencherTexto(tipo === 'retorno' && !p.convId && texto === padrao ? TEXTO_NOVO : texto, p, empresa);
  const por = (l: Pessoa[]) => {
    const bons = l.filter((p) => !todos.some((x) => samePhone(x.phone, p.phone)));
    for (const p of l) { const x = todos.find((y) => samePhone(y.phone, p.phone)); if (x) bons.length || setSim((s) => new Set(s).add(x.id)); }
    setNovas((n) => [...bons, ...n]); setSim((s) => new Set([...s, ...bons.map((p) => p.id)].slice(0, LIMITE)));
  };
  const seguir = async () => {
    setPasso('texto');
    if (!objetivo || !aiReady() || !vao.some((p) => p.convId)) return;
    setEscrevendo(true);
    try { const m = await escreverParaCada(vao, objetivo); if (vivo.current) setCada(m); } catch (e) { toast.err(friendlyError(e)); } finally { setEscrevendo(false); }
  };
  const mandar = async () => {
    const h = new Date().getHours();
    if ((h < 8 || h >= 21) && !(await confirmDialog(`São ${h}h. Mandar mesmo assim?`, { okLabel: 'Mandar' }))) return;
    const l: Carta[] = vao.map((p) => ({ ...p, texto: de(p) })); setFeitas([]); setPasso('indo');
    const r: Saida[] = [];
    for (const c of l) { r.push(await mandarUma(tipo, c, link)); setFeitas([...r]); if (r.at(-1)!.estado === 'enviado') onSaiu?.(c.id); if (c !== l.at(-1)) await new Promise((ok) => setTimeout(ok, r.at(-1)!.estado === 'enviado' ? 900 : 60)); }
    atualizar(); setPasso('fim');
  };
  const toque = (s: Saida) => { marcarMandada(tipo, s); onSaiu?.(s.id); setFeitas((l) => l.map((x) => (x.id === s.id ? { ...x, estado: 'feito' } : x))); };

  if (passo === 'indo') return <div className="en"><h1>Mandando</h1><div className="en-conta"><b>{feitas.length}</b><span>de {vao.length}</span></div><Espera id="mandar-agora" segundos={Math.max(2, vao.length * 2)} texto={vao[feitas.length] ? `Agora: ${vao[feitas.length].nome}` : 'Terminando'} progresso={feitas.length / vao.length * 100} /><p className="fe-nota">Deixe esta tela aberta até terminar.</p></div>;
  if (passo === 'fim') {
    const n = (e: Saida['estado'][]) => feitas.filter((s) => e.includes(s.estado)).length, falta = feitas.filter((s) => s.estado === 'toque');
    return (
      <div className="en">
        <h1>{falta.length ? 'Falta um toque seu' : n(['enviado', 'feito']) ? 'Pronto, mandei' : 'Nada novo para mandar'}</h1>
        <div className="se-numeros"><span><b>{n(['enviado', 'feito'])}</b><small>mandadas</small></span><span><b>{falta.length}</b><small>esperando você</small></span><span><b>{n(['falhou', 'repetido'])}</b><small>não saíram</small></span></div>
        {falta.length > 0 && <p className="ja-aviso">{falta[0].motivo} Por isso cada mensagem abre no seu WhatsApp já escrita: é só tocar em enviar.</p>}
        <div className="fe-lista">{feitas.map((s) => <div key={s.id} className="fe-linha en-saida"><span className="grow"><b>{s.nome}</b><small>{s.estado === 'enviado' ? 'Mandada' : s.estado === 'feito' ? 'Aberta no seu WhatsApp' : s.estado === 'toque' ? fone(s.phone) : s.motivo}</small></span>{s.estado === 'toque' ? <a className="btn primary verde" href={waLink(s.phone, s.texto)} target="_blank" rel="noreferrer" onClick={() => toque(s)}><Send size={16} /> Mandar</a> : s.estado === 'falhou' || s.estado === 'repetido' ? <X size={20} aria-hidden /> : <Check size={20} className="ok" aria-hidden />}</div>)}</div>
        <button type="button" className={cls('btn grande', falta.length ? 'ghost' : 'primary verde')} onClick={onFim}>Terminar</button>
      </div>
    );
  }
  if (passo === 'texto') return (
    <div className="en">
      <div className="en-todos"><h1>{prontas ? titulo : 'O que dizer'}</h1>{!prontas && <button type="button" className="pr-link" onClick={() => setPasso('quem')}>Trocar as pessoas</button>}</div>
      {escrevendo ? <Espera id="escrever-cada" segundos={12} texto="Escrevendo uma para cada pessoa" /> : cada.size || prontas ? <>
        <p className="fe-nota">{prontas ? 'Confira e mande. Toque na mensagem para mudar.' : 'Escrevi uma para cada pessoa, pelo que vocês conversaram. Toque para mudar.'}</p>
        {vao.map((p) => <article key={p.id} className="fe-cartao en-carta"><header><span><b>{p.nome}</b><small>{fone(p.phone)}</small></span>{vao.length > 1 && <button type="button" className="icon-btn plain" aria-label={`Tirar ${p.nome}`} onClick={() => setSim((s) => { const x = new Set(s); x.delete(p.id); return x; })}><X size={18} /></button>}</header><textarea className="textarea" aria-label={`Mensagem para ${p.nome}`} value={de(p)} rows={Math.min(9, Math.ceil(de(p).length / 38) + de(p).split('\n').length)} maxLength={900} onChange={(e) => setCada((m) => new Map(m).set(p.id, e.target.value))} /></article>)}
      </> : <>
        <Field label="Mensagem"><textarea className="textarea" rows={Math.min(9, Math.ceil(texto.length / 34) + 1)} maxLength={700} value={texto} onChange={(e) => setTexto(e.target.value)} /></Field>
        {/\{\w+\}/.test(texto) && <p className="fe-nota">{[...new Set(texto.match(/\{\w+\}/g))].join(' e ').replace(/ e (?=.* e )/g, ', ')} eu troco em cada uma.</p>}
        {[vao.find((p) => p.convId), vao.find((p) => !p.convId)].map((p) => p && <div key={p.id} className="en-zap"><small>Assim chega para {p.nome}</small><p>{de(p)}</p></div>)}
      </>}
      {tipo !== 'cobranca' && <p className="fe-nota">Mande só para quem já falou com a empresa. Quem pediu para parar fica de fora sozinho.</p>}
      <div className="pr-pe fixo"><button type="button" className="btn primary verde grande" disabled={!vao.length || escrevendo || vao.some((p) => de(p).trim().length < 5)} onClick={() => void mandar()}><Send size={18} /> Mandar agora{vao.length > 1 ? ` para ${vao.length}` : ''}</button></div>
    </div>
  );
  return (
    <div className="en">
      <h1>{titulo}</h1>
      <PorNumero aberto={!jaTem.length} por={por} />
      {todos.length > 0 && <><div className="en-todos"><b>{vao.length} de {todos.length}</b><button type="button" className="pr-link" onClick={() => setSim(vao.length ? new Set() : new Set(todos.slice(0, LIMITE).map((p) => p.id)))}>{vao.length ? 'Desmarcar todas' : 'Marcar todas'}</button></div>
        <div className="fe-lista">{(mais ? todos : todos.slice(0, 12)).map((p) => <label key={p.id} className="fe-linha en-pessoa"><input type="checkbox" checked={sim.has(p.id)} onChange={() => { if (!sim.has(p.id) && sim.size >= LIMITE) return toast.info(`Até ${LIMITE} por vez, para o número não ser marcado como spam.`); setSim((s) => { const x = new Set(s); if (!x.delete(p.id)) x.add(p.id); return x; }); }} /><span className="grow"><b>{p.nome}</b><small>{p.convId ? [p.assunto, faz(p.dias)].filter(Boolean).join(', ') : fone(p.phone)}</small></span></label>)}</div>
        {!mais && todos.length > 12 && <button type="button" className="btn ghost grande" onClick={() => setMais(true)}><ChevronDown size={18} /> Ver mais {todos.length - 12}</button>}</>}
      <div className="pr-pe fixo"><button type="button" className="btn primary verde grande" disabled={!vao.length} onClick={() => void seguir()}><MessageCircle size={18} /> {vao.length ? `Escrever para ${vao.length}` : 'Escolha alguém'}</button></div>
    </div>
  );
}

/** quem ainda não está nas conversas: digita, cola uma lista ou pega da agenda do celular */
function PorNumero({ aberto, por }: { aberto: boolean; por: (l: Pessoa[]) => void }) {
  const [ab, setAb] = useState(aberto), [nome, setNome] = useState(''), [tel, setTel] = useState(''), [lista, setLista] = useState<string | null>(null);
  const agenda = (navigator as unknown as { contacts?: { select: (p: string[], o: { multiple: boolean }) => Promise<Contato[]> } }).contacts;
  const colar = (t: string) => { const l = lerLista(t); if (!l.length) return toast.err('Não achei nenhum número com DDD.'); por(l); setLista(null); toast.ok(l.length === 1 ? '1 pessoa colocada.' : `${l.length} pessoas colocadas.`); };
  if (!ab) return <button type="button" className="fe-opcao" onClick={() => setAb(true)}><span aria-hidden><Plus size={22} /></span><span className="grow"><b>Colocar outro número</b><small>Digite, cole uma lista ou pegue da agenda</small></span></button>;
  return (
    <section className="fe-cartao en-novo">
      {lista === null ? <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (!foneOk(tel)) return toast.err('Confira o número: DDD e mais 8 ou 9 números.'); por([{ id: `n${normPhone(tel)}`, nome: nome.trim() || 'Cliente', phone: normPhone(tel), assunto: '', dias: 0, aberta: false }]); setNome(''); setTel(''); }}>
        <div className="en-dois"><Field label="Nome"><input className="input" value={nome} maxLength={60} autoComplete="off" onChange={(e) => setNome(e.target.value)} /></Field><Field label="WhatsApp"><input className="input" type="tel" inputMode="tel" value={tel} maxLength={20} autoComplete="off" onChange={(e) => setTel(e.target.value)} placeholder="DDD + número" /></Field></div>
        <button className="btn soft grande" disabled={!tel.trim()}><Plus size={18} /> Colocar</button>
      </form> : <><Field label="Uma pessoa por linha"><textarea className="textarea" rows={5} value={lista} onChange={(e) => setLista(e.target.value)} placeholder={'Ana 11 99999-0000\nBruno 11 98888-0000'} /></Field><button type="button" className="btn soft grande" onClick={() => colar(lista)}>Colocar a lista</button></>}
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}><button type="button" className="pr-link" onClick={() => setLista(lista === null ? '' : null)}>{lista === null ? 'Colar uma lista' : 'Digitar um número'}</button>
        {agenda && <button type="button" className="pr-link" onClick={() => void agenda.select(['name', 'tel'], { multiple: true }).then((l) => { const t = l.flatMap((c) => (c.tel?.[0] ? [`${(c.name?.[0] ?? '').replace(/\d/g, '')} ${c.tel[0]}`] : [])).join('\n'); if (t) colar(t); }).catch(() => undefined)}><ContactRound size={16} /> Pegar da agenda</button>}</div>
    </section>
  );
}
