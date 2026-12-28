import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  build: {
    target: ['chrome87', 'edge88', 'firefox78', 'safari14'], // celulares antigos que já não atualizam o navegador
    chunkSizeWarningLimit: 1500,
    // sala.html: a página leve de quem entra numa reunião com o clone, sem o resto do app
    rollupOptions: { input: { index: 'index.html', sala: 'sala.html' } },
  },
  base: './',
  // o motor de fala usa o mesmo onnxruntime (só WebAssembly) das vozes
  resolve: { alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } },
  worker: { format: 'es' },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon.png', 'icons/apple-touch-icon.png', 'brand/logo-160.webp', 'brand/logo-512.webp'],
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
        navigateFallbackDenylist: [/sala\.html/],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/node_modules/**/*', '**/ilustras-*.js', '**/nuance-*.js', '**/sala-*.js', '**/sala.html'],
        importScripts: ['push-sw.js'], // notificações do Joe (public/push-sw.js)
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      }
    })
  ]
});
