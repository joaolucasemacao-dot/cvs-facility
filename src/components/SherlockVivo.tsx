// O Sherlock desenhado em partes para se mexer de verdade: anda, para, leva a lupa ao olho, escreve e envia.
// As juntas são calculadas a cada quadro (uma pose passa para a outra sem pulo) e a rua anda no mesmo passo.
import { useEffect, useRef, type RefObject } from 'react';

export type Pose = 'andar' | 'olhar' | 'achou' | 'escrever' | 'enviar';
interface Juntas { braco: number; ante: number; mao: number; outro: number; cabeca: number; corpo: number; lente: number }
// ângulos em graus: braço da lupa (ombro, cotovelo, mão), o outro braço, cabeça, corpo; lente = quanto o olho gigante aparece
const POSES: Record<Pose, Juntas> = {
  andar: { braco: 52, ante: -72, mao: -34, outro: 0, cabeca: 0, corpo: 2, lente: 0 },
  olhar: { braco: 17, ante: -94, mao: -29, outro: 14, cabeca: 4, corpo: 5, lente: 1 },
  achou: { braco: 2, ante: -58, mao: -8, outro: 34, cabeca: -7, corpo: -4, lente: 0 },
  escrever: { braco: 66, ante: -86, mao: 0, outro: -58, cabeca: 9, corpo: 2, lente: 0 },
  enviar: { braco: 30, ante: -60, mao: 0, outro: 12, cabeca: -3, corpo: 0, lente: 0 },
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** curva suave de um passo inteiro, por pontos (0..1) */
const curva = (f: number, p: number[]) => { const x = ((f % 1) + 1) % 1 * p.length, i = Math.floor(x), t = (1 - Math.cos((x - i) * Math.PI)) / 2; return mix(p[i], p[(i + 1) % p.length], t); };
const COXA = [-27, -2, 23, -10], CANELA = [3, 7, 14, 52];

/** rua: camadas que andam com ele; o número é a velocidade de cada uma */
export function SherlockVivo({ pose, rua, className }: { pose: Pose; rua?: RefObject<HTMLElement | null>; className?: string }) {
  const raiz = useRef<SVGSVGElement>(null), alvo = useRef<Pose>(pose);
  alvo.current = pose;
  useEffect(() => {
    const svg = raiz.current!;
    const g = (n: string) => svg.querySelector<SVGGElement>(`[data-j="${n}"]`)!;
    const el = Object.fromEntries(['tudo', 'corpoA', 'corpoB', 'cabeca', 'coxa1', 'canela1', 'coxa2', 'canela2', 'braco', 'ante', 'mao', 'reto', 'outro', 'barra', 'lente', 'iris', 'palpebra', 'olhos'].map((n) => [n, g(n)])) as Record<string, SVGGElement>;
    const gira = (n: string, a: number, x: number, y: number) => el[n].setAttribute('transform', `rotate(${a.toFixed(2)} ${x} ${y})`);
    const j: Juntas = { ...POSES[alvo.current] };
    let anda = alvo.current === 'andar' ? 1 : 0, fase = 0.12, chao = 0, t = 0, antes = 0, quadro = 0, desde = 0, ultima = alvo.current;
    const desenha = () => {
      const p = alvo.current, s = Math.sin(fase * Math.PI * 2), respira = Math.sin(t * 2.1);
      const pulo = p === 'achou' ? Math.abs(Math.sin(Math.min(1, desde / 0.8) * Math.PI * 2)) * 16 : 0;
      el.tudo.setAttribute('transform', `translate(0 ${(-Math.abs(s) * 5 * anda - pulo).toFixed(2)})`);
      for (const n of ['corpoA', 'corpoB']) gira(n, j.corpo + respira * 0.5 * (1 - anda), 128, 252);
      gira('cabeca', j.cabeca + (anda * s * 1.6) + (p === 'olhar' ? Math.sin(t * 1.5) * 2.4 : p === 'escrever' ? Math.sin(t * 2.2) * 1.6 : 0), 128, 146);
      for (const [k, d] of [['1', 0], ['2', 0.5]] as const) {
        gira(`coxa${k}`, curva(fase + d, COXA) * anda + (1 - anda) * (k === '1' ? 11 : -14), 126, 252);
        gira(`canela${k}`, curva(fase + d, CANELA) * anda + (1 - anda) * (k === '1' ? -8 : 12), 126, 304);
      }
      const escreve = p === 'escrever' ? Math.sin(t * 11) * 4 + Math.sin(t * 2.4) * 6 : 0;
      const joga = p === 'enviar' ? curva(t / 2.4, [0, -58, -70, 26, 8, 0]) : 0;
      const b = j.braco + s * 5 * anda + joga, a = j.ante + escreve - joga * 0.5, m = j.mao + (p === 'olhar' ? Math.sin(t * 1.5) * -2.4 : 0) + Math.sin(fase * Math.PI * 4) * 3 * anda;
      gira('braco', b, 112, 176); gira('ante', a, 162, 176); gira('mao', m, 208, 176); gira('reto', -(b + a + m), 258, 176);
      gira('outro', j.outro + s * 24 * anda, 146, 178);
      gira('barra', -s * 4 * anda + respira * 0.8, 128, 210);
      const pisca = t % 3.4 < 0.16 ? 1 : 0, olha = Math.sin(t * 1.9);
      el.lente.setAttribute('opacity', j.lente.toFixed(2));
      el.iris.setAttribute('transform', `translate(${(olha * 6).toFixed(1)} ${(Math.sin(t * 1.1) * 2.5).toFixed(1)})`);
      el.palpebra.setAttribute('transform', `translate(0 ${pisca ? 30 : 0})`);
      el.olhos.setAttribute('transform', `translate(${p === 'olhar' ? (olha * 1.4).toFixed(1) : anda ? 1 : 0} 0) ${pisca ? 'translate(0 88) scale(1 .12)' : ''}`);
      if (rua?.current) for (const c of rua.current.querySelectorAll<HTMLElement>('[data-v]')) { const larg = c.scrollWidth / 2 || 1; c.style.transform = `translate3d(${(-((chao * Number(c.dataset.v)) % larg)).toFixed(1)}px,0,0)`; }
    };
    const parado = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (parado) { anda = 0; Object.assign(j, POSES.olhar); desenha(); return; }
    const passo = (agora: number) => {
      const dt = Math.min(0.05, antes ? (agora - antes) / 1000 : 0.016); antes = agora; t += dt;
      if (alvo.current !== ultima) { ultima = alvo.current; desde = 0; } else desde += dt;
      const k = 1 - Math.exp(-dt * 7), p = POSES[alvo.current];
      for (const n of Object.keys(j) as (keyof Juntas)[]) j[n] = mix(j[n], p[n], n === 'lente' ? 1 - Math.exp(-dt * 9) : k);
      anda = mix(anda, alvo.current === 'andar' ? 1 : 0, 1 - Math.exp(-dt * 6)); if (anda < 0.004) anda = 0;
      fase += dt * 0.95 * anda; chao += dt * 92 * anda;
      desenha();
      quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [rua]);

  const perna = (k: 1 | 2, cor: string, sapato: string) => (
    <g data-j={`coxa${k}`}><path d="M126 248V304" stroke={cor} strokeWidth="27" strokeLinecap="round" />
      <g data-j={`canela${k}`}><path d="M126 304V346" stroke={cor} strokeWidth="23" strokeLinecap="round" /><path d="M113 340h26c4 0 6 3 8 6 4 4 14 5 17 10 2 4 1 10-4 10h-44c-4 0-6-3-6-7z" fill={sapato} /><path d="M110 360h54v2c0 3-2 5-5 5h-44c-3 0-5-2-5-5z" fill="#2b160c" /></g></g>
  );
  return (
    <svg ref={raiz} viewBox="0 0 290 380" className={className} role="img" aria-label="Sherlock com a lupa" fill="none">
      <defs>
        <clipPath id="shl-lente"><circle cx="258" cy="176" r="27" /></clipPath>
        <clipPath id="shl-bone"><path d="M88 80C84 28 188 24 187 78c-30 9-70 10-99 2z" /></clipPath>
        <linearGradient id="shl-casaco" x1="0" x2="1"><stop stopColor="#0c7480" /><stop offset="1" stopColor="#13a0ad" /></linearGradient>
      </defs>
      <ellipse cx="130" cy="368" rx="62" ry="8" fill="#0f172a" opacity=".16" />
      <g data-j="tudo">
        {perna(2, '#1a2c3b', '#4a2816')}
        <g data-j="corpoA">
          <g data-j="outro"><path d="M146 180c3 20 5 36 6 50" stroke="#0a5e68" strokeWidth="26" strokeLinecap="round" /><path d="M141 233l23-2" stroke="#e2e8f0" strokeWidth="6" strokeLinecap="round" /><circle cx="153" cy="246" r="12.5" fill="#26333f" />
            {pose === 'escrever' && <g transform="rotate(58 153 246) translate(0 -8)"><rect x="130" y="250" width="50" height="64" rx="6" fill="#fff" stroke="#374151" strokeWidth="4" /><rect x="146" y="245" width="18" height="9" rx="3" fill="#94a3b8" /><path d="M139 268h32M139 280h32M139 292h20" stroke="#2563eb" strokeWidth="4" strokeLinecap="round" /></g>}</g>
          <g data-j="barra"><path d="M94 210c-6 36-16 70-28 98 20 11 42 16 66 16 22 0 40-4 54-10-4-34-10-68-20-104z" fill="#095863" /></g>
        </g>
        {perna(1, '#24405a', '#5f351d')}
        <g data-j="corpoB">
          {/* frente do casaco: abre no meio e deixa as pernas aparecerem */}
          <path d="M90 200c-4 38-14 72-26 104 16 9 34 13 52 14 6-24 10-46 12-68 8 22 16 44 30 64 10-1 20-4 28-8-6-36-14-70-22-106z" fill="url(#shl-casaco)" />
          <path d="M96 156c-10 10-14 46-8 96 24 8 54 8 80-1 4-50 0-84-10-95-18-10-44-10-62 0z" fill="url(#shl-casaco)" />
          <path d="M114 150l20 60 22-60z" fill="#f8fafc" /><path d="M128 158h13l-3 9 6 26-9 12-8-12 5-26z" fill="#1e3a5f" />
          <path d="M112 148l22 62-8 12-26-54zM157 148l-23 62 8 12 24-52z" fill="#0a6772" />
          <path d="M87 236c26 8 56 8 82 0l1 13c-28 9-56 9-84 0z" fill="#0a5e68" /><rect x="124" y="238" width="19" height="16" rx="4" fill="#e0a92e" /><rect x="129" y="242" width="9" height="8" rx="2" fill="#0a5e68" />
          <circle cx="134" cy="226" r="3.6" fill="#e0a92e" /><circle cx="131" cy="268" r="3.6" fill="#e0a92e" />

          <g data-j="cabeca">
            <path d="M118 128h26v24c-8 7-18 7-26 0z" fill="#dfa77c" />
            <path d="M94 80c-10 22-6 48 8 58 8 5 16 2 18-6l-4-50z" fill="#43291a" />
            <path d="M98 78c0-14 88-14 88 0 4 24 1 46-12 58-14 13-38 14-54 4-18-12-24-36-22-62z" fill="#f6c89e" />
            <path d="M98 74c-2 14 0 26 6 34 6-2 8-10 7-20l5-14z" fill="#43291a" />
            <ellipse cx="104" cy="108" rx="9" ry="11" fill="#f0b98b" /><path d="M101 104c4 0 6 3 5 8" stroke="#cf9364" strokeWidth="2.6" strokeLinecap="round" />
            <ellipse cx="125" cy="118" rx="8" ry="5" fill="#f4a98a" opacity=".55" /><ellipse cx="174" cy="118" rx="7" ry="5" fill="#f4a98a" opacity=".55" />
            <g data-j="olhos"><ellipse cx="137" cy="99" rx="6" ry="8.5" fill="#1f2937" /><ellipse cx="167" cy="99" rx="6" ry="8.5" fill="#1f2937" /><circle cx="139.4" cy="95.6" r="2.4" fill="#fff" /><circle cx="169.4" cy="95.6" r="2.4" fill="#fff" /></g>
            <path d={pose === 'achou' ? 'M126 80q10-9 20-3M158 77q9-6 18 3' : 'M126 85q10-7 20-1M159 84q9-5 17 1'} stroke="#43291a" strokeWidth="5" strokeLinecap="round" />
            <path d="M153 100c5 6 7 11 1 14" stroke="#cf9364" strokeWidth="3.4" strokeLinecap="round" />
            {pose === 'achou' ? <path d="M138 121c7 14 24 14 30 0z" fill="#7f2d1d" stroke="#7f2d1d" strokeWidth="3" strokeLinejoin="round" /> : <path d="M141 125c7 6 16 6 22-1" stroke="#a65a3a" strokeWidth="3.6" strokeLinecap="round" />}
            {/* chapéu de detetive */}
            <path d="M100 82c10-16 30-8 38-14 8 6 34 0 46 10l-2-22H98z" fill="#43291a" />
            <g transform="rotate(-4 138 70) translate(0 -9)">
            <path d="M104 74c-22 0-36 9-40 22 16 5 32 1 44-10z" fill="#0a5e68" />
            <path d="M92 80C88 28 186 26 186 78c-30 9-66 10-94 2z" fill="#118c98" />
            <g clipPath="url(#shl-bone)" stroke="#5cc6cf" strokeOpacity=".5" strokeWidth="3"><path d="M112 20v70M138 20v70M164 20v70M80 48h120M80 64h120" /></g>
            <path d="M91 76c30 8 64 8 95-1l1 9c-32 9-66 9-96 1z" fill="#0a5e68" />
            <path d="M150 80c24-6 48-2 58 13-18 7-42 5-58-3z" fill="#0c7480" />
            <path d="M139 36c-14-12-24-6-22 2 2 7 14 6 22-2zM139 36c12-13 24-8 22 0-1 8-13 8-22 0z" fill="#0a5e68" /><circle cx="139" cy="37" r="4.5" fill="#e0a92e" /></g>
          </g>

          <path d="M106 146c10 9 44 9 54 0l8 9c-14 12-54 12-70 0z" fill="#0a5e68" />
          <g data-j="braco">
            <path d="M112 176H162" stroke="#13a0ad" strokeWidth="28" strokeLinecap="round" />
            <g data-j="ante">
              <path d="M162 176H196" stroke="#118c98" strokeWidth="25" strokeLinecap="round" /><path d="M199 164v24" stroke="#e2e8f0" strokeWidth="6" strokeLinecap="round" />
              <g data-j="mao">
                {pose === 'escrever' ? <><path d="M208 176l34 8" stroke="#f59e0b" strokeWidth="7" strokeLinecap="round" /><path d="M241 184l8 2" stroke="#1f2937" strokeWidth="5" strokeLinecap="round" /></>
                  : pose !== 'enviar' && <path d="M206 176H232" stroke="#8a5a2b" strokeWidth="10" strokeLinecap="round" />}
                <g opacity={pose === 'escrever' || pose === 'enviar' ? 0 : 1}>
                  <circle cx="258" cy="176" r="27" fill="#dff4ff" fillOpacity=".55" />
                  <g data-j="lente" clipPath="url(#shl-lente)" opacity="0"><circle cx="258" cy="176" r="28" fill="#f9d3ae" />
                    <g data-j="reto"><ellipse cx="258" cy="177" rx="22" ry="17" fill="#fff" stroke="#8a5a3c" strokeWidth="2.5" />
                      <g data-j="iris"><circle cx="258" cy="177" r="12" fill="#1597a3" /><circle cx="258" cy="177" r="6.5" fill="#111827" /><circle cx="262.5" cy="172.5" r="3.6" fill="#fff" /></g>
                      <g data-j="palpebra"><path d="M228 110h60v48c-18-12-42-12-60 0z" fill="#f3bd8f" /></g>
                      <path d="M238 156c12-9 28-9 40 0" stroke="#43291a" strokeWidth="5" strokeLinecap="round" /></g></g>
                  <path d="M243 164a20 20 0 0 1 10-8" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".9" />
                  <circle cx="258" cy="176" r="27" stroke="#e0a92e" strokeWidth="8" /><circle cx="258" cy="176" r="30.5" stroke="#a8761a" strokeWidth="2" />
                </g>
                <circle cx="208" cy="176" r="13" fill="#26333f" /><path d="M203 169c6 0 10 3 11 8" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
              </g>
            </g>
          </g>
          {/* a capinha cobre o ombro */}
          <path d="M100 150c-16 8-22 24-20 42 18 10 40 11 58 5 2-18-4-36-14-46-8 3-16 3-24-1z" fill="#0f8f9b" /><path d="M80 191c18 10 40 11 58 5" stroke="#0a5e68" strokeWidth="3" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}
