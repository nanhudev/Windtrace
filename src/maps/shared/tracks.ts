import * as T from 'three'
import { clamp, smooth } from './terrain'

const resolution = 640
const spacing = 0.095
const span = spacing * resolution
const half = span * 0.5
const stride = 4
export class Tracks {
  private pixels = new Uint8Array(resolution * resolution * stride)
  private scratch = new Uint8Array(this.pixels.length)
  private ix = 0
  private iz = 0
  private started = false
  private previous = new T.Vector3(Infinity, 0, 0)
  private foot = 1
  readonly origin = { value: new T.Vector2() }
  readonly time = { value: 0 }
  readonly texture = new T.DataTexture(this.pixels, resolution, resolution, T.RGBAFormat)
  count = 0
  constructor(readonly lifetime: number) {
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter
    this.texture.needsUpdate = true
  }
  move(time: number, p: T.Vector3, v: T.Vector3, grounded: boolean, slide: boolean, deep: boolean) {
    this.time.value = time
    if (!this.started || Math.abs(p.x - (this.origin.value.x + half)) > 17 ||
      Math.abs(p.z - (this.origin.value.y + half)) > 17) this.recenter(p.x, p.z)
    const speed = Math.hypot(v.x, v.z), distance = slide ? 0.20 : deep ? 0.32 : 0.64
    if (!grounded || speed < 0.45 || Math.hypot(p.x - this.previous.x, p.z - this.previous.z) < distance) return
    const dx = v.x / speed, dz = v.z / speed, lateral = slide ? 0 : this.foot * 0.19
    this.foot *= -1
    this.previous.copy(p)
    this.stamp(p.x + dz * lateral, p.z - dx * lateral, dx, dz,
      slide ? 0.69 : deep ? 0.34 : 0.28, slide ? 0.43 : deep ? 0.24 : 0.18, time)
    this.count++
  }
  private recenter(x: number, z: number) {
    const nx = Math.floor((x - half) / spacing), nz = Math.floor((z - half) / spacing)
    const dx = nx - this.ix, dz = nz - this.iz
    this.scratch.fill(0)
    if (this.started && Math.abs(dx) < resolution && Math.abs(dz) < resolution) {
      const start = Math.max(0, -dx), end = Math.min(resolution, resolution - dx)
      for (let y = Math.max(0, -dz); y < Math.min(resolution, resolution - dz); y++) {
        const from = ((y + dz) * resolution + start + dx) * stride
        this.scratch.set(this.pixels.subarray(from, from + (end - start) * stride), (y * resolution + start) * stride)
      }
    }
    const previous = this.pixels
    this.pixels = this.scratch
    this.scratch = previous
    this.texture.image.data = this.pixels
    this.texture.needsUpdate = true
    this.origin.value.set(nx * spacing, nz * spacing)
    this.ix = nx
    this.iz = nz
    this.started = true
  }
  private stamp(x: number, z: number, dx: number, dz: number, length: number, width: number, time: number) {
    const u = (x - this.origin.value.x) / spacing, v = (z - this.origin.value.y) / spacing
    const r = Math.ceil(length / spacing) + 2, tick = Math.round(time * 4) % 65536
    for (let y = Math.max(0, Math.floor(v - r)); y <= Math.min(resolution - 1, v + r); y++) {
      for (let x = Math.max(0, Math.floor(u - r)); x <= Math.min(resolution - 1, u + r); x++) {
        const ax = (x + 0.5 - u) * spacing, az = (y + 0.5 - v) * spacing
        const along = (ax * dx + az * dz) / length, across = (ax * dz - az * dx) / width
        const d = Math.hypot(along, across)
        if (d > 1.18) continue
        const i = (y * resolution + x) * stride
        const depth = (1 - smooth(0.05, 0.89, d)) * (length > 0.5 ? 1 : 0.83)
        const rim = smooth(0.51, 0.86, d) * (1 - smooth(0.9, 1.18, d)) * 0.5
        const oldTick = this.pixels[i + 2] * 256 + this.pixels[i + 1]
        const age = ((tick + 65536 - oldTick) % 65536) * 0.25
        const oldFade = 1 - smooth(this.lifetime * 0.38, this.lifetime, age)
        this.pixels[i] = 255 * clamp(Math.max(depth, this.pixels[i] / 255 * oldFade))
        this.pixels[i + 1] = tick & 255
        this.pixels[i + 2] = tick >> 8
        this.pixels[i + 3] = 255 * Math.max(rim, this.pixels[i + 3] / 255 * oldFade) * (1 - depth * 0.7)
      }
    }
    this.texture.needsUpdate = true
  }
  apply(shader: { uniforms: Record<string, { value: unknown }> }) {
    shader.uniforms.uTrackTex = { value: this.texture }
    shader.uniforms.uTrackOrigin = this.origin
    shader.uniforms.uTrackTime = this.time
    shader.uniforms.uTrackInfo = { value: new T.Vector3(span, spacing / span, this.lifetime) }
  }
  dispose() { this.texture.dispose() }
}

