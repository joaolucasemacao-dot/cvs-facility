// Comprar mais barato: pede desconto a quem já vende, pede preço a outros e mostra quem ganhou.
import { useState } from 'react';
import { ChevronRight, Plus, Send, Trash2 } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, confirmDialog, toast } from '../../components/ui';
import { pedidoDesconto, pedidoPreco, melhorOferta } from '../../lib/fornecedores';
import { cls, money, nowISO, parseMoneyInput, round2, uid, waLink } from '../../lib/util';
import { useApp } from '../../store/store';
import type { Compra, Fornecedor } from '../../store/types';

const guardar = (f: (l: Compra[]) => Compra[]) => useApp.setState((s) => ({ compras: f(s.compras) }));
const mexer = (id: string, p: Partial<Compra>) => guardar((l) => l.map((c) => (c.id === id ? { ...c, ...p } : c)));

export function FornecedoresPage() {
  const compras = useApp((s) => s.compras);
  const [nova, setNova] = useState(false), [abre, setAbre] = useState<string | null>(null);
  const atual = compras.find((c) => c.id === abre), abertas = compras.filter((c) => !c.fechada);
  return (
    <div className="page fe">
      <HeroiFerramenta id="fornecedores" titulo="Vamos pagar menos" texto={compras.length ? (abertas.length ? 'Toque na compra para continuar.' : 'Tudo fechado. Quer tentar outra?') : 'Escolha algo que você compra todo mês. Eu escrevo o pedido de desconto.'} />
      {compras.length > 0 && <div className="fe-lista">{compras.map((c) => { const m = melhorOferta(c), ganhou = c.opcoes.find((o) => o.id === c.fechada), at = c.opcoes.find((o) => o.atual); return (
        <button type="button" key={c.id} className="fe-linha" onClick={() => setAbre(c.id)}><span className="grow"><b>{c.item}</b><small>{c.fechada ? <><em className="good">Fechado</em>{ganhou?.nome}</> : m && !m.atual ? <><em className="warn">Achou melhor</em>{m.nome}</> : `${c.opcoes.length - 1 || 'nenhum'} preço${c.opcoes.length > 2 ? 's' : ''} para comparar`}</small></span><strong>{money((c.fechada ? ganhou?.preco : m?.preco) ?? at?.preco ?? 0)}</strong><ChevronRight size={20} /></button>); })}</div>}
      <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={() => setNova(true)}><Plus size={20} /> {compras.length ? 'Outra compra' : 'Começar'}</button></div>
      {nova && <Nova onClose={() => setNova(false)} onCriada={(id) => { setNova(false); setAbre(id); }} />}
      {atual && <Negociar c={atual} onClose={() => setAbre(null)} />}
    </div>
  );
}

function Nova({ onClose, onCriada }: { onClose: () => void; onCriada: (id: string) => void }) {
  const [f, setF] = useState({ item: '', preco: '', nome: '', contato: '' });
  const preco = parseMoneyInput(f.preco);
  const criar = () => { const id = uid('cp_'); guardar((l) => [{ id, item: f.item.trim(), createdAt: nowISO(), opcoes: [{ id: uid('f_'), nome: f.nome.trim() || 'Quem me vende hoje', contato: f.contato, preco, atual: true }] }, ...l]); onCriada(id); };
  return (
    <Modal open onClose={onClose} title="O que você compra?" footer={<button className="btn primary verde grande" disabled={!f.item.trim() || !(preco > 0)} onClick={criar}>Continuar</button>}>
      <div className="col" style={{ gap: 14 }}>
        <Field label="Produto ou serviço"><input className="input grande" value={f.item} maxLength={60} onChange={(e) => setF({ ...f, item: e.target.value })} placeholder="Ex.: embalagens, internet, luvas" /></Field>
        <Field label="Quanto paga por mês"><input className="input grande" inputMode="decimal" value={f.preco} maxLength={14} onChange={(e) => setF({ ...f, preco: e.target.value })} placeholder="Ex.: 400,00" /></Field>
        <Field label="De quem compra hoje (se quiser)"><input className="input grande" value={f.nome} maxLength={60} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Nome da loja" /></Field>
        <Field label="WhatsApp de quem vende"><input className="input grande" type="tel" inputMode="tel" value={f.contato} maxLength={20} onChange={(e) => setF({ ...f, contato: e.target.value })} placeholder="DDD + número" /></Field>
      </div>
    </Modal>
  );
}

function Negociar({ c, onClose }: { c: Compra; onClose: () => void }) {
  const empresa = useApp((s) => s.company.tradeName || s.company.name);
  const [novo, setNovo] = useState<{ nome: string; contato: string } | null>(null), [edita, setEdita] = useState<string | null>(null), [valor, setValor] = useState('');
  const melhor = melhorOferta(c), atual = c.opcoes.find((o) => o.atual)!;
  const por = (id: string, p: Partial<Fornecedor>) => mexer(c.id, { opcoes: c.opcoes.map((o) => (o.id === id ? { ...o, ...p } : o)) });
  const ganho = (o: Fornecedor) => round2((atual.preco ?? 0) - (o.novo ?? o.preco ?? 0));
  const anotar = (o: Fornecedor) => { const v = parseMoneyInput(valor); if (!(v > 0)) return toast.err('Escreva o preço que a pessoa passou.'); por(o.id, o.atual ? { novo: v } : { preco: v }); setEdita(null); setValor(''); };
  const fechar = async (o: Fornecedor) => {
    const g = ganho(o);
    if (!(await confirmDialog(`Fechou ${c.item} com ${o.nome}${g > 0 ? `, pagando ${money(g)} a menos por mês` : ''}?`, { okLabel: 'Fechei' }))) return;
    mexer(c.id, { fechada: o.id });
    if (g > 0) { useApp.getState().economizou({ titulo: `${c.item} com ${o.nome}`, valor: g, mensal: true, de: 'fornecedores' }); soltarConfete(70); toast.ok(`Menos ${money(g)} por mês!`); }
    onClose();
  };
  const pedir = (o: Fornecedor) => {
    if (o.contato.replace(/\D/g, '').length < 10) return toast.err('Este não tem WhatsApp. Toque no preço para anotar o que ele passou.');
    window.open(waLink(o.contato, o.atual ? pedidoDesconto(c.item, o.preco ?? 0, empresa) : pedidoPreco(c.item, empresa)), '_blank', 'noopener');
    por(o.id, { pedidoEm: nowISO() });
  };
  const apagar = async () => { if (await confirmDialog(`Apagar ${c.item}?`, { danger: true, okLabel: 'Apagar' })) { guardar((l) => l.filter((x) => x.id !== c.id)); onClose(); } };
  return (
    <Modal open onClose={onClose} title={c.item} footer={c.fechada ? undefined : melhor && ganho(melhor) > 0 ? <button className="btn primary verde grande" onClick={() => void fechar(melhor)}>Fechei com {melhor.nome}</button> : <button className="btn primary verde grande" onClick={() => setNovo({ nome: '', contato: '' })}><Plus size={18} /> Pedir preço a outro</button>}>
      <div className="col" style={{ gap: 12 }}>
        {c.opcoes.map((o) => { const p = o.novo ?? o.preco, ganha = melhor?.id === o.id && ganho(o) > 0; return (
          <div key={o.id} className={cls('fe-oferta', ganha && 'ganha')}>
            <div className="row between" style={{ gap: 10 }}><span className="grow"><b>{ganha && '🏅 '}{o.nome}</b><small>{o.atual ? (o.novo ? 'deu desconto' : 'você paga hoje') : o.pedidoEm ? (p ? 'respondeu' : 'pedi, esperando resposta') : 'ainda não pedi'}</small></span>
              <strong>{p ? money(p) : '—'}{ganha && <small>{money(ganho(o))} a menos</small>}</strong></div>
            {!c.fechada && (edita === o.id
              ? <form className="fe-preco" onSubmit={(e) => { e.preventDefault(); anotar(o); }}><input className="input" autoFocus inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Preço por mês" aria-label="Preço por mês" /><button className="btn primary verde" type="submit">Anotar</button></form>
              : <div className="pr-decide">{o.pedidoEm ? <button className="btn soft" onClick={() => { setEdita(o.id); setValor(''); }}>Anotar o preço</button> : <button className="btn soft" onClick={() => { setEdita(o.id); setValor(''); }}>Já sei o preço</button>}<button className="btn primary verde" onClick={() => pedir(o)}><Send size={16} /> {o.atual ? 'Pedir desconto' : 'Pedir preço'}</button></div>)}
          </div>); })}
        {!c.fechada && melhor && ganho(melhor) > 0 && <button type="button" className="pr-link" onClick={() => setNovo({ nome: '', contato: '' })}>Pedir preço a mais um</button>}
        <button type="button" className="pr-link perigo" onClick={() => void apagar()}><Trash2 size={15} /> Apagar esta compra</button>
      </div>
      {novo && <Modal open onClose={() => setNovo(null)} title="Pedir preço a quem?" footer={<button className="btn primary verde grande" disabled={!novo.nome.trim()} onClick={() => { mexer(c.id, { opcoes: [...c.opcoes, { id: uid('f_'), nome: novo.nome.trim(), contato: novo.contato }] }); setNovo(null); }}>Adicionar</button>}>
        <div className="col" style={{ gap: 14 }}><Field label="Nome da loja"><input className="input grande" value={novo.nome} maxLength={60} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} /></Field><Field label="WhatsApp"><input className="input grande" type="tel" inputMode="tel" value={novo.contato} maxLength={20} onChange={(e) => setNovo({ ...novo, contato: e.target.value })} placeholder="DDD + número" /></Field></div>
      </Modal>}
    </Modal>
  );
}
