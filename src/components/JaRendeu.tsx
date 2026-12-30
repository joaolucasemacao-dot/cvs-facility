import { temFerramenta } from '../agents/registry';
import { falaTempo } from '../lib/resultado';
import { money } from '../lib/util';
import { useResultado } from '../pages/ferramentas/Resultado';
import { CartaoResultado } from './Ferramentas';

/** aparece no início só quando já existe algo de verdade para mostrar */
export function JaRendeu() {
  const { total, calc } = useResultado();
  if (!temFerramenta('resultado')) return null;
  const t = calc();
  return total || t.minutos >= 30 ? <CartaoResultado dinheiro={total ? money(total) : ''} tempo={t.minutos >= 30 ? falaTempo(t.minutos) : ''} /> : null;
}
