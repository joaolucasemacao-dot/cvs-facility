// No início: as quatro coisas que o Joe faz além de responder.
import { CalendarClock, HandCoins, MapPin, Repeat2 } from 'lucide-react';
import { useApp } from '../store/store';
import { esperandoToque } from '../lib/rotinaJoe';
import { abrirJoe, type ParteDoJoe } from '../services/joeSozinho';
export function AtalhosJoe() {
  const prontas = useApp((s) => esperandoToque(s.avisosJoe).length), conferir = useApp((s) => s.charges.filter((c) => c.status !== 'paga' && c.dizPagou).length);
  const b = (p: ParteDoJoe, I: typeof MapPin, t: string, k = 0) => <button type="button" onClick={() => abrirJoe(p)}><span aria-hidden><I size={23} />{k > 0 && <i>{k}</i>}</span>{t}</button>;
  return <section className="ja-atalhos" aria-label="O que o Joe faz sozinho">{b('followup', Repeat2, 'Follow-up')}{b('agenda', CalendarClock, 'Agenda')}{b('cobranca', HandCoins, 'Cobrança', conferir)}<a href="#/mapa"><span aria-hidden><MapPin size={23} /></span>Mapa</a>
    {prontas > 0 && <a className="ja-faixa" href="#/agente/joe" onClick={() => { try { sessionStorage.setItem('cvs-joe-parte', 'lista'); } catch { /* sem espaço */ } }}>{prontas === 1 ? '1 mensagem pronta para você mandar' : `${prontas} mensagens prontas para você mandar`}<b>Ver</b></a>}</section>;
}
