/** Só dígitos; números do Brasil sem o 55 ganham o 55. */
export function normPhone(p: string): string {
  const d = p.replace(/\D/g, '');
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

/**
 * Mesmo número? O WhatsApp às vezes entrega celulares do Brasil sem o 9 extra
 * (55 11 8765-4321 × 55 11 98765-4321): comparamos país + DDD + 8 últimos dígitos.
 */
export function samePhone(a: string, b: string): boolean {
  const x = normPhone(a);
  const y = normPhone(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.startsWith('55') && y.startsWith('55')) return x.slice(0, 4) === y.slice(0, 4) && x.slice(-8) === y.slice(-8);
  return false;
}
/** celular do Brasil (é onde costuma ter WhatsApp) */
export const ehCelular = (p: string) => /^55\d{2}9\d{8}$/.test(normPhone(p));
