import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canopy } from '../render/daylight'
import { rng } from '../core/config'
import type { Physics } from '../core/physics'
import { meadowFinish } from './materials'
import { landscapeShadowLayer } from './visibility'
import { height, roadCenter, track, type GroundContact } from './terrain'
import { archSites, campSites, memorySite, overlookSite, spawnSite, towerSite } from './chapter'
type P = [number, number, number]
const flagColumns=6, flagRows=19
type Batch = { p: number[]; col: number[] }
const A = new T.Vector3(),
  B = new T.Vector3(),
  C = new T.Vector3()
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

function bannerEmblem() {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 1536
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.scale(4,4)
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
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export class Sculpt {
  b = new Map<string, Batch>()
  rand = rng(5160031)
  private readonly leaves: T.MeshStandardMaterial
  readonly solids: { kind: string; geometry: T.BufferGeometry }[] = []
  private textile?: T.MeshStandardMaterial
  cloth: { m: T.Mesh; phase: number; bearing?: number }[] = []
  private waymarks?: T.InstancedMesh
  private waymarkTarget = 0
  private waymarkLift = 0
  private readonly flagUnfurl = {value:0}
  private waymarkTime = NaN
  private readonly vanePose = new T.Object3D()
  private readonly vaneTone = new T.Color()
  private readonly windBearings = [
    { x: -4.2, z: 1.4, yaw: .91, color: '#bc7650' },
    { x: 0, z: -2.7, yaw: -.12, color: '#d6bc7e' },
    { x: 4.2, z: 1.0, yaw: -.76, color: '#a4c6c5' },
  ]
  private crowns: { position: P; radii: P; tint: T.Color; angle: number }[] = []
  private readonly breeze = { value: 0 }
  readonly contacts: GroundContact[] = []
  constructor(
    public scene: T.Scene,
    public physics: Physics,
  ) {
    const leaves = new T.MeshStandardMaterial({ roughness: meadowFinish.canopy })
    leaves.onBeforeCompile = shader => {
      shader.uniforms.canopyTime = this.breeze
      shader.vertexShader = 'uniform float canopyTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
        vec3 joint=instanceMatrix[3].xyz;
        float phase=joint.x*.19+joint.z*.24;
        float swing=sin(canopyTime*1.36+phase)*.081 + sin(canopyTime*2.38+phase*.63)*.036;
        transformed.x+=swing*(position.y*.55+.5);
        transformed.z+=swing*.51*(.4+position.y*.3);`)
    }
    this.leaves = leaves
  }
  tri(k: string, a: P, b: P, c: P, hex: string | T.Color, shade = 1) {
    let q = this.b.get(k)
    if (!q) {
      q = { p: [], col: [] }
      this.b.set(k, q)
    }
    const color = typeof hex === 'string' ? new T.Color(hex) : hex
    q.p.push(...a, ...b, ...c)
    for (let i = 0; i < 3; i++) q.col.push(color.r * shade, color.g * shade, color.b * shade)
  }
  quad(k: string, a: P, b: P, c: P, d: P, col: string | T.Color, shade = 1) {
    this.tri(k, a, b, c, col, shade)
    this.tri(k, a, c, d, col, shade)
  }
  flush() {
    const shadow = new T.MeshBasicMaterial({ side: T.DoubleSide })
    for (const [k, b] of this.b) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(b.col, 3))
      g.computeVertexNormals()
      softenSurface(g, k)
      g.computeBoundingSphere()
      this.solids.push({ kind: k, geometry: g })
      const mesh = new T.Mesh(g, shadow)
      mesh.name = k + ' shadow'
      mesh.layers.set(landscapeShadowLayer)
      mesh.castShadow = true
      this.scene.add(mesh)
    }
    this.b.clear()
  }
  // Parallel-transported cross sections preserve a stable tangent frame through bends.
  branch(points: P[], radii: number[], col: string, mat = 'bark', n = 7) {
    const path = new T.CatmullRomCurve3(points.map(v => new T.Vector3(...v)))
    const length = path.getLength()
    const sides = radii[0] > .45 ? n + 2 : n
    const steps = Math.max(points.length - 1, Math.min(14, Math.ceil(length * (radii[0] > .36 ? 1.35 : .74))))
    const sections = path.computeFrenetFrames(steps, false)
    const radiusGrain: number[][] = []
    const tones: number[][] = []
    // These samples also keep the existing authored scatter sequence stable.
    for (let j = 0; j < points.length; j++) {
      radiusGrain.push(Array.from({length:n},()=>.91+this.rand()*.18))
      if(j) tones.push(Array.from({length:n},()=>.97+this.rand()*.05))
    }
    let last: P[] = []
    const center = new T.Vector3()
    for (let j = 0; j <= steps; j++) {
      const t = j/steps, curveIndex = t*(points.length-1)
      const left = Math.min(points.length-2,Math.floor(curveIndex))
      const u = curveIndex-left
      const r = T.MathUtils.lerp(radii[left],radii[left+1],u)
      path.getPointAt(t,center)
      const ring: P[] = []
      for (let i=0;i<sides;i++) {
        const angle=i/sides*Math.PI*2+.12
        const sample=Math.floor(i/sides*n)
        const radius=r*T.MathUtils.lerp(radiusGrain[left][sample],radiusGrain[left+1][sample],u)
        const a=sections.normals[j], b=sections.binormals[j]
        ring.push([center.x+radius*(a.x*Math.cos(angle)+b.x*Math.sin(angle)),
          center.y+radius*(a.y*Math.cos(angle)+b.y*Math.sin(angle)),
          center.z+radius*(a.z*Math.cos(angle)+b.z*Math.sin(angle))])
      }
      if (j) for (let i=0;i<sides;i++) {
        const k=(i+1)%sides
        const shade=tones[left][Math.floor(i/sides*n)]
        const slope=mat==='bark' && radii[0]>.13
          ? T.MathUtils.smoothstep(center.y-height(center.x,center.z),-.2,1.15) : 1
        this.quad(mat,last[i],last[k],ring[k],ring[i],col,shade*(.74+.26*slope))
      }
      last=ring
    }
    for (let i=1;i<sides-1;i++) this.tri(mat,last[0],last[i],last[i+1],col)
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
        ].map(([a, b],i) => {
          const nick=Math.sin(x*2.23+y*4.37+z*1.21+i*2.61)
          const erosion=Math.min(.071,bevel*.61)*nick
          return cv(a*mul + erosion,yy + erosion*.51,b*mul - erosion*.65)
        })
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
          0.95 + this.rand() * 0.06,
        )
    for (let i = 1; i < 7; i++)
      this.tri('stone', rings[3][0], rings[3][i + 1], rings[3][i], col)
    if (h >= 0.19) this.physics.cameraHull(rings.flat())
  }
  rock(x: number, z: number, s: number, col: string, collide: boolean) {
    const y = height(x, z) - .36 * s,
      n = 7 + Math.floor(this.rand() * 3),
      rr = Array.from({ length: n }, () => 0.63 + this.rand() * 0.54),
      yaw = this.rand() * 6,
      all: P[][] = []
    const layers = [0, .32, .51, .81, 1.14]
    for (let j = 0; j < layers.length; j++) {
      const m = [0.76, 1, 0.93, 0.64, 0.31][j]
      all.push(
        rr.map((r, i) => {
          const a = (i / n) * 6.283 + yaw,
            offset = j * 0.08 - 0.05 * Math.sin(i * 2.4),
            stratum = layers[j] + (.16 + j*.009)*Math.sin(a+.35) +
              .064*Math.cos(i*2.3+j) + .064*(1-Math.abs(Math.sin(a*3.29+j*.82)))
          return [
            x + (Math.sin(a) * r * m + offset) * s,
            y + stratum * s * 0.94,
            z + (Math.cos(a) * r * m * 0.79 + j * 0.024) * s,
          ]
        }),
      )
    }
    const radius = Math.max(...all.flat().map(([px, , pz]) => Math.hypot(px - x, pz - z)))
    const outsideSpawn = Math.hypot(x - spawnSite.x, z - spawnSite.z) >= 2.5 + radius
    for (let j = 0; j < layers.length - 1; j++)
      for (let i = 0; i < n; i++) {
        const shade = [0.82, 0.92, 0.89, 0.98][j] + 0.05 * this.rand()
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
    const outsideSpawn = Math.hypot(x - spawnSite.x, z - spawnSite.z) >= 2.5 + Math.hypot(width, length) * .54
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides
      const shade = .96 + this.rand() * .05
      if (!outsideSpawn) continue
      this.tri('stone', surface, side[i], side[n], color, shade)
      this.quad('stone', base[i], base[n], side[n], side[i], color, .72)
    }
  }
  crown(x: number, y: number, z: number, rx: number, ry: number, rz: number, palette: string[]) {
    const n=8+Math.floor(this.rand()*4)
    const profile=Array.from({length:n},()=>.75+this.rand()*.4)
    const angle=this.rand()*Math.PI*2
    let drift=0
    for (let i=0;i<n*3;i++) drift+=this.rand()-.5
    const tint=new T.Color(0,0,0)
    const color=new T.Color()
    for (let i=0;i<n;i++) {
      color.set(palette[Math.floor(this.rand()*palette.length)])
      tint.r+=color.r/n; tint.g+=color.g/n; tint.b+=color.b/n
    }
    this.crowns.push({ position:[x+.08*rx,y+drift*.026*ry,z],
      radii:[rx*(.87+profile[0]*.16),ry*1.24,rz*(.87+profile[1]*.16)], tint, angle })
  }

  private flushCrowns() {
    const geometry=new T.SphereGeometry(1,7,3)
    const position=geometry.attributes.position
    for (let i=0;i<position.count;i++) {
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
      const warp=1+.11*Math.sin(x*6.3+z*4.9)+.08*Math.cos(y*5.8-x*3.6)
      position.setXYZ(i,x*warp,y*warp,z*warp)
    }
    const leaves=new T.InstancedMesh(geometry,this.leaves,this.crowns.length)
    const pose=new T.Object3D()
    this.crowns.forEach(({position,radii,tint,angle},i)=>{
      pose.position.set(...position); pose.scale.set(...radii)
      pose.rotation.set(Math.sin(angle)*.11,angle,Math.cos(angle)*.13)
      pose.updateMatrix(); leaves.setMatrixAt(i,pose.matrix); leaves.setColorAt(i,tint)
    })
    leaves.name='AncientCanopies'
    leaves.castShadow=leaves.receiveShadow=true
    this.scene.add(leaves)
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
    const rootAt = (angle:number, dx:number, dz:number, lift:number):P => {
      const xx=x+Math.sin(angle)*dx*s, zz=z+Math.cos(angle)*dz*s
      return [xx,height(xx,zz)+lift*s,zz]
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 1.04 + 0.4
      this.branch(
        [
          p(-0.11, 0.76, 0),
          rootAt(a,.86,.74,.26),
          rootAt(a,1.59,1.41,-.13),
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
        if (i%6===0) this.crowns.push({position:v,
          radii:[Math.max(.15,v3[0]-v[0]),.21*s,Math.max(.14,v2[2]-v[2]+.15*s)],
          tint:new T.Color(greens[i%greens.length]),angle:a})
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
    this.physics.rock(x - .16*s, z, .5*s, 3.2*s)
    const trunk: P[] = []
    for (const [cx,cy,cz,r] of [[0,-.2,0,.68],[-.35,2.65,-.04,.41],[.18,4.1,.03,.26]])
      for (let i=0;i<7;i++) trunk.push(p(cx+Math.cos(i*Math.PI*2/7)*r,cy,cz+Math.sin(i*Math.PI*2/7)*r))
    this.physics.cameraHull(trunk)
  }
  // A convex profile is cut from a single stone. The same front and back contour
  // gives the camera its collision hull, including broken corners and angled tops.
  private carved(x: number, y: number, z: number, yaw: number, depth: number,
    outline: [number, number][], color: string, bevel = .10) {
    const shape = new T.Shape(outline.map(([a, b]) => new T.Vector2(a, b)))
    const g = new T.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel,
      bevelSegments: 1, steps: 1, curveSegments: 1,
    })
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const point = (a: number, b: number, c: number): P =>
      [x + cos*a + sin*c, y + b, z - sin*a + cos*c]
    const positions = g.attributes.position
    const vertex = (i: number) => point(positions.getX(i), positions.getY(i), positions.getZ(i) - depth/2)
    for (let i = 0; i < positions.count; i += 3)
      this.tri('stone', vertex(i), vertex(i+1), vertex(i+2), color)
    this.physics.cameraHull(outline.flatMap(([a,b]) => [point(a,b,-depth/2-bevel),point(a,b,depth/2+bevel)]))
    g.dispose()
  }

  private arch(z: number, radius: number, shoulder: number, depth: number, gap: readonly number[]) {
    const cx = roadCenter(z)
    const base = height(cx,z)
    const width = 1.46, divisions = 11
    const limestone = '#c4baa1', flank = '#afa994'
    for (const side of [-1,1]) {
      const x = cx + side * (radius + width/2)
      const ground = Math.min(height(x,z), base) - .48
      this.contacts.push({x,z,radius:2.8,strength:.8})
      this.block(x,ground,z,2.42,base-ground+.45,depth+.64,0,flank,.11)
      const legHeight = base + shoulder - ground
      this.carved(x,ground,z,0,depth,[
        [-1.04,.2],[1.04,.2],[width/2,legHeight],[-width/2,legHeight],
      ], limestone)
      this.physics.block(x,ground+legHeight/2,z,.83,legHeight/2,depth/2)
      this.block(x,base+shoulder-.31,z,width+.38,.35,depth+.34,0,'#d0c5a9',.18)
    }
    // Three different breaks leave a legible succession of vaults along the road.
    // The negative space above each opening reveals the crown of the next.
    for (let i = 0; i < divisions; i++) {
      if (gap.includes(i)) continue
      const a = Math.PI * i / divisions + .0015
      const b = Math.PI * (i+1) / divisions - .0015
      const wedge = (angle: number, r: number): [number,number] =>
        [Math.cos(angle)*r, Math.sin(angle)*r]
      this.carved(cx,base+shoulder,z,0,depth,[
        wedge(a,radius),wedge(a,radius+width),wedge(b,radius+width),wedge(b,radius),
      ], i === 5 ? '#d4c9aa' : limestone,.035)
    }
  }

  banner(x: number, y: number, z: number, s: number, angle: number, bearing?: number) {
    const w = 0.71 * s,
      h = 2.37 * s,
      pos: number[] = [],
      uv: number[] = [],
      colors: number[] = [],
      indices: number[] = []
    for (let j=0;j<flagRows;j++)
      for (let i=0;i<flagColumns;i++) {
        const u=i/(flagColumns-1), v=j/(flagRows-1)
        const scallop=j===flagRows-1 ? (Math.abs(u-.5)*.35+.038*Math.sin(i*7.24+x))*s : 0
        pos.push((u-.5)*w,-v*h+scallop,0)
        uv.push(u,v)
        const fade=T.MathUtils.smoothstep(v,.73,1)
        const color=new T.Color(i===0||i===flagColumns-1?'#b9975b':'#ad4c31')
        color.lerp(new T.Color('#c08358'),fade*.22)
        colors.push(color.r,color.g,color.b)
        if(j<flagRows-1&&i<flagColumns-1) {
          const a=j*flagColumns+i
          indices.push(a,a+flagColumns,a+1,a+1,a+flagColumns,a+flagColumns+1)
        }
      }
    if (!this.textile) {
      this.textile = new T.MeshStandardMaterial({
        map: bannerEmblem(),
        vertexColors: true,
        side: T.DoubleSide,
        roughness: meadowFinish.cloth,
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
    this.cloth.push({ m, phase: this.rand() * 6, bearing })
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
  private vines(x:number, y:number, z:number, length:number) {
    const random=rng(Math.round((x+90)*166))
    const stalk:P[]=Array.from({length:5},(_,i)=>[x+Math.sin(i*1.13)*.19,y-i*length/4,z+Math.sin(i*1.52)*.043])
    this.branch(stalk,[.029,.027,.024,.017,.008],'#4c5b39','bark',5)
    for(let i=0;i<12;i++) {
      const v=i/12
      const thin=.048+random()*.09
      const side=i%2===0?1:-1
      this.crowns.push({position:[x+Math.sin(v*4.52)*.19+side*thin,y-v*length,z+.034],
        radii:[thin,.07+random()*.08,.034],angle:random()*Math.PI,tint:new T.Color(i%3?'#667a43':'#87924b')})
    }
  }
  private stele(x: number, z: number, s: number, yaw: number, broken = false) {
    const y = height(x, z)
    this.block(x,y-.19*s,z,1.62*s,.46*s,1.18*s,yaw,'#9b9c86')
    // A split, oblique crown and a broad uninscribed face distinguish a boundary
    // stone from the coursed pillars of the aqueduct.
    const w = .55*s, d = .38*s, h = (broken ? 1.6 : 2.65)*s
    const face = (dx: number, dy: number, dz: number): P => [
      x+dx*Math.cos(yaw)+dz*Math.sin(yaw), y+dy, z-dx*Math.sin(yaw)+dz*Math.cos(yaw),
    ]
    const profile = [[-w, .2*s], [w,.2*s], [w*.76,h*.87], [w*.19,h], [-w*.79,h*.91]]
    const front = profile.map(([px,py]) => face(px,py,d))
    const back = profile.map(([px,py]) => face(px*.91,py-.06*s,-d))
    for (let i=1;i<profile.length-1;i++){
      this.tri('stone',front[0],front[i],front[i+1],'#a7aa93')
      this.tri('stone',back[0],back[i+1],back[i],'#959e89')
    }
    for (let i=0;i<profile.length;i++){
      const j=(i+1)%profile.length
      this.quad('stone',front[i],back[i],back[j],front[j],'#a6a28c')
    }
    this.physics.cameraHull([...front,...back])
    this.physics.block(x,y+h*.47,z,w*.83,h*.47,d,yaw)
    this.contacts.push({x,z,radius:1.9*s,strength:.80})
    if (broken) return
    const carve = (px:number, py:number) => face(px*s,py*s,d+.008*s)
    this.quad('stone',carve(-.18,1.74),carve(.02,1.99),carve(.10,1.98),carve(-.09,1.73),'#7d846f')
    this.quad('stone',carve(-.06,1.63),carve(.14,1.81),carve(.18,1.78),carve(.01,1.59),'#7d846f')
  }

  private standard(x: number, z: number, s: number, yaw = 0) {
    const y = height(x,z), pole = 4.6*s
    this.branch([[x,y-.18,z],[x+.03,y+.54*pole,z],[x+.15,y+pole,z-.08]],
      [.13*s,.085*s,.052*s],'#786648')
    this.block(x,y-.12,z,.65*s,.45*s,.67*s,.12,'#a7a58d')
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw)
    this.branch([[x-.2*rightX,y+pole-.12,z-.2*rightZ],
      [x+1.22*s*rightX,y+pole-.14,z+1.22*s*rightZ]],
      [.064*s,.047*s],'#8f7554')
    this.banner(x+.59*s*rightX,y+pole-.18,z+.59*s*rightZ,1.26*s,yaw)
    this.physics.rock(x,z,.17*s,pole)
    this.contacts.push({x,z,radius:1.22*s,strength:.64})
  }

  private plantGroves() {
    // The far side of the return saddle is kept open. Grouping silhouettes
    // along the western hollow and eastern terrace marks the two optional walks.
    const trees = [
      [-11,47,1.48], [-20,50,1.0], [20,38,.83], [-19,12,.93],
      [-28,-13,1.57], [-52,-21,1.42], [-55,-38,1.61], [-67,-47,1.13],
      [-47,-53,1.24], [-76,-66,1.32], [-69,-78,1.04],
      [31,-14,.94], [59,-36,1.20], [68,-48,1.15], [40,-74,.94],
      [-24,-91,.95], [38,-102,.97],
    ]
    trees.forEach(([x,z,s],i)=>this.tree(x,z,s,[0,4,6].includes(i)))
    for(const [cx,cz,rx,rz,n] of [
      [-64,-32,26,23,10],[-75,-80,24,16,7],[84,-54,22,28,6],
      [-90,48,26,32,7],[74,54,32,30,6],[32,-85,17,13,3],
    ]){
      for(let i=0;i<n;i++){
        const a=i*2.399+this.rand()*.48, r=.35+.65*this.rand()
        const x=cx+Math.cos(a)*r*rx,z=cz+Math.sin(a)*r*rz
        if(track(x,z)<14 || campSites.some(c=>Math.hypot(c.x-x,c.z-z)<11))continue
        this.tree(x,z,.65+this.rand()*.37)
      }
    }
  }

  private arcades() {
    const [south,middle,north]=archSites
    this.arch(south.z,5.2,5.2,2.25,[])
    this.arch(middle.z,5.85,6.2,2.55,[6,7])
    this.arch(north.z,4.95,5.05,2.15,[3,4,5,6])
    // South aisle: only a sloping spring and the far abutment remain.
    const aisle=south.x+5.93, aisleY=height(south.x,south.z)
    this.carved(aisle,aisleY-1.5,south.z,0,2.18,[
      [.16,6.1],[1.76,6.32],[3.85,8.5],[5.66,9.05],[5.26,10.34],[2.85,9.78],[.16,8.04],
    ],'#b4b098',.075)
    const farPier=aisle+10.8, foot=height(farPier,south.z)-.35
    this.carved(farPier,foot,south.z,0,2.2,[
      [-1.56,0],[1.63,0],[1.27,5.23],[.58,6.01],[-.88,5.28],
    ],'#afa995',.11)
    this.physics.block(farPier,foot+2.55,south.z,1.38,2.64,1.06)
    // A single massive buttress braces the middle portal.
    const brace=middle.x-6.58,braceBase=height(brace,middle.z)-.4
    this.carved(brace,braceBase,middle.z-.32,0,3.05,[
      [-4.45,0],[.16,0],[.16,6.48],[-1.30,5.89],[-3.84,2.20],
    ],'#aeab98',.12)
    this.physics.block(brace-2.14,braceBase+1.35,middle.z-.32,2.02,1.35,1.41)
    // The last rib has fallen west and exposes the distant tower through its crown.
    const fallen=north.x-9.3,bed=height(fallen,north.z-2)-.34
    this.carved(fallen,bed,north.z-2,-.35,2.06,[
      [-3.28,0],[2.55,0],[2.93,.87],[1.29,2.02],[-2.84,1.17],
    ],'#b5b09c',.12)
    this.physics.block(fallen,bed+.51,north.z-2,2.77,.57,.95,-.35)
    this.banner(south.x-5.93,aisleY+5.16,south.z+1.28,1.15,.035)
    this.banner(middle.x+6.58,height(middle.x,middle.z)+6.28,middle.z+1.39,1.55,.08)
    this.vines(brace+.38,braceBase+4.3,middle.z+1.33,2.35)
  }

  private roadAndWings() {
    // The abandoned watch station and its short enclosure sit outside the melee pad.
    this.stele(-16,48,1.08,.28,true)
    this.standard(8.3,44,1.08,-.13)
    for (const [z,side,s] of [[35,-1,.87],[31,1,.7],[12,-1,1.12],[0,1,.91],[-15,-1,1.08],[-28,1,.81]]){
      const x=roadCenter(z)+side*(5.2+(z%3)*.32)
      this.stele(x,z,s,.09+side*.23,z===31 || z===-15)
    }
    const sentry=campSites[0]
    for (let i=0;i<4;i++){
      const x=sentry.x+9.4+i*.26, z=sentry.z+2.5-i*1.47, y=height(x,z)
      const h=.7+Math.max(0,1-i*.29)
      this.block(x,y-.24,z,1.01,h,1.48,-.12,'#a5a28b')
      this.physics.block(x,y+h*.45,z,.49,h*.51,.68,-.12)
    }
    this.standard(sentry.x+8.6,sentry.z-4.3,.96,.27)

    const east=campSites[2]
    for(const [dx,dz,s,yaw,broken] of [
      [9.5,8.0,1.68,-.46,0],[13.2,2.1,1.16,-.57,1],[12.4,-5.7,1.48,-.73,0],
      [7.3,-10.9,1.02,-.83,1],[-7.8,-11.4,1.33,.24,0],[-11.6,3.4,.68,.36,1],
    ])this.stele(east.x+dx,east.z+dz,s,yaw,Boolean(broken))
    for(const [x,z,s] of [[62,-19,4.2],[69,-31,5.1],[65,-43,3.3],[54,-53,4.1],
      [-51,-72,2.1],[-72,-60,3.7],[-55,-49,2.9],[-36,-46,1.9]]){
      this.rock(x,z,s,'#949b87',true)
    }

    this.stele(memorySite.x,memorySite.z,1.78,-.16)
    this.stele(memorySite.x-2.45,memorySite.z+.65,.8,.48,true)
    this.standard(memorySite.x-3.7,memorySite.z-1,.72,.27)
    for(let i=0;i<122;i++){
      const x=(this.rand()-.5)*241,z=(this.rand()-.5)*248
      const s=.44+this.rand()**2*2.3
      if((Math.abs(x)<5+s && z>-1-s && z<11+s) || track(x,z)<4+s || campSites.some(c=>Math.hypot(c.x-x,c.z-z)<9+s) ||
        Math.hypot(x-towerSite.x,z-towerSite.z)<16 || Math.hypot(x-overlookSite.x,z-overlookSite.z)<11)continue
      this.rock(x,z,s,['#9d9c87','#8b9481','#b1ae97'][i%3],s>1)
    }
    for(let i=0;i<116;i++){
      const z=62-this.rand()*159,x=roadCenter(z)+(this.rand()-.5)*3.8
      this.slab(x,z,.45+this.rand()*1.57,.31+this.rand()*.85,this.rand()*1.2,'#b5a48a')
    }
  }

  private windAltar() {
    const {x:cx,z:cz}=campSites[5]
    // The duel floor follows the existing plateau; thin ceremonial inlays cannot
    // catch the character controller. Two gaps open to the steps and the overlook.
    const sectors = 36, r = 10
    this.contacts.push({x:cx,z:cz,radius:16.3,strength:.54})
    const foot = (angle:number, radius:number, lift=.075):P => {
      const x = cx + radius*Math.sin(angle), z = cz + radius*Math.cos(angle)
      return [x,height(x,z)+lift,z]
    }
    for (let i = 0; i < sectors; i++) {
      const a = Math.PI*2*i/sectors, b = Math.PI*2*(i+1)/sectors
      this.tri('stone',foot(a,0,.05),foot(a,r,.05),foot(b,r,.05),'#b6b39d')
      if (Math.abs(Math.sin((a+b)/2)) < .26) continue
      this.quad('stone',foot(a,r+.92),foot(b,r+.92),foot(b,r),foot(a,r),'#c8c1a7')
      this.quad('stone',foot(a,r-.31),foot(b,r-.31),foot(b,r-.46),foot(a,r-.46),'#9a9e89')
    }
    for (const bearing of [-.58,0,.58]) {
      const angle = Math.PI+bearing
      this.tri('stone',foot(angle-.24,1.1), foot(angle,7.7), foot(angle+.24,1.1),'#9a9f8a')
    }
    // These exposed treads are the dressed surface of the hillside. Their
    // shallow downhill lips stay inside the capsule's ground clearance.
    for (let i=0; i<27; i++) {
      const z = cz+24.5 - .62*i, x = roadCenter(z)
      const yaw = Math.atan(roadCenter(z+.5)-roadCenter(z-.5))
      const half = 2.85 + .34*Math.sin(i*.17)
      const at = (side:number, longitudinal:number, lift:number):P => {
        const xx = x + side*half*Math.cos(yaw) + longitudinal*Math.sin(yaw)
        const zz = z - side*half*Math.sin(yaw) + longitudinal*Math.cos(yaw)
        return [xx,height(xx,zz)+lift,zz]
      }
      const frontL = at(-1,.29,.082), frontR = at(1,.29,.082)
      const backL = at(-1,-.29,.026), backR = at(1,-.29,.026)
      this.quad('stone',frontL,frontR,backR,backL,'#bfb9a2')
      this.quad('stone',at(-1,.29,-.04),at(1,.29,-.04),frontR,frontL,'#979987')
    }
    const { x, z, crown } = towerSite
    const y = height(x,z)-.48, facets = 8, towerRadius = 4.82
    const half = towerRadius*Math.tan(Math.PI/facets)
    const sill = crown*.45, lintel = crown*.75
    this.contacts.push({x,z,radius:7.5,strength:.86})

    // One hollow lower drum anchors the silhouette. A visitor can enter its
    // tall south door and see the shaded inner wall several metres beyond it.
    for (let i=0; i<facets; i++) {
      const a = i*Math.PI*2/facets, sin = Math.sin(a), cos = Math.cos(a)
      const cx = x+towerRadius*sin, cz = z+towerRadius*cos, base = Math.min(y,height(cx,cz)-.48)
      const stone = i%3===1 ? '#aaa998' : '#a1a696'
      const face = (u:number, h:number, depth:number):P =>
        [cx + u*cos + depth*sin, y+h, cz-u*sin+depth*cos]
      const panel = (x0:number,x1:number,bottom:number,top:number,color:string,d:number) => {
        this.carved(cx,y,cz,a,d,[[x0,bottom],[x1,bottom],[x1,top],[x0,top]],color,.07)
      }
      const foundation = (x0:number,x1:number) => {
        const mid = (x0+x1)/2
        this.block(cx+mid*cos,base,cz-mid*sin,x1-x0,y-base+1.02,1.72,a,'#8d9688',.13)
        this.physics.block(cx+mid*cos,y+3.68,cz-mid*sin,(x1-x0)/2,3.84,.72,a)
      }
      if (i===0) {
        const door = 1.51, slopeStart = 4.28, doorTop = 5.36
        for (const side of [-1,1]) {
          const edge = side*half, jamb = side*door, inset = side*(door-.69)
          this.carved(cx,y,cz,a,1.52,[
            [edge,0],[jamb,0],[jamb,slopeStart],[inset,doorTop],[edge,doorTop],
          ],stone,.04)
          foundation(Math.min(edge,jamb),Math.max(edge,jamb))
        }
        panel(-half,half,doorTop,sill-.19,stone,1.52)
      } else {
        panel(-half,half,base-y,sill-.19,stone,1.52)
        foundation(-half,half)
        if (i>=3 && i<=5) {
          // Weather-darkened, sheltered stone visible through the front door.
          this.quad('stone',face(-half,0,-.85),face(-half,6.44,-.85),
            face(half,6.44,-.85),face(half,0,-.85),'#535f58')
        }
      }
      // A projecting continuous cornice separates the massive lower drum from
      // the open lantern. The crown keeps five bays; three have fallen away.
      this.block(cx,y+sill-.43,cz,half*2+.17,.84,2.04,a,'#c1baa0',.13)
      if (i===0 || i===1 || i===2 || i===3 || i===7) {
        this.block(cx,y+lintel-.22,cz,half*2+.16,.98,1.65,a,'#b9b49d',.12)
      }
      if (i===1 || i===2 || i===3) {
        const broken = i===1 ? [1.0,2.18] : i===2 ? [2.18,crown-lintel] : [crown-lintel,2.72]
        this.carved(cx,y+lintel+.67,cz,a,1.34,[
          [-half,0],[half,0],[half,broken[1]-.67],[-half,broken[0]-.67],
        ],stone,.085)
      }
    }
    for (const i of [-1,0,1,2,3,4]) {
      const a = (i-.5)*Math.PI*2/facets
      const corner = towerRadius/Math.cos(Math.PI/facets)
      const px=x+corner*Math.sin(a), pz=z+corner*Math.cos(a)
      // The deep window recesses remain open through the rear of the lantern.
      this.block(px,y+sill+.30,pz,1.14,lintel-sill-.43,1.51,a,'#a7aa98',.13)
    }
    this.banner(x-1.04,y+lintel+.41,z+towerRadius+.91,1.78,0)
    this.vines(x+1.6,y+4.6,z+towerRadius+.8,2.7)
    this.standard(cx-10.6,cz+1.9,1.05,-.35)
    this.buildWaymarks()
  }

  private buildWaymarks() {
    const shape = new T.Shape()
    shape.moveTo(-.09,-.38)
    shape.lineTo(.27,-.22)
    shape.lineTo(.1,.2)
    shape.lineTo(.055,1.38)
    shape.lineTo(-.22,.67)
    shape.lineTo(-.18,.12)
    shape.closePath()
    const vane = new T.ExtrudeGeometry(shape,{depth:.11,bevelEnabled:false})
    vane.translate(0,0,-.055)
    const marks = new T.InstancedMesh(vane,new T.MeshStandardMaterial({roughness:.52,metalness:.34}),3)
    marks.name='ThreeWindBearings'
    marks.receiveShadow=true
    for(const mark of this.windBearings){
      const x=overlookSite.x+mark.x,z=overlookSite.z+mark.z,y=height(x,z)
      this.block(x,y-.19,z,1.39,.47,1.17,mark.yaw,'#aaa88d')
      this.block(x,y+.24,z,.64,1.84,.73,mark.yaw,'#858c79')
      this.banner(x+.47*Math.cos(mark.yaw),y+1.79,z-.47*Math.sin(mark.yaw)+.21,.69,mark.yaw,mark.yaw)
      this.physics.block(x,y+1.01,z,.38,1.03,.39,mark.yaw)
      this.contacts.push({x,z,radius:1.3,strength:.64})
    }
    this.waymarks=marks
    this.poseWaymarks()
    marks.computeBoundingSphere()
    // The vanes can travel through their pivot arc as well as rotating in yaw.
    marks.boundingSphere!.radius+=1.8
    this.scene.add(marks)
  }

  setWaymarksAwake(awake:boolean) {
    this.waymarkTarget=awake?1:0
  }

  private poseWaymarks() {
    const marks=this.waymarks
    if(!marks)return
    this.windBearings.forEach((mark,i)=>{
      const x=overlookSite.x+mark.x,z=overlookSite.z+mark.z
      const lift=T.MathUtils.smoothstep(this.waymarkLift,0,1)
      this.vanePose.position.set(x,height(x,z)+2.18,z)
      this.vanePose.rotation.set(0,0,0,'YXZ')
      this.vanePose.rotation.y=mark.yaw
      this.vanePose.rotation.x=-1.43*lift
      this.vanePose.updateMatrix()
      marks.setMatrixAt(i,this.vanePose.matrix)
      this.vaneTone.set('#757a64').lerp(new T.Color(mark.color),lift)
      marks.setColorAt(i,this.vaneTone)
    })
    marks.instanceMatrix.needsUpdate=true
    marks.instanceColor!.needsUpdate=true
  }

  build() {
    this.plantGroves()
    this.arcades()
    this.roadAndWings()
    this.windAltar()
    this.flush()
    this.flushCrowns()
    // Bake flag anchors and phase once. The small travelling fold is shared
    // by visible and shadow vertices, without CPU normal/index uploads.
    const flags = this.cloth.map(({ m,phase,bearing }) => {
      const position=m.geometry.getAttribute('position')
      const fold=new Float32Array(position.count*3)
      if(bearing!==undefined)for(let i=0;i<position.count;i++){
        fold[i*3]=-position.getY(i)
        fold[i*3+1]=-Math.sin(bearing)
        fold[i*3+2]=-Math.cos(bearing)
      }
      m.geometry.setAttribute('flagFold',new T.BufferAttribute(fold,3))
      m.updateMatrix()
      const g=m.geometry.applyMatrix4(m.matrix)
      const bias=phase+m.position.x*.019+m.position.z*.071
      g.setAttribute('flagPhase',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(bias),1))
      return g
    })
    const banners=mergeGeometries(flags)
    for(const flag of flags)flag.dispose()
    this.cloth.length=0
    if(banners && this.textile){
      const displacement=(shader:{uniforms:Record<string,T.IUniform>;vertexShader:string})=>{
        shader.uniforms.flagClock=this.breeze
        shader.uniforms.flagUnfurl=this.flagUnfurl
        shader.vertexShader='attribute float flagPhase; attribute vec3 flagFold; uniform float flagClock,flagUnfurl;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>',`#include <begin_vertex>
            float loose=uv.y;
            float swell=.5+.5*sin(flagClock*1.26+flagPhase-loose*2.17);
            float fold=sin(flagClock*2.51+flagPhase*.92+uv.x*2.8-loose*5.1);
            if (flagFold.x>0.) {
              float spread=flagUnfurl*(.69+.20*swell+.11*fold);
              transformed.y+=flagFold.x*(.88-.49*flagUnfurl+.047*fold*spread);
              transformed.xz+=flagFold.yz*flagFold.x*spread;
            } else {
              transformed+=vec3(.28,.11,-.79)*loose*(.22+.61*swell+.17*fold);
            }`)
      }
      this.textile.onBeforeCompile=displacement
      const mesh=new T.Mesh(banners,this.textile)
      mesh.name='Windbanners'
      mesh.castShadow=mesh.receiveShadow=true
      mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
      mesh.customDepthMaterial.onBeforeCompile=displacement
      banners.computeBoundingSphere()
      banners.boundingSphere!.radius+=1
      this.scene.add(mesh)
    }
  }
  update(t:number) {
    this.breeze.value=t
    const dt=Number.isFinite(this.waymarkTime)?Math.max(0,Math.min(.18,t-this.waymarkTime)):0
    this.waymarkTime=t
    if(this.waymarkLift===this.waymarkTarget)return
    this.waymarkLift=T.MathUtils.damp(this.waymarkLift,this.waymarkTarget,2.1,dt)
    if(Math.abs(this.waymarkLift-this.waymarkTarget)<.001)this.waymarkLift=this.waymarkTarget
    this.flagUnfurl.value=this.waymarkLift
    this.poseWaymarks()
  }
}
