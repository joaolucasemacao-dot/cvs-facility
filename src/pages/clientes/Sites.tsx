// Endereços de site pedidos pelos clientes: conferir o dinheiro, comprar, ligar e conferir se abriu. E o preço e o Pix da revenda.
import { useState } from 'react';
import { ChevronRight, Copy, ExternalLink } from 'lucide-react';
import { Espera } from '../../components/Espera';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, confirmDialog, toast } from '../../components/ui';
import { cls, money, parseMoneyInput } from '../../lib/util';
import { cApi } from '../../services/connector';

export interface SiteDoCliente { slug: string | null; dominio: { nome: string; estado: 'pedido' | 'avisou' | 'pago' | 'noar'; preco: number; em: string; semPix?: boolean } | null }
export interface VendaSite { preco: number; pix: string; nome: string; cidade: string }
interface ComSite { id: string; nome: string; telefone: string; ativo: boolean; site?: SiteDoCliente }
type Copiar = (t: string, ok?: string) => void;
/** número que a documentação do Render dá para o endereço sem www */
const IP_RENDER = '216.24.57.1';

/** só o que espera por você: dinheiro para conferir e endereço para ligar */
export function PedidosDeSite({ lista, onde, host, copiar, onMudou }: { lista: ComSite[]; onde: string; host: string; copiar: Copiar; onMudou: () => void | Promise<void> }) {
  const [abre, setAbre] = useState(''), l = lista.filter((c) => c.ativo && c.site?.dominio && c.site.dominio.estado !== 'noar'), c = lista.find((x) => x.id === abre);
  if (!l.length && !c?.site?.dominio) return null;
  return (
    <>
      {l.length > 0 && <section className="col mt16" style={{ gap: 9 }}>
        <h2 className="fe-titulo">Pedidos de site</h2>
        <div className="fe-lista">{l.map((x) => { const d = x.site!.dominio!; return <button type="button" key={x.id} className="fe-linha" onClick={() => setAbre(x.id)}><span className="fe-mini" aria-hidden>🌐</span><span className="grow"><b>{d.nome}</b><small>{x.nome}: {d.estado === 'pago' ? 'falta comprar e ligar' : d.semPix ? `combinar ${money(d.preco)}` : d.estado === 'pedido' ? 'escolheu, ainda não pagou' : `diz que pagou ${money(d.preco)}`}</small></span><ChevronRight size={18} /></button>; })}</div>
      </section>}
      {c?.site?.dominio && <Andamento key={c.id} c={c} onde={onde} host={host} copiar={copiar} onMudou={onMudou} onClose={() => setAbre('')} />}
    </>
  );
}

function Andamento({ c, onde, host, copiar, onMudou, onClose }: { c: ComSite; onde: string; host: string; copiar: Copiar; onMudou: () => void | Promise<void>; onClose: () => void }) {
  const d = c.site!.dominio!, [busy, setBusy] = useState(''), [recado, setRecado] = useState('');
  const andar = async (acao: string) => {
    setBusy(acao); setRecado('');
    try {
      const r = await cApi<ComSite & { recado: string }>(`/api/clientes/${c.id}/dominio`, { method: 'POST', body: JSON.stringify({ acao }) });
      setRecado(r.recado); if (acao === 'conferir' && r.site?.dominio?.estado !== 'noar') toast.info(r.recado); await onMudou();
      if (r.site?.dominio?.estado === 'noar') { soltarConfete(90); toast.ok(`${d.nome} está no ar! O cliente já foi avisado.`); }
      if (acao === 'recusar') onClose();
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); }
  };
  const Dado = ({ n, v }: { n: string; v: string }) => <button type="button" className="st-dado" onClick={() => copiar(v, 'Copiado.')}><span><small>{n}</small><b>{v}</b></span><Copy size={16} aria-label="Copiar" /></button>;
  if (d.estado === 'pedido' || d.estado === 'avisou') return (
    <Modal open onClose={onClose} title={d.nome} footer={busy ? <Espera id="dominio-andar" segundos={2} texto="Guardando" /> : <div className="pr-pe" style={{ width: '100%' }}><button className="btn ghost grande" onClick={async () => { if (await confirmDialog(`Tirar o pedido de ${d.nome}? O cliente poderá pedir de novo.`)) await andar('recusar'); }}>Não chegou</button><button className="btn primary verde grande" onClick={() => void andar('recebi')}>Recebi {money(d.preco)}</button></div>}>
      <div className="col" style={{ gap: 14 }}><p className="fe-grande">{d.semPix ? <><b>{c.nome}</b> quer este endereço. Combine o pagamento de <b>{money(d.preco)}</b>.</> : d.estado === 'pedido' ? <><b>{c.nome}</b> escolheu este endereço, mas ainda não avisou que pagou <b>{money(d.preco)}</b>.</> : <><b>{c.nome}</b> avisou que pagou <b>{money(d.preco)}</b>. Confira no seu banco.</>}</p>
        {c.telefone && <a className="btn soft grande" href={`https://wa.me/${c.telefone}?text=${encodeURIComponent(`Olá! Recebi o seu pedido do endereço ${d.nome}.`)}`} target="_blank" rel="noreferrer">Falar com o cliente</a>}</div>
    </Modal>
  );
  if (d.estado === 'noar') return <Modal open onClose={onClose} title={d.nome} footer={<button className="btn primary verde grande" onClick={onClose}>Pronto</button>}><div className="col" style={{ gap: 14 }}><p className="fe-grande">🎉 Está no ar. O cliente já foi avisado.</p><p>O endereço vale 1 ano. Renove no Registro.br antes de vencer.</p><a className="btn soft grande" href={`https://${d.nome}`} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Abrir o site</a></div></Modal>;
  return (
    <Modal open onClose={onClose} title={`Ligar ${d.nome}`} footer={busy ? <Espera id="dominio-conferir" segundos={6} texto="Vendo se já abre" /> : <button className="btn primary verde grande" onClick={() => void andar('conferir')}>Conferir se abriu</button>}>
      <ol className="st-passos">
        <li><b>Compre o endereço</b><p>No Registro.br, entre na sua conta e procure por ele.</p><Dado n="Endereço" v={d.nome} /><a className="btn soft" href="https://registro.br/" target="_blank" rel="noreferrer"><ExternalLink size={17} /> Abrir o Registro.br</a></li>
        <li><b>Avise o Render</b><p>Em <b>Custom Domains</b>, toque em <b>Add Custom Domain</b> e cole o endereço.</p><a className="btn soft" href={onde || 'https://dashboard.render.com/'} target="_blank" rel="noreferrer"><ExternalLink size={17} /> Abrir o Render</a></li>
        <li><b>Aponte o endereço para o seu servidor</b><p>No Registro.br, abra o endereço, vá em <b>DNS</b> e configure a zona com estas duas entradas:</p>
          <div className="st-entrada"><small>Tipo <b>A</b>, nome em branco</small><Dado n="Dados" v={IP_RENDER} /></div>
          <div className="st-entrada"><small>Tipo <b>CNAME</b>, nome <b>www</b></small><Dado n="Dados" v={host} /></div>
          <p className="small">Se o Render mostrar outros dados, use os dele.</p></li>
        <li><b>Toque em Conferir</b><p>Pode levar de alguns minutos até 24 horas. Dá para fechar e voltar depois.</p></li>
      </ol>
      {recado && <p className="fe-dica" role="status">{recado}</p>}
    </Modal>
  );
}

export const VENDA = 'cvs-demo-venda';
/** quanto cobrar pelo endereço e para qual Pix vai o dinheiro */
export function VenderEndereco({ venda, demo, onMudou }: { venda: VendaSite; demo: boolean; onMudou: () => void | Promise<void> }) {
  const [v, setV] = useState({ ...venda, preco: String(venda.preco).replace('.', ',') }), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const guardar = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await cApi<VendaSite>('/api/clientes/venda-dominio', { method: 'PUT', body: JSON.stringify({ ...v, preco: parseMoneyInput(v.preco) }) });
      if (demo) { try { localStorage.setItem(VENDA, JSON.stringify(r)); } catch { /* sem espaço */ } }
      toast.ok('Guardado. Os clientes já veem este preço.'); await onMudou();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <details className={cls('cerebro muse', venda.pix && 'ligado')} open={!!msg || undefined}><summary><span aria-hidden>🌐</span><span className="grow"><b>Endereço de site (.com.br)</b><small>{venda.pix ? `${money(venda.preco)} por ano, direto no seu Pix` : 'Coloque o seu Pix para receber'}</small></span></summary>
      <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
        <p>O cliente escolhe o endereço e paga no seu Pix. O pedido aparece no alto deste painel e você compra no Registro.br.</p>
        <Field label="Quanto cobrar por ano (R$)"><input className="input" inputMode="decimal" value={v.preco} onChange={(e) => setV({ ...v, preco: e.target.value })} /></Field>
        <Field label="Sua chave Pix"><input className="input" value={v.pix} autoCapitalize="none" onChange={(e) => setV({ ...v, pix: e.target.value })} placeholder="Celular, e-mail, CPF ou CNPJ" /></Field>
        <Field label="Nome que aparece no Pix"><input className="input" value={v.nome} maxLength={40} onChange={(e) => setV({ ...v, nome: e.target.value })} /></Field>
        <button className="btn primary grande" disabled={busy}>{busy ? <Espera id="venda-dominio" segundos={1} texto="Guardando" curto /> : 'Guardar'}</button>
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
      </form>
    </details>
  );
}
