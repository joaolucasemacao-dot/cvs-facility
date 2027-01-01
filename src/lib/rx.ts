/** Busca de texto montada na hora que usa "olhar para trás": em iPhone antigo passa pelo tradutor (public/antigo.js). */
type Cria = (s: string, f?: string) => RegExp;
export const rx: Cria = (s, f) => { const t = (globalThis as { __rx?: Cria }).__rx; return t ? t(s, f) : new RegExp(s, f); };
