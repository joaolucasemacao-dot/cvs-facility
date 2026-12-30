// O Sherlock em 2D, andando sem parar em cima de uma linha, com a lupa. Só desenho e CSS: nada para baixar.
// Cada parte que mexe é uma camada própria e só usa transform, então anda liso mesmo com o celular ocupado.
import { memo } from 'react';
import { cls } from '../lib/util';

type Coisa = 'loja' | 'predio' | 'carta' | 'escola' | 'folha';
const COISAS: Record<'procurar' | 'escrever' | 'enviar', Coisa[]> = { procurar: ['loja', 'predio', 'escola', 'loja', 'predio', 'escola'], escrever: ['folha', 'carta', 'folha', 'carta', 'folha', 'carta'], enviar: ['carta', 'carta', 'carta', 'carta', 'carta', 'carta'] };
const DESENHO: Record<Coisa, React.ReactNode> = {
  loja: <><path className="f" d="M5 18h30v20H5z" /><path className="c" d="M3 9h34l2 9a4.6 4.6 0 0 1-9 0 4.6 4.6 0 0 1-9 0 4.6 4.6 0 0 1-9 0 4.6 4.6 0 0 1-9 0z" /><path d="M10 38V26h8v12M23 25h8v7h-8z" /></>,
  predio: <><path className="f" d="M9 5h22v33H9z" /><path className="c" d="M9 5h22v5H9z" /><path d="M14 15h4M22 15h4M14 21h4M22 21h4M14 27h4M22 27h4M17 38v-6h6v6" /></>,
  escola: <><path className="f" d="M4 20h32v18H4z" /><path className="c" d="M20 5 37 20H3z" /><path d="M17 38V28h6v10M9 25h3v5H9zM28 25h3v5h-3z" /></>,
  carta: <><rect className="f" x="4" y="14" width="32" height="23" rx="3" /><path className="l" d="m5 16 15 12 15-12" /></>,
  folha: <><path className="f" d="M9 6h17l6 6v26H9z" /><path className="l" d="M14 18h12M14 24h12M14 30h8" /></>,
};
const Fila = ({ l }: { l: Coisa[] }) => <div className="sa-fila">{[0, 1, 2].flatMap((v) => l.map((c, i) => <svg key={`${v}${i}`} viewBox="0 0 40 40" style={{ left: (v * l.length + i) * 120 }}>{DESENHO[c]}</svg>))}</div>;

const Perna = ({ atras }: { atras?: boolean }) => (
  <div className={cls('sa-coxa', atras && 'atras')}><svg viewBox="0 0 20 40"><path d="M3 5a7 7 0 0 1 14 0l-1.5 30a5.5 5.5 0 0 1-11 0z" /></svg>
    <div className="sa-canela"><svg viewBox="0 0 30 42"><path d="M4.500 4a5.500 5.500 0 0 1 11 0L14.500 32h-9z" /><path className="sapato" d="M5 31h9.500c1 2.500 5 3.300 9 4.200 2.700.6 3.500 2 3.500 4.300H5.500C4 37 4.200 33.500 5 31z" /></svg></div></div>
);
export const SherlockAnda = memo(function SherlockAnda({ modo = 'procurar' }: { modo?: 'procurar' | 'escrever' | 'enviar' }) {
  const l = COISAS[modo];
  return (
    <div className="sa" role="img" aria-label="Sherlock andando com a lupa">
      <div className="sa-mundo">
        <Fila l={l} />
        <div className="sa-corpo">
          <Perna atras />
          <Perna />
          <div className="sa-casaco"><svg viewBox="0 0 70 100">
            {/* gola, casaco comprido e colete */}
            <path fill="#0b5563" d="M22 6C14 12 11 30 10 48 9 66 5 80 1 92c9 4 20 5 29 3l3-22 6 20c5 0 10-1 14-3-4-14-6-28-6-42 0-17-3-34-11-42z" />
            <path fill="#0e7f8c" d="M24 5C17 12 14 30 14 48c0 16-3 30-6 43 7 3 15 3 22 2l6-34 6 32 8-2c-3-13-5-27-5-41 0-17-3-34-10-43z" />
            <path fill="#1e293b" d="M34 5c4 8 6 20 6 34l-2 14-4-12z" /><path fill="#f8fafc" d="m32 4 6 2-1 11-5-8z" /><path fill="#0b5563" d="M23 4c4-3 10-4 14-1l-3 8c-3-2-7-3-11-1z" />
            <path fill="none" stroke="#0b5563" strokeWidth="1.600" strokeLinecap="round" d="M20 52c5 2 11 2 16 1" />
          </svg></div>
          <div className="sa-cabeca"><svg viewBox="0 0 60 60">
            <path fill="#e0a884" d="M22 40h13v14c-4 3-9 3-13 0z" />
            <path fill="#f2c4a2" d="M16 24c0-9 7-14 15-14 9 0 14 6 14 14 0 1.500 0 2.500.4 3.500l3.200 5.500c.6 1.200 0 2-1.200 2.200l-1.800.3-.2 4c-.2 3.600-2.400 5.500-6 5.400l-6-.2C24 44.500 16 38 16 24z" />
            <path fill="#3b2a20" d="M14 25c0-3 1-6 3-8l12-1-1 8c-.4 3-1.800 3.500-2 7-.2 2-1 3.500-2.500 3.500S21 37 20 40c-4-3-6-9-6-15z" />
            <path fill="#e0a884" d="M22 27c3-1.500 5 .6 4.600 3.600-.4 2.600-2.600 4-4.600 2.600z" />
            <path fill="none" stroke="#3b2a20" strokeWidth="2" strokeLinecap="round" d="M36 21.500c2-1.200 4.500-1.200 6.500-.2" /><circle cx="40" cy="26" r="1.700" fill="#1e293b" />
            <path fill="none" stroke="#a86a4a" strokeWidth="1.500" strokeLinecap="round" d="M38 38.500c1.800.3 3.500 0 5-.8" />
            <path fill="#0e7f8c" d="M10 19C10 8 19 2 30 2s18 6 18 15z" /><path fill="#0b5563" d="M29 2c-5 4-7 9-7.500 16.500L10 19C10 8 19 2 29 2z" /><path fill="#0b5563" d="M44 15c6 .5 11 2.500 14 5.500-5 .8-10 .5-15-1.500zM12 17c-5 1-8 3.500-9 7 4 .5 9-1 12-5z" /><path fill="#1e293b" d="M10 17.500c12-1.500 26-2 38-1v3.200c-12-1.200-26-.8-38 1z" /><circle cx="30" cy="2.500" r="2.300" fill="#1e293b" />
          </svg></div>
          <div className="sa-braco"><svg viewBox="0 0 74 52"><path fill="none" stroke="#0b5563" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" d="M9 9l13 24 22 4" /><path fill="none" stroke="#0f8e9d" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" d="M9 9l13 24 20 4" /><path fill="none" stroke="#1e293b" strokeWidth="10" strokeLinecap="round" d="M47 37l7 1" /></svg></div>
        </div>
        <div className="sa-lupa"><i /><div className="sa-vidro"><div className="sa-dentro"><Fila l={l} /></div></div></div>
      </div>
      <div className="sa-linha" />
    </div>
  );
});
