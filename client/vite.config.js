import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The dev server stays on localhost (not exposed to the WiFi). It proxies the API and Socket.IO to the Express server,
// so the browser sees ONE origin: the SameSite=Strict session cookie works with no CORS setup.
const target = process.env.API_TARGET || 'http://127.0.0.1:5000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': target,
      '/socket.io': { target, ws: true },
    },
  },
})
