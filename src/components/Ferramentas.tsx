// As ferramentas do cliente: ícones no início e o cabeçalho de cada tela, com o rosto de quem cuida daquilo.
import { Ic } from './Ic';
import type { CSSProperties, ReactNode } from 'react';
import { AGENTS, ferramentasLigadas, planoCliente, rostoDa } from '../agents/registry';
import { FERRAMENTAS, type FerramentaId } from '../lib/ferramentas';
import { AgentAvatar } from './AgentAvatar';

/** grade de ícones, como a tela inicial do banco: um toque e abre */
export function GradeFerramentas() {
  const l = ferramentasLigadas().filter((f) => f.id !== 'prospeccao');
  if (!l.length) return null;
  return (
    <section className="fe-grade" aria-label="Ferramentas" style={{ ['--n' as string]: l.length === 5 ? 5 : 4 }}>
      {l.map((f) => <a key={f.id} href={`#${f.rota}`} style={{ ['--cor' as string]: f.cor }}><span aria-hidden><Ic e={f.emoji} /></span>{f.curto}</a>)}
    </section>
  );
}

export function HeroiFerramenta({ id, titulo, texto, children }: { id: FerramentaId; titulo: ReactNode; texto?: ReactNode; children?: ReactNode }) {
  const f = FERRAMENTAS.find((x) => x.id === id)!, a = rostoDa(id);
  return (
    <section className="fe-heroi" style={{ '--cor': f.cor } as CSSProperties}>
      <div className="fe-fala"><small>{f.nome}</small><h1>{titulo}</h1>{texto && <p>{texto}</p>}{children}</div>
      <img src={AGENTS[a].body ?? ''} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
    </section>
  );
}

/** "R$ 120 a menos por mês" no início, só quando já existe algo para mostrar */
export const CartaoResultado = ({ dinheiro, tempo }: { dinheiro: string; tempo: string }) => (
  <a className="fe-placar" href="#/resultado">
    <span aria-hidden><Ic e="🏆" /></span>
    <span className="grow"><small>{planoCliente()?.length === 1 ? AGENTS[planoCliente()![0]].name : 'Sua equipe'} já rendeu</small><b>{[dinheiro, tempo].filter(Boolean).join(' e ')}</b></span>
    <em>Ver</em>
  </a>
);
export const Rosto = ({ id, size = 40 }: { id: FerramentaId; size?: number }) => <AgentAvatar id={rostoDa(id)} size={size} />;
