// Toda espera do app passa por aqui: diz o que está acontecendo e quanto falta. O tempo é aprendido neste aparelho a cada uso.
import { useEffect, useRef, useState } from 'react';
import { cls } from '../lib/util';

const GUARDA = 'cvs-tempos';
const lidos = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(GUARDA) ?? '{}') as Record<string, number>; } catch { return {}; } };
/** quanto costuma demorar (segundos): a média das últimas vezes ou o palpite inicial */
export const tempoMedio = (id: string, palpite: number) => { const v = lidos()[id]; return Number.isFinite(v) && v > 0 ? v : palpite; };
export function aprenderTempo(id: string, s: number, palpite: number) {
  if (s < 0.3 || s > palpite * 12 + 60) return; // tocou e desistiu, ou o celular dormiu no meio
  try { const t = lidos(); t[id] = Math.round((t[id] ? t[id] * 0.6 + s * 0.4 : s) * 10) / 10; localStorage.setItem(GUARDA, JSON.stringify(t)); } catch { /* sem espaço */ }
}
const fala = (s: number) => (s >= 90 ? `${Math.round(s / 60)} min` : s >= 20 ? `${Math.ceil(s / 5) * 5} segundos` : s > 1 ? `${Math.ceil(s)} segundos` : '1 segundo');

/** segundos = palpite para a primeira vez. curto = dentro de um botão ou de uma frase. progresso (0 a 1), se quem trabalha souber. */
export function Espera({ id, segundos, texto, curto, className, progresso }: { id: string; segundos: number; texto: string; curto?: boolean; className?: string; progresso?: number }) {
  const [total] = useState(() => Math.max(1, tempoMedio(id, segundos)));
  const inicio = useRef(Date.now());
  const [foi, setFoi] = useState(0);
  useEffect(() => {
    const t0 = inicio.current = Date.now(), i = setInterval(() => setFoi((Date.now() - t0) / 1000), 250);
    return () => { clearInterval(i); aprenderTempo(id, (Date.now() - t0) / 1000, segundos); };
  }, [id, segundos]);
  const resta = total - foi, passou = resta <= 0;
  // enche rápido no começo e nunca mente que acabou
  const p = progresso ?? (passou ? 0.9 + 0.08 * (1 - Math.exp(resta / total)) : 0.9 * (foi / total));
  const quanto = passou ? (foi > total * 2 + 5 ? 'demorando mais que o normal' : 'quase pronto') : `falta ${curto ? '' : 'perto de '}${fala(resta)}`;
  if (curto) return <span className={cls('espera-curta', className)}><span className="spinner" aria-hidden /><span>{texto}{total >= 3 || foi > 3 ? ` · ${passou ? 'quase' : `${Math.max(1, Math.ceil(resta))} s`}` : '…'}</span></span>;
  return (
    <div className={cls('espera', className)}>
      <b role="status">{texto}…</b>
      <span className="espera-barra" role="progressbar" aria-label={texto} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}><i style={{ width: `${Math.max(5, p * 100)}%` }} /></span>
      <small>⏱️ {quanto.charAt(0).toUpperCase() + quanto.slice(1)}</small>
    </div>
  );
}
