import { useEffect, useRef } from 'react';
// O botão (ou gesto) de voltar do celular fecha a folha que está aberta, em vez de sair da tela.
interface Folha { fechar: () => boolean } // devolve false quando quis ficar aberta
const pilha: Folha[] = []; let postas = 0, ignorar = 0, onde = '', marcado = 0, ligado = false;
const minha = () => (history.state as { cvsFolha?: number } | null)?.cvsFolha ?? 0;
function acertar() {
  marcado = 0;
  try {
    if (postas && !minha()) postas = 0; // a pessoa foi para outra tela com a folha aberta
    if (pilha.length > postas) { onde = location.hash; while (postas < pilha.length) history.pushState({ cvsFolha: ++postas }, ''); }
    else if (pilha.length < postas) { const n = postas - pilha.length; postas = pilha.length; ignorar++; history.go(-n); }
  } catch { /* navegador não deixa mexer no histórico: o X continua fechando */ }
}
const pedir = () => { marcado ||= window.setTimeout(acertar, 0); }; // junta fechar uma e abrir outra no mesmo instante
function aoVoltar() {
  if (location.hash !== onde && !ignorar) { postas = 0; return; } // foi navegação, não o botão de voltar
  if (ignorar) { ignorar--; return; }
  if (!pilha.length) return;
  postas = minha(); const alvo = pilha[pilha.length - 1];
  alvo.fechar(); pedir(); // num passo a passo, voltou um passo e a folha segue aberta: põe a marca de novo
}
export function useVoltar(aberta: boolean, fechar: () => void, podeFechar?: () => boolean) {
  const f = useRef(fechar), p = useRef(podeFechar); f.current = fechar; p.current = podeFechar;
  useEffect(() => {
    if (!aberta) return;
    if (!ligado) { ligado = true; window.addEventListener('popstate', aoVoltar); }
    const eu: Folha = { fechar: () => { if (p.current && !p.current()) return false; f.current(); return true; } };
    pilha.push(eu); pedir();
    return () => { const i = pilha.indexOf(eu); if (i >= 0) pilha.splice(i, 1); pedir(); };
  }, [aberta]);
}
/** posto ao lado de uma seta de voltar: o botão do celular faz o mesmo que ela */
export function AoVoltar({ fazer }: { fazer: () => void }) { useVoltar(true, fazer); return null; }
