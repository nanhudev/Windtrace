type Extension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

export class GpuTimer {
  private readonly extension: Extension | null
  private readonly queries: (WebGLQuery | null)[]
  private readonly pending = [false, false]
  private active = -1
  readonly ms = [0, 0]

  constructor(private gl: WebGL2RenderingContext) {
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    this.queries = this.extension ? [gl.createQuery(), gl.createQuery()] : []
  }
  get supported() { return !!this.extension }
  begin(stage: 0 | 1) {
    const ext = this.extension, gl = this.gl, query = this.queries[stage]
    if (!ext || !query) return
    if (this.pending[stage]) {
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return
      this.ms[stage] = gl.getParameter(ext.GPU_DISJOINT_EXT) ? 0 : gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
    }
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    this.active = stage
  }
  end() {
    if (this.active === -1 || !this.extension) return
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT)
    this.pending[this.active] = true
    this.active = -1
  }
  dispose() {
    this.end()
    for (const query of this.queries) this.gl.deleteQuery(query)
  }
}
