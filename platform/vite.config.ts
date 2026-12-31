import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
  },
  server: {
    host: '127.0.0.1',
    port: 5178,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:4001',
      '/health': 'http://127.0.0.1:4001',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})