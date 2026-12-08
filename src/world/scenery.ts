import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canopy } from '../render/daylight'
import { rng } from '../core/config'
import type { Physics } from '../core/physics'
import { meadowFinish } from './materials'
import { meadowWind } from './clouds'
import { landscapeShadowLayer } from './visibility'
import { height, meadowStations, northOverlook, roadCenter, towerSite, type GroundContact } from './terrain'
type P = [number, number, number]
const flagColumns = 6, flagRows = 12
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

export class Sculpt {
  b = new Map<string, Batch>()
  rand = rng(5160031)
  private readonly leaves: T.MeshStandardMaterial
  readonly solids: { kind: string; geometry: T.BufferGeometry }[] = []
  private textile?: T.MeshStandardMaterial
  private cloth: { m: T.Mesh; phase: number; wake: boolean }[] = []
  private awoken = false
  private unfurl = 0
  private lastTime?: number
  private clothMesh?: T.Mesh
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
          j === 2 ? 1.035 : 1,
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
    for (let j = 0; j < layers.length - 1; j++)
      for (let i = 0; i < n; i++) {
        const shade = [.90, .97, 1, 1.035][j]
        this.quad('stone', all[j][i], all[j][(i + 1) % n],
            all[j + 1][(i + 1) % n], all[j + 1][i], col, shade)
      }
    for (let i = 1; i < n - 1; i++)
      this.tri('stone', all[4][0], all[4][i], all[4][i + 1], col)
    if (s > 0.59) this.physics.cameraHull(all.flat())
    if (collide) this.physics.rock(x, z, 0.67 * s, 0.8 * s)
    if (s > 0.52) this.contacts.push({ x, z, radius: 1.19 * s, strength: 0.68 })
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
  banner(x: number, y: number, z: number, s: number, angle: number, wake = false) {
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
    this.cloth.push({ m, phase: this.rand() * 6, wake })
    this.branch(
      [
        [x - w * Math.cos(angle) * .59, y + .03, z + w * Math.sin(angle) * .59],
        [x + w * Math.cos(angle) * .59, y + .03, z - w * Math.sin(angle) * .59],
      ],
      [0.035 * s, 0.035 * s],
      '#776548',
      'bark',
      5,
    )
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

  private stele(x: number, z: number, h: number, yaw: number, cut = 1) {
    const y = height(x,z) - .2
    const w = .23*h + .19, d = .48*w + .20
    this.carved(x,y,z,yaw,d,[
      [-w/2,0],[w/2,0],[w*.43,h*(cut===1 ? .89 : .98)],[w*.11,h],[-w*.39,h*(cut===1 ? .98 : .81)],
    ], cut===1 ? '#b7b29d' : '#a2a899', Math.min(.12,.06*w))
    this.physics.block(x,y+h*.47,z,w*.47,h*.47,d*.5,yaw)
    this.contacts.push({x,z,radius:w*1.25,strength:.75})
    if (h < 2.7) return
    // One incised stroke survives on the weather side.
    const cos = Math.cos(yaw), sin = Math.sin(yaw), face = d*.5 + Math.min(.12,.06*w) + .012
    const glyph = (u: number,v: number): P => [x+u*cos+face*sin,y+v,z-u*sin+face*cos]
    this.tri('stone',glyph(-w*.095,h*.74),glyph(w*.035,h*.76),glyph(w*.005,h*.48),'#8d927f')
  }

  private standard(x: number, z: number, h: number) {
    const y = height(x,z)
    this.block(x,y-.22,z,.79,.57,.83,.08,'#aaa795')
    this.branch([[x,y-.16,z],[x,y+h,z]], [.11,.068], '#73644e')
    this.banner(x+.53,y+h-.1,z,1.55,.06)
    this.physics.rock(x,z,.16,h)
  }

  private grove() {
    // A break in the western canopy runs from the first clearing to the memory stone.
    const trees = [
      [-12,65,1.52], [-62,-26,1.74], [-70,-57,1.65], [-47,-47,1.45],
      [-59,-13,1.15],[-70,-19,1.2],[-81,-29,1.15],[-72,-39,1.32],[-83,-48,1.17],
      [-43,-19,1.22],[-41,-34,1.25],[-51,-58,1.27],[-55,-77,1.38],[-76,-77,1.15],
      [-84,-64,1.1],[-89,-22,1.18],[-33,-28,.97],[-77,12,1.16],[-37,18,1.12],
      [36,37,1.24],[68,9,1.25],[75,-31,.93],[78,-63,1.18],[52,-87,.97],
      [-29,93,.94],[54,103,1.08],[-96,59,1.1],[-103,-90,.94],[-44,-100,.91],
      [103,43,.94],[101,-86,.88],[85,83,1.02],[-111,1,1.15],
    ]
    for (const [i,[x,z,s]] of trees.entries()) this.tree(x,z,s,i===1)
  }

  private altar() {
    const [cx,cz] = meadowStations[5].center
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
      const z = -83.5 - .62*i, x = roadCenter(z)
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
    // Each cloth standard is oriented towards one of the three distant passes.
    for (const [dx,dz,h,yaw] of [[-5.5,.1,3.6,.63],[4.6,1.4,3.1,-.4],[6.7,-.8,4.2,-.7]]) {
      const wx = northOverlook.x+dx, wz = northOverlook.z+dz
      this.stele(wx,wz,h,yaw)
      this.banner(wx+.59*Math.cos(yaw),height(wx,wz)+h*.77,wz-.59*Math.sin(yaw)+.14,1.48,yaw,true)
    }
  }

  build() {
    this.grove()
    this.arch(-44,6.4,6.7,2.55,[])
    this.arch(-55,7.3,7.7,2.85,[6,7])
    this.arch(-66,6.2,5.85,2.45,[3,4,5,6])
    // A lateral aisle once continued east from the first gate. Only a battered
    // launch and the far abutment survive; the central passage is unobstructed.
    const aisle = roadCenter(-44)+7.13, aisleY = height(roadCenter(-44),-44)
    this.carved(aisle,aisleY,-44,0,2.48,[
      [.16,6.1],[1.76,6.32],[3.85,8.5],[5.66,9.05],[5.26,10.34],[2.85,9.78],[.16,8.04],
    ],'#b4b098',.075)
    const farPier = aisle+10.8, foot = height(farPier,-44)-.35
    this.carved(farPier,foot,-44,0,2.4,[
      [-1.56,0],[1.63,0],[1.27,5.23],[.58,6.01],[-.88,5.28],
    ],'#afa995',.11)
    this.physics.block(farPier,foot+2.55,-44,1.38,2.64,1.16)
    // A single buttress holds the second gate's lee shoulder.
    const brace=roadCenter(-55)-8.03, braceBase=height(brace,-55)-.4
    this.carved(brace,braceBase,-55.32,0,3.30,[
      [-4.45,0],[.16,0],[.16,7.51],[-1.30,6.92],[-3.84,2.20],
    ],'#aeab98',.12)
    this.physics.block(brace-2.14,braceBase+1.35,-55.32,2.02,1.35,1.53)
    // The last shoulder fell outward, leaving a much lower open pair of ribs.
    const fallen = roadCenter(-66)-10.1, bed=height(fallen,-68)-.34
    this.carved(fallen,bed,-68,-.35,2.06,[
      [-3.28,0],[2.55,0],[2.93,.87],[1.29,2.02],[-2.84,1.17],
    ],'#b5b09c',.12)
    this.physics.block(fallen,bed+.51,-68,2.77,.57,.95,-.35)
    const central = roadCenter(-55)
    this.banner(central+7.95,height(central,-55)+7.8,-53.34,1.74,.08)
    this.banner(roadCenter(-44)-7.07,height(roadCenter(-44),-44)+6.6,-42.55,1.15,0)
    for (const [z,offset,h] of [[56,7,1.8],[40,-5.5,3.1],[25,7.4,2.4],[12,-9.3,1.7],
      [-4,7.5,2.2],[-18,-6.5,1.5],[-37,10.5,2.65],[-75,-7.1,1.85]]) {
      this.stele(roadCenter(z)+offset,z,h,.17*Math.sign(offset))
    }
    this.standard(roadCenter(32)+8,32,5.7)
    this.standard(roadCenter(7)-8,7,4.8)
    this.stele(-60,-51,4.25,-.38,0)
    const shardY = height(-58.75,-50.3)-.22
    this.carved(-58.75,shardY,-50.3,.84,.58,[[-1.04,0],[1.04,0],[.98,.37],[-.63,.84],[-1.02,.59]],'#a2a899',.05)
    this.physics.block(-58.75,shardY+.24,-50.3,.91,.24,.29,.84)
    for (const [x,z,h,angle] of [
      [58,-53,6.9,-.48],[62,-48,4.7,-.29],[65,-42,2.9,-.56],[44,-53,3.5,.15],
      [57,-32,2.2,-.18],[67,-56,1.85,.31],[-74,-67,2.1,-.26],[-60,-75,1.53,.44],
    ]) this.stele(x,z,h,angle,0)
    // Large grouped outcrops leave the six sparring floors, old road and both
    // branch paths navigable. Their mass is concentrated on the east escarpment.
    for (const [x,z,s] of [
      [67,-47,6.5],[73,-50,4],[68,-37,4.2],[66,-68,4.6],[39,-60,3.3],
      [49,-28,3.7],[80,-58,5.7],[-77,-48,5.1],[-77,-53,2.6],[-90,-19,4.5],
      [-59,-88,4.8],[90,32,4.9],[91,37,2.4],[-32,41,2.6],[35,52,2.1],
      [44,68,3.3],[-22,91,3.4],[39,-100,3.1],[-29,-95,3.8],[-94,95,4.1],
    ]) this.rock(x,z,s,'#a8ac99',true)
    this.altar()
    this.flush()
    this.flushCrowns()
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
      banners.boundingSphere!.radius += 6
      this.scene.add(this.clothMesh)
    }
  }
  setWaymarksAwake(awake: boolean) {
    this.awoken = awake
  }
  update(t: number) {
    this.breeze.value = t
    if (!this.clothMesh) return
    const dt = Math.max(0, Math.min(.2, t - (this.lastTime ?? t)))
    this.lastTime = t
    this.unfurl = T.MathUtils.damp(this.unfurl, this.awoken ? 1 : 0, 1.9, dt)
    const geometry = this.clothMesh.geometry
    const positions = geometry.attributes.position
    let offset = 0
    for (const { m, phase, wake } of this.cloth) {
      const base = m.geometry.attributes.position
      const gust = .52 + .32 * Math.sin(phase + t * 1.6)
      const spread = wake ? this.unfurl : .84
      for (let i = 0; i < base.count; i++) {
        const f = Math.floor(i / flagColumns) / (flagRows - 1)
        const length = -base.getY(i)
        const swell = Math.sin(t * 3.8 + phase - 6 * f)
        const reach = length * spread * (.54 + .35 * gust + .11 * swell)
        A.fromBufferAttribute(base, i).applyMatrix4(m.matrix)
        const drop = wake ? .13 + .56 * spread : .87
        positions.setXYZ(offset + i, A.x + reach * meadowWind.x,
          m.position.y - length * drop + reach * .09 * swell,
          A.z + reach * meadowWind.y)
      }
      offset += base.count
    }
    positions.needsUpdate = true
    geometry.computeVertexNormals()
  }
}
