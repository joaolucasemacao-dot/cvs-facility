import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { writeFileSync, mkdirSync } from 'node:fs';
import { logoSvg } from './logo.mjs';
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/favicon.svg', logoSvg({ size: 64 }));
const browser = await chromium.launch();
const page = await browser.newPage();
const jobs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['apple-touch-icon.png', 180, { rounded: false }],
  ['icon-maskable-512.png', 512, { rounded: false, padding: 70 }],
];
for (const [name, size, opts] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${logoSvg({ size, ...opts })}</body></html>`);
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('ícones gerados');
