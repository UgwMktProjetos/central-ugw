import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './', // caminhos relativos: funciona na raiz (Netlify) e em subpasta (GitHub Pages)
  plugins: [react()],
  // número de cada publicação: muda o código a cada build, então a Central avisa "versão nova"
  // e o Swipe (public/swipe) abre sempre a versão publicada, sem ficar preso no cache do navegador
  define: { __BUILD__: JSON.stringify(String(Date.now())) },
  server: { port: 5180 },
})
