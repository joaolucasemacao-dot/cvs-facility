// Cobrar no Pix: a pessoa fala ou escreve quem deve; o app monta o Pix com o valor e a mensagem.
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, ChevronRight, Copy, Plus, Send, Trash2 } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { MicButton } from '../../components/Voice';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, confirmDialog, toast } from '../../components/ui';
import { temNoPlano } from '../../agents/registry';
import { entenderCobranca, mensagemCobranca, situacao, type Situacao } from '../../lib/cobranca';
import { addDays, fmtShort, toYMD } from '../../lib/dates';
import { lerChavePix, pixCopiaECola } from '../../lib/pix';
import { cls, money, nowISO, parseMoneyInput, waLink } from '../../lib/util';
import { ConectorPagamento, usePagamentos } from './Pagamentos';
import { useApp } from '../../store/store';
import type { Charge } from '../../store/types';

const SELO: Record<Situacao, [string, string]> = { paga: ['Pago', 'good'], atrasada: ['Atrasado', 'bad'], hoje: ['Vence hoje', 'warn'], vai: ['', ''] };
const copiar = async (t: string, ok: string) => { try { await navigator.clipboard.writeText(t); toast.ok(ok); } catch { toast.err('Não consegui copiar. Segure o dedo no código e escolha Copiar.'); } };

export function CobrarPage() {
  const charges = useApp((s) => s.charges), pix = useApp((s) => s.ferramentas.pix), empresa = useApp((s) => s.company.tradeName || s.company.name);
  const [nova, setNova] = useState(false), [abre, setAbre] = useState<string | null>(null), [chave, setChave] = useState(false), [pagas, setPagas] = useState(false);
  const hoje = toYMD(new Date());
  const mp = usePagamentos();
  const abertas = useMemo(() => charges.filter((c) => c.status !== 'paga').sort((a, b) => a.due.localeCompare(b.due)), [charges]);
  const feitas = charges.filter((c) => c.status === 'paga');
  const total = abertas.reduce((a, c) => a + c.amount, 0), atrasadas = abertas.filter((c) => c.due < hoje).length;
  const atual = charges.find((c) => c.id === abre);
  if (!pix) return <div className="page fe"><HeroiFerramenta id="cobrar" titulo="Cobre sem ficar sem graça" texto="Eu escrevo a mensagem e já mando o Pix com o valor certo." /><ChavePix /></div>;
  return (
    <div className="page fe">
      <HeroiFerramenta id="cobrar" titulo={total ? money(total) : 'Ninguém devendo'} texto={total ? (atrasadas ? `${atrasadas === 1 ? '1 pessoa atrasou' : `${atrasadas} pessoas atrasaram`}. Toque no nome para cobrar.` : 'para receber') : 'Quando alguém ficar de pagar, coloque aqui.'} />
      {abertas.length > 0 && <div className="fe-lista">{abertas.map((c) => <Linha key={c.id} c={c} hoje={hoje} onClick={() => setAbre(c.id)} />)}</div>}
      {feitas.length > 0 && <><button type="button" className="pr-link" onClick={() => setPagas(!pagas)}>{pagas ? 'Esconder quem já pagou' : `Ver quem já pagou (${feitas.length})`}</button>{pagas && <div className="fe-lista">{feitas.slice(0, 30).map((c) => <Linha key={c.id} c={c} hoje={hoje} onClick={() => setAbre(c.id)} />)}</div>}</>}
      <ConectorPagamento mp={mp} />
      <button type="button" className="pr-link" onClick={() => setChave(true)}>Sua chave Pix: {pix.chave}</button>
      <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={() => setNova(true)}><Plus size={20} /> Nova cobrança</button></div>
      <Modal open={chave} onClose={() => setChave(false)} title="Sua chave Pix"><ChavePix onPronto={() => setChave(false)} /></Modal>
      {nova && <Nova onClose={() => setNova(false)} onCriada={(id) => { setNova(false); setAbre(id); }} />}
      {atual && <Ficha c={atual} empresa={empresa} hoje={hoje} mp={mp} onClose={() => setAbre(null)} />}
    </div>
  );
}

const Linha = ({ c, hoje, onClick }: { c: Charge; hoje: string; onClick: () => void }) => {
  const s = situacao(c, hoje), [nome, tom] = SELO[s];
  return <button type="button" className="fe-linha" onClick={onClick}><span className="grow"><b>{c.customer}</b><small>{nome ? <em className={tom}>{nome}</em> : null}{s === 'paga' ? c.description : s === 'hoje' ? '' : `${s === 'atrasada' ? 'desde' : 'vence'} ${fmtShort(c.due)}`}</small></span><strong>{money(c.amount)}</strong><ChevronRight size={20} /></button>;
};

function ChavePix({ onPronto }: { onPronto?: () => void }) {
  const pix = useApp((s) => s.ferramentas.pix), company = useApp((s) => s.company);
  const [chave, setChave] = useState(pix?.chave ?? ''), [nome, setNome] = useState(pix?.nome || company.owner || company.tradeName || company.name), [erro, setErro] = useState('');
  const lida = lerChavePix(chave);
  const salvar = () => {
    if (!lida) return setErro('Não reconheci esta chave. Use CPF, CNPJ, celular com DDD, e-mail ou a chave aleatória.');
    if (!nome.trim()) return setErro('Escreva o nome que aparece no seu Pix.');
    useApp.getState().setFerramentas({ pix: { chave: lida.chave, nome: nome.trim(), cidade: company.city || 'Brasil' } });
    toast.ok('Chave guardada.'); onPronto?.();
  };
  return (
    <form className="fe-cartao" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
      <Field label="Qual é a sua chave Pix?" error={erro} help={lida ? `✓ Chave de ${lida.tipo}` : 'CPF, CNPJ, celular, e-mail ou aleatória'}><input className="input grande" value={chave} maxLength={80} autoCapitalize="none" autoCorrect="off" onChange={(e) => { setChave(e.target.value); setErro(''); }} placeholder="Ex.: (13) 99999-0000" /></Field>
      <Field label="Nome que aparece no Pix"><input className="input grande" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} placeholder="Nome da conta" /></Field>
      <button className="btn primary verde grande" type="submit">Guardar</button>
      <p className="fe-nota">🔒 O dinheiro cai direto na sua conta. O app não passa por ele nem cobra taxa.</p>
    </form>
  );
}

function Nova({ onClose, onCriada }: { onClose: () => void; onCriada: (id: string) => void }) {
  const hoje = new Date();
  const [f, setF] = useState({ nome: '', tel: '', valor: '', de: '', vence: toYMD(addDays(hoje, 3)) });
  const valor = parseMoneyInput(f.valor), datas: [string, string][] = [['Hoje', toYMD(hoje)], ['Amanhã', toYMD(addDays(hoje, 1))], ['7 dias', toYMD(addDays(hoje, 7))]];
  const ouvir = (t: string) => {
    if (!t.trim()) return toast.err('Não ouvi nada. Tente de novo.');
    const c = entenderCobranca(t);
    // telefone de quem já conversou com a empresa entra sozinho
    const conhecido = c.nome ? useApp.getState().conversations.find((x) => x.phone && x.contactName.toLowerCase().startsWith(c.nome.toLowerCase())) : undefined;
    setF((a) => ({ nome: c.nome || a.nome, tel: conhecido?.phone || a.tel, valor: c.valor ? c.valor.toFixed(2).replace('.', ',') : a.valor, de: c.de || a.de, vence: c.vence }));
    if (!c.nome || !c.valor) toast.info('Entendi uma parte. Complete o que faltou.');
  };
  const criar = () => { useApp.getState().addCharge({ customer: f.nome.trim(), phone: f.tel, description: f.de.trim(), amount: valor, due: f.vence, status: 'aberta' }); onCriada(useApp.getState().charges[0].id); };
  return (
    <Modal open onClose={onClose} title="Quem vai pagar?" footer={<button className="btn primary verde grande" disabled={!f.nome.trim() || !(valor > 0)} onClick={criar}>Criar cobrança</button>}>
      <div className="fe-fale"><MicButton size="lg" label={'Fale: "cobrar 150 reais da Maria até sexta"'} onResult={(r) => ouvir(r.transcript)} /></div>
      <div className="col" style={{ gap: 14 }}>
        <Field label="Nome"><input className="input grande" value={f.nome} maxLength={60} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Maria Souza" /></Field>
        <div className="fe-dois"><Field label="Valor"><input className="input grande" inputMode="decimal" value={f.valor} maxLength={14} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder="150,00" /></Field>
          <Field label="WhatsApp"><input className="input grande" type="tel" inputMode="tel" value={f.tel} maxLength={20} onChange={(e) => setF({ ...f, tel: e.target.value })} placeholder="DDD + número" /></Field></div>
        <Field label="Do que é? (se quiser)"><input className="input grande" value={f.de} maxLength={60} onChange={(e) => setF({ ...f, de: e.target.value })} placeholder="Ex.: consulta" /></Field>
        <div className="field"><span>Até quando?</span><div className="fe-chips">{datas.map(([n, d]) => <button type="button" key={n} aria-pressed={f.vence === d} className={cls(f.vence === d && 'sim')} onClick={() => setF({ ...f, vence: d })}>{n}</button>)}<label className={cls('fe-data', !datas.some(([, d]) => d === f.vence) && 'sim')}>{datas.some(([, d]) => d === f.vence) ? 'Outro dia' : fmtShort(f.vence)}<input type="date" aria-label="Outra data" value={f.vence} onChange={(e) => e.target.value && setF({ ...f, vence: e.target.value })} /></label></div></div>
      </div>
    </Modal>
  );
}

function Ficha({ c, empresa, hoje, mp, onClose }: { c: Charge; empresa: string; hoje: string; mp: ReturnType<typeof usePagamentos>; onClose: () => void }) {
  const pix = useApp((s) => s.ferramentas.pix)!;
  const [qr, setQr] = useState(''), [verQr, setVerQr] = useState(false), [tel, setTel] = useState(c.phone);
  const codigo = pixCopiaECola({ ...pix, valor: c.amount, id: c.id });
  useEffect(() => { void QRCode.toDataURL(codigo, { margin: 1, width: 480 }).then(setQr); }, [codigo]);
  useEffect(() => { if (mp.ligado && !c.link && c.status !== 'paga') void mp.criarLink(c); }, [mp.ligado, c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const texto = mensagemCobranca(c, empresa, hoje, c.link), temTel = tel.replace(/\D/g, '').length >= 10;
  const mudar = useApp.getState().updateCharge;
  const mandou = () => mudar(c.id, { phone: tel, lembretes: [...(c.lembretes ?? []), nowISO()] });
  const recebi = () => {
    mudar(c.id, { status: 'paga' });
    if (temNoPlano('finn')) useApp.getState().addTransactions([{ type: 'receita', description: `${c.customer}${c.description ? ` — ${c.description}` : ''}`, category: 'Vendas de serviços', amount: c.amount, date: hoje, recurrence: 'unica', status: 'pago', source: 'manual' }]);
    soltarConfete(60); toast.ok(`${money(c.amount)} recebidos!`); onClose();
  };
  const apagar = async () => { if (await confirmDialog(`Apagar a cobrança de ${c.customer}?`, { danger: true, okLabel: 'Apagar' })) { useApp.getState().removeCharge(c.id); onClose(); } };
  if (c.status === 'paga') return <Modal open onClose={onClose} title={c.customer} footer={<button className="btn ghost grande" onClick={() => { mudar(c.id, { status: 'aberta' }); onClose(); }}>Marcar como não pago</button>}><p className="fe-grande">✅ {money(c.amount)} já foi pago.</p></Modal>;
  return (
    <Modal open onClose={onClose} title={`${c.customer} · ${money(c.amount)}`} footer={<div className="pr-decide"><button className="btn ghost grande" onClick={recebi}><Check size={18} /> Já pagou</button><a className={cls('btn primary verde grande', !temTel && 'desligado')} href={temTel ? waLink(tel, texto) : undefined} target="_blank" rel="noreferrer" onClick={(e) => { if (!temTel) { e.preventDefault(); toast.err('Coloque o WhatsApp da pessoa primeiro.'); return; } mandou(); }}><Send size={18} /> Cobrar</a></div>}>
      <div className="col" style={{ gap: 14 }}>
        {!c.phone && <Field label="WhatsApp da pessoa"><input className="input grande" type="tel" inputMode="tel" value={tel} maxLength={20} onChange={(e) => setTel(e.target.value)} placeholder="DDD + número" /></Field>}
        <div className="fe-balao">{texto}</div>
        {!c.link && <div className="fe-passo2"><b>Depois, mande o código Pix</b><button type="button" className="btn soft grande" onClick={() => void copiar(codigo, 'Código Pix copiado. Cole na conversa.')}><Copy size={18} /> Copiar código Pix</button></div>}
        <button type="button" className="pr-link" onClick={() => setVerQr(!verQr)}>{verQr ? 'Esconder o QR Code' : 'A pessoa está aqui? Mostrar QR Code'}</button>
        {verQr && qr && <img className="fe-qr" src={qr} alt="QR Code do Pix" />}
        {!!c.lembretes?.length && <p className="fe-nota">Você já cobrou {c.lembretes.length === 1 ? '1 vez' : `${c.lembretes.length} vezes`}.</p>}
        <button type="button" className="pr-link perigo" onClick={() => void apagar()}><Trash2 size={15} /> Apagar cobrança</button>
      </div>
    </Modal>
  );
}
