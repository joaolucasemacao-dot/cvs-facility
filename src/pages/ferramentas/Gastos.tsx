// Cortar gastos: lê o extrato e mostra uma coisa por vez. Dois botões: cortei ou é preciso.
import { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { MicButton } from '../../components/Voice';
import { soltarConfete } from '../../components/Confete';
import { toast } from '../../components/ui';
import { temNoPlano } from '../../agents/registry';
import { achadosDaFala, cacarGastos, totalPorMes, type Achado, type LinhaGasto } from '../../lib/cacaGastos';
import { algarismos } from '../../lib/entenderFala';
import { demoExtract } from '../../lib/extract';
import { parseStatement } from '../../lib/statement';
import { money } from '../../lib/util';
import { useApp } from '../../store/store';

const EMOJI: Record<Achado['tipo'], string> = { tarifa: '🏦', assinatura: '🔁', dobro: '👯', subiu: '📈' };

export function GastosPage() {
  const achados = useApp((s) => s.ferramentas.achados), tx = useApp((s) => s.transactions);
  const arq = useRef<HTMLInputElement>(null);
  const [leu, setLeu] = useState(false);
  const { setFerramentas, economizou } = useApp.getState();
  const analisar = (l: LinhaGasto[]) => { setFerramentas({ achados: cacarGastos(l, useApp.getState().ferramentas.ignorados) }); setLeu(true); window.scrollTo(0, 0); };
  const abrir = async (f?: File) => {
    if (!f) return;
    try {
      if (/\.pdf$/i.test(f.name)) return toast.err('Este é o extrato em PDF. No app do banco, escolha o formato OFX ou CSV.');
      const b = await f.arrayBuffer(); let t = new TextDecoder('utf-8').decode(b); if (t.includes('�')) t = new TextDecoder('windows-1252').decode(b);
      const l = parseStatement(f.name, t).filter((x) => x.type === 'despesa').map((x) => ({ date: x.date, description: x.description, amount: x.amount }));
      if (!l.length) return toast.err('Não achei gastos neste arquivo. Baixe o extrato em OFX ou CSV.');
      analisar(l);
    } catch (e) { toast.err(e instanceof Error ? e.message : 'Não consegui ler este arquivo.'); }
  };
  const doMilton = tx.filter((t) => t.type === 'despesa').map((t) => ({ date: t.date, description: t.description, amount: t.amount }));
  const falou = (t: string) => {
    const l = demoExtract(algarismos(t)).filter((x) => x.tipo === 'despesa' && x.valor > 0);
    if (!l.length) return toast.err('Não entendi os valores. Diga, por exemplo: "pago 100 de internet e 60 de Netflix".');
    const antes = useApp.getState().ferramentas.achados ?? [], ign = useApp.getState().ferramentas.ignorados ?? [];
    const novos = achadosDaFala(l, true).filter((x) => !ign.includes(x.id));
    setFerramentas({ achados: [...novos, ...antes.filter((a) => !novos.some((n) => n.id === a.id))] }); setLeu(true);
  };
  const decidir = (a: Achado, cortou: boolean) => {
    const s = useApp.getState(), resta = (s.ferramentas.achados ?? []).filter((x) => x.id !== a.id);
    if (cortou) { economizou({ titulo: a.titulo, valor: a.valor, mensal: a.mensal, de: 'gastos' }); soltarConfete(40); toast.ok(`Menos ${money(a.valor)}${a.mensal ? ' por mês' : ''}!`); }
    setFerramentas({ achados: resta, ignorados: [...(s.ferramentas.ignorados ?? []), a.id].slice(-200) });
  };
  const a = achados?.[0], total = totalPorMes(achados ?? []);

  if (a) return (
    <div className="page fe">
      <HeroiFerramenta id="gastos" titulo={total ? `Até ${money(total)} por mês` : 'Olha o que achei'} texto={achados!.length === 1 ? 'Falta só esta.' : `Faltam ${achados!.length}. Uma de cada vez.`} />
      <article className="fe-carta" key={a.id}>
        <span className="fe-carta-emoji" aria-hidden>{EMOJI[a.tipo]}</span>
        <h2>{a.titulo}</h2><strong>{money(a.valor)}{a.mensal && <small> por mês</small>}</strong>
        <p>{a.porque}</p><div className="fe-dica"><b>O que fazer</b>{a.fazer}</div>
      </article>
      <div className="pr-pe fixo"><button className="btn ghost grande" onClick={() => decidir(a, false)}>É preciso</button><button className="btn primary verde grande" onClick={() => decidir(a, true)}>{a.tipo === 'dobro' ? 'Pedi de volta' : 'Cortei'}</button></div>
    </div>
  );
  return (
    <div className="page fe">
      <HeroiFerramenta id="gastos" titulo={leu ? 'Tudo olhado!' : 'Onde dá para economizar?'} texto={leu ? 'Não tem mais nada para cortar agora. Volte no mês que vem.' : 'Eu leio o seu extrato e mostro o que está sobrando.'} />
      {leu && <a className="btn primary verde grande" href="#/resultado">Ver quanto economizei</a>}
      <input ref={arq} type="file" accept=".ofx,.csv,.txt,text/csv,application/x-ofx" hidden onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="fe-opcao" onClick={() => arq.current?.click()}><FileUp size={26} /><span className="grow"><b>Colocar o extrato do banco</b><small>Leio na hora, só neste aparelho</small></span></button>
      <details className="pr-ajuda"><summary>Como pego o extrato?</summary><p>No app do banco, abra <b>Extrato</b>, toque em <b>Compartilhar</b> ou <b>Exportar</b> e escolha <b>OFX</b> ou <b>CSV</b>. Pegue os últimos 3 meses: assim eu vejo o que se repete.</p></details>
      {temNoPlano('finn') && doMilton.length > 2 && <button type="button" className="fe-opcao" onClick={() => analisar(doMilton)}><span aria-hidden>📒</span><span className="grow"><b>Usar os gastos que já contei</b><small>{doMilton.length} gastos anotados</small></span></button>}
      <div className="fe-cartao centro"><b>Ou me conte</b><MicButton size="lg" label={'"Pago 100 de internet e 60 de Netflix"'} onResult={(r) => falou(r.transcript)} /></div>
    </div>
  );
}
