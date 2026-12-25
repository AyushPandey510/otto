import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const apiClient = fileURLToPath(new URL('../../packages/api-client/src/index.ts', import.meta.url))

export default defineConfig({
  plugins: [
    react(),
    // Writes dist/sw.js (replacing the do-nothing public/sw.js used in dev): the app's own files are
    // stored on the device so it opens offline. API answers are never stored, they are private.
    VitePWA({
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: false, // main.tsx registers it
      manifest: false,       // public/manifest.webmanifest
      workbox: {
        globPatterns: ['**/*.{html,js,css,woff2,svg,webmanifest}', 'icon-192.png'],
        globIgnores: ['sw.js', '**/*hebrew*'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: { alias: { '@linkvault/api-client': apiClient } },
  server: {
    port: 5173,
    fs: { allow: ['../..'] },
    // In dev the React app talks to the API through this proxy (same origin, no CORS).
    // LINKVAULT_API can also be a deployed API, e.g. the stack's ApiUrl output.
    proxy: {
      '/api': { target: process.env.LINKVAULT_API ?? 'http://localhost:8000', changeOrigin: true, secure: true },
    },
  },
})
