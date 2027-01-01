// Guarda os dados no aparelho sem travar a tela: junta as mudanças e grava uma vez, com o app parado.
// Antes, cada letra digitada regravava tudo, e com muitas conversas o celular engasgava.
import type { PersistStorage, StorageValue } from 'zustand/middleware';

import { abrirTexto, fecharTexto } from '../lib/aperto';

const ESPERA = 500;
let cheio = false;
let pendente: { nome: string; valor: StorageValue<unknown> } | null = null;
let relogio: ReturnType<typeof setTimeout> | undefined;

/** grava agora o que estiver esperando (ao sair, ao trocar de app, antes de exportar) */
export function guardarAgora() {
  clearTimeout(relogio);
  const p = pendente;
  pendente = null;
  if (!p) return;
  try { localStorage.setItem(p.nome, fecharTexto(JSON.stringify(p.valor))); cheio = false; } catch (e) { console.warn('Sem espaço para guardar neste aparelho.', e); if (!cheio) { cheio = true; window.dispatchEvent(new Event('cvs-sem-espaco')); } }
}

export function guardarSemTravar<S>(): PersistStorage<S> {
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', guardarAgora);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') guardarAgora(); });
  }
  return {
    getItem: (nome) => { guardarAgora(); const t = localStorage.getItem(nome); return t ? JSON.parse(abrirTexto(t)) as StorageValue<S> : null; },
    setItem: (nome, valor) => {
      pendente = { nome, valor };
      clearTimeout(relogio);
      relogio = setTimeout(() => { const f = (window as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => void }).requestIdleCallback; if (f) f(guardarAgora, { timeout: 1500 }); else guardarAgora(); }, ESPERA);
    },
    removeItem: (nome) => { clearTimeout(relogio); pendente = null; localStorage.removeItem(nome); },
  };
}
