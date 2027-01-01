// Calculadora da revenda: quanto cada coisa gasta, quanto você paga e quanto sobra.
import { useState } from 'react';
import { ChevronRight, Minus, Plus } from 'lucide-react';
import { AGENTS, type AgentId } from '../../agents/registry';
import { AgentAvatar } from '../../components/AgentAvatar';
import { ACOES, calcular, creditosDaAcao, custoDaAcao, MOTORES, TAMANHOS, usosDe, type Motor, type Usos } from '../../lib/calculadora';
import { numero } from '../../lib/creditos';
import { cls } from '../../lib/util';

const GUARDA = 'cvs-calculadora';
interface Guardado { usos: Usos; tamanho: 0 | 1 | 2 | -1; motor: Motor; empresas: number; fixo: number; preco: number; cotacao: number }
const inicio = (): Guardado => { const p: Guardado = { usos: usosDe(0), tamanho: 0, motor: 'haiku', empresas: 5, fixo: 10, preco: 497, cotacao: Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5') || 5.5 }; try { const g = JSON.parse(localStorage.getItem(GUARDA) ?? '{}') as Partial<Guardado>; return { ...p, ...g, usos: { ...p.usos, ...g.usos }, motor: g.motor && g.motor in MOTORES ? g.motor : 'haiku' }; } catch { return p; } };
const brl = (v: number, c = 2) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c, maximumFractionDigits: c }), usd = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const centavos = (v: number) => (v < 0.01 ? 'menos de 1 centavo' : brl(v));
function Num({ v, set, rotulo, passo = 1, max = 99999 }: { v: number; set: (n: number) => void; rotulo: string; passo?: number; max?: number }) {
  const ok = (n: number) => set(Math.max(0, Math.min(max, Math.round(n * 100) / 100)));
  return <span className="cq-num"><button type="button" aria-label={`Menos: ${rotulo}`} disabled={v <= 0} onClick={() => ok(v - passo)}><Minus size={17} /></button><input inputMode="decimal" aria-label={rotulo} value={String(v).replace('.', ',')} onFocus={(e) => e.target.select()} onChange={(e) => ok(Number(e.target.value.replace(/[^\d,]/g, '').replace(',', '.')) || 0)} /><button type="button" aria-label={`Mais: ${rotulo}`} onClick={() => ok(v + passo)}><Plus size={17} /></button></span>;
}
export function CustosRevenda() {
  const [g, setG] = useState(inicio), muda = (p: Partial<Guardado>) => setG((x) => { const n = { ...x, ...p }; try { localStorage.setItem(GUARDA, JSON.stringify(n)); if (p.cotacao) localStorage.setItem('cvs-cotacao-dolar', String(p.cotacao)); } catch { /* sem espaço */ } return n; });
  const c = calcular({ usos: g.usos, motor: g.motor, empresas: g.empresas, fixoUS: g.fixo, cotacao: g.cotacao, precoBRL: g.preco }), bom = c.margem >= 0.6, n = Math.max(1, g.empresas);
  return (
    <div className="page painel-vendas">
      <header className="pe-topo"><div className="grow"><h1>Quanto custa</h1><p>Mexa nos números e a conta muda na hora.</p></div></header>
      <section className="cq-total" aria-live="polite">
        <div><small>Cada empresa gasta</small><b>{numero(c.creditos)}</b><small>créditos por mês</small></div>
        <div><small>Você paga por ela</small><b style={{ whiteSpace: "nowrap" }}>{brl(c.totalBRL)}</b><small>{usd(c.totalUS)} por mês</small></div>
        <div className={cls('cq-sobra', bom ? 'ok' : c.lucroBRL > 0 ? 'media' : 'alta')}><small>Sobra para você</small><b>{brl(c.lucroBRL)}</b><small>{g.empresas > 1 ? `${brl(c.lucroBRL * n, 0)} com ${n} empresas` : `${Math.round(c.margem * 100)}% do que você cobra`}</small></div>
      </section>
      <section><h2 className="fe-titulo">O seu preço</h2><div className="fe-lista">
        <div className="cq-linha"><span className="grow"><b>Você cobra por mês</b><small>De cada empresa, em reais</small></span><Num rotulo="Preço por empresa em reais" v={g.preco} passo={50} set={(preco) => muda({ preco })} /></div>
        <div className="cq-linha"><span className="grow"><b>Empresas</b><small>Dividem o custo do servidor</small></span><Num rotulo="Quantas empresas" v={g.empresas} max={9999} set={(x) => muda({ empresas: Math.round(x) })} /></div>
        <div className="cq-linha"><span className="grow"><b>Servidor</b><small>Em dólar, por mês, para todas</small></span><Num rotulo="Servidor em dólar por mês" v={g.fixo} set={(fixo) => muda({ fixo })} /></div>
        <div className="cq-linha"><span className="grow"><b>Dólar hoje</b><small>Em reais</small></span><Num rotulo="Cotação do dólar" v={g.cotacao} passo={0.1} max={50} set={(cotacao) => muda({ cotacao })} /></div>
      </div></section>
      <section><h2 className="fe-titulo">O que gasta cada coisa</h2>
        <div className="cq-seg" role="radiogroup" aria-label="Tamanho da empresa">{TAMANHOS.map((t, i) => <button type="button" key={t} role="radio" aria-checked={g.tamanho === i} className={cls(g.tamanho === i && 'sim')} onClick={() => muda({ tamanho: i as 0 | 1 | 2, usos: usosDe(i as 0 | 1 | 2) })}>{t}</button>)}</div>
        <div className="cq-seg" role="radiogroup" aria-label="Inteligência usada">{(Object.keys(MOTORES) as Motor[]).map((m) => <button type="button" key={m} role="radio" aria-checked={g.motor === m} className={cls(g.motor === m && 'sim')} onClick={() => muda({ motor: m })}>{MOTORES[m].nome}</button>)}</div>
        <p className="fe-nota">{g.motor === 'haiku' ? 'Econômico é o que já vem ligado em todas as empresas.' : g.motor === 'sonnet' ? 'Equilíbrio escreve melhor e custa umas 15 vezes mais que o Econômico.' : 'Máximo é o mais inteligente e custa umas 30 vezes mais que o Econômico.'}</p>
        <div className="fe-lista cq-acoes">{ACOES.map((a) => { const k = creditosDaAcao(a, g.motor), q = g.usos[a.id] ?? 0; return (
          <div className="cq-linha" key={a.id}><AgentAvatar id={a.quem as AgentId} size={38} /><span className="grow"><b>{a.nome}</b><small>{numero(k)} {k === 1 ? 'crédito' : 'créditos'}, {centavos(custoDaAcao(a, g.motor) * g.cotacao)}</small></span><Num rotulo={`${a.nome} por mês, ${AGENTS[a.quem as AgentId].name}`} v={q} passo={q >= 1000 ? 100 : q >= 100 ? 10 : 1} set={(x) => muda({ tamanho: -1, usos: { ...g.usos, [a.id]: Math.round(x) } })} /></div>); })}</div>
      </section>
      <section className="fe-cartao"><h2 className="fe-titulo" style={{ margin: 0 }}>Como configurar</h2>
        <p>Para este uso, libere <b>US$ {c.plano} por mês</b> ao criar a empresa. Já inclui 20% de folga.</p>
        <p>Menos de <b>{brl(c.minimoBRL, 0)}</b> por mês deixa pouca sobra.</p>
        <p className="fe-nota">É uma estimativa pela média de uso e pelos preços oficiais. Nota fiscal, WhatsApp acima do limite grátis da Meta e impostos são cobrados à parte.</p></section>
      <a href="#/dono" className="fe-linha cq-real"><span className="grow"><b>Ver o gasto de verdade</b><small>O que cada empresa já usou neste mês</small></span><ChevronRight size={18} /></a>
    </div>
  );
}
