import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './', // caminhos relativos: funciona na raiz (Netlify) e em subpasta (GitHub Pages)
  plugins: [react()],
  server: { port: 5180 },
})
