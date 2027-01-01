// Créditos do cliente: quanto tem, em que gastou e o pedido de mais. O medidor pequeno fica no início.
import { erroClaro } from '../lib/erroClaro.ts';
import { Ic } from '../components/Ic';
import { Espera } from '../components/Espera';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Modal, toast } from '../components/ui';
import { GASTO_MEDIO, nivelDe, numero, type Saldo } from '../lib/creditos';
import { AGENTS, artigo, temNoPlano } from '../agents/registry';
import { cApi, refreshConnector } from '../services/connector';
import { useApp } from '../store/store';
import { cls } from '../lib/util';

const dia = (ymd: string) => { const [, m, d] = ymd.split('-'); return `${Number(d)}/${m}`; };
const FRASE = { ok: 'Tudo tranquilo com os seus créditos.', pouco: 'Está acabando. Se precisar, peça mais.', acabou: 'Acabaram. Os agentes estão parados até chegar mais.' } as const;
export const useSaldo = () => useApp((s) => s.integrations.connector?.info?.plano?.creditos ?? null);

export function MedidorCreditos() {
  const s = useSaldo();
  if (!s) return null;
  const n = nivelDe(s);
  return (
    <a href="#/creditos" className={cls('cr-mini', n)}><span className="cr-raio" aria-hidden><Ic e="⚡" /></span><span className="grow"><b>{n === 'acabou' ? 'Os créditos acabaram' : `${numero(s.restam)} créditos`}</b><span className="wa-medidor"><span style={{ width: `${Math.max(2, (s.restam / s.total) * 100)}%` }} /></span></span><em>{n === 'ok' ? <ChevronRight size={20} /> : 'Pedir mais'}</em></a>
  );
}

export function CreditosPage() {
  const inicial = useSaldo();
  const [s, setS] = useState<Saldo | null>(inicial);
  const [gastos, setGastos] = useState<{ nome: string; creditos: number }[]>([]);
  const [pedir, setPedir] = useState(false), [recado, setRecado] = useState(''), [busy, setBusy] = useState(false), [pronto, setPronto] = useState(false);
  const carregar = useCallback(async () => { try { const r = await cApi<{ saldo: Saldo | null; gastos: { nome: string; creditos: number }[] }>('/api/creditos'); setS(r.saldo); setGastos(r.gastos); } catch { /* fica com o que já sabia */ } finally { setPronto(true); } }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  if (!s) return <div className="page"><h1>Créditos</h1>{pronto ? <p className="text2 mt16">O seu plano não tem limite de créditos.</p> : <Espera id="creditos" segundos={2} texto="Somando os seus créditos" />}</div>;
  const n = nivelDe(s), maior = Math.max(1, ...gastos.map((g) => g.creditos));
  const enviar = async () => {
    setBusy(true);
    try { const r = await cApi<{ saldo: Saldo }>('/api/creditos/pedir', { method: 'POST', body: JSON.stringify({ recado }) }); setS(r.saldo); setPedir(false); setRecado(''); toast.ok('Pedido enviado! Você recebe um aviso quando chegar.'); void refreshConnector(); } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(false); }
  };
  return (
    <div className="page creditos">
      <h1>Créditos</h1>
      <section className={cls('cr-cartao', n)}>
        <span className="cr-raio grande" aria-hidden><Ic e="⚡" /></span>
        <b className="cr-n">{numero(s.restam)}</b><span>de {numero(s.total)} créditos deste mês</span>
        <span className="wa-medidor" role="progressbar" aria-valuenow={Math.round((s.restam / s.total) * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(2, (s.restam / s.total) * 100)}%` }} /></span>
        <p>{FRASE[n]}</p><small>Voltam a {numero(s.total - s.extra)} no dia {dia(s.renova)}.</small>
      </section>
      {s.pedido ? <div className="cr-pedido"><span><b>Pedido enviado</b><small>A sua revenda já recebeu. Você é avisado quando chegar.</small></span></div> : <button className="btn primary verde grande" onClick={() => setPedir(true)}>Pedir mais créditos</button>}
      <section className="pr-grupo"><h3>Quanto cada coisa gasta</h3>
        {[['💬', `1 resposta ${temNoPlano('joe') ? `${artigo('joe') === 'a' ? 'da' : 'do'} ${AGENTS.joe.name}` : 'no chat'}`, GASTO_MEDIO.resposta], ...(temNoPlano('mac') ? [['🎨', '1 arte', GASTO_MEDIO.arte]] : []), ['🔎', '1 busca de clientes', GASTO_MEDIO.busca], ['✉️', '1 mensagem de prospecção', GASTO_MEDIO.mensagem]].map(([e, t, c]) => <div key={String(t)} className="cr-linha"><span aria-hidden><Ic e={String(e)} /></span><span className="grow">{t}</span><b>~{c}</b></div>)}
        <p className="small text2">São médias. Conversa longa gasta um pouco mais.</p></section>
      {gastos.length > 0 && <section className="pr-grupo"><h3>Onde foi neste mês</h3>{gastos.map((g) => <div key={g.nome} className="cr-gasto"><span>{g.nome}</span><b>{numero(g.creditos)}</b><span className="wa-medidor"><span style={{ width: `${Math.max(3, (g.creditos / maior) * 100)}%` }} /></span></div>)}</section>}
      <Modal open={pedir} onClose={() => setPedir(false)} title="Pedir mais créditos" footer={<><button className="btn ghost" onClick={() => setPedir(false)}>Cancelar</button><button className="btn primary verde" disabled={busy} onClick={() => void enviar()}>{busy ? <Espera id="pedir" segundos={3} texto="Enviando" curto /> : 'Enviar pedido'}</button></>}>
        <p className="text2">O pedido vai direto para quem cuida do seu plano.</p>
        <textarea className="textarea mt12" rows={3} maxLength={200} value={recado} onChange={(e) => setRecado(e.target.value)} placeholder="Recado (opcional). Ex.: vai ter promoção este mês" aria-label="Recado" />
      </Modal>
    </div>
  );
}
