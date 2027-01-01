// Guarda os dados no aparelho sem travar a tela: junta as mudanças e grava uma vez, com o app parado.
// Antes, cada letra digitada regravava tudo, e com muitas conversas o celular engasgava.
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { apagar, estaNoGrande, gravar, ler } from '../lib/aperto';

const ESPERA = 500;
let cheio = false;
let pendente: { nome: string; valor: StorageValue<unknown> } | null = null;
let relogio: ReturnType<typeof setTimeout> | undefined;

/** grava agora o que estiver esperando (ao sair, ao trocar de app, antes de exportar) */
export function guardarAgora(): Promise<void> {
  clearTimeout(relogio);
  const p = pendente;
  pendente = null;
  if (!p) return Promise.resolve();
  return gravar(p.nome, JSON.stringify(p.valor)).then((ok) => { if (ok) { cheio = false; return; } console.warn('Sem espaço para guardar neste aparelho.'); if (!cheio) { cheio = true; window.dispatchEvent(new Event('cvs-sem-espaco')); } });
}

export function guardarSemTravar<S>(): PersistStorage<S> {
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { void guardarAgora(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void guardarAgora(); });
  }
  return {
    // quase sempre responde na hora; só quando os dados são muitos é que espera o armazenamento grande (main.tsx espera junto)
    getItem: (nome) => {
      void guardarAgora(); const t = localStorage.getItem(nome), de = (x: string | null) => (x ? JSON.parse(x) as StorageValue<S> : null);
      return estaNoGrande(t) ? ler(nome).then(de) : de(t);
    },
    setItem: (nome, valor) => {
      pendente = { nome, valor };
      clearTimeout(relogio);
      relogio = setTimeout(() => { const f = (window as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => void }).requestIdleCallback; const g = () => { void guardarAgora(); }; if (f) f(g, { timeout: 1500 }); else g(); }, ESPERA);
    },
    removeItem: (nome) => { clearTimeout(relogio); pendente = null; void apagar(nome); },
  };
}
