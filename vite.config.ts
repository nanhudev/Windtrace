import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build, defineConfig, type Plugin, type ResolvedConfig } from 'vite'
import { qaCapture } from './tools/qa-plugin.mjs'
function streamRapier(root: string): Plugin {
  return {
    name: 'windtrace-stream-rapier',
    apply: 'build',
    resolveId(id) {
      if (id === 'windtrace:stream-rapier') return resolve(root, 'src/core/rapier-stream.ts')
    },
    transform(code, id) {
      if (!id.replaceAll('\\', '/').endsWith('/@dimforge/rapier3d-compat/dist/rapier.mjs')) return
      const inline = /\{module_or_path:[\w$]+\.toByteArray\("(AGFzbQ[A-Za-z0-9+/=]+)"\)\.buffer\}/
      const wasm = inline.exec(code)
      if (!wasm) throw new Error('Rapier WASM layout changed; update the streaming adapter')
      const ref = this.emitFile({ type: 'asset', name: 'rapier.wasm', source: Buffer.from(wasm[1], 'base64') })
      return "import { streamingModule } from 'windtrace:stream-rapier';\n" +
        code.replace(wasm[0], '{module_or_path:yield streamingModule(new URL(import.meta.ROLLUP_FILE_URL_' + ref + '))}')
    },
  }
}
function fontAssets(): Plugin {
  return {
    name: 'windtrace-font-assets',
    apply: 'build',
    buildStart() {
      this.emitFile({ type: 'asset', fileName: 'LICENSE', source: readFileSync(new URL('./LICENSE', import.meta.url)) })
      for (const name of ['windtrace-cjk.woff2', 'OFL.txt']) {
        const fileName = 'fonts/' + name
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./public/' + fileName, import.meta.url)) })
      }
    },
  }
}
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
          children: "(()=>{const p=new URLSearchParams(location.search),m=p.get('__map_lab');if(m==='shrine'||m==='desert'||m==='snow')location.replace((p.get('runtime')==='game'?'./map-game.html':'./map-preview.html')+'?__map_lab='+m)})()",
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
        publicDir: config.publicDir,
        plugins: [streamRapier(config.root)],
        build: {
          target: 'es2022',
          outDir: resolve(config.root, config.build.outDir),
          assetsDir: 'map-lab-assets',
          copyPublicDir: false,
          emptyOutDir: false,
          chunkSizeWarningLimit: 4600,
          rollupOptions: {
            input: ['map-preview.html', 'map-game.html'].map(page => resolve(config.root, page)),
            output: { assetFileNames: asset => asset.names.includes('rapier.wasm')
              ? 'assets/[name]-[hash][extname]' : 'map-lab-assets/[name]-[hash][extname]', manualChunks: { physics: ['@dimforge/rapier3d-compat'], three: ['three'] } },
          },
        },
      })
    },
  }
}
export default defineConfig({
  base: './',
  plugins: [qaCapture(), streamRapier(process.cwd()), fontAssets(), mapPreview()],
  server: { host: '127.0.0.1', port: 4187, strictPort: true },
  preview: { host: '127.0.0.1', port: 4187, strictPort: true },
  build: {
    copyPublicDir: false,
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
