import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    // Forward API requests to the Express backend.
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
    },
    // Allow supported HTTPS tunnel domains for phone testing.
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok.app', '.loca.lt'],
  },
  test: {
    // Engine and state logic are plain TypeScript, so no browser environment is needed.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
