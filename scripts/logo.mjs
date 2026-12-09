// Gera o SVG do logo CVS Facility: anel com as 7 cores dos agentes + monograma.
export const AGENT_COLORS = ['#E5383B', '#06B6D4', '#1E3A8A', '#F97316', '#D4A017', '#8B5CF6', '#16A34A'];
export function logoSvg({ size = 512, padding = 0, bg = '#FFFFFF', rounded = true } = {}) {
  const c = 256, r = 168, sw = 44, gap = 0.11;
  const n = AGENT_COLORS.length;
  const arcs = AGENT_COLORS.map((col, i) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2 + gap / 2;
    const a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2 - gap / 2;
    const p = (a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
    return `<path d="M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}" stroke="${col}" stroke-width="${sw}" fill="none" stroke-linecap="butt"/>`;
  }).join('');
  const scale = (512 - padding * 2) / 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  ${bg ? `<rect width="512" height="512" rx="${rounded ? 116 : 0}" fill="${bg}"/>` : ''}
  <g transform="translate(${padding} ${padding}) scale(${scale})">${arcs}
  <text x="256" y="292" text-anchor="middle" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-weight="800" font-size="104" letter-spacing="-4" fill="#0E1116">CVS</text></g>
</svg>`;
}
