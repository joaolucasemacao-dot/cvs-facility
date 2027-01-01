// Conta de contraste entre duas cores (WCAG): usada pelo site, pelos temas do app e pelo banner.
export const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** `q` da cor a com o resto da cor b, já em número: iPhone antigo não conhece color-mix */
export const misturar = (a: string, b: string, q: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round((v * q + y[i] * (1 - q)) * 255).toString(16).padStart(2, '0')).join('')}`; };
/** a cor com transparência */
export const veu = (a: string, q: number) => `rgba(${rgb(a).map((v) => Math.round(v * 255)).join(',')},${q})`;
