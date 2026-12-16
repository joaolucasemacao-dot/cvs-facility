// Confete leve (sem biblioteca): pedacinhos coloridos caem por ~2 s e somem. Respeita "reduzir movimento".
const CORES = ['#16a34a', '#22c55e', '#facc15', '#f97316', '#3b82f6', '#a855f7', '#ec4899'];

export function soltarConfete(qtd = 90) {
  if (typeof document === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const caixa = document.createElement('div');
  caixa.className = 'confete';
  caixa.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < qtd; i++) {
    const p = document.createElement('i');
    const x = Math.random() * 100;
    p.style.left = `${x}vw`;
    p.style.background = CORES[i % CORES.length];
    p.style.setProperty('--dx', `${(Math.random() - 0.5) * 220}px`);
    p.style.setProperty('--giro', `${Math.random() * 900 - 450}deg`);
    p.style.animationDelay = `${Math.random() * 0.35}s`;
    p.style.animationDuration = `${1.6 + Math.random() * 1.2}s`;
    if (i % 3 === 0) p.style.borderRadius = '50%';
    caixa.appendChild(p);
  }
  document.body.appendChild(caixa);
  setTimeout(() => caixa.remove(), 3400);
}
