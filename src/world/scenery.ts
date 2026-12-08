import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canopy } from '../render/daylight'
import { rng } from '../core/config'
import type { Physics } from '../core/physics'
import { weatheredStone } from './stone'
import { height, roadCenter, towerSite, track, type GroundContact } from './terrain'
type P = [number, number, number]
type UV = [number, number]
type Batch = { p: number[]; uv: number[]; col: number[] }
export function surface(kind: string, roughness: number, metalness = 0) {
  const load = (s: string) => {
      const t = new T.TextureLoader().load(
        import.meta.env.BASE_URL + 'assets/' + kind + '-' + s + '.png',
      )
      t.wrapS = t.wrapT = kind === 'meadow-blade' || kind === 'meadow-petal'
        ? T.ClampToEdgeWrapping
        : T.RepeatWrapping
      t.anisotropy = 4
      return t
    },
    map = load('base'),
    orm = load('orm')
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshStandardMaterial({
    map,
    normalMap: load('normal'),
    normalScale: new T.Vector2(0.44, 0.44),
    roughnessMap: orm,
    metalnessMap: orm,
    aoMap: orm,
    roughness,
    metalness,
    vertexColors: true,
    side: T.DoubleSide,
  })
}
const A = new T.Vector3(),
  B = new T.Vector3(),
  C = new T.Vector3(),
  N = new T.Vector3()
// Keep the silhouettes and facet colours, but round the light across adjoining bark,
// foliage and chipped stone. Sharp masonry edges have distinct smoothing groups.
function softenSurface(g:T.BufferGeometry,kind:string){
  if(kind!=='stone'&&kind!=='bark'&&kind!=='leaves')return
  const normal=g.getAttribute('normal') as T.BufferAttribute,pos=g.getAttribute('position')
  const source=Float32Array.from(normal.array),groups=new Map<string,number[]>()
  for(let i=0;i<pos.count;i++){
    const key=Math.round(pos.getX(i)*1000)+','+Math.round(pos.getY(i)*1000)+','+Math.round(pos.getZ(i)*1000)
    const indices=groups.get(key)
    if(indices)indices.push(i);else groups.set(key,[i])
  }
  const crease=kind==='bark'?.28:kind==='leaves'?.32:.64
  const amount=kind==='bark'?.76:kind==='leaves'?.48:.42
  for(const indices of groups.values())for(const i of indices){
    A.fromArray(source,i*3);B.set(0,0,0)
    for(const j of indices){C.fromArray(source,j*3);if(A.dot(C)>crease)B.add(C)}
    A.lerp(B.normalize(),amount).normalize()
    normal.setXYZ(i,A.x,A.y,A.z)
  }
}

export class Sculpt {
  b = new Map<string, Batch>()
  rand = rng(5160031)
  mats: Record<string, T.Material>
  private textile?: T.MeshStandardMaterial
  cloth: { m: T.Mesh; phase: number }[] = []
  private clothMesh?: T.Mesh
  readonly contacts: GroundContact[] = []
  constructor(
    public scene: T.Scene,
    public physics: Physics,
  ) {
    const bark = surface('meadow-bark', 0.99)
    bark.normalScale.set(0.76, 0.76)
    const leaves = surface('meadow-leaf', 0.97)
    leaves.normalScale.set(0.32, 0.32)
    this.mats = {
      stone: weatheredStone(),
      bark,
      leaves,
      metal: surface('iron', 0.51, 0.55),
    }
  }
  tri(k: string, a: P, b: P, c: P, hex: string | T.Color, shade = 1, uv?: [UV, UV, UV]) {
    let q = this.b.get(k)
    if (!q) {
      q = { p: [], uv: [], col: [] }
      this.b.set(k, q)
    }
    const color = typeof hex === 'string' ? new T.Color(hex) : hex
    if (!uv) {
      A.fromArray(a)
      B.fromArray(b)
      C.fromArray(c)
      N.subVectors(B, A).cross(C.sub(A)).normalize()
    }
    const points = [a, b, c]
    for (let i = 0; i < points.length; i++) {
      const v = points[i]
      q.p.push(...v)
      q.col.push(color.r * shade, color.g * shade, color.b * shade)
      if (uv) q.uv.push(...uv[i])
      else if (Math.abs(N.y) > 0.65) q.uv.push(v[0] * 0.48, v[2] * 0.48)
      else
        q.uv.push(
          (Math.abs(N.x) > Math.abs(N.z) ? v[2] : v[0]) * 0.62,
          v[1] * 0.62,
        )
    }
  }
  quad(k: string, a: P, b: P, c: P, d: P, col: string | T.Color, v = 1, uv?: [UV, UV, UV, UV]) {
    this.tri(k, a, b, c, col, v, uv && [uv[0], uv[1], uv[2]])
    this.tri(k, a, c, d, col, v, uv && [uv[0], uv[2], uv[3]])
  }
  flush() {
    for (const [k, b] of this.b) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
      g.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      g.computeVertexNormals()
      softenSurface(g, k)
      g.computeBoundingSphere()
      const mesh = new T.Mesh(g, this.mats[k])
      mesh.name = k
      mesh.castShadow = mesh.receiveShadow = true
      this.scene.add(mesh)
    }
    this.b.clear()
  }
  // Variable-radius, crooked polygonal branches. The ring orientation tracks the local branch tangent.
  branch(points: P[], radii: number[], col: string, mat = 'bark', n = 7) {
    let last: P[] = []
    let distance = 0
    const repeats = Math.max(1, Math.round(radii[0] * 3.7))
    const rand = this.rand
    for (let j = 0; j < points.length; j++) {
      const p = points[j],
        d = new T.Vector3()
          .fromArray(points[Math.min(j + 1, points.length - 1)])
          .sub(new T.Vector3().fromArray(points[Math.max(0, j - 1)]))
          .normalize()
      const u = new T.Vector3()
          .crossVectors(
            d,
            Math.abs(d.z) > 0.93
              ? new T.Vector3(1, 0, 0)
              : new T.Vector3(0, 0, 1),
          )
          .normalize(),
        v = new T.Vector3().crossVectors(d, u)
      const ring: P[] = []
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.12,
          r = radii[j] * (0.94 + 0.12 * rand())
        ring.push([
          p[0] + r * (u.x * Math.cos(a) + v.x * Math.sin(a)),
          p[1] + r * (u.y * Math.cos(a) + v.y * Math.sin(a)),
          p[2] + r * (u.z * Math.cos(a) + v.z * Math.sin(a)),
        ])
      }
      if (j) {
        const previousV = distance * 0.57
        A.fromArray(p)
        B.fromArray(points[j - 1])
        distance += A.distanceTo(B)
        const v = distance * 0.57
        for (let i = 0; i < n; i++) {
          const u = i * repeats / n
          const nextU = (i + 1) * repeats / n
          this.quad(
            mat,
            last[i],
            last[(i + 1) % n],
            ring[(i + 1) % n],
            ring[i],
            col,
            0.83 + rand() * 0.2,
            mat === 'bark' ? [[u, previousV], [nextU, previousV], [nextU, v], [u, v]] : undefined,
          )
        }
      }
      last = ring
    }
    for (let i = 1; i < n - 1; i++)
      this.tri(mat, last[0], last[i], last[i + 1], col)
  }
  block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    col: string,
    chip = 0.13,
  ) {
    const bevel = Math.min(w, d, h) * chip,
      cs = Math.cos(yaw),
      sn = Math.sin(yaw)
    const cv = (a: number, b: number, c: number): P => [
        x + a * cs + c * sn,
        y + b,
        z - a * sn + c * cs,
      ],
      pts = (mul: number, yy: number) =>
        [
          [-w / 2 + bevel, -d / 2],
          [w / 2 - bevel, -d / 2],
          [w / 2, -d / 2 + bevel],
          [w / 2, d / 2 - bevel],
          [w / 2 - bevel, d / 2],
          [-w / 2 + bevel, d / 2],
          [-w / 2, d / 2 - bevel],
          [-w / 2, -d / 2 + bevel],
        ].map(([a, b]) => cv(a * mul, yy, b * mul))
    const rings = [pts(0.93, 0), pts(1, bevel), pts(1, h - bevel), pts(0.9, h)]
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 8; i++)
        this.quad(
          'stone',
          rings[j][i],
          rings[j + 1][i],
          rings[j + 1][(i + 1) % 8],
          rings[j][(i + 1) % 8],
          col,
          0.88 + this.rand() * 0.13,
        )
    for (let i = 1; i < 7; i++)
      this.tri('stone', rings[3][0], rings[3][i + 1], rings[3][i], col)
    if (h >= 0.19) this.physics.cameraHull(rings.flat())
  }
  rock(x: number, z: number, s: number, col: string, collide: boolean) {
    const y = height(x, z) - 0.27 * s,
      n = 7 + Math.floor(this.rand() * 3),
      rr = Array.from({ length: n }, () => 0.63 + this.rand() * 0.54),
      yaw = this.rand() * 6,
      all: P[][] = []
    const layers = [0, 0.36, 0.53, 0.88, 1.03]
    for (let j = 0; j < layers.length; j++) {
      const m = [0.76, 1, 0.93, 0.64, 0.31][j]
      all.push(
        rr.map((r, i) => {
          const a = (i / n) * 6.283 + yaw,
            offset = j * 0.08 - 0.05 * Math.sin(i * 2.4),
            stratum = layers[j] + (0.18 + j * 0.008) * Math.sin(a + 0.35) + 0.06 * Math.cos(i * 2.3 + j)
          return [
            x + (Math.sin(a) * r * m + offset) * s,
            y + stratum * s * 0.94,
            z + (Math.cos(a) * r * m * 0.79 + j * 0.024) * s,
          ]
        }),
      )
    }
    const radius = Math.max(...all.flat().map(([px, , pz]) => Math.hypot(px - x, pz - z)))
    const outsideSpawn = Math.hypot(x, z - 5) >= 2.5 + radius
    for (let j = 0; j < layers.length - 1; j++)
      for (let i = 0; i < n; i++) {
        const shade = [0.76, 0.93, 0.81, 1.01][j] + 0.13 * this.rand()
        if (outsideSpawn)
          this.quad('stone', all[j][i], all[j][(i + 1) % n],
            all[j + 1][(i + 1) % n], all[j + 1][i], col, shade)
      }
    if (!outsideSpawn) return
    for (let i = 1; i < n - 1; i++)
      this.tri('stone', all[4][0], all[4][i], all[4][i + 1], col)
    if (s > 0.59) this.physics.cameraHull(all.flat())
    if (collide) this.physics.rock(x, z, 0.67 * s, 0.8 * s)
    if (s > 0.52) this.contacts.push({ x, z, radius: 1.19 * s, strength: 0.68 })
  }
  private slab(x: number, z: number, width: number, length: number, angle: number, color: string) {
    const side: P[] = [], base: P[] = []
    const yawX = Math.cos(angle), yawZ = Math.sin(angle)
    const y = height(x, z)
    const sides = 6 + Math.floor(this.rand() * 2)
    for (let i = 0; i < sides; i++) {
      const a = i * Math.PI * 2 / sides
      const radius = .74 + this.rand() * .29
      const dx = Math.sin(a) * width * .5 * radius, dz = Math.cos(a) * length * .5 * radius
      const px = x + dx * yawX - dz * yawZ, pz = z + dz * yawX + dx * yawZ
      const level = height(px, pz)
      side.push([px, level + this.rand() * .092 - .027, pz])
      base.push([px, level - .15, pz])
    }
    const surface: P = [x + .073, y + .095, z - .061]
    const outsideSpawn = Math.hypot(x, z - 5) >= 2.5 + Math.hypot(width, length) * .54
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides
      const shade = .87 + this.rand() * .16
      if (!outsideSpawn) continue
      this.tri('stone', surface, side[i], side[n], color, shade)
      this.quad('stone', base[i], base[n], side[n], side[i], color, .72)
    }
  }
  crown(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    palette: string[],
  ) {
    const n = 8 + Math.floor(this.rand() * 4),
      rnd = Array.from({ length: n }, () => 0.75 + this.rand() * 0.4),
      rings: P[][] = []
    const rot = this.rand() * 6.28
    for (let j = 0; j < 3; j++) {
      const rad = [0.54, 1, 0.7][j]
      rings.push(
        rnd.map((r, i) => {
          const a = rot + (6.283 * i) / n
          return [
            x + Math.sin(a) * r * rx * rad + j * 0.09 * rx,
            y + [-0.37, 0, 0.55][j] * ry + (0.22 * this.rand() - 0.11) * ry,
            z + Math.cos(a) * r * rz * rad,
          ]
        }),
      )
    }
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n,
        c = palette[(this.rand() * palette.length) | 0]
      this.quad(
        'leaves',
        rings[0][i],
        rings[0][k],
        rings[1][k],
        rings[1][i],
        c,
        0.73,
      )
      this.quad(
        'leaves',
        rings[1][i],
        rings[1][k],
        rings[2][k],
        rings[2][i],
        c,
        0.94,
      )
      this.tri(
        'leaves',
        rings[2][i],
        rings[2][k],
        [x + 0.13 * rx, y + ry * 0.82, z + 0.06 * rz],
        c,
        1.08,
      )
      this.tri(
        'leaves',
        rings[0][k],
        rings[0][i],
        [x, y - ry * 0.47, z],
        c,
        0.78,
      )
    }
  }
  tree(x: number, z: number, s: number, ancient = false) {
    canopy(x, z, s)
    this.contacts.push({ x, z, radius: s * (ancient ? 3.4 : 2.05), strength: 0.94 })
    const y = height(x, z),
      p = (a: number, b: number, c: number): P => [
        x + s * a,
        y + s * b,
        z + s * c,
      ],
      wood = ancient ? '#79664a' : '#735f46',
      rr = this.rand
    this.branch(
      [
        p(0, -0.24, 0),
        p(-0.28, 1.35, 0.03),
        p(-0.4, 2.82, -0.06),
        p(0.13, 4, 0.04),
        p(0.8, 5.23, -0.2),
        p(1.8, 5.94, -0.28),
      ],
      [0.73, 0.59, 0.43, 0.29, 0.17, 0.05].map((n) => n * s),
      wood,
    )
    for (let i = 0; i < 6; i++) {
      const a = i * 1.04 + 0.4
      this.branch(
        [
          p(-0.11, 0.76, 0),
          p(Math.sin(a) * 0.86, 0.21, Math.cos(a) * 0.74),
          p(Math.sin(a) * 1.54, -0.04, Math.cos(a) * 1.34),
        ],
        [0.34 * s, 0.24 * s, 0.025 * s],
        wood,
      )
    }
    const greens = ancient
      ? ['#59774a', '#728b4e', '#84994f', '#64864e', '#91a151']
      : ['#527449', '#67844d', '#77914e', '#658b53']
    const branches = [
      [-2.45, 4.38, 0.1],
      [2.75, 4.85, 0.36],
      [-1.96, 4.33, -1.59],
      [1.38, 5.51, -1.28],
      [1.42, 4.15, 1.57],
      [0.45, 5.92, -0.2],
    ]
    for (const [a, b, c] of branches) {
      this.branch(
        [
          p(-0.32, 2.4, 0),
          p(a * 0.28, b - 0.98, c * 0.41),
          p(a * 0.76, b - 0.44, c * 0.79),
          p(a, b, c),
        ],
        [0.31 * s, 0.22 * s, 0.13 * s, 0.035 * s],
        wood,
      )
      this.crown(
        ...p(a + 0.13, b + 0.18, c),
        s * (1.67 + rr() * 0.46),
        s * (0.9 + rr() * 0.22),
        s * (1.21 + rr() * 0.5),
        greens,
      )
      for (let k = 0; k < (ancient ? 7 : 3); k++) {
        const q = rr() * 6.28
        this.crown(
          ...p(
            a + Math.cos(q) * 1.28,
            b - 0.1 + rr() * 0.51,
            c + Math.sin(q) * 1.03,
          ),
          (0.68 + rr() * 0.64) * s,
          (0.32 + rr() * 0.37) * s,
          (0.45 + rr() * 0.51) * s,
          greens,
        )
      }
    }
    if (ancient) {
      for (let i = 0; i < 72; i++) {
        const b = branches[i % branches.length],
          a = rr() * 6.283,
          dist = 1.28 + rr() * 0.67,
          xx = b[0] + Math.cos(a) * dist,
          zz = b[2] + Math.sin(a) * dist,
          yy = b[1] + 0.04 + rr() * 0.4
        const v = p(xx, yy, zz),
          v2 = p(xx + 0.14 + rr() * 0.2, yy + 0.07 + rr() * 0.16, zz + 0.03),
          v3 = p(xx + 0.28 + rr() * 0.32, yy + 0.1, zz + 0.13)
        this.tri('leaves', v, v2, v3, greens[i % greens.length])
      }
      for (let i = 0; i < 4; i++) {
        const a = (i - 1.4) * 0.47,
          b = 0.33 * Math.sin(i * 2)
        this.branch(
          [p(a, 4.15, b), p(a + 0.03, 3.49 - 0.08 * i, b + 0.1)],
          [s * 0.013, s * 0.009],
          '#93784e',
          'bark',
          4,
        )
        this.banner(
          x + (a + 0.03) * s,
          y + (3.49 - 0.08 * i) * s,
          z + (b + 0.1) * s,
          s * 0.21,
          i * 0.35,
        )
      }
    }
    this.physics.rock(x - 0.16 * s, z, 0.5 * s, 3.2 * s)
  }
  arch(
    cx: number,
    z: number,
    base: number,
    r: number,
    leg: number,
    depth: number,
    partial = false,
  ) {
    const outer = r + 0.69,
      stones = ['#a9ab93', '#b6b59c', '#a0a48d', '#bcb8a1', '#aaa991'],
      pick = () => stones[(this.rand() * stones.length) | 0]
    for (const side of [-1, 1]) {
      const x = cx + side * (r + 0.34)
      for (let j = 0; j < 4; j++)
        this.block(
          x,
          base + (j * leg) / 4,
          z,
          1.1 + (j === 0 ? 0.42 : 0),
          leg / 4 - 0.032,
          depth + (j === 0 ? 0.38 : 0),
          0,
          pick(),
          0.07,
        )
      this.block(
        x,
        base + leg - 0.21,
        z,
        1.38,
        0.24,
        depth + 0.24,
        0,
        '#989a84',
      )
      const foot = height(x, z) - 0.25
      if (foot < base) {
        this.block(
          x,
          foot,
          z,
          1.41,
          base - foot + 0.04,
          depth + 0.26,
          0,
          '#818a79',
        )
        this.physics.block(
          x,
          (foot + base) * 0.5,
          z,
          0.6,
          (base - foot) * 0.5,
          0.78,
        )
      }
      this.physics.block(x, base + leg * 0.5, z, 0.51, leg * 0.5, depth * 0.47)
    }
    for (let j = 0; j < 13; j++) {
      if (partial && j >= 5 && j < 11) continue
      const a = (j / 13) * Math.PI + 0.006,
        b = ((j + 1) / 13) * Math.PI - 0.006
      const point = (angle: number, rad: number, d: number): P => [
        cx + Math.cos(angle) * rad,
        base + leg + Math.sin(angle) * rad,
        z + d,
      ]
      const front = [
          point(a, r, depth / 2),
          point(a, outer, depth / 2),
          point(b, outer, depth / 2),
          point(b, r, depth / 2),
        ],
        back = [
          point(a, r, -depth / 2),
          point(a, outer, -depth / 2),
          point(b, outer, -depth / 2),
          point(b, r, -depth / 2),
        ],
        color = pick()
      this.quad('stone', front[0], front[1], front[2], front[3], color)
      this.quad('stone', back[3], back[2], back[1], back[0], color)
      for (let k = 0; k < 4; k++)
        this.quad(
          'stone',
          front[k],
          back[k],
          back[(k + 1) % 4],
          front[(k + 1) % 4],
          color,
          0.88,
        )
      const hull = [...front, ...back]
      if (!partial || j < 4 || j > 10) {
        const top = base + leg + outer + 0.17
        const fa = point(a, outer, depth * 0.47),
          fb = point(b, outer, depth * 0.47),
          ba = point(a, outer, -depth * 0.47),
          bb = point(b, outer, -depth * 0.47),
          cap = (p: P): P => [p[0], top, p[2]]
        this.quad(
          'stone',
          fa,
          cap(fa),
          cap(fb),
          fb,
          '#a1a48f',
          0.87 + 0.13 * this.rand(),
        )
        this.quad('stone', bb, cap(bb), cap(ba), ba, '#999e87')
        this.quad('stone', cap(fa), cap(ba), cap(bb), cap(fb), '#adb194')
        hull.push(cap(fa), cap(fb), cap(ba), cap(bb))
      }
      this.physics.cameraHull(hull)
      const m = (a + b) / 2
      this.physics.block(
        cx + Math.cos(m) * (r + 0.335),
        base + leg + Math.sin(m) * (r + 0.335),
        z,
        0.4,
        0.33,
        depth * 0.47,
      )
    }
  }
  banner(x: number, y: number, z: number, s: number, angle: number) {
    const w = 0.71 * s,
      h = 2.37 * s,
      pos: number[] = [],
      uv: number[] = [],
      colors: number[] = [],
      indices: number[] = []
    for (let j = 0; j < 12; j++)
      for (let i = 0; i < 4; i++) {
        pos.push(
          (i / 3 - 0.5) * w,
          (-j / 11) * h + (j === 11 ? Math.abs(i / 3 - 0.5) * 0.35 * s : 0),
          0,
        )
        uv.push(i / 3, j / 11)
        const color = new T.Color(i === 0 || i === 3 ? '#b9975b' : '#ad4c31')
        colors.push(color.r, color.g, color.b)
        if (j < 11 && i < 3) {
          let a = j * 4 + i
          indices.push(a, a + 4, a + 1, a + 1, a + 4, a + 5)
        }
      }
    if (!this.textile) {
      const c = document.createElement('canvas')
      c.width = 128
      c.height = 384
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#eee0ca'
      ctx.fillRect(0, 0, 128, 384)
      ctx.strokeStyle = '#ad8253'
      ctx.lineWidth = 3
      ctx.strokeRect(9, 8, 110, 370)
      ctx.strokeStyle = '#513c2c'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(63, 55)
      ctx.lineTo(90, 116)
      ctx.lineTo(63, 164)
      ctx.lineTo(39, 116)
      ctx.closePath()
      ctx.stroke()
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(76, 87)
      ctx.lineTo(51, 130)
      ctx.lineTo(71, 119)
      ctx.lineTo(58, 148)
      ctx.stroke()
      for (let j = 0; j < 15; j++) {
        ctx.fillStyle = 'rgba(96,71,49,.10)'
        ctx.fillRect(11, 200 + j * 10, 105, 1)
      }
      const map = new T.CanvasTexture(c)
      map.colorSpace = T.SRGBColorSpace
      this.textile = new T.MeshStandardMaterial({
        map,
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 0.91,
      })
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    g.setIndex(indices)
    g.computeVertexNormals()
    const m = new T.Mesh(g, this.textile)
    m.position.set(x, y, z)
    m.rotation.y = angle
    m.castShadow = true
    this.cloth.push({ m, phase: this.rand() * 6 })
    this.branch(
      [
        [x - w * 0.73, y + 0.03, z],
        [x + w * 0.73, y + 0.027, z],
      ],
      [0.035 * s, 0.035 * s],
      '#776548',
      'bark',
      5,
    )
  }
  build() {
    const rr = this.rand
    this.tree(-11, -12, 1.62, true)
    this.tree(17, -22, 1.3, true)
    this.tree(27, 13, 1.18)
    this.tree(-28, 13, 1.08)
    this.tree(-29, -27, 1.31)
    this.tree(34, -38, 1.5)
    for (let i = 0; i < 39; i++) {
      const a = i * 2.399 + rr() * 0.27,
        d = 39 + rr() * 42
      this.tree(Math.cos(a) * d, Math.sin(a) * d, 0.57 + rr() * 0.64)
    }
    const z = -27,
      base = height(9, z) - 0.08
    for (const [j, cx] of [-2.8, 4.62, 12.04, 19.46].entries())
      this.arch(cx, z, base, 3.35, 3.17, 1.46, j === 3)
    for (const x of [-6.5, 0.9, 8.35, 15.75, 23.2])
      this.contacts.push({ x, z, radius: 2.7, strength: 0.84 })
    for (let j = 0; j < 13; j++) {
      const x = -6.6 + j * 1.86
      if (j === 2 || j === 12) continue
      this.block(
        x,
        base + 7.34,
        z,
        1.8,
        0.54 + (j % 3) * 0.08,
        1.73,
        0,
        '#a5a58c',
        0.11,
      )
    }
    this.banner(4.03, base + 6.62, z + 0.84, 1.08, 0)
    this.banner(11.46, base + 6.56, z + 0.85, 1.28, 0)
    for (const [x, zz, s] of [
      [-8, -2, 1],
      [9, -9, 0.91],
      [-17, 2, 0.75],
      [18, -15, 1.05],
      [-5, -36, 0.97],
      [25, -3, 0.73],
    ]) {
      let y = height(x, zz)
      this.contacts.push({ x, z: zz, radius: s * 1.9, strength: 0.88 })
      this.block(x, y - 0.1, zz, 1.27 * s, 0.32 * s, 1.04 * s, 0.12, '#aba78d')
      this.block(
        x,
        y + 0.18 * s,
        zz,
        0.84 * s,
        1.4 * s,
        0.76 * s,
        0.12,
        '#9c9e88',
      )
      this.block(
        x,
        y + 1.55 * s,
        zz,
        0.98 * s,
        0.2 * s,
        0.86 * s,
        0.12,
        '#beb79d',
      )
      if (s > 0.89) {
        this.block(
          x,
          y + 1.73 * s,
          zz,
          0.59 * s,
          0.6 * s,
          0.62 * s,
          0.12,
          '#a5a38b',
        )
        this.block(
          x,
          y + 2.3 * s,
          zz,
          0.65 * s,
          0.24 * s,
          0.66 * s,
          0.12,
          '#c2b99f',
        )
      }
      this.physics.block(x, y + 1.1 * s, zz, 0.42 * s, 1.1 * s, 0.42 * s, 0.12)
    }
    for (let i = 0; i < 170; i++) {
      const a = rr() * 6.283,
        d = 11 + rr() * 75,
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        s = (rr() < 0.18 ? 1.65 : 0.35) + rr() * 1.05
      if (track(x, z) < 2.15 + s * 0.6) continue
      this.rock(
        x,
        z,
        s,
        ['#9d9c87', '#8b9481', '#b7b29b', '#889181'][i % 4],
        s > 0.9,
      )
    }
    for (let i = 0; i < 170; i++) {
      const z = (rr() - 0.5) * 138,
        x = roadCenter(z) + (rr() - 0.5) * 3.9
      if (rr() < 0.56) {
        this.slab(
          x,
          z,
          0.3 + rr() * 1.13,
          0.24 + rr() * 0.99,
          rr() * 2.3,
          ['#bbab8b', '#a79f87', '#978b74'][i % 3],
        )
      }
    }
    // The distant beacon has a broken circular stair, carved crown and hanging pennants.
    const tx = towerSite.x,
      tz = towerSite.z,
      ty = height(tx, tz)
    this.contacts.push({ x: tx, z: tz, radius: 5.4, strength: 0.87 })
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2
      const xx = tx + Math.sin(a) * 2.82,
        zz = tz + Math.cos(a) * 2.82,
        n = 3 + (i % 4)
      for (let j = 0; j < n; j++)
        this.block(
          xx + Math.sin(a) * j * 0.025,
          ty + j * 0.92,
          zz,
          1.52,
          0.905,
          1.14,
          a,
          '#a6a890',
        )
      this.physics.block(xx, ty + n * 0.45, zz, 0.7, n * 0.45, 0.54, a)
    }
    for (const [dx, dz, h] of [
      [0, 0, towerSite.crown],
      [-1.6, 0.3, 7.2],
      [1.3, -0.6, 8.9],
    ]) {
      for (let j = 0; j < 6; j++)
        this.block(
          tx + dx,
          ty + (j * h) / 6,
          tz + dz,
          1.35 - j * 0.1,
          h / 6 - 0.025,
          1.45 - j * 0.1,
          0.12,
          '#a4a891',
        )
      this.banner(tx + dx + 0.55, ty + h - 0.52, tz + dz + 0.44, 0.93, 0)
    }
    for (const [px, pz, sc] of [
      [7.7, -8.2, 1.0],
      [-7.4, -14.8, 0.85],
    ]) {
      const ground = height(px, pz),
        pole = 5.15 * sc
      this.branch(
        [
          [px, ground - 0.1, pz],
          [px + 0.03, ground + 2.9 * sc, pz],
          [px + 0.19, ground + pole, pz + 0.08],
        ],
        [0.11 * sc, 0.083 * sc, 0.045 * sc],
        '#725d45',
      )
      this.block(px, ground - 0.08, pz, 0.58, 0.48, 0.58, 0.12, '#a7a58d')
      this.branch(
        [
          [px - 0.12, ground + pole - 0.24, pz + 0.06],
          [px + 1.27 * sc, ground + pole - 0.17, pz + 0.1],
        ],
        [0.045, 0.035],
        '#8c7550',
      )
      this.banner(
        px + 0.65 * sc,
        ground + pole - 0.23,
        pz + 0.13,
        1.22 * sc,
        0.11,
      )
      this.physics.rock(px, pz, 0.14, pole)
      for (let k = 0; k < 3; k++) {
        const yy = ground + pole - 0.23 - k * 0.12
        this.branch(
          [
            [px + 0.085, yy, pz - 0.07],
            [px + 0.16, yy + 0.01, pz + 0.1],
          ],
          [0.077, 0.077],
          '#ad9370',
          'bark',
          6,
        )
      }
    }
    // Fallen carved masonry and a traversable broken stair at the eastern arch.
    for (let j = 0; j < 7; j++) {
      const xx = 13 + j * 0.17,
        zz = -20 - j * 0.76,
        yy = height(13, -20) - 0.1,
        hh = 0.26 + j * 0.27
      this.block(xx, yy, zz, 3.35 - j * 0.13, hh, 0.9, 0.04, '#a4a08a', 0.09)
      this.physics.block(
        xx,
        yy + hh * 0.5,
        zz,
        (3.35 - j * 0.13) * 0.47,
        hh * 0.5,
        0.43,
        0.04,
      )
    }
    for (let k = 0; k < 8; k++) {
      const xx = -8.5 + Math.sin(k * 0.83) * 1.24,
        zz = -22 + k * 0.43
      this.block(
        xx,
        height(xx, zz) - 0.06,
        zz,
        0.65 + rr() * 0.65,
        0.27 + rr() * 0.49,
        0.5 + rr() * 0.53,
        rr() * 0.9,
        '#969881',
      )
    }
    this.flush()
    const flags = this.cloth.map(({ m }) => {
      m.updateMatrix()
      return m.geometry.clone().applyMatrix4(m.matrix)
    })
    const banners = mergeGeometries(flags)
    for (const flag of flags) flag.dispose()
    if (banners && this.textile) {
      this.clothMesh = new T.Mesh(banners, this.textile)
      this.clothMesh.name = 'Windbanners'
      this.clothMesh.castShadow = this.clothMesh.receiveShadow = true
      banners.computeBoundingSphere()
      banners.boundingSphere!.radius += 1
      this.scene.add(this.clothMesh)
    }
  }
  update(t: number) {
    if (!this.clothMesh) return
    const geometry = this.clothMesh.geometry
    const positions = geometry.attributes.position
    let offset = 0
    for (const { m, phase } of this.cloth) {
      const base = m.geometry.attributes.position
      const gust = .5 + .5 * Math.cos(m.position.x * .185 + m.position.z * .086 - t * 1.19)
      for (let i = 0; i < base.count; i++) {
        const f = Math.floor(i / 4) / 11
        const drape = f * (.12 + .46 * gust + .15 * Math.sin(t * 2.4 + phase - f * 5 + (i % 4) * .42))
        A.fromBufferAttribute(base, i).applyMatrix4(m.matrix)
        positions.setXYZ(offset + i, A.x + drape * .83, A.y + f * gust * .075, A.z + drape * .45)
      }
      offset += base.count
    }
    positions.needsUpdate = true
    geometry.computeVertexNormals()
  }
}
