import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served from https://kenpet11.github.io/demo-day/ : the address printed on every QR code.
export default defineConfig({
  base: '/demo-day/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: { target: 'es2020', sourcemap: false },
})
