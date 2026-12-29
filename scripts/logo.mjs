// Desenha a logo da CVS Facility em vetor (fundo transparente) e gera os ícones do app.
// Uso: node scripts/logo.mjs   (precisa do Playwright com Chromium para os PNG)
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const LETRAS = {
  C: 'M505 359H349A84 84 0 0 0 349 527H600L567 486H364A43 43 0 0 1 364 400H537Z',
  V: 'M527 359H606L681 474L768 359H837L703 532H661Z',
  S: 'M1086 359H888A50 50 0 0 0 888 459H1012A13.5 13.5 0 0 1 1012 486H816L781 527H1032A52 52 0 0 0 1032 423H906A11.5 11.5 0 0 1 906 400H1050Z',
};
const FACILITY = [
  'M406 606V570H434M406 588H430', 'M487 606L508 569L529 606M494 594H522', 'M620 575A18 18 0 1 0 620 600', 'M677 567V606', 'M739 567V603H765', 'M822 567V606', 'M878 570H914M896 570V606', 'M965 568L984 589L1003 568M984 588V606',
];
/** claro = para fundo claro (letras escuras); escuro = para fundo escuro (letras brancas) */
export function svg({ claro = false, compacto = false, id = 'l' } = {}) {
  const tinta = claro ? ['#1B2440', '#070B18'] : ['#FFFFFF', '#E3E6EE'];
  const caixa = compacto ? '248 100 872 446' : '248 100 872 624';
  const corpo = (d, cor, a, b) => `<path d="${d}" fill="url(#${id}${a})" stroke="${cor}" stroke-width="${b}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${caixa}" role="img" aria-label="CVS Facility">
<defs>
<linearGradient id="${id}t" x1="0" y1="0" x2=".3" y2="1"><stop stop-color="${tinta[0]}"/><stop offset="1" stop-color="${tinta[1]}"/></linearGradient>
<linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#1E4BFF" stop-opacity="0"/><stop offset=".45" stop-color="#1E4BFF"/><stop offset="1" stop-color="#2F6BFF"/></linearGradient>
<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#1E4BFF"/><stop offset=".12" stop-color="#3D74FF"/><stop offset=".36" stop-color="${claro ? '#8D97B4' : '#D9DEEA'}"/><stop offset="1" stop-color="${claro ? '#8D97B4' : '#D9DEEA'}" stop-opacity="0"/></linearGradient>
<linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1FA45B"/><stop offset="1" stop-color="#0B4527"/></linearGradient>
<linearGradient id="${id}z" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2450F0"/><stop offset="1" stop-color="#0A1E8C"/></linearGradient>
<linearGradient id="${id}o" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#E8952B"/><stop offset="1" stop-color="#6E3F0A"/></linearGradient>
<linearGradient id="${id}c" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="#A3ABC6"/><stop offset="1" stop-color="#4A5270"/></linearGradient>
</defs>
<path d="M725 133C800 110 900 104 965 112C1050 123 1104 158 1104 206C1104 256 1062 300 1012 341H995C1040 300 1068 262 1068 214C1068 160 1010 126 940 118C880 112 800 116 725 133Z" fill="url(#${id}a)"/>
${compacto ? '' : `<path d="M291 541C262 590 256 640 296 676C340 716 430 722 520 712C640 698 760 660 860 617C750 660 630 690 520 698C430 704 350 690 316 650C290 619 292 580 306 541Z" fill="url(#${id}b)"/>`}
<circle cx="488" cy="245" r="29" fill="url(#${id}v)"/><circle cx="873" cy="245" r="29" fill="url(#${id}o)"/>
${corpo('M419 341A72 64 0 0 1 560 341Z', '#2FD27A', 'v', 4)}${corpo('M801 341A72 64 0 0 1 943 341Z', '#FFB347', 'o', 4)}
<circle cx="574" cy="223" r="34" fill="url(#${id}c)"/><circle cx="787" cy="223" r="34" fill="url(#${id}c)"/>
${corpo('M498 337A84 75 0 0 1 664 337Z', '#4C7DFF', 'z', 4)}${corpo('M697 337A84 75 0 0 1 863 337Z', '#4C7DFF', 'z', 4)}
<path d="M572 341A108 100 0 0 1 788 341Z" fill="${claro ? '#fff' : '#05070F'}" ${claro ? '' : 'opacity=".9"'}/>
<circle cx="680" cy="201" r="45" fill="url(#${id}t)"/><path d="M584 332A96 82 0 0 1 776 332Z" fill="url(#${id}t)"/>
${Object.values(LETRAS).map((d) => `<path d="${d}" fill="url(#${id}t)"/>`).join('')}
${compacto ? '' : `<g fill="none" stroke="${claro ? '#3A4565' : '#D5D9E4'}" stroke-width="6.5">${FACILITY.map((d) => `<path d="${d}"/>`).join('')}</g>`}
</svg>`;
}
const raiz = new URL('../public/', import.meta.url).pathname;
const { chromium } = createRequire(import.meta.url)('playwright');
for (const [nome, o] of [['logo', { claro: true, id: 'a' }], ['logo-branca', { id: 'b' }], ['simbolo', { claro: true, compacto: true, id: 'c' }], ['simbolo-branco', { compacto: true, id: 'd' }]]) writeFileSync(`${raiz}brand/${nome}.svg`, svg(o));
const b = await chromium.launch();
const p = await b.newPage();
for (const [arq, t, larg, raio] of [['icon-192', 192, 0.84, 0.22], ['icon-512', 512, 0.84, 0.22], ['icon-maskable-512', 512, 0.7, 0], ['apple-touch-icon', 180, 0.84, 0], ['favicon', 64, 0.92, 0.22]]) {
  await p.setViewportSize({ width: t, height: t });
  await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${t}px;height:${t}px;border-radius:${t * raio}px;background:radial-gradient(circle at 50% 28%,#14245E,#070B1C 62%,#04060F);display:grid;place-items:center"><div style="width:${t * larg}px;line-height:0">${svg({ compacto: true })}</div></div>`);
  await p.screenshot({ path: `${raiz}icons/${arq}.png`, omitBackground: true });
}
await b.close();
