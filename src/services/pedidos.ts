// Quantos vídeos esperam resposta da revenda: uma consulta só, dividida entre o menu e o início.
import { useEffect, useState } from 'react';
import { cApi } from './connector';

let valor = 0, quando = 0, indo: Promise<void> | null = null; const ouvem = new Set<(n: number) => void>();
export const contarPedidos = (n: number) => { valor = n; quando = Date.now(); ouvem.forEach((f) => f(n)); };
const buscar = () => (indo ??= cApi<{ lista: { estado: string }[] }>('/api/clientes/solicitacoes').then((r) => contarPedidos(r.lista.filter((v) => v.estado === 'enviado').length)).catch(() => undefined).finally(() => { indo = null; }));
export function usePedidosNovos(liga: boolean): number {
  const [n, setN] = useState(valor);
  useEffect(() => { if (!liga) return; ouvem.add(setN); setN(valor); if (Date.now() - quando > 15_000) void buscar(); const t = setInterval(() => { if (!document.hidden && Date.now() - quando > 50_000) void buscar(); }, 60_000); return () => { ouvem.delete(setN); clearInterval(t); }; }, [liga]);
  return n;
}
