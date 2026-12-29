// O Sherlock em 3D. As poses são filmes curtos em quadros (public/sherlock), feitos para emendar o fim no começo sem pulo.
// Na cena ele anda sem parar e a rua corre no mesmo passo (o pé não escorrega); nos cartões é uma imagem leve que respira.
import { useEffect, useRef, type RefObject } from 'react';
import { cls } from '../lib/util';

export type Pose = 'andar' | 'olhar' | 'achou' | 'escrever' | 'enviar';
type Filme = Exclude<Pose, 'olhar'>;
/** quadros, colunas da folha e quanto dura uma volta (ms) */
const FILMES: Record<Filme, { q: number; col: number; ms: number }> = { andar: { q: 48, col: 8, ms: 1700 }, achou: { q: 24, col: 6, ms: 1250 }, escrever: { q: 30, col: 6, ms: 2600 }, enviar: { q: 30, col: 6, ms: 2300 } };
const LARG = 330, ALT = 440;
/** quanto a rua corre por segundo, em alturas da cena: é a velocidade do pé no chão */
const PASSO = 1.46 / 6.4;
const folhas = new Map<Filme, HTMLImageElement>();
const folha = (f: Filme) => { let i = folhas.get(f); if (!i) { i = new Image(); i.decoding = 'async'; i.src = `sherlock/${f}.webp`; i.onerror = () => folhas.delete(f); folhas.set(f, i); } return i; };
/** baixa os filmes antes da hora, para ele já entrar andando */
export const aquecerSherlock = () => { folha('andar'); const r = new Image(); r.src = 'sherlock/rua.webp'; setTimeout(() => { folha('achou'); folha('escrever'); }, 2500); };

export function SherlockVivo({ pose, className }: { pose: Exclude<Pose, 'andar' | 'enviar'>; className?: string }) {
  return <img src={`sherlock/parado-${pose}.webp`} alt="" width={LARG} height={ALT} className={cls('sherlock-parado', className)} decoding="async" />;
}

/** na cena: rua = o que corre atrás dele; carta = o envelope que ele lança (soltou = 0..1 do voo) */
export function SherlockFilme({ pose, rua, carta, className }: { pose: Filme; rua: RefObject<HTMLElement | null>; carta?: RefObject<HTMLElement | null>; className?: string }) {
  const tela = useRef<HTMLCanvasElement>(null), alvo = useRef<Filme>(pose);
  alvo.current = pose;
  useEffect(() => {
    const c = tela.current!, g = c.getContext('2d')!;
    const calmo = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0.55 : 1;
    let quadro = 0, antes = 0, atual: Filme = alvo.current, fase = 0, velho: { f: Filme; q: number } | null = null, troca = 1, ritmo = atual === 'andar' ? 1 : 0, chao = 0, ultimo = '';
    const camadas = [...(rua.current?.querySelectorAll<HTMLElement>('[data-v]') ?? [])].map((el) => ({ el, v: Number(el.dataset.v), w: 0 }));
    const medir = () => { for (const k of camadas) k.w = (k.el.firstElementChild as HTMLElement | null)?.getBoundingClientRect().width ?? 0; };
    const olho = new ResizeObserver(medir); if (rua.current) olho.observe(rua.current);
    const pinta = (f: Filme, q: number, a: number) => { const i = folha(f); if (!i.complete || !i.naturalWidth) return false; const { col } = FILMES[f]; g.globalAlpha = a; g.drawImage(i, (q % col) * LARG, Math.floor(q / col) * ALT, LARG, ALT, 0, 0, LARG, ALT); return true; };
    const volta = (agora: number) => {
      quadro = requestAnimationFrame(volta);
      const dt = Math.min(60, agora - (antes || agora)); antes = agora;
      const quer = alvo.current, pronta = folha(quer);
      if (quer !== atual && pronta.complete && pronta.naturalWidth) {
        velho = { f: atual, q: Math.floor(fase * FILMES[atual].q) % FILMES[atual].q }; atual = quer; fase = 0; troca = 0;
      }
      const m = FILMES[atual];
      fase = (fase + (dt * calmo) / m.ms) % 1; troca = Math.min(1, troca + dt / 130);
      ritmo += ((atual === 'andar' ? 1 : 0) - ritmo) * Math.min(1, dt / 90);
      const alto = rua.current?.clientHeight ?? 0;
      chao += (ritmo * calmo * dt * PASSO * alto) / 1000;
      for (const k of camadas) { if (!k.w) k.w = (k.el.firstElementChild as HTMLElement | null)?.getBoundingClientRect().width ?? 0; if (k.w) k.el.style.transform = `translate3d(${-((chao * k.v) % k.w)}px,0,0)`; }
      const q = Math.floor(fase * m.q) % m.q, chave = `${atual}${q}${troca < 1 ? troca : ''}`;
      if (chave !== ultimo) {
        const i = folha(atual);
        if (i.complete && i.naturalWidth) { g.clearRect(0, 0, LARG, ALT); if (velho && troca < 1) pinta(velho.f, velho.q, 1 - troca); pinta(atual, q, velho ? Math.min(1, troca * 1.6) : 1); ultimo = chave; c.classList.add('pronta'); }
      }
      if (carta?.current) {
        const v = atual === 'enviar' ? (fase - 0.49) / 0.4 : -1, no = v > 0 && v < 1;
        carta.current.style.opacity = no ? String(Math.min(1, (1 - v) * 3)) : '0';
        if (no) carta.current.style.transform = `translate(${v * 210}%,${-v * 420 + Math.sin(v * 6) * 18}%) rotate(${-14 + v * 26}deg) scale(${1 - v * 0.45})`;
      }
    };
    quadro = requestAnimationFrame(volta);
    return () => { cancelAnimationFrame(quadro); olho.disconnect(); };
  }, [rua, carta]);
  return <span className={cls('sherlock-filme', className)}><img src="sherlock/parado-olhar.webp" alt="" /><canvas ref={tela} width={LARG} height={ALT} aria-hidden /></span>;
}
