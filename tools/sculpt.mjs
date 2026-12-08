// Small authoring toolkit for reproducible, original glTF assets. Coordinates are Y-up.
import fs from 'node:fs'
import { deflateSync } from 'node:zlib'
import { Sculpt, quat, seeded } from '../src/procedural/sculpt.mjs'
import { legacyHeight, texKinds } from '../src/procedural/recipes.mjs'
export { quat, seeded, texKinds }
const crc = (bytes) => {
  let c = -1
  for (const b of bytes) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ -1) >>> 0
}
export function png(w, h, fn) {
  const chunk = (type, data) => {
    const tag = Buffer.from(type),
      len = Buffer.alloc(4),
      sum = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc(Buffer.concat([tag, data])))
    return Buffer.concat([len, tag, data, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head[8] = 8
  head[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      raw.set(
        fn(x, y).map((n) => Math.round(Math.max(0, Math.min(255, n)))),
        y * (w * 3 + 1) + 1 + x * 3,
      )
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const mapCache = new Map()
export function maps(kind) {
  if (mapCache.has(kind)) return mapCache.get(kind)
  const { size: n, heights: h } = legacyHeight(kind)
  const v = (x, y) => h[((y + n) % n) * n + ((x + n) % n)]
  const out = {
    base: png(n, n, (x, y) => {
      let t = v(x, y),
        b =
          (kind === 'linen' ? 243 : 239) +
          t * (kind === 'linen' ? 17 : kind === 'grass' ? 20 : 39)
      return [b + 2, b, b - 3]
    }),
    normal: png(n, n, (x, y) => {
      const dx = (v(x - 1, y) - v(x + 1, y)) * 0.85,
        dy = (v(x, y - 1) - v(x, y + 1)) * 0.85,
        len = Math.hypot(dx, dy, 1)
      return [128 + (dx / len) * 125, 128 + (dy / len) * 125, 128 + 125 / len]
    }),
    orm: png(n, n, (x, y) => [234 + v(x, y) * 54, 221 + v(x, y) * 78, 255]),
  }
  mapCache.set(kind, out)
  return out
}
function linear(hex) {
  hex = hex.replace(/^#/, '')
  return [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
}
export class Model extends Sculpt {
  constructor() {
    super()
    this.buff = []
    this.size = 0
  }
  buffer(bytes) {
    const id = this.doc.bufferViews.length
    this.doc.bufferViews.push({
      buffer: 0,
      byteOffset: this.size,
      byteLength: bytes.length,
    })
    const pad = (4 - (bytes.length % 4)) % 4
    this.buff.push(bytes, Buffer.alloc(pad))
    this.size += bytes.length + pad
    return id
  }
  acc(vals, type, mm = false) {
    const sz = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type],
      arr = Float32Array.from(vals),
      a = {
        bufferView: this.buffer(Buffer.from(arr.buffer)),
        componentType: 5126,
        count: arr.length / sz,
        type,
      }
    if (mm) {
      a.min = Array(sz).fill(Infinity)
      a.max = Array(sz).fill(-Infinity)
      for (let i = 0; i < arr.length; i++) {
        const j = i % sz
        a.min[j] = Math.min(a.min[j], arr[i])
        a.max[j] = Math.max(a.max[j], arr[i])
      }
    }
    this.doc.accessors.push(a)
    return this.doc.accessors.length - 1
  }
  material(name, hex, kind = 'linen', rough = 0.88, metal = 0, textures) {
    if (!this.tex[kind]) {
      const ims = textures ?? maps(kind)
      this.tex[kind] = {}
      for (const [k, bytes] of Object.entries(ims)) {
        const i = this.doc.images.length
        this.doc.images.push({
          bufferView: this.buffer(bytes),
          mimeType: 'image/png',
          name: kind + k,
        })
        this.doc.textures.push({ sampler: 0, source: i })
        this.tex[kind][k] = i
      }
    }
    const t = this.tex[kind],
      id = this.doc.materials.length
    this.doc.materials.push({
      name,
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [...linear(hex), 1],
        baseColorTexture: { index: t.base },
        metallicFactor: metal,
        roughnessFactor: rough,
        metallicRoughnessTexture: { index: t.orm },
      },
      normalTexture: { index: t.normal, scale: kind === 'iron' ? 0.26 : 0.62 },
      occlusionTexture: { index: t.orm, strength: 0.65 },
    })
    return id
  }
  clip(name, duration, channels) {
    const samplers = [],
      out = []
    for (const [node, frames, path = 'rotation'] of channels) {
      const times = frames.map((f) => f[0] * duration),
        values = frames.flatMap((f) =>
          path === 'rotation' ? quat(...f.slice(1)) : f.slice(1),
        )
      const s = samplers.length
      samplers.push({
        input: this.acc(times, 'SCALAR', true),
        output: this.acc(values, path === 'rotation' ? 'VEC4' : 'VEC3'),
        interpolation: 'LINEAR',
      })
      out.push({ sampler: s, target: { node, path } })
    }
    this.doc.animations.push({ name, samplers, channels: out })
  }
  indexAccessor(indices) {
    const values=Uint16Array.from(indices)
    if(indices.some(i=>i>65535)) throw Error('Index exceeds 16-bit mesh')
    const id=this.doc.accessors.length
    this.doc.accessors.push({bufferView:this.buffer(Buffer.from(values.buffer)),componentType:5123,count:values.length,type:'SCALAR'})
    return id
  }
  save(path) {
    const by = new Map()
    for (const g of this.geo.values()) {
      const p = {
        attributes: {
          POSITION: this.acc(g.p, 'VEC3', true),
          NORMAL: this.acc(g.n, 'VEC3'),
          TEXCOORD_0: this.acc(g.uv, 'VEC2'),
          COLOR_0: this.acc(g.col, 'VEC3'),
        },
        material: g.mat,
        ...(g.indices ? {indices:this.indexAccessor(g.indices)} : {}),
      }
      if (!by.has(g.node)) by.set(g.node, [])
      by.get(g.node).push(p)
    }
    for (const [n, primitives] of by) {
      this.doc.nodes[n].mesh = this.doc.meshes.length
      this.doc.meshes.push({ name: this.doc.nodes[n].name, primitives })
    }
    for (const [node, source] of this.meshInstances) this.doc.nodes[node].mesh = this.doc.nodes[source].mesh
    for (const n of this.doc.nodes) if (!n.children.length) delete n.children
    if (!this.doc.animations.length) delete this.doc.animations
    this.doc.buffers[0].byteLength = this.size
    let str = JSON.stringify(this.doc)
    const js = Buffer.from(
      str + ' '.repeat((4 - (Buffer.byteLength(str) % 4)) % 4),
    )
    const h = Buffer.alloc(20)
    h.writeUInt32LE(0x46546c67)
    h.writeUInt32LE(2, 4)
    h.writeUInt32LE(28 + js.length + this.size, 8)
    h.writeUInt32LE(js.length, 12)
    h.write('JSON', 16)
    const bh = Buffer.alloc(8)
    bh.writeUInt32LE(this.size)
    bh.write('BIN\0', 4)
    fs.writeFileSync(path, Buffer.concat([h, js, bh, ...this.buff]))
  }
}
