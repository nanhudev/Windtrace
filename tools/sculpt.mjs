// Small authoring toolkit for reproducible, original glTF assets. Coordinates are Y-up.
import fs from 'node:fs'
import { deflateSync } from 'node:zlib'
const TAU = Math.PI * 2
export function seeded(seed) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
}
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
export const texKinds = ['linen', 'stone', 'iron', 'leather', 'bark', 'grass']
const mapCache = new Map()
export function maps(kind) {
  if (mapCache.has(kind)) return mapCache.get(kind)
  const n = kind === 'linen' ? 256 : 128,
    noise = seeded(505 + texKinds.indexOf(kind) * 77),
    h = new Float32Array(n * n)
  const valueField = (cells) => {
    const v = Array.from({ length: cells * cells }, () => noise() - 0.5)
    return (x, y) => {
      const fx = (x * cells) / n,
        fy = (y * cells) / n,
        ix = Math.floor(fx),
        iy = Math.floor(fy),
        u = fx - ix,
        w = fy - iy,
        sm = (t) => t * t * (3 - 2 * t),
        at = (a, b) => v[((b + cells) % cells) * cells + ((a + cells) % cells)],
        a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sm(u),
        b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sm(u)
      return a + (b - a) * sm(w)
    }
  }
  const low = valueField(5),
    med = valueField(13),
    fine = valueField(37)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const w = Math.sin(((TAU * x) / n) * 8 + Math.sin(((TAU * y) / n) * 2)),
        f = Math.sin(((TAU * y) / n) * 7 + Math.sin(((TAU * x) / n) * 3))
      const grain = noise() - 0.5
      h[y * n + x] =
        kind === 'linen'
          ? 0.034 * Math.sin((TAU * (x + y * 2)) / 8) +
            0.022 * Math.cos((TAU * (y * 2 - x)) / 8) +
            0.024 * w + 0.035 * low(x, y) + 0.019 * grain
          : kind === 'iron'
            ? 0.036 * Math.sin(((x + y) * Math.PI) / 2) + 0.025 * grain
            : kind === 'bark'
              ? 0.27 * w +
                0.12 * Math.sin(((TAU * x) / n) * 23 + 3 * f) +
                0.055 * grain
              : kind === 'grass'
                ? 0.027 * w + 0.022 * f + 0.055 * grain
                : 0.22 * low(x, y) +
                  0.15 * med(x, y) +
                  0.1 * fine(x, y) +
                  0.065 * grain
    }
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
export function quat(x, y, z) {
  const a = Math.cos(x / 2),
    b = Math.sin(x / 2),
    c = Math.cos(y / 2),
    d = Math.sin(y / 2),
    e = Math.cos(z / 2),
    f = Math.sin(z / 2)
  return [
    b * c * e + a * d * f,
    a * d * e - b * c * f,
    a * c * f + b * d * e,
    a * c * e - b * d * f,
  ]
}
function linear(hex) {
  hex = hex.replace(/^#/, '')
  return [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
}
export class Model {
  constructor() {
    this.doc = {
      asset: { version: '2.0', generator: 'Windtrace sculpt workshop' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [],
      meshes: [],
      materials: [],
      accessors: [],
      bufferViews: [],
      buffers: [{ byteLength: 0 }],
      images: [],
      textures: [],
      animations: [],
      samplers: [
        { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
      ],
    }
    this.buff = []
    this.size = 0
    this.tex = {}
    this.geo = new Map()
    this.meshInstances = []
    this.node('Root')
  }
  node(name, parent = -1, t = [0, 0, 0]) {
    const i = this.doc.nodes.length
    this.doc.nodes.push({ name, translation: t, children: [] })
    if (parent >= 0) this.doc.nodes[parent].children.push(i)
    return i
  }
  meshInstance(name, parent, source, translation) {
    const node = this.node(name, parent, translation)
    this.meshInstances.push([node, source])
    return node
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
  tri(node, mat, a, b, c, brightness = 1, uv) {
    const key = node + '/' + mat
    if (!this.geo.has(key))
      this.geo.set(key, { node, mat, p: [], n: [], uv: [], col: [] })
    const g = this.geo.get(key)
    const ab = b.map((v, i) => v - a[i]),
      ac = c.map((v, i) => v - a[i])
    let normal = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ],
      len = Math.hypot(...normal)
    if (len < 1e-8) return
    normal = normal.map((v) => v / len)
    const first = g.p.length / 3
    g.indices?.push(first, first + 1, first + 2)
    for (const [i, v] of [a, b, c].entries()) {
      g.p.push(...v)
      g.n.push(...normal)
      const axis = normal.map(Math.abs)
      if (uv) g.uv.push(...uv[i])
      else if (axis[1] > axis[0] && axis[1] > axis[2])
        g.uv.push(v[0] * 1.5, v[2] * 1.5)
      else if (axis[0] > axis[2]) g.uv.push(v[2] * 1.5, v[1] * 1.5)
      else g.uv.push(v[0] * 1.5, v[1] * 1.5)
      g.col.push(brightness, brightness, brightness)
    }
  }
  quad(n, m, a, b, c, d, v = 1) {
    this.tri(n, m, a, b, c, v)
    this.tri(n, m, a, c, d, v)
  }
  // Each ring is [height, x radius, z radius, x offset, z offset]. The optional warp sculpts the silhouette.
  loft(node, mat, rings, sides = 9, warp = null, capEnds = true) {
    const all = rings.map(([y, rx, rz, ox = 0, oz = 0], j) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (TAU * i) / sides
        const p = [ox + rx * Math.sin(a), y, oz + rz * Math.cos(a)]
        return warp ? warp(p, i, j, a) : p
      }),
    )
    this.bridge(node, mat, all, capEnds)
  }
  bridge(node, mat, all, capEnds = true) {
    const n = all[0].length
    for (let j = 0; j < all.length - 1; j++)
      for (let i = 0; i < n; i++) {
        let k = (i + 1) % n
        this.quad(
          node,
          mat,
          all[j][i],
          all[j][k],
          all[j + 1][k],
          all[j + 1][i],
          0.91 + 0.09 * (0.5 + 0.5 * Math.sin(i * 14 + j * 3)),
        )
      }
    if (!capEnds) return
    for (let i = 1; i < n - 1; i++) {
      this.tri(node, mat, all[0][0], all[0][i + 1], all[0][i])
      const last = all.at(-1)
      this.tri(node, mat, last[0], last[i], last[i + 1])
    }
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
