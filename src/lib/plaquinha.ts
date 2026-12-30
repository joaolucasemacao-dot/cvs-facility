// Plaquinha do balcão: a pessoa aponta a câmera e cai na avaliação do Google. Imagem A5, pronta para imprimir.
import QRCode from 'qrcode';

export async function fazerPlaquinha(empresa: string, link: string): Promise<Blob> {
  const W = 1240, H = 1748, c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = W; c.height = H;
  const fam = getComputedStyle(document.documentElement).getPropertyValue('--font') || 'sans-serif';
  await document.fonts?.ready;
  const f = (px: number, peso = 800) => { x.font = `${peso} ${px}px ${fam}`; };
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#0c5a29'; x.fillRect(0, 0, W, 560);
  x.textAlign = 'center'; x.fillStyle = '#fff';
  const linhas = (t: string, max: number, px: number, n: number) => { // diminui até caber
    for (let s = px; ; s -= 6) { f(s); const l: string[] = ['']; for (const p of t.split(/\s+/)) { const y = `${l[l.length - 1]} ${p}`.trim(); if (x.measureText(y).width <= max || !l[l.length - 1]) l[l.length - 1] = y; else l.push(p); } if ((l.length <= n && l.every((y) => x.measureText(y).width <= max)) || s <= 40) return { l: l.slice(0, n), s }; }
  };
  const t = linhas('Gostou? Conte no Google!', W - 180, 128, 2); f(t.s); t.l.forEach((y, i) => x.fillText(y, W / 2, 560 / 2 - ((t.l.length - 1) * t.s * 1.1) / 2 + i * t.s * 1.1 - 10));
  x.fillStyle = '#ffd24a';
  for (let i = 0; i < 5; i++) { const cx = W / 2 + (i - 2) * 110, cy = 455; x.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 18 : 42, a = -Math.PI / 2 + (k * Math.PI) / 5; x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); } x.closePath(); x.fill(); }
  const qr = document.createElement('canvas'); await QRCode.toCanvas(qr, link, { width: 720, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0e1116', light: '#ffffff' } });
  x.drawImage(qr, (W - 720) / 2, 640, 720, 720);
  x.fillStyle = '#0e1116'; f(54); x.fillText('Aponte a câmera do celular', W / 2, 1450);
  x.fillStyle = '#5b6470'; f(44, 600); x.fillText('Leva 1 minuto', W / 2, 1522);
  if (empresa) { const e = linhas(empresa, W - 200, 60, 1); x.fillStyle = '#0c5a29'; f(e.s); x.fillText(e.l[0], W / 2, 1650); }
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Não consegui criar a imagem.'))), 'image/png'));
}
