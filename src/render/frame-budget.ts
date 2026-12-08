export class FrameBudget {
  private window = new Uint16Array(30)
  private counts = new Uint8Array(501)
  private index = 0
  private count = 0
  private sum = 0
  private hot = 0
  private cool = 0
  private settle = 0
  scale = 1
  p95 = 0
  get fps() { return this.count ? 2000 * this.count / this.sum : 0 }

  sample(ms: number, adaptive: boolean) {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 1000) return false
    const bin = Math.min(this.counts.length - 1, Math.max(1, Math.round(ms * 2)))
    if (this.count === this.window.length) {
      const old = this.window[this.index]
      this.counts[old]--
      this.sum -= old
    } else this.count++
    this.window[this.index] = bin
    this.index = (this.index + 1) % this.window.length
    this.counts[bin]++
    this.sum += bin
    const rank = Math.ceil(this.count * .95)
    let i = 0, seen = 0
    while (seen < rank) seen += this.counts[++i]
    this.p95 = i * .5
    if (!adaptive) {
      this.hot = this.cool = this.settle = 0
      return false
    }
    if (this.settle > 0) {
      this.settle--
      return false
    }
    if (this.count < 15) return false
    this.hot = this.p95 > 13.5 ? this.hot + 1 : 0
    this.cool = this.p95 < 10.5 ? this.cool + 1 : 0
    if (this.hot < 15 && this.cool < 120) return false
    const next = Math.min(1, Math.max(.65, Math.round((this.scale + (this.hot >= 15 ? -.1 : .05)) * 100) / 100))
    this.hot = this.cool = 0
    if (this.scale === next) return false
    this.scale = next
    // Measure only at the new scale before applying another change.
    this.settle = this.window.length - 1
    return true
  }

  reset() {
    this.counts.fill(0)
    this.count = this.index = this.sum = this.hot = this.cool = this.settle = this.p95 = 0
  }
}
