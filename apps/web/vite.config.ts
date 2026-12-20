import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiClient = fileURLToPath(new URL('../../packages/api-client/src/index.ts', import.meta.url))

export default defineConfig({
  plugins: [react()],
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
