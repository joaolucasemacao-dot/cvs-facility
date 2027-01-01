/**
 * O número completo, só com dígitos. Entende do jeito que a pessoa escreve: com 0 na frente,
 * com código de operadora (015 13 9…), com 0055, com ou sem +55. Número de outro país
 * (com "+", ou 11 dígitos sem o 9 do celular) fica como está: não ganha 55.
 */
export function normPhone(p: string): string {
  const cru = String(p ?? '').trim(); let d = cru.replace(/\D/g, '');
  const fora = cru.startsWith('+') || d.startsWith('00');
  if (d.startsWith('00')) d = d.replace(/^0+/, '');
  else if (d.startsWith('0')) { d = d.slice(1); if (d.length > 11 && !d.startsWith('55')) d = d.slice(2); }
  if (d.length === 11 && /^[1-9]{2}9/.test(d)) return `55${d}`;
  if (d.length === 10 && /^[1-9]{2}[2-9]/.test(d) && !fora) return `55${d}`;
  return d;
}
/** "(13) 99999-8888"; de outro país, "+1 3055550123" */
export function mostrarFone(p: string): string {
  const n = normPhone(p), m = n.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n.length >= 11 || String(p ?? '').trim().startsWith('+') ? `+${n}` : String(p ?? '');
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
