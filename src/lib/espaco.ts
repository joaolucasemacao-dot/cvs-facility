// Espaço do cliente da revenda (/c/<id>/): tudo que fica guardado no aparelho ganha um nome próprio,
// para não misturar com o app da revenda nem com outro cliente aberto no mesmo navegador.
export const ESPACO = (typeof location !== 'undefined' ? location.pathname.match(/\/c\/([a-z0-9]{8,32})\//)?.[1] : undefined) ?? '';
export const chave = (k: string) => (ESPACO ? `${k}@${ESPACO}` : k);

/** Demonstração: o link do cliente traz um selo (?a=…). Fica num cookie só deste espaço e vai junto no app instalado. */
export function guardarSelo(): void {
  if (!ESPACO) return;
  const a = new URLSearchParams(location.search).get('a') || document.cookie.match(/(?:^|;\s*)cvs_a=([\w-]+)/)?.[1] || '';
  if (!/^[\w-]{40,600}$/.test(a)) return;
  document.cookie = `cvs_a=${a}; path=/c/${ESPACO}/; max-age=34560000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  const m = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
  if (m) m.href = `./manifest.webmanifest?a=${a}`;
}

/** Endereço para abrir/baixar o app em outro navegador (na demonstração, com o selo junto). */
export function linkDoApp(): string {
  const base = location.origin + location.pathname.replace(/index\.html$/, '');
  const a = ESPACO ? document.cookie.match(/(?:^|;\s*)cvs_a=([\w-]+)/)?.[1] : '';
  return a ? `${base}?a=${a}` : base;
}
