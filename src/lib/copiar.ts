/** copia um texto; se o aparelho recusar o jeito novo, tenta o antigo (navegador do WhatsApp e do Instagram) */
export async function copiarTexto(t: string): Promise<void> {
  try { await navigator.clipboard.writeText(t); return; } catch { /* tenta o jeito antigo */ }
  const a = document.createElement('textarea'), onde = document.querySelector('.modal') ?? document.body, foco = document.activeElement as HTMLElement | null;
  a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'; onde.appendChild(a);
  a.focus({ preventScroll: true }); a.select(); a.setSelectionRange(0, t.length);
  const ok = document.execCommand('copy'); a.remove(); foco?.focus?.({ preventScroll: true });
  if (!ok) throw new Error('Não consegui copiar.');
}
