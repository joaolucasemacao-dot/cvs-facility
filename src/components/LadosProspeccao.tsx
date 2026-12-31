// Os dois lados de achar clientes: por e-mail (Sherlock) e no Google Maps (Joe). Só aparece para quem tem os dois.
import { Mail, MapPin } from 'lucide-react';
import { temFerramenta, temNoPlano } from '../agents/registry';
import { cls } from '../lib/util';
export function LadosProspeccao({ aqui }: { aqui: 'email' | 'mapa' }) {
  if (!temFerramenta('prospeccao') || !temNoPlano('joe')) return null;
  return <nav className="lados" aria-label="Como achar clientes"><a href="#/prospeccao" className={cls(aqui === 'email' && 'on')} aria-current={aqui === 'email' ? 'page' : undefined}><Mail size={18} aria-hidden /> Por e-mail</a><a href="#/mapa" className={cls(aqui === 'mapa' && 'on')} aria-current={aqui === 'mapa' ? 'page' : undefined}><MapPin size={18} aria-hidden /> Google Maps</a></nav>;
}
