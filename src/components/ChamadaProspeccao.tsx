// O cartão do Sherlock no início: leva para a Prospecção.
import { ChevronRight } from 'lucide-react';
import { SherlockVivo } from './SherlockVivo';

export const ChamadaProspeccao = () => (
  <a className="pr-chamada" href="#/prospeccao"><SherlockVivo pose="olhar" /><span className="grow"><b>Achar clientes novos</b><small>Procuro empresas e escrevo uma mensagem para cada uma</small></span><ChevronRight size={24} /></a>
);
