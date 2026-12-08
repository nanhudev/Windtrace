export async function streamingModule(url: URL): Promise<URL | WebAssembly.Module> {
  if (typeof Worker === 'undefined') return url
  try {
    const worker = new Worker(new URL('./rapier-compile.worker.ts', import.meta.url), { type: 'module' })
    return await new Promise(resolve => {
      const done = (source: URL | WebAssembly.Module) => {
        clearTimeout(timeout)
        worker.terminate()
        resolve(source)
      }
      const timeout = setTimeout(() => done(url), 15000)
      worker.onmessage = ({ data }) => {
        if (data?.timing) performance.mark('windtrace:wasm-resource', { detail: data.timing })
        done(data?.module instanceof WebAssembly.Module ? data.module : url)
      }
      worker.onerror = event => { event.preventDefault(); done(url) }
      try { worker.postMessage(url.href) } catch { done(url) }
    })
  } catch {
    return url
  }
}
