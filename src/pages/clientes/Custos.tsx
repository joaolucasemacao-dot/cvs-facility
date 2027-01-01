// Quanto cobrar: a revenda conta em áudio como é a empresa e a tela responde com o preço, a sobra e o porquê.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, ChevronDown, ChevronRight, Mic, Minus, PenLine, Plus, RotateCcw, Square } from 'lucide-react';
import { AGENTS, type AgentId } from '../../agents/registry';
import { AgentAvatar } from '../../components/AgentAvatar';
import { Espera } from '../../components/Espera';
import { SpeakButton } from '../../components/SpeakButton';
import { toast } from '../../components/ui';
import { ACOES, creditosDaAcao, custoDaAcao, MOTORES, type Motor } from '../../lib/calculadora';
import { CREDITO_US, numero } from '../../lib/creditos';
import { CELULAR } from '../../lib/aparelho';
import { useHost } from '../../lib/host';
import { AGENTES, entendeuAlgo, juntar, LEADS_PADRAO, RESPOSTAS_POR_PESSOA, sugerir, TABELA, usosDoPedido, VAZIO, type Ag, type Pedido, type Tabela } from '../../lib/quantoCobrar';
import { falaServe, fmtDuration, useRecorder } from '../../lib/speech';
import { cls } from '../../lib/util';
import { falar, vozConfig } from '../../lib/voz';
import { ouvirPedido } from '../../services/quantoCobrar';

const GUARDA = 'cvs-quanto-cobrar', ANTIGA = 'cvs-calculadora';
interface Guardado { pedido: Pedido; fala: string; motor: Motor; empresas: number; fixo: number; cotacao: number; tabela: Tabela; /** preço digitado à mão */ outro: number | null }
const n0 = (v: unknown, p: number, max = 99999) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, v) : p);
function inicio(): Guardado {
  let g: Partial<Guardado> = {}, a: { motor?: Motor; empresas?: number; fixo?: number } = {};
  try { g = JSON.parse(localStorage.getItem(GUARDA) ?? '{}') ?? {}; a = JSON.parse(localStorage.getItem(ANTIGA) ?? '{}') ?? {}; } catch { /* começa do zero */ }
  const p = g.pedido, m = g.motor ?? a.motor, ag = Array.isArray(p?.agentes) ? AGENTES.filter((x) => p.agentes.includes(x)) : [], t = g.tabela;
  return {
    pedido: p && ag.length ? { nome: typeof p.nome === 'string' ? p.nome : '', leads: typeof p.leads === 'number' ? n0(p.leads, LEADS_PADRAO, 100000) : null, agentes: ag, usos: Object.fromEntries(Object.entries(p.usos ?? {}).filter(([, v]) => Number.isFinite(v))), pode: typeof p.pode === 'number' ? p.pode : null } : VAZIO,
    fala: typeof g.fala === 'string' && ag.length ? g.fala : '', motor: m && m in MOTORES ? m : 'haiku', empresas: n0(g.empresas ?? a.empresas, 5, 9999), fixo: n0(g.fixo ?? a.fixo, 10), cotacao: n0(Number(localStorage.getItem('cvs-cotacao-dolar')) || 5.5, 5.5, 50),
    tabela: { agentes: Object.fromEntries(AGENTES.map((x) => [x, n0(t?.agentes?.[x], TABELA.agentes[x])])) as Tabela['agentes'], inclui: n0(t?.inclui, TABELA.inclui), cem: n0(t?.cem, TABELA.cem) }, outro: typeof g.outro === 'number' ? g.outro : null,
  };
}
const brl = (v: number, c = 0) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c, maximumFractionDigits: c });
/** o que custa menos de 10 centavos aparece em cem: "R$ 0,54 cada 100" diz mais que "R$ 0,0054" */
const lote = (v: number) => (v < 0.1 ? { v: brl(v * 100, 2), q: 'cada 100' } : { v: brl(v, 2), q: 'cada' });
const minusculo = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const EXEMPLOS: { nome: string; conta: string; pedido: Pedido }[] = [
  { nome: 'Barbearia', conta: '100 pessoas por mês, só o Joe', pedido: { ...VAZIO, leads: 100 } },
  { nome: 'Clínica', conta: '300 pessoas, Joe e 12 posts da Jesse', pedido: { ...VAZIO, leads: 300, agentes: ['joe', 'mac'], usos: { arte: 12 } } },
  { nome: 'Imobiliária', conta: '1.000 pessoas, Joe, Jesse e Sherlock', pedido: { ...VAZIO, leads: 1000, agentes: ['joe', 'mac', 'sherlock'], usos: { arte: 20 } } },
];
const FAZ: Record<Ag, string> = { joe: 'Atende no WhatsApp', mac: 'Posts, artes e site', espiao: 'Anúncios que vendem', sherlock: 'Acha clientes', hamilton: 'Notas fiscais', finn: 'Dinheiro da empresa', op: 'Agenda', harvey: 'Contratos' };
const lerNum = (v: string) => Number(v.replace(/[^\d,]/g, '').replace(',', '.')) || 0;

function Num({ v, set, rotulo, passo = 1, max = 99999 }: { v: number; set: (n: number) => void; rotulo: string; passo?: number; max?: number }) {
  const ok = (n: number) => set(Math.max(0, Math.min(max, Math.round(n * 100) / 100))), [txt, setTxt] = useState<string | null>(null);
  return <span className="cq-num"><button type="button" aria-label={`Menos: ${rotulo}`} disabled={v <= 0} onClick={() => ok(v - passo)}><Minus size={17} /></button><input inputMode="decimal" aria-label={rotulo} value={txt ?? String(v).replace('.', ',')} onFocus={(e) => e.target.select()} onBlur={() => setTxt(null)} onChange={(e) => { setTxt(e.target.value.replace(/[^\d,]/g, '')); ok(lerNum(e.target.value)); }} /><button type="button" aria-label={`Mais: ${rotulo}`} onClick={() => ok(v + passo)}><Plus size={17} /></button></span>;
}
/** um campo de cada lado: muda um, o outro acompanha */
function Conversor({ cotacao }: { cotacao: number }) {
  const um = CREDITO_US * cotacao, [cr, setCr] = useState('1.000'), [rs, setRs] = useState<string | null>(null), c = rs === null ? lerNum(cr) : lerNum(rs) / um;
  return <div className="qc-conv"><label><span>Créditos</span><input inputMode="numeric" value={rs === null ? cr : numero(c)} onFocus={(e) => e.target.select()} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '').slice(0, 9)); setRs(null); setCr(n ? numero(n) : ''); }} /></label><ArrowLeftRight size={20} aria-hidden /><label><span>Em reais</span><input inputMode="decimal" value={rs ?? brl(lerNum(cr) * um, 2)} onFocus={(e) => { const x = e.target; requestAnimationFrame(() => x.select()); }} onChange={(e) => setRs(e.target.value.replace(/[^\d,]/g, '').slice(0, 9))} /></label></div>;
}

export function CustosRevenda() {
  const [g, setG] = useState(inicio), rec = useRecorder(), [lendo, setLendo] = useState(false), [escrever, setEscrever] = useState(false), [texto, setTexto] = useState(''), alvo = useRef<HTMLElement>(null);
  useHost((h) => h.dictation);
  const muda = (p: Partial<Guardado>) => setG((x) => { const n = { ...x, ...p }; try { localStorage.setItem(GUARDA, JSON.stringify(n)); if (p.cotacao) localStorage.setItem('cvs-cotacao-dolar', String(p.cotacao)); } catch { /* sem espaço */ } return n; });
  const parar = useRef(rec.stop); parar.current = rec.stop;
  useEffect(() => () => { void parar.current(); }, []);
  const p = g.pedido, pronto = !!g.fala, s = sugerir(p, { motor: g.motor, empresas: g.empresas, fixoUS: g.fixo, cotacao: g.cotacao, tabela: g.tabela }), preco = g.outro ?? s.fechar;
  const ia = s.conta.us * g.cotacao, servidor = s.conta.fixoUS * g.cotacao, custo = ia + servidor, sobra = preco - custo, leads = p.leads ?? LEADS_PADRAO, usos = usosDoPedido(p), parte = (v: number) => `${Math.max(0, Math.min(100, preco > 0 ? (v / preco) * 100 : 0))}%`;
  const trocar = (x: Partial<Pedido>) => muda({ pedido: { ...p, ...x }, outro: null });
  const frase = (q: Pedido, x: typeof s) => `Cobre ${Math.round(x.fechar)} reais por mês${q.nome ? ` da ${q.nome}` : ''}. Comece pedindo ${Math.round(x.pedir)} e não aceite menos de ${Math.round(x.minimo)}. Você gasta ${Math.round(x.conta.totalBRL)} reais e sobram ${Math.round(x.fechar - x.conta.totalBRL)}.${q.leads === null ? ' Falta me dizer quantas pessoas chamam por mês.' : ''}`;
  const calcular = async (t: string, porVoz: boolean) => {
    if (!t.trim()) return toast.info('Não ouvi a sua fala. Tente de novo ou escreva.');
    setLendo(true);
    try {
      const e = await ouvirPedido(t, !pronto ? '' : p.leads === null ? 'pergunta' : 'completa');
      if (!entendeuAlgo(e)) return toast.info('Não entendi. Diga quantas pessoas chamam por mês e o que a empresa quer.');
      const q = juntar(pronto ? p : VAZIO, e);
      muda({ pedido: q, fala: pronto ? `${g.fala} ${t.trim()}`.slice(-600) : t.trim().slice(0, 600), outro: null }); setTexto(''); setEscrever(false);
      if (porVoz && vozConfig().ativo && !vozConfig().mudo) void falar('finn', frase(q, sugerir(q, { motor: g.motor, empresas: g.empresas, fixoUS: g.fixo, cotacao: g.cotacao, tabela: g.tabela })), 'quanto-cobrar').catch(() => undefined);
      requestAnimationFrame(() => requestAnimationFrame(() => alvo.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
    } finally { setLendo(false); }
  };
  const mic = async () => { if (rec.recording) { if (CELULAR && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('')); /* libera a voz ainda dentro do toque */ const r = await rec.stop(); await calcular(r.transcript, true); } else if (!falaServe()) setEscrever(true); else await rec.start(); };
  useEffect(() => { if (rec.error) { toast.err(rec.error); setEscrever(true); } }, [rec.error]);
  const criar = () => { try { sessionStorage.setItem('cvs-empresa-pronta', JSON.stringify({ nome: p.nome, agentes: p.agentes, us: Math.max(1, s.conta.plano) })); } catch { /* abre vazia */ } window.location.hash = '#/nova'; };
  const opcoes = [{ id: 'pedir', nome: 'Comece pedindo', v: s.pedir }, { id: 'fechar', nome: 'Feche por', v: s.fechar }, { id: 'minimo', nome: 'No mínimo', v: s.minimo }];
  const Falar = (
    <section className={cls('fe-cartao qc-fala', pronto && 'curta')}>
      {lendo ? <Espera id="quanto-cobrar" segundos={3} texto="Fazendo a conta" /> : escrever ? <>
        <textarea className="textarea" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Como é a empresa" placeholder={pronto ? 'Ex.: na verdade são 500 pessoas por mês' : 'Ex.: clínica que recebe 300 pessoas por mês, quer o Joe e 3 posts por semana'} />
        <div className="qc-dois"><button type="button" className="btn ghost" onClick={() => setEscrever(false)}>{falaServe() ? <><Mic size={17} /> Falar</> : 'Fechar'}</button><button type="button" className="btn primary" disabled={!texto.trim()} onClick={() => void calcular(texto, false)}>Calcular</button></div>
      </> : <>
        <button type="button" className={cls('qc-mic', rec.recording && 'on')} style={{ ['--nivel' as string]: rec.level }} onClick={() => void mic()} aria-label={rec.recording ? 'Parar e calcular' : pronto ? 'Corrigir falando' : 'Falar como é a empresa'}>{rec.recording ? <Square size={pronto ? 20 : 30} fill="currentColor" /> : <Mic size={pronto ? 24 : 38} />}</button>
        <div className="grow"><b>{rec.recording ? `Ouvindo, ${fmtDuration(rec.elapsed)}` : pronto ? 'Mudou algo? Fale' : 'Toque e conte como é a empresa'}</b>
          <p className="fe-nota">{rec.recording ? rec.live.slice(-140) || 'Toque de novo quando terminar.' : pronto ? 'Ex.: “são 500 pessoas”, “tira a Jesse”' : 'Ex.: “É uma clínica, recebe 300 pessoas por mês, quer o Joe no WhatsApp e 3 posts por semana.”'}</p></div>
        {!rec.recording && <button type="button" className="qc-escreve" aria-label="Escrever em vez de falar" onClick={() => setEscrever(true)}><PenLine size={18} />{!pronto && ' Prefiro escrever'}</button>}
      </>}
    </section>);
  return (
    <div className="page painel-vendas qc">
      <header className="pe-topo"><div className="grow"><h1>Quanto cobrar</h1><p>{pronto ? p.nome || 'A conta desta empresa' : 'Conte como é a empresa e eu digo o preço.'}</p></div>{pronto && <button type="button" className="qc-nova" onClick={() => { muda({ pedido: VAZIO, fala: '', outro: null }); setEscrever(false); setTexto(''); }}><RotateCcw size={17} /> Outra empresa</button>}</header>
      {!pronto && Falar}
      {pronto && <>
        <section ref={alvo} className="qc-preco" aria-live="polite">
          <div className="qc-quem"><AgentAvatar id="finn" size={44} /><span className="grow">{g.outro !== null ? 'Com o preço que você escolheu' : 'Cobre desta empresa'}</span><SpeakButton agent="finn" id="quanto-cobrar" text={frase(p, s)} /></div>
          <p className="qc-grande"><b>{brl(preco)}</b><span>por mês</span></p>
          <div className="qc-barra" role="img" aria-label={`De ${brl(preco)}: créditos ${brl(ia, 2)}, servidor ${brl(servidor, 2)}, sobra ${brl(sobra, 2)}`}><i className="ia" style={{ width: parte(ia) }} /><i className="srv" style={{ width: parte(servidor) }} /><i className={cls('sb', sobra <= 0 && 'nada')} /></div>
          <dl><div><dt><i className="ia" />{numero(s.conta.creditos)} créditos</dt><dd>{brl(ia, 2)}</dd></div><div><dt><i className="srv" />Servidor</dt><dd>{brl(servidor, 2)}</dd></div><div className="sobra"><dt><i className="sb" />{sobra >= 0 ? 'Sobra para você' : 'Você perde'}</dt><dd className={cls(sobra < 0 && 'ruim')}>{brl(Math.abs(sobra), 2)}</dd></div></dl>
        </section>
        {p.leads === null && <section className="fe-cartao qc-pergunta"><b>Quantas pessoas chamam por mês?</b><p className="fe-nota">Você não falou. Por enquanto usei {LEADS_PADRAO}.</p><div className="qc-chips">{[50, 200, 500, 1000].map((n) => <button type="button" key={n} onClick={() => trocar({ leads: n })}>{numero(n)}</button>)}</div></section>}
        {s.pode && p.pode !== null && <section className={cls('qc-pode', s.pode)}><b>Ela falou em {brl(p.pode)}</b><p>{s.pode === 'folgado' ? p.pode > s.pedir ? `Cabe bem. Dá para oferecer mais um agente e chegar perto disso.` : 'Cabe no preço. Pode fechar.' : s.pode === 'aperta' ? `Dá para aceitar: sobram ${brl(p.pode - custo)} para você.` : p.pode > custo ? `É pouco: sobram só ${brl(p.pode - custo)}. Tire um agente ou peça ${brl(s.minimo)}.` : 'Não aceite: você pagaria para trabalhar.'}</p></section>}
        <section><h2 className="fe-titulo">Na hora de negociar</h2><div className="qc-opcoes" role="radiogroup" aria-label="Preço">{opcoes.map((o) => { const on = preco === o.v; return <button type="button" key={o.id} role="radio" aria-checked={on} className={cls(on && 'sim')} onClick={() => muda({ outro: o.id === 'fechar' ? null : o.v })}><small>{o.nome}</small><b>{brl(o.v)}</b><small>sobra {brl(o.v - custo)}</small></button>; })}</div>
          <div className="fe-lista qc-mt"><div className="cq-linha"><span className="grow"><b>Testar outro preço</b><small>A sobra muda na hora</small></span><Num rotulo="Outro preço por mês, em reais" v={preco} passo={50} set={(outro) => muda({ outro })} /></div></div></section>
        {Falar}
        <section><h2 className="fe-titulo">O que eu entendi</h2><div className="fe-lista">
          <div className="cq-linha"><span className="grow"><b>Pessoas que chamam por mês</b><small>{p.agentes.includes('joe') ? `Perto de ${numero(leads * RESPOSTAS_POR_PESSOA)} respostas do Joe` : 'Sem o Joe, ninguém responde'}</small></span><Num rotulo="Pessoas que chamam por mês" v={leads} passo={leads >= 1000 ? 100 : leads >= 100 ? 50 : 10} set={(n) => trocar({ leads: Math.round(n) })} /></div>
          {ACOES.filter((a) => a.id !== 'resposta' && (p.usos[a.id] ?? 0) > 0 && p.agentes.includes(a.quem as Ag)).map((a) => <div className="cq-linha" key={a.id}><span className="grow"><b>{a.nome}</b><small>Por mês, {AGENTS[a.quem as AgentId].name}</small></span><Num rotulo={`${a.nome} por mês`} v={p.usos[a.id]} max={9999} set={(x) => trocar({ usos: { ...p.usos, [a.id]: Math.max(1, Math.round(x)) } })} /></div>)}
        </div><div className="qc-agentes" role="group" aria-label="Agentes desta empresa">{AGENTES.map((a) => { const on = p.agentes.includes(a); return <button type="button" key={a} aria-pressed={on} className={cls(on && 'sim')} onClick={() => { const x = on ? p.agentes.filter((y) => y !== a) : AGENTES.filter((y) => y === a || p.agentes.includes(y)); if (!x.length) return toast.info('A empresa precisa de pelo menos um agente.'); trocar({ agentes: x }); }}><AgentAvatar id={a} size={40} /><span className="grow"><b>{AGENTS[a].name}</b><small>{FAZ[a]}</small></span><i aria-hidden>{on && <Check size={15} />}</i></button>; })}</div></section>
        <section><h2 className="fe-titulo">Por que esse preço</h2><div className="fe-cartao qc-porque">{s.partes.map((x) => <div key={x.id}><span>{x.id === 'pessoas' ? `${numero(leads - g.tabela.inclui)} pessoas a mais` : x.id === 'custo' ? 'Para o gasto caber no preço' : `${AGENTS[x.id].name}, ${minusculo(FAZ[x.id])}`}</span><b>{brl(x.valor)}</b></div>)}<div className="total"><span>Arredondado</span><b>{brl(s.fechar)}</b></div></div></section>
        <button type="button" className="btn primary qc-criar" onClick={criar}>Criar esta empresa <ChevronRight size={18} /></button>
        <p className="fe-nota qc-junto">Nome, agentes e US$ {Math.max(1, s.conta.plano)} de créditos já vão preenchidos.</p>
      </>}
      {!pronto && <section><h2 className="fe-titulo">Ou veja um exemplo</h2><div className="fe-lista">{EXEMPLOS.map((e) => <button type="button" key={e.nome} className="qc-exemplo" onClick={() => { muda({ pedido: e.pedido, fala: e.conta, outro: null }); requestAnimationFrame(() => window.scrollTo(0, 0)); }}><span className="grow"><b>{e.nome}</b><small>{e.conta}</small></span><strong>{brl(sugerir(e.pedido, { motor: g.motor, empresas: g.empresas, fixoUS: g.fixo, cotacao: g.cotacao, tabela: g.tabela }).fechar)}</strong><ChevronRight size={18} /></button>)}</div></section>}
      <section><h2 className="fe-titulo">Créditos em reais</h2><div className="fe-cartao"><Conversor cotacao={g.cotacao} /><p className="fe-nota">É o que você paga, com o dólar a {brl(g.cotacao, 2)}.</p></div></section>
      <details className="fe-cartao qc-mais"><summary><span className="grow"><b>Quanto custa cada coisa</b><small>Uma resposta, uma arte, uma nota</small></span><ChevronDown size={20} /></summary>
        <div className="qc-custos">{ACOES.map((a) => { const k = creditosDaAcao(a, g.motor), q = usos[a.id] ?? 0, c = custoDaAcao(a, g.motor) * g.cotacao, x = lote(c); return <div key={a.id}><AgentAvatar id={a.quem as AgentId} size={36} /><span className="grow"><b>{a.nome}</b><small>{numero(k)} {k === 1 ? 'crédito' : 'créditos'}{pronto && q > 0 ? `, ${numero(q)} por mês: ${brl(q * c, 2)}` : ''}</small></span><strong>{x.v}<small>{x.q}</small></strong></div>; })}</div></details>
      <details className="fe-cartao qc-mais"><summary><span className="grow"><b>Minha tabela de preços</b><small>De onde sai o valor sugerido</small></span><ChevronDown size={20} /></summary>
        <div className="qc-linhas">{AGENTES.map((a) => <div className="cq-linha" key={a}><span className="grow"><b>{AGENTS[a].name}</b><small>R$ por mês</small></span><Num rotulo={`Preço do agente ${AGENTS[a].name}, em reais`} v={g.tabela.agentes[a]} passo={10} set={(v) => muda({ tabela: { ...g.tabela, agentes: { ...g.tabela.agentes, [a]: v } }, outro: null })} /></div>)}
          <div className="cq-linha"><span className="grow"><b>Pessoas já incluídas</b><small>Por mês, sem pagar a mais</small></span><Num rotulo="Pessoas incluídas no preço" v={g.tabela.inclui} passo={50} set={(v) => muda({ tabela: { ...g.tabela, inclui: Math.round(v) }, outro: null })} /></div>
          <div className="cq-linha"><span className="grow"><b>Cada 100 a mais</b><small>R$ por mês</small></span><Num rotulo="Cada 100 pessoas a mais, em reais" v={g.tabela.cem} passo={5} set={(v) => muda({ tabela: { ...g.tabela, cem: v }, outro: null })} /></div></div></details>
      <details className="fe-cartao qc-mais"><summary><span className="grow"><b>Meus gastos</b><small>Dólar, servidor e inteligência</small></span><ChevronDown size={20} /></summary>
        <div className="qc-linhas">
          <div className="cq-linha"><span className="grow"><b>Dólar hoje</b><small>Em reais</small></span><Num rotulo="Cotação do dólar" v={g.cotacao} passo={0.1} max={50} set={(cotacao) => muda({ cotacao: cotacao || 5.5 })} /></div>
          <div className="cq-linha"><span className="grow"><b>Servidor</b><small>Dólar por mês, para todas</small></span><Num rotulo="Servidor em dólar por mês" v={g.fixo} set={(fixo) => muda({ fixo })} /></div>
          <div className="cq-linha"><span className="grow"><b>Empresas</b><small>Dividem o servidor</small></span><Num rotulo="Quantas empresas" v={g.empresas} max={9999} set={(x) => muda({ empresas: Math.round(x) })} /></div>
          <div className="qc-motor"><b>Inteligência</b><div className="cq-seg" role="radiogroup" aria-label="Inteligência usada">{(Object.keys(MOTORES) as Motor[]).map((m) => <button type="button" key={m} role="radio" aria-checked={g.motor === m} className={cls(g.motor === m && 'sim')} onClick={() => muda({ motor: m, outro: null })}>{MOTORES[m].nome}</button>)}</div><p className="fe-nota">{g.motor === 'haiku' ? 'É a que já vem ligada em todas as empresas.' : g.motor === 'sonnet' ? 'Escreve melhor e custa umas 15 vezes mais.' : 'A mais inteligente. Custa umas 30 vezes mais.'}</p></div></div></details>
      <p className="fe-nota">É uma estimativa. Impostos, o que a Meta cobra no WhatsApp e o plano de nota fiscal ficam de fora.</p>
      <a href="#/dono" className="fe-linha cq-real"><span className="grow"><b>Ver o gasto de verdade</b><small>O que cada empresa já usou neste mês</small></span><ChevronRight size={18} /></a>
    </div>
  );
}
