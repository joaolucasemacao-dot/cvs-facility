// Enquanto o servidor trabalha: o Sherlock anda em cima de uma linha e, embaixo, só o que importa (etapa, tempo e números reais).
import { useEffect, useRef, useState } from 'react';
import { falta, qtd, type Busca } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { SherlockAnda } from './SherlockAnda';

export function CenaBusca({ busca: b, exemplo, onParar }: { busca: Busca; exemplo?: boolean; onParar: () => void }) {
  const modo = b.etapa === 'escrevendo' ? 'escrever' as const : b.etapa === 'enviando' ? 'enviar' as const : 'procurar' as const;
  const [resta, setResta] = useState(b.restaS), [mais, setMais] = useState(0), antes = useRef(b.achados);
  useEffect(() => { const i = setInterval(() => setResta((r) => Math.max(1, r - 1)), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { setResta((r) => (Math.abs(r - b.restaS) > 12 || b.restaS < r ? b.restaS : r)); }, [b.restaS]);
  useEffect(() => { const d = b.achados - antes.current; antes.current = b.achados; if (d <= 0 || modo !== 'procurar') return; setMais(d); const i = setTimeout(() => setMais(0), 1700); return () => clearTimeout(i); }, [b.achados, modo]);
  const enviados = b.contatos.filter((c) => c.estado === 'enviado').length, total = b.contatos.filter((c) => c.marcado).length;
  const onde = b.cidade ? ` em ${b.cidade}` : '';
  const agora: Record<string, string> = { procurando: `Procurando ${b.alvo ? b.alvo.toLowerCase() : 'empresas'}${onde}`, lendo: 'Lendo o site de cada empresa', peneirando: b.tipo === 'lista' ? 'Conferindo a sua lista' : 'Conferindo quais e-mails funcionam', escrevendo: `Escrevendo ${qtd(total, 'mensagem', 'mensagens')}`, enviando: 'Enviando pelo seu Gmail' };
  return (
    <section className={cls('cena', modo)}>
      <div className="cena-anda"><SherlockAnda modo={modo} />{mais > 0 && <span className="cena-mais" aria-hidden>+{mais}</span>}</div>
      <div className="cena-info">
        <h2 aria-live="polite">{agora[b.etapa]}</h2>
        <div className="cena-barra" role="progressbar" aria-label="Andamento" aria-valuenow={b.progresso} aria-valuemin={0} aria-valuemax={100}><span style={{ transform: `scaleX(${Math.max(4, b.progresso) / 100})` }} /></div>
        <p className="cena-tempo">{modo === 'enviar' && b.recado ? b.recado : resta > 1 ? <>Faltam mais ou menos <b>{resta < 100 ? `${Math.max(5, Math.ceil(resta / 5) * 5)} segundos` : falta(resta)}</b></> : 'Terminando…'}</p>
        {modo === 'procurar' && <dl className="cena-conta"><div><dt>{b.tipo === 'lista' ? 'Na lista' : 'Empresas olhadas'}</dt><dd>{b.vistos}</dd></div><div><dt>E-mails encontrados</dt><dd>{b.achados}</dd></div></dl>}
        {modo === 'enviar' && <dl className="cena-conta"><div><dt>Enviadas</dt><dd>{enviados}</dd></div><div><dt>Na fila</dt><dd>{Math.max(0, total - enviados)}</dd></div></dl>}
        <p className="small text2">{modo === 'procurar' ? 'Pode sair desta tela. Eu aviso quando acabar.' : modo === 'enviar' ? exemplo ? 'Demonstração: nenhum e-mail sai de verdade.' : 'Sai uma por minuto, para não cair no spam. Pode fechar o app.' : 'Uma mensagem para cada cliente. Você revisa antes de enviar.'}</p>
      </div>
      {modo !== 'escrever' && <button className="btn ghost grande" onClick={onParar}>{modo === 'enviar' ? 'Pausar o envio' : 'Cancelar'}</button>}
    </section>
  );
}
