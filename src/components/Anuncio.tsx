// Peças do tráfego pago do painel da revenda: uma linha por anúncio e a escolha de quanto gastar.
import { erroClaro } from '../lib/erroClaro.ts';
import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { toast } from './ui';
import { DIAS_OPCOES, erroDaVerba, VALORES } from '../lib/anuncios';
import { cls, money, parseMoneyInput } from '../lib/util';
import { mudarAnuncio, type Anuncio } from '../services/anuncios';

export const LinhaAnuncio = ({ a, onMudou }: { a: Anuncio; onMudou: () => void }) => {
  const [busy, setBusy] = useState(false);
  const mudar = async () => { setBusy(true); try { await mudarAnuncio(a.id, a.estado === 'ativo' ? 'pausar' : 'ligar'); toast.ok(a.estado === 'ativo' ? 'Anúncio pausado. Não gasta mais.' : 'Anúncio de volta no ar.'); onMudou(); } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(false); } };
  return <div className="fe-linha"><span className="grow"><b>{a.nome}</b><small><em className={a.estado === 'ativo' ? 'good' : a.estado === 'pausado' ? 'warn' : ''}>{a.estado === 'ativo' ? 'No ar' : a.estado === 'pausado' ? 'Pausado' : 'Acabou'}</em>{money(a.gasto)} de {money(a.total)}{a.conversas ? ` · ${a.conversas} ${a.conversas === 1 ? 'conversa' : 'conversas'}` : ''}</small></span>{a.estado !== 'acabou' && <button className="btn soft" disabled={busy} aria-label={a.estado === 'ativo' ? `Pausar ${a.nome}` : `Ligar ${a.nome}`} onClick={() => void mudar()}>{a.estado === 'ativo' ? <Pause size={18} /> : <Play size={18} />}</button>}</div>;
};

/** quanto por dia, por quantos dias, e o total bem claro */
export function EscolherVerba({ v, set, vezes = 1 }: { v: { porDia: number; dias: number }; set: (v: { porDia: number; dias: number }) => void; vezes?: number }) {
  const [outro, setOutro] = useState(!VALORES.includes(v.porDia)), erro = erroDaVerba(v);
  return (<>
    <div className="field"><span>Quanto por dia?</span><div className="fe-chips">{VALORES.map((x) => <button type="button" key={x} aria-pressed={!outro && v.porDia === x} className={cls(!outro && v.porDia === x && 'sim')} onClick={() => { setOutro(false); set({ ...v, porDia: x }); }}>R$ {x}</button>)}<button type="button" aria-pressed={outro} className={cls(outro && 'sim')} onClick={() => setOutro(true)}>Outro</button></div>
      {outro && <input className="input grande mt12" inputMode="decimal" aria-label="Valor por dia" placeholder="Ex.: 25" defaultValue={VALORES.includes(v.porDia) ? '' : v.porDia} onChange={(e) => set({ ...v, porDia: parseMoneyInput(e.target.value) || 0 })} />}</div>
    <div className="field"><span>Por quantos dias?</span><div className="fe-chips">{DIAS_OPCOES.map((x) => <button type="button" key={x} aria-pressed={v.dias === x} className={cls(v.dias === x && 'sim')} onClick={() => set({ ...v, dias: x })}>{x}</button>)}</div></div>
    <p className={cls('fe-total', erro && 'ruim')}>{erro ?? <><b>{money(v.porDia * v.dias * vezes)}</b><small>{vezes > 1 ? `é o máximo, somando ${vezes} empresas` : 'é o máximo que pode gastar'}</small></>}</p>
  </>);
}
