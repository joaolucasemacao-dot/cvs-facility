import { useEffect, useState } from 'react';
import { gemeo, type Clone, type Fala } from '../../services/clone';

export type Ajuste = Exclude<keyof Fala, 'nuvem'>;
export const AJUSTES: { k: Ajuste; titulo: string; min: number; max: number; padrao: number; de: string; ate: string }[] = [
  { k: 'speed', titulo: 'Velocidade', min: 0.8, max: 1.2, padrao: 1, de: 'Mais devagar', ate: 'Mais rápido' },
  { k: 'expressiveness', titulo: 'Expressão', min: 0, max: 1, padrao: 0.5, de: 'Contida', ate: 'Animada' },
  { k: 'intonation', titulo: 'Entonação', min: 0, max: 1, padrao: 0.5, de: 'Reta', ate: 'Cantada' },
  { k: 'pause', titulo: 'Pausas entre frases', min: 0.1, max: 0.8, padrao: 0.25, de: 'Curtas', ate: 'Longas' },
];
/** a voz pronta já tem o jeito dela: só aparece o que ela obedece */
export const DA_VOZ_PRONTA: Ajuste[] = ['speed', 'pause'];

/** Dentro da chamada: cada mudança vale na próxima frase e fica guardada. */
export function VozNaChamada({ inicial, quais, reuniao, salvar }: { inicial: Fala; quais?: Ajuste[]; reuniao: string | null; salvar: (f: Fala) => Promise<unknown> }) {
  const [fala, setFala] = useState(inicial), [erro, setErro] = useState('');
  const mandar = async () => { try { setErro(''); await Promise.all([salvar(fala), reuniao && gemeo.comando(reuniao, { type: 'fala', fala })]); } catch (e) { setErro((e as Error).message); } };
  return <>{AJUSTES.filter((a) => !quais || quais.includes(a.k)).map((a) => <label key={a.k}>{a.titulo}<input type="range" min={a.min} max={a.max} step={0.05} value={fala[a.k] ?? a.padrao} onChange={(e) => setFala({ ...fala, [a.k]: Number(e.target.value) })} onPointerUp={() => void mandar()} onKeyUp={() => void mandar()} /><small className="pontas"><span>{a.de}</span><span>{a.ate}</span></small></label>)}{erro && <small role="alert">{erro}</small>}</>;
}

export function VozDoClone({ id, reuniao, mudou }: { id: string; reuniao: string | null; mudou?: (c: Clone) => void }) {
  const [fala, setFala] = useState<Fala | null>(null);
  useEffect(() => { void gemeo.clone(id).then((c) => setFala(c.fala), () => undefined); }, [id]);
  return fala && <VozNaChamada inicial={fala} reuniao={reuniao} salvar={async (f) => { const c = await gemeo.mudar(id, { fala: f }); mudou?.(c); }} />;
}
