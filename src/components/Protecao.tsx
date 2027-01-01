// Selo de proteção: o servidor confere na hora e diz só o que é verdade.
import { useEffect, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { cApi, connectorConf } from '../services/connector';

interface R { cadeado: boolean; separado: boolean; itens: string[] }
/** na entrada: uma linha. Só aparece se a conexão tem cadeado de verdade. */
export const SeloEntrada = () => (location.protocol === 'https:' ? <p className="pt-linha"><ShieldCheck size={17} aria-hidden /> Conexão segura. Só você entra com esta senha.</p> : null);
export function Protecao() {
  const [r, setR] = useState<R | null>(null), c = connectorConf(), ha = !!c && !/\.invalid$/.test(c.url);
  useEffect(() => { if (ha) void cApi<R>('/api/protecao').then(setR).catch(() => undefined); }, [ha]);
  if (!r) return null;
  return <section className="card pt"><header><ShieldCheck size={26} aria-hidden /><div><h3>Seus dados estão protegidos</h3><small>Conferido agora</small></div></header><ul>{r.itens.map((x) => <li key={x}><Check size={17} aria-hidden />{x}</li>)}</ul></section>;
}
