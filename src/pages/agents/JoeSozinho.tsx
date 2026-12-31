// Joe › Sozinho: follow-up, agenda, cobrança e Google Maps. Uma linha para cada, e o detalhe abre em tela própria.
import { useEffect, useState } from 'react';
import { ArrowLeft, BellRing, CalendarClock, Check, ChevronRight, HandCoins, MapPin, MessageCircle, Plus, Repeat2, Trash2, X } from 'lucide-react';
import { useApp } from '../../store/store';
import type { AvisoJoe, Charge } from '../../store/types';
import { confirmDialog, Field, Modal, Switch, toast } from '../../components/ui';
import { Espera } from '../../components/Espera';
import { toYMD } from '../../lib/dates';
import { friendlyError, useAiOn } from '../../lib/ai';
import { n } from '../../lib/nomes';
import { horariosDele, situacaoCobranca, esperandoToque, quandoTexto } from '../../lib/rotinaJoe';
import { cls, money, parseMoneyInput } from '../../lib/util';
import { irParaConexao } from '../../services/integrations';
import { linkDoAviso, marcarAviso, mudarRotina, pedirModelos, receberCobranca, verModelos, type ParteDoJoe, type SituacaoModelos } from '../../services/joeSozinho';

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const abertas = (l: Charge[]) => l.filter((c) => c.status !== 'paga').sort((a, b) => a.due.localeCompare(b.due));

export function JoeSozinho({ inicio, onParte }: { inicio: ParteDoJoe | null; onParte?: (aberta: boolean) => void }) {
  const [parte, setParteN] = useState<ParteDoJoe | null>(inicio), setParte = (p: ParteDoJoe | null) => { setParteN(p); onParte?.(!!p); window.scrollTo(0, 0); };
  const r = useApp((s) => s.rotinaJoe), canais = useApp((s) => s.canaisJoe), charges = useApp((s) => s.charges), avisos = useApp((s) => s.avisosJoe), espera = useApp((s) => s.esperaAgenda), conversas = useApp((s) => s.conversations);
  const ab = abertas(charges), hoje = toYMD(new Date()), atras = ab.filter((c) => c.due < hoje), conferir = ab.filter((c) => c.dizPagou).length, prontas = esperandoToque(avisos), voltar = conversas.filter((c) => c.retorno).length;
  if (parte) return <div className="ja"><button type="button" className="btn ghost sm ja-volta" onClick={() => setParte(null)}><ArrowLeft size={17} /> Voltar</button>{parte === 'followup' ? <FollowUp /> : parte === 'agenda' ? <Agenda /> : parte === 'cobranca' ? <Cobranca /> : <Avisos />}</div>;
  const linha = (p: ParteDoJoe | 'mapa', I: typeof MapPin, t: string, s: string, on: boolean | null) => {
    const dentro = <><span className="fe-mini"><I size={21} aria-hidden /></span><span className="grow"><b>{t}</b><small>{s}</small></span>{on !== null && <em className={cls('ja-selo', on && 'on')}>{on ? 'Ligado' : 'Desligado'}</em>}<ChevronRight size={18} aria-hidden /></>;
    return p === 'mapa' ? <a className="fe-linha" href="#/mapa">{dentro}</a> : <button type="button" className="fe-linha" onClick={() => setParte(p)}>{dentro}</button>;
  };
  return (
    <div className="ja">
      {prontas.length > 0 && <Prontas l={prontas} />}
      <div className="fe-lista">
        {linha('followup', Repeat2, 'Follow-up automático', canais.retomar === false ? 'Volta a falar com quem parou de responder' : voltar ? `${voltar} ${voltar === 1 ? 'pessoa pediu' : 'pessoas pediram'} para falar outro dia` : `Volta até ${r.vezes} ${r.vezes === 1 ? 'vez' : 'vezes'} em quem sumiu`, canais.retomar !== false)}
        {linha('agenda', CalendarClock, 'Agendamento inteligente', espera.length ? `${espera.length} na lista de espera` : 'Marca, lembra, remarca e preenche os buracos', r.lembrar)}
        {linha('cobranca', HandCoins, 'Cobrança com IA', conferir ? `${conferir} ${conferir === 1 ? 'pagamento' : 'pagamentos'} para conferir` : atras.length ? `${money(atras.reduce((a, c) => a + c.amount, 0))} em atraso` : ab.length ? `${money(ab.reduce((a, c) => a + c.amount, 0))} a receber` : 'Lembra e combina o pagamento com educação', r.cobrar)}
        {linha('mapa', MapPin, 'Clientes no Google Maps', 'Acha empresas e chama no WhatsApp', null)}
        {linha('avisos', BellRing, 'Falar depois de 24 horas', 'A Meta precisa aprovar os avisos uma vez', null)}
      </div>
      <p className="fe-nota">{n('O Joe só manda em horário comercial, uma mensagem por assunto, e nunca para quem pediu para parar.')}</p>
    </div>
  );
}

function Prontas({ l }: { l: AvisoJoe[] }) {
  const [todas, setTodas] = useState(false), v = todas ? l : l.slice(0, 3);
  return (
    <section className="ja-prontas">
      <h2 className="fe-titulo">{l.length === 1 ? '1 mensagem pronta' : `${l.length} mensagens prontas`}</h2>
      <p className="fe-nota">Toque para abrir o seu WhatsApp já com o texto escrito.</p>
      {v.map((a) => <article key={a.id} className="ja-pronta"><header><b>{a.nome}</b><button type="button" className="icon-btn sm plain" aria-label={`Descartar a mensagem para ${a.nome}`} onClick={() => marcarAviso(a.id, 'feito')}><X size={17} /></button></header><p>{a.texto}</p>{a.motivo && <small>{a.motivo}</small>}<a className="btn agent" href={linkDoAviso(a)} target="_blank" rel="noreferrer" onClick={() => marcarAviso(a.id, 'feito')}><MessageCircle size={17} /> Mandar no WhatsApp</a></article>)}
      {l.length > 3 && !todas && <button type="button" className="btn ghost grande" onClick={() => setTodas(true)}>Ver mais {l.length - 3}</button>}
    </section>
  );
}

const Liga = ({ on, onChange, t, s }: { on: boolean; onChange: (v: boolean) => void; t: string; s: string }) => <label className="ja-liga"><span className="grow"><b>{t}</b><small>{s}</small></span><Switch on={on} onChange={onChange} label={t} /></label>;
const Titulo = ({ t, s }: { t: string; s: string }) => <header className="ja-topo"><h1>{t}</h1><p>{s}</p></header>;
const PrecisaIA = () => (useAiOn() ? null : <p className="ja-aviso">Para o Joe escrever sozinho, a inteligência precisa estar ligada.</p>);

function FollowUp() {
  const r = useApp((s) => s.rotinaJoe), canais = useApp((s) => s.canaisJoe), conversas = useApp((s) => s.conversations).filter((c) => c.retorno), on = canais.retomar !== false;
  const upsert = useApp((s) => s.upsertConversation);
  return (<>
    <Titulo t="Follow-up automático" s="Muita venda se perde porque ninguém voltou a falar. O Joe volta." />
    <div className="fe-lista"><Liga on={on} onChange={(v) => useApp.setState((s) => ({ canaisJoe: { ...s.canaisJoe, retomar: v } }))} t="Voltar em quem sumiu" s="Só em conversas de quem ainda não fechou" /></div>
    {on && <section><h2 className="fe-titulo">Quantas vezes?</h2><div className="ja-vezes" role="radiogroup" aria-label="Quantas vezes voltar">{([1, 2, 3] as const).map((v) => <button type="button" role="radio" aria-checked={r.vezes === v} key={v} className={cls(r.vezes === v && 'on')} onClick={() => mudarRotina({ vezes: v })}>{v}</button>)}</div>
      <ol className="ja-passos"><li><b>4 horas depois</b> uma mensagem leve, retomando o assunto.</li>{r.vezes > 1 && <li><b>Antes de fechar 24 horas</b> uma última tentativa, com um motivo novo.</li>}{r.vezes > 2 && <li><b>3 dias depois</b> um aviso curto, com o modelo aprovado pela Meta.</li>}</ol></section>}
    <PrecisaIA />
    <section><h2 className="fe-titulo">Pediram para falar outro dia</h2>
      {conversas.length ? <div className="fe-lista">{conversas.map((c) => <div key={c.id} className="fe-linha"><span className="grow"><b>{c.contactName}</b><small>{dm(c.retorno!.data)}{c.retorno!.motivo ? ` · ${c.retorno!.motivo}` : ''}</small></span><button type="button" className="icon-btn sm plain" aria-label={`Não voltar a falar com ${c.contactName}`} onClick={() => upsert({ ...c, retorno: undefined })}><Trash2 size={17} /></button></div>)}</div>
        : <p className="fe-nota">Quando alguém disser “me chama semana que vem”, o Joe anota aqui e volta no dia certo.</p>}</section>
  </>);
}

function Agenda() {
  const r = useApp((s) => s.rotinaJoe), c = useApp((s) => s.company), setCompany = useApp((s) => s.setCompany), espera = useApp((s) => s.esperaAgenda), agora = new Date();
  const events = useApp((s) => s.events), prox = events.filter((e) => horariosDele({ events: [e], conv: { id: e.conversationId ?? '', phone: '' } as never, agora }).length || (e.status === 'confirmado' && e.start >= `${toYMD(agora)}T`)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 8), pausa = !!(c.pausaDe && c.pausaAte);
  return (<>
    <Titulo t="Agendamento inteligente" s="O Joe oferece os horários colados aos que já existem, para não deixar buraco no seu dia." />
    <div className="fe-lista">
      <Liga on={r.lembrar} onChange={(v) => mudarRotina({ lembrar: v })} t="Lembrar na véspera" s="Pede para confirmar ou remarcar. Também avisa quem está na espera quando abre vaga" />
      <Liga on={pausa} onChange={(v) => setCompany(v ? { pausaDe: '12:00', pausaAte: '13:00' } : { pausaDe: '', pausaAte: '' })} t="Pausa do almoço" s="Ninguém é marcado nesse horário" />
      {pausa && <div className="ja-horas"><label>Das<input type="time" className="input" value={c.pausaDe} onChange={(e) => e.target.value && setCompany({ pausaDe: e.target.value })} /></label><label>às<input type="time" className="input" value={c.pausaAte} onChange={(e) => e.target.value && setCompany({ pausaAte: e.target.value })} /></label></div>}
    </div>
    {pausa && c.pausaDe! >= c.pausaAte! && <p className="fe-erro">A pausa precisa terminar depois de começar.</p>}
    <section><h2 className="fe-titulo">Respiro entre um cliente e outro</h2><div className="ja-vezes" role="radiogroup" aria-label="Minutos entre um cliente e outro">{[0, 10, 15, 30].map((m) => <button type="button" role="radio" aria-checked={(c.intervaloMin ?? 0) === m} key={m} className={cls((c.intervaloMin ?? 0) === m && 'on')} onClick={() => setCompany({ intervaloMin: m })}>{m ? `${m} min` : 'Zero'}</button>)}</div></section>
    <section><h2 className="fe-titulo">Próximos horários</h2>
      {prox.length ? <div className="fe-lista">{prox.map((e) => <div key={e.id} className="fe-linha"><span className="grow"><b>{e.contactName || e.title}</b><small>{quandoTexto(e.start)}</small></span><em className={cls('ja-selo', e.presenca && 'on')}>{e.presenca ? 'Confirmado' : e.lembradoEm ? 'Avisado' : 'Marcado'}</em></div>)}</div> : <p className="fe-nota">Quando o Joe marcar um horário, aparece aqui com a confirmação da pessoa.</p>}</section>
    {espera.length > 0 && <section><h2 className="fe-titulo">Lista de espera</h2><div className="fe-lista">{espera.map((x) => <div key={x.id} className="fe-linha"><span className="grow"><b>{x.nome}</b><small>{x.data ? dm(x.data) : 'O mais cedo possível'}{x.periodo !== 'qualquer' ? `, ${x.periodo === 'manha' ? 'de manhã' : 'à tarde'}` : ''}{x.avisadoEm ? ' · já avisado' : ''}</small></span><button type="button" className="icon-btn sm plain" aria-label={`Tirar ${x.nome} da espera`} onClick={() => useApp.setState((s) => ({ esperaAgenda: s.esperaAgenda.filter((y) => y.id !== x.id) }))}><Trash2 size={17} /></button></div>)}</div></section>}
  </>);
}

function Cobranca() {
  const r = useApp((s) => s.rotinaJoe), charges = useApp((s) => s.charges), l = abertas(charges), [nova, setNova] = useState(false), [ab, setAb] = useState<string | null>(null), hoje = toYMD(new Date());
  const { updateCharge, removeCharge } = useApp.getState();
  return (<>
    <Titulo t="Cobrança com IA" s="O Joe lembra, manda o Pix e combina a data. Sem ameaça e sem constranger ninguém." />
    <div className="fe-lista">
      <Liga on={r.cobrar} onChange={(v) => { if (v && !r.pix) toast.ok('Coloque a sua chave Pix para ele mandar a quem quiser pagar.'); mudarRotina({ cobrar: v }); }} t="Cobrar sozinho" s="No dia, e com 3, 7 e 15 dias de atraso" />
      {r.cobrar && <Liga on={r.avisarAntes} onChange={(v) => mudarRotina({ avisarAntes: v })} t="Avisar um dia antes" s="Um lembrete gentil antes de vencer" />}
    </div>
    <section className="fe-cartao ja-pix"><Field label="Sua chave Pix"><input className="input" value={r.pix} maxLength={80} onChange={(e) => mudarRotina({ pix: e.target.value })} placeholder="CNPJ, celular, e-mail ou chave aleatória" /></Field><Field label="Em nome de"><input className="input" value={r.favorecido} maxLength={60} onChange={(e) => mudarRotina({ favorecido: e.target.value })} placeholder="Como aparece no banco" /></Field></section>
    <section><h2 className="fe-titulo">Quem está devendo</h2>
      {l.length > 0 && <div className="fe-lista">{l.map((c) => <div key={c.id} className="ja-conta"><button type="button" className="fe-linha" aria-expanded={ab === c.id} onClick={() => setAb(ab === c.id ? null : c.id)}><span className="grow"><b>{c.customer}</b><small className={cls(c.dizPagou ? 'ja-ver' : c.due < hoje && 'ja-atraso')}>{situacaoCobranca(c, hoje)}{c.description ? ` · ${c.description}` : ''}</small></span><strong>{money(c.amount)}</strong></button>
        {(ab === c.id || c.dizPagou) && <div className="ja-acoes"><button type="button" className="btn agent" onClick={() => receberCobranca(c)}><Check size={17} /> Recebi</button>{c.dizPagou ? <button type="button" className="btn ghost" onClick={() => updateCharge(c.id, { dizPagou: undefined })}>Não caiu</button> : <button type="button" className="btn ghost" aria-label={c.pausada ? 'Voltar a cobrar' : 'Parar de cobrar'} onClick={() => updateCharge(c.id, { pausada: !c.pausada })}>{c.pausada ? 'Retomar' : 'Parar'}</button>}<button type="button" className="icon-btn plain" aria-label={`Excluir a cobrança de ${c.customer}`} onClick={async () => { if (await confirmDialog('Excluir esta cobrança?', { danger: true, okLabel: 'Excluir' })) removeCharge(c.id); }}><Trash2 size={18} /></button>{!c.phone && <p className="fe-nota">Sem WhatsApp: o Joe não consegue cobrar.</p>}</div>}</div>)}</div>}
      {!l.length && <p className="fe-nota" style={{ marginBottom: 12 }}>Ninguém por enquanto. Cadastre quem combinou de pagar e o Joe cuida do resto.</p>}
      <button type="button" className="btn agent grande" style={{ marginTop: l.length ? 12 : 0 }} onClick={() => setNova(true)}><Plus size={18} /> Nova cobrança</button></section>
    <Nova open={nova} onClose={() => setNova(false)} />
  </>);
}
function Nova({ open, onClose }: { open: boolean; onClose: () => void }) {
  const vazio = () => ({ nome: '', fone: '', valor: '', vence: toYMD(new Date()), oque: '' }), [f, setF] = useState(vazio), v = parseMoneyInput(f.valor), dig = f.fone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''), okFone = dig.length === 10 || dig.length === 11;
  const conversas = useApp((s) => s.conversations).filter((c) => c.channel === 'whatsapp' && c.phone).slice(0, 30), pode = !!f.nome.trim() && v > 0 && okFone && !!f.vence;
  const salvar = () => { useApp.getState().addCharge({ customer: f.nome.trim(), phone: dig, description: f.oque.trim(), amount: v, due: f.vence, status: f.vence < toYMD(new Date()) ? 'atrasada' : 'aberta' }); setF(vazio()); onClose(); toast.ok('Cobrança criada.'); };
  return (
    <Modal open={open} onClose={onClose} agent="joe" title="Nova cobrança" footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn agent" disabled={!pode} onClick={salvar}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Quem vai pagar"><input className="input" list="ja-pessoas" value={f.nome} onChange={(e) => { const c = conversas.find((x) => x.contactName === e.target.value); setF({ ...f, nome: e.target.value, ...(c && !f.fone ? { fone: c.phone } : {}) }); }} /><datalist id="ja-pessoas">{conversas.map((c) => <option key={c.id} value={c.contactName} />)}</datalist></Field>
        <Field label="WhatsApp com DDD"><input className="input" inputMode="tel" value={f.fone} onChange={(e) => setF({ ...f, fone: e.target.value })} placeholder="(11) 99999-0000" /></Field>
        <Field label="Valor (R$)"><input className="input" inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder="180,00" /></Field>
        <Field label="Vence em"><input className="input" type="date" value={f.vence} onChange={(e) => setF({ ...f, vence: e.target.value })} /></Field>
        <Field label="O que foi feito ou vendido" className="span2"><input className="input" value={f.oque} maxLength={60} onChange={(e) => setF({ ...f, oque: e.target.value })} placeholder="Ex.: limpeza" /></Field>
      </div>
      {f.fone && !okFone && <p className="fe-nota">Confira o número: DDD e mais 8 ou 9 números.</p>}
    </Modal>
  );
}

const ESTADO = { falta: 'Falta pedir', analise: 'Em análise', pronto: 'Aprovado', recusado: 'Recusado' } as const;
function Avisos() {
  const [s, setS] = useState<SituacaoModelos | null | undefined>(undefined), [busy, setBusy] = useState(false), [erro, setErro] = useState('');
  useEffect(() => { void verModelos().then(setS).catch((e) => { setS(null); setErro(friendlyError(e)); }); }, []);
  const pedir = async () => { setBusy(true); setErro(''); try { const x = await pedirModelos(); setS(x); if (x.erro) setErro(x.erro); } catch (e) { setErro(friendlyError(e)); } finally { setBusy(false); } };
  const falta = s?.modelos.some((m) => m.estado === 'falta'), prontos = s?.modelos.filter((m) => m.estado === 'pronto').length ?? 0;
  return (<>
    <Titulo t="Falar depois de 24 horas" s="Quando a pessoa está calada há mais de 24 horas, o WhatsApp só entrega mensagens que a Meta já aprovou." />
    {s === undefined ? <Espera id="modelos-meta" segundos={3} texto="Vendo com a Meta" /> : !s?.conta ? <section className="fe-cartao"><p className="fe-nota">Primeiro conecte o WhatsApp. Até lá, o Joe deixa as mensagens prontas para você mandar com um toque.</p><button type="button" className="btn agent grande" onClick={() => irParaConexao('whatsapp')}>Conectar o WhatsApp</button></section> : <>
      {falta ? <button type="button" className="btn agent grande" disabled={busy} onClick={() => void pedir()}>{busy ? <Espera id="pedir-modelos" segundos={8} texto="Pedindo à Meta" curto /> : 'Pedir a aprovação da Meta'}</button> : <p className="ja-bom">{prontos === s.modelos.length ? 'Tudo aprovado. O Joe já manda sozinho.' : 'Pedido feito. A Meta avisa em minutos ou em até 1 dia; você não precisa fazer mais nada.'}</p>}
      <div className="fe-lista">{s.modelos.map((m) => <details key={m.id} className="ja-modelo"><summary><span className="grow"><b>{m.nome}</b></span><em className={cls('ja-selo', m.estado === 'pronto' && 'on', m.estado === 'recusado' && 'ruim')}>{ESTADO[m.estado]}</em></summary><p>{m.texto}</p></details>)}</div>
      <p className="fe-nota">Estas mensagens são cobradas pela Meta, direto no cartão da sua conta do WhatsApp. Enquanto não forem aprovadas, o Joe deixa tudo pronto para você mandar com um toque.</p>
    </>}
    {erro && <p className="fe-erro" role="alert">{erro}</p>}
  </>);
}
