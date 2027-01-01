// A pessoa dá uma foto, a Jesse devolve o carrossel inteiro. Dá para trocar o estilo e cada frase sem começar de novo.
import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { Tom } from '../jesse/minimal';
import { friendlyError } from '../lib/ai';
import { geradorPronto } from '../jesse/estudio';
import { cls } from '../lib/util';
import type { Pronto } from '../services/carrossel';
import { baseDaFoto, pintar, type Base } from '../services/carrosselFoto';
import { getApp } from '../store/store';
import { Fita, LevarCarrossel } from './Carrossel';
import { Espera } from './Espera';
import { Field, Modal } from './ui';

export function CarrosselDaFoto({ foto, assunto, onClose }: { foto: Blob; assunto: string; onClose: () => void }) {
  const [b, setB] = useState<Base | null>(null), [p, setP] = useState<Pronto | null>(null), [tom, setTom] = useState<Tom>('claro'), [passo, setPasso] = useState('Olhando a sua foto'), [erro, setErro] = useState(''), [edita, setEdita] = useState(false), vez = useRef(0), [pintando, setPintando] = useState(false), c = getApp().company;
  useEffect(() => { let on = true; void baseDaFoto(foto, assunto, (s) => on && setPasso(s)).then((x) => on && setB(x)).catch((e) => on && setErro(friendlyError(e))); return () => { on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!b || edita) return; const n = ++vez.current; setPintando(true); void pintar(b, tom).then((x) => { if (n === vez.current) { setP(x); setPintando(false); } else x.urls.forEach((u) => URL.revokeObjectURL(u)); }).catch((e) => { if (n === vez.current) { setErro(friendlyError(e)); setPintando(false); } }); }, [b, tom, edita]);
  useEffect(() => () => { p?.urls.forEach((u) => URL.revokeObjectURL(u)); }, [p]);
  const muda = (i: number, k: 'titulo' | 'apoio', v: string) => setB((x) => x && { ...x, carrossel: { ...x.carrossel, laminas: x.carrossel.laminas.map((l, j) => (j === i ? { ...l, [k]: v } : l)) } });
  return (
    <Modal open onClose={onClose} title={edita ? 'Mudar as frases' : 'Seu carrossel'} agent="mac" footer={edita ? <button className="btn primary verde grande" onClick={() => setEdita(false)}>Aplicar</button> : p ? <LevarCarrossel p={p} nome={c.tradeName || c.name || 'carrossel'} /> : undefined}>
      <div className="col" style={{ gap: 14 }}>
        {erro ? <p className="fe-erro" role="alert">{erro}</p> : !b || !p ? <Espera id={geradorPronto() ? 'carrossel-foto-muse' : 'carrossel-foto'} segundos={geradorPronto() ? 45 : 8} texto={passo} />
        : edita ? b.carrossel.laminas.map((l, i) => <div key={i} className="col" style={{ gap: 8 }}><Field label={`Imagem ${i + 1}`}><input className="input grande" maxLength={60} value={l.titulo} onChange={(e) => muda(i, 'titulo', e.target.value)} /></Field><input className="input" maxLength={90} value={l.apoio} aria-label={`Frase menor da imagem ${i + 1}`} onChange={(e) => muda(i, 'apoio', e.target.value)} /></div>)
        : <><div className={cls('cf-fita', pintando && 'espera')} aria-busy={pintando}><Fita p={p} />{pintando && <Espera id="carrossel-estilo" segundos={2} texto="Mudando o estilo" curto />}</div>
          <div className="cq-seg" role="radiogroup" aria-label="Estilo" style={{ margin: 0 }}>{([['claro', 'Claro'], ['escuro', 'Escuro'], ['cor', 'Na sua cor']] as const).map(([k, n]) => <button type="button" key={k} role="radio" aria-checked={tom === k} className={cls(tom === k && 'sim')} onClick={() => setTom(k)}>{n}</button>)}</div>
          <button type="button" className="btn ghost grande" onClick={() => setEdita(true)}><Pencil size={17} /> Mudar as frases</button>
          <div className="fe-balao">{p.legenda}</div>
          <p className="fe-nota">{b.novas ? `${b.novas} ${b.novas === 1 ? 'foto nova foi criada' : 'fotos novas foram criadas'} a partir da sua. Confira se o produto está igual.` : 'Feito só com a sua foto, em recortes diferentes.'}</p></>}
      </div>
    </Modal>
  );
}
