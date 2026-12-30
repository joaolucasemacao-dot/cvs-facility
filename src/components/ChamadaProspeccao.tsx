// O cartão do Sherlock no início: leva para a Prospecção.
import { ChevronRight } from 'lucide-react';
import { AGENTS } from '../agents/registry';

export const ChamadaProspeccao = () => (
  <a className="pr-chamada" href="#/prospeccao"><img src={AGENTS.sherlock.body ?? ''} alt="" /><span className="grow"><b>Achar clientes novos</b><small>Procuro empresas e escrevo uma mensagem para cada uma</small></span><ChevronRight size={24} /></a>
);
