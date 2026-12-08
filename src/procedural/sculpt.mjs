const TAU = Math.PI * 2
export function seeded(seed) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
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
export class Sculpt {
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
}
