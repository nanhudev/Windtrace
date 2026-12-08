self.onmessage = async (event: MessageEvent<string>) => {
  try {
    const response = await fetch(event.data)
    if (!response.ok) throw new Error('WASM download failed')
    const type = response.headers.get('content-type')?.split(';')[0]
    const module = type === 'application/wasm' && WebAssembly.compileStreaming
      ? await WebAssembly.compileStreaming(response)
      : await WebAssembly.compile(await response.arrayBuffer())
    self.postMessage({ module, timing: performance.getEntriesByName(event.data, 'resource')[0]?.toJSON() })
  } catch {
    self.postMessage(null)
  }
}
