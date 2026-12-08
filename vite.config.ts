import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build, defineConfig, type Plugin, type ResolvedConfig } from 'vite'
import { qaCapture } from './tools/qa-plugin.mjs'
const actors=createHash('sha256')
for(const name of ['traveler','roamer','guardian','duelist','beast'])
  actors.update(readFileSync(new URL('./public/assets/'+name+'.glb',import.meta.url)))
function mapPreview(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'windtrace-map-preview',
    configResolved(resolved) { config = resolved },
    transformIndexHtml: {
      order: 'pre',
      handler(_html, ctx) {
        if (resolve(ctx.filename) !== resolve(config.root, 'index.html')) return
        return [{
          tag: 'script', injectTo: 'head-prepend',
          children: "(()=>{const m=new URLSearchParams(location.search).get('__map_lab');if(m==='shrine'||m==='desert'||m==='snow')location.replace('./map-preview.html?__map_lab='+m)})()",
        }]
      },
    },
    async closeBundle() {
      if (config.command !== 'build') return
      // Build a separate graph so preview-only Three exports and assets stay out of the public entry.
      await build({
        configFile: false,
        root: config.root,
        mode: config.mode,
        base: './',
        publicDir: false,
        build: {
          target: 'es2022',
          outDir: resolve(config.root, config.build.outDir),
          assetsDir: 'map-lab-assets',
          emptyOutDir: false,
          chunkSizeWarningLimit: 4600,
          rollupOptions: {
            input: resolve(config.root, 'map-preview.html'),
            output: { manualChunks: { physics: ['@dimforge/rapier3d-compat'], three: ['three'] } },
          },
        },
      })
    },
  }
}
export default defineConfig({
  define:{'import.meta.env.VITE_ACTOR_STAMP':JSON.stringify(actors.digest('hex').slice(0,12))},
  base: './',
  plugins: [qaCapture(), mapPreview()],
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
