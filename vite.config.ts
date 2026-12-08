import { defineConfig } from 'vite'
import { qaCapture } from './tools/qa-plugin.mjs'
export default defineConfig({
  base: './',
  plugins: [qaCapture()],
  server: { host: '127.0.0.1', port: 4187, strictPort: true },
  preview: { host: '127.0.0.1', port: 4187, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4600,
    rollupOptions: {
      output: {
        manualChunks: {
          physics: ['@dimforge/rapier3d-compat'],
          three: ['three'],
        },
      },
    },
  },
})
