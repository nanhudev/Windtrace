import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { qaCapture } from './tools/qa-plugin.mjs'
const actors=createHash('sha256')
for(const name of ['traveler','roamer','guardian','duelist','beast'])
  actors.update(readFileSync(new URL('./public/assets/'+name+'.glb',import.meta.url)))
export default defineConfig({
  define:{'import.meta.env.VITE_ACTOR_STAMP':JSON.stringify(actors.digest('hex').slice(0,12))},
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
