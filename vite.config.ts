import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** iOS 15 a 16.3 não conhece (?<= e (?<! : um só deles deixaria o app inteiro em branco. Cada um passa pelo tradutor (public/antigo.js). */
const iphoneAntigo = (): Plugin => ({
  name: 'iphone-antigo', enforce: 'post',
  renderChunk(code) {
    if (!/\(\?<[=!]/.test(code)) return null;
    const trocas: [number, number, string][] = [];
    const anda = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(anda); return; }
      const x = n as { type?: string; regex?: { pattern: string; flags: string }; start: number; end: number };
      if (x.type === 'Literal' && x.regex) { if (/\(\?<[=!]/.test(x.regex.pattern)) { const a = `${JSON.stringify(x.regex.pattern)},${JSON.stringify(x.regex.flags)}`; trocas.push([x.start, x.end, `(globalThis.__rx?globalThis.__rx(${a}):new RegExp(${a}))`]); } return; }
      // a montagem também escreve RegExp("(?<=…)"): troca só quem cria
      const c = x as unknown as { callee?: { type: string; name?: string; end: number }; arguments?: { start: number; end: number }[] };
      if ((x.type === 'NewExpression' || x.type === 'CallExpression') && c.callee?.type === 'Identifier' && c.callee.name === 'RegExp' && c.arguments?.[0] && /\(\?<[=!]/.test(code.slice(c.arguments[0].start, c.arguments[0].end))) trocas.push([x.start, c.callee.end, '(globalThis.__rx||RegExp)']);
      for (const k in x) if (k !== 'start' && k !== 'end') anda((x as unknown as Record<string, unknown>)[k]);
    };
    anda(this.parse(code));
    for (const [de, ate, por] of trocas.sort((a, b) => b[0] - a[0])) code = code.slice(0, de) + por + code.slice(ate);
    return { code, map: null };
  },
});

export default defineConfig({
  build: { chunkSizeWarningLimit: 1500, target: ['chrome87', 'safari15', 'firefox90', 'edge88'], cssTarget: ['chrome87', 'safari15'] },
  base: './',
  // o motor de fala usa o mesmo onnxruntime (só WebAssembly) das vozes
  resolve: { alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } },
  worker: { format: 'es', plugins: () => [iphoneAntigo()] },
  plugins: [
    react(), iphoneAntigo(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon.png', 'icons/abrir.webp', 'icons/apple-touch-icon.png', 'brand/*.svg', 'agents/sherlock-corpo.webp', 'sherlock/parado-olhar.webp'],
      manifest: {
        name: 'CVS Facility',
        short_name: 'CVS Facility',
        description: 'Sua empresa administrada por uma equipe de agentes de IA.',
        lang: 'pt-BR',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#FFFFFF',
        theme_color: '#FFFFFF',
        categories: ['business', 'productivity', 'finance'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/node_modules/**/*', '**/ilustras-*.js', 'fontes/**'],
        navigateFallbackDenylist: [/\/api\//, /\/s\//, /\/(loja|privacidade|termos|exclusao-de-dados)([/?#]|$)/], // a volta do "Entrar com o Google" é do servidor
        importScripts: ['push-sw.js'], // notificações do Joe (public/push-sw.js)
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      }
    })
  ]
});
