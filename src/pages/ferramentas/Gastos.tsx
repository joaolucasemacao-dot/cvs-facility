// Cortar gastos: lê o extrato e mostra uma coisa por vez, com o pedido pronto. Dois botões: cortei ou é preciso.
import { copiarTexto } from '../../lib/copiar';
import { useRef, useState } from 'react';
import { Copy, FileUp } from 'lucide-react';
import { Espera } from '../../components/Espera';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { MicButton } from '../../components/Voice';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, toast } from '../../components/ui';
import { temNoPlano } from '../../agents/registry';
import { aiReady, friendlyError } from '../../lib/ai';
import { achadosDaFala, cacarGastos, pedidoDeCorte, porCobrador, totalPorMes, type Achado, type LinhaGasto } from '../../lib/cacaGastos';
import { algarismos } from '../../lib/entenderFala';
import { demoExtract } from '../../lib/extract';
import { money, nowISO, parseMoneyInput, round2 } from '../../lib/util';
import { gastosDoArquivo, olharMelhor, precisaIA } from '../../services/lerExtrato';
import { useApp } from '../../store/store';

const EMOJI: Record<Achado['tipo'], string> = { tarifa: '🏦', assinatura: '🔁', dobro: '👯', subiu: '📈' };
const bonito = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

export function GastosPage() {
  const achados = useApp((s) => s.ferramentas.achados), lido = useApp((s) => s.ferramentas.lido), tx = useApp((s) => s.transactions), empresa = useApp((s) => s.company.tradeName || s.company.name);
  const arq = useRef<HTMLInputElement>(null);
  const [como, setComo] = useState<Achado | null>(null), [leu, setLeu] = useState(false), [espera, setEspera] = useState<'' | 'arquivo' | 'olhar'>('');
  const { setFerramentas, economizou } = useApp.getState();
  const analisar = async (l: LinhaGasto[]) => {
    const s = useApp.getState(), ign = s.ferramentas.ignorados ?? [], regra = cacarGastos(l, ign, s.economias);
    if (aiReady()) setEspera('olhar');
    const a = await olharMelhor(l, regra, ign), meses = new Set(l.map((x) => x.date.slice(0, 7))).size;
    setFerramentas({ achados: a, lido: { gastos: l.length, meses, em: nowISO(), maiores: porCobrador(l).slice(0, 5).map((x) => ({ quem: bonito(x.quem), valor: x.media })) } });
    setLeu(true); setEspera(''); window.scrollTo(0, 0);
  };
  const abrir = async (fs: File[]) => {
    if (!fs.length) return;
    if (fs.some(precisaIA) && aiReady()) setEspera('arquivo');
    try {
      const l = await gastosDoArquivo(fs);
      if (!l.length) return toast.err('Não achei gastos aqui. É mesmo o extrato do banco?');
      await analisar(l);
    } catch (e) { toast.err(friendlyError(e)); } finally { setEspera(''); }
  };
  const doMilton = tx.filter((t) => t.type === 'despesa').map((t) => ({ date: t.date, description: t.description, amount: t.amount }));
  const falou = (t: string) => {
    const l = demoExtract(algarismos(t)).filter((x) => x.tipo === 'despesa' && x.valor > 0);
    if (!l.length) return toast.err('Não entendi os valores. Diga, por exemplo: "pago 100 de internet e 60 de Netflix".');
    const antes = useApp.getState().ferramentas.achados ?? [], ign = useApp.getState().ferramentas.ignorados ?? [];
    const novos = achadosDaFala(l, true).filter((x) => !ign.includes(x.id));
    setFerramentas({ achados: [...novos, ...antes.filter((a) => !novos.some((n) => n.id === a.id))] }); setLeu(true);
  };
  const decidir = (a: Achado, cortou: boolean, valor = a.valor) => {
    const s = useApp.getState(), resta = (s.ferramentas.achados ?? []).filter((x) => x.id !== a.id);
    if (a.voltou) useApp.setState((x) => ({ economias: x.economias.filter((e) => e.chave !== a.id) })); // cobrou de novo: a economia antiga não valeu
    if (cortou) { economizou({ ...(valor === a.valor ? { chave: a.id } : {}), titulo: a.titulo, valor, mensal: a.mensal, de: 'gastos' }); soltarConfete(40); toast.ok(`Menos ${money(valor)}${a.mensal ? ' por mês' : ''}!`); }
    setFerramentas({ achados: resta, ignorados: [...(s.ferramentas.ignorados ?? []).filter((i) => i !== a.id), a.id].slice(-200) });
    window.scrollTo(0, 0);
  };
  const copiar = async (t: string) => { try { await copiarTexto(t); toast.ok('Copiado. Cole na conversa com quem cobra.'); } catch { toast.err('Não consegui copiar. Segure o dedo no texto.'); } };
  const a = achados?.[0], total = totalPorMes(achados ?? []);

  if (espera) return <div className="page fe"><HeroiFerramenta id="gastos" titulo="Estou lendo" texto="Pode deixar a tela aberta." /><Espera key={espera} id={`gastos-${espera}`} segundos={espera === 'arquivo' ? 35 : 15} texto={espera === 'arquivo' ? 'Lendo o extrato' : 'Procurando o que sobra'} /></div>;
  if (a) { const pedido = pedidoDeCorte(a, empresa); return (
    <div className="page fe">
      <HeroiFerramenta id="gastos" titulo={total ? `Até ${money(total)} por mês` : 'Olha o que achei'} texto={achados!.length === 1 ? 'Falta só esta.' : `Faltam ${achados!.length}. Uma de cada vez.`} />
      <article className="fe-carta" key={a.id}>
        <span className="fe-carta-emoji" aria-hidden>{a.voltou ? '⚠️' : EMOJI[a.tipo]}</span>
        <h2>{a.titulo}</h2><strong>{money(a.valor)}{a.mensal && <small> por mês</small>}</strong>
        <p>{a.porque}</p><div className="fe-dica"><b>O que fazer</b>{a.fazer}</div>
        <div className="fe-dica fe-pedido"><b>Pedido pronto</b>{pedido}<button type="button" className="btn soft grande" onClick={() => void copiar(pedido)}><Copy size={17} /> Copiar pedido</button></div>
      </article>
      <div className="pr-pe fixo"><button className="btn ghost grande" onClick={() => decidir(a, false)}>É preciso</button><button className="btn primary verde grande" onClick={() => (a.tipo === 'dobro' ? decidir(a, true) : setComo(a))}>{a.tipo === 'dobro' ? 'Pedi de volta' : 'Cortei'}</button></div>
      {como && <Como a={como} onClose={() => setComo(null)} onPronto={(v) => { setComo(null); decidir(como, true, v); }} />}
    </div>
  ); }
  return (
    <div className="page fe">
      <HeroiFerramenta id="gastos" titulo={leu ? 'Tudo olhado!' : 'Onde dá para economizar?'} texto={leu ? (lido ? `Li ${lido.gastos} gastos de ${lido.meses} ${lido.meses === 1 ? 'mês' : 'meses'}. Não tem mais nada para cortar.` : 'Não tem mais nada para cortar agora.') : 'Eu leio o seu extrato e mostro o que está sobrando.'} />
      {leu && <a className="btn primary verde grande" href="#/resultado">Ver quanto economizei</a>}
      <input ref={arq} type="file" multiple accept=".ofx,.csv,.txt,.pdf,text/csv,application/pdf,application/x-ofx,image/*" hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void abrir(f); }} />
      <button type="button" className="fe-opcao" onClick={() => arq.current?.click()}><FileUp size={26} /><span className="grow"><b>{lido ? 'Colocar outro extrato' : 'Colocar o extrato do banco'}</b><small>{aiReady() ? 'PDF, foto, OFX ou CSV' : 'Em OFX ou CSV'}</small></span></button>
      <details className="pr-ajuda"><summary>Como pego o extrato?</summary><p>No app do banco, abra <b>Extrato</b>, toque em <b>Compartilhar</b> ou <b>Exportar</b> e salve o arquivo. Pegue os últimos 3 meses: assim eu vejo o que se repete. Se o PDF pedir senha, prefira OFX, CSV ou um print.</p></details>
      {temNoPlano('finn') && doMilton.length > 2 && <button type="button" className="fe-opcao" onClick={() => void analisar(doMilton)}><span aria-hidden>📒</span><span className="grow"><b>Usar os gastos que já contei</b><small>{doMilton.length} gastos anotados</small></span></button>}
      <div className="fe-cartao centro"><b>Ou me conte</b><MicButton size="lg" label={'"Pago 100 de internet e 60 de Netflix"'} onResult={(r) => falou(r.transcript)} /></div>
      {!!lido?.maiores?.length && <section className="fe-cartao"><b className="fe-titulo">Onde vai mais dinheiro, por mês</b>{lido.maiores.map((m) => <div key={m.quem} className="fe-conta"><span className="grow">{m.quem}</span><b>{money(m.valor)}</b></div>)}</section>}
    </div>
  );
}

/** cancelou ou só baixou? Na conta entra o que diminuiu de verdade */
function Como({ a, onClose, onPronto }: { a: Achado; onClose: () => void; onPronto: (valor: number) => void }) {
  const [v, setV] = useState(''), agora = parseMoneyInput(v), ok = v.trim() !== '' && agora >= 0 && agora < a.valor, sumiu = a.tipo === 'subiu' ? 'Voltou ao preço de antes' : a.tipo === 'tarifa' ? 'Não pago mais nada' : 'Cancelei';
  return (
    <Modal open onClose={onClose} title="Como ficou?">
      <div className="col" style={{ gap: 14 }}>
        <button type="button" className="btn primary verde grande" onClick={() => onPronto(a.valor)}>{sumiu}</button>
        <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (ok) onPronto(round2(a.valor - agora)); }}>
          <Field label={a.tipo === 'subiu' ? 'Ou quanto do aumento ainda ficou? (R$)' : 'Ou quanto paga agora, por mês? (R$)'}><input className="input grande" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder={`menos que ${a.valor.toFixed(2).replace('.', ',')}`} /></Field>
          <button className="btn soft grande" disabled={!ok}>Baixou o preço</button>
        </form>
      </div>
    </Modal>
  );
}
