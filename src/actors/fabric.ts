import { BufferAttribute, DynamicDrawUsage, Matrix4, Mesh, Object3D, Vector3 } from 'three'
import { clamp } from '../core/config'
import { meadowWind } from '../world/clouds'
import { CapeClearance } from './cape-clearance'
import { travelerPanels } from './traveler-procedural' 

type Nodes = Record<string, Object3D>
type Link = { a: number; b: number; length: number; stiffness: number }
type ClothKind = 'mantle' | 'collar' | 'scarf'
const fixed = 1 / 60
const v = () => new Vector3()
const target = v(), delta = v(), force = v(), point = v()
const sheathSide = new Vector3(-1, 0, -0.22)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// The capsule chain encloses the lacquered shell, including mouth and end fittings.
// Use coordinates in the existing Sheath socket rather than approximating the sword angle.
export const sayaClothEnvelope = [
  [[0.019, 0.104, 0], [0.022, -0.70, 0], 0.067],
  [[0.022, -0.70, 0], [0.040, -1.314, 0], 0.057],
  [[0.040, -1.314, 0], [0.064, -1.516, 0], 0.043],
] as const

class Capsule {
  a = v()
  b = v()
  private axis = v()
  private unit = v()
  private low = v()
  private high = v()
  private side = v()
  private across = v()
  private length = 1
  private radius = 0

  prepare(radius: number, preferredSide?: Vector3) {
    this.radius = radius
    this.axis.subVectors(this.b, this.a)
    this.length = Math.max(1e-6, this.axis.length())
    this.unit.copy(this.axis).divideScalar(this.length)
    this.low.copy(this.a).min(this.b).addScalar(-radius - 0.05)
    this.high.copy(this.a).max(this.b).addScalar(radius + 0.05)
    this.side.copy(preferredSide ?? target.set(0, 0, -1))
    this.side.addScaledVector(this.unit, -this.side.dot(this.unit)).normalize()
    this.across.crossVectors(this.side, this.unit)
  }

  project(p: Vector3, padding: number) {
    const { low, high } = this
    if (
      p.x < low.x || p.x > high.x || p.y < low.y || p.y > high.y ||
      p.z < low.z || p.z > high.z
    ) return
    delta.subVectors(p, this.a)
    delta.addScaledVector(this.unit, -clamp(delta.dot(this.unit), 0, this.length))
    const d2 = delta.lengthSq(), r = this.radius + padding
    if (d2 >= r * r) return
    if (d2 > 1e-10) p.addScaledVector(delta, r / Math.sqrt(d2) - 1)
    else p.addScaledVector(this.side, r)
  }

  tuckUnder(p: Vector3, padding: number) {
    delta.subVectors(p, this.a)
    const r = this.radius + padding
    const along = delta.dot(this.unit)
    const cross = delta.dot(this.across)
    const shoulder = 0.14
    if (along < -r - shoulder || along > this.length + r + shoulder || Math.abs(cross) > r + shoulder) return
    const overhang = Math.max(0, -along, along - this.length)
    const distance = Math.hypot(overhang, cross)
    const u = clamp((distance - r) / shoulder, 0, 1)
    const inset = Math.sqrt(Math.max(0, r * r - distance * distance))
    // A patch always goes on the body-side of the saya. Projecting vertices to
    // whichever side was closest let a whole triangle bridge through the shell.
    const push = (inset - delta.dot(this.side)) * (1 - u * u * (3 - 2*u))
    if (push > 0) p.addScaledVector(this.side, push)
  }
}

// A constrained lattice carries each high-resolution surface. Both layers take the
// same displacement and the final clearance correction, preserving the seam thickness.
class FabricPanel {
  private rest: Vector3[] = []
  private p: Vector3[] = []
  private old: Vector3[] = []
  private before: Vector3[] = []
  private links: Link[] = []
  private lastFrame = new Matrix4()
  private inverse = new Matrix4()
  private frameChange = new Matrix4()
  private started = false
  private surfaces: {
    mesh: Mesh
    bind: Float32Array
    position: BufferAttribute
    normal: BufferAttribute
    flip: number
  }[] = []
  private sample: { i: number; s: number; t: number }[] = []
  private offsets: Vector3[] = []
  private body = Array.from({ length: 7 }, () => new Capsule())
  private upperArms=[new Capsule(),new Capsule()]
  private saya = sayaClothEnvelope.map(() => new Capsule())
  private floorNormal = v()
  private floor = -Infinity

  constructor(
    private space: Object3D,
    meshes: Mesh[],
    private nx: number,
    private ny: number,
    private cols: number,
    private rows: number,
    private kind: ClothKind,
    private back?: CapeClearance,
  ) {
    for (const [index, mesh] of meshes.entries()) {
      mesh.geometry = mesh.geometry.clone()
      mesh.frustumCulled = false
      mesh.userData.dynamicFabric = true
      const position = mesh.geometry.getAttribute('position') as BufferAttribute
      const normal = mesh.geometry.getAttribute('normal') as BufferAttribute
      position.setUsage(DynamicDrawUsage)
      normal.setUsage(DynamicDrawUsage)
      this.surfaces.push({
        mesh, bind: Float32Array.from(position.array), position, normal,
        flip: kind === 'scarf' || index === 1 ? -1 : 1,
      })
    }
    const source = this.surfaces[0].position
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const p = v().fromBufferAttribute(
        source, Math.round(j * rows / ny) * (cols + 1) + Math.round(i * cols / nx),
      )
      this.rest.push(p)
      this.p.push(p.clone())
      this.old.push(p.clone())
      this.before.push(p.clone())
      this.offsets.push(v())
    }
    const add = (a: number, b: number, stiffness: number) =>
      this.links.push({ a, b, length: this.rest[a].distanceTo(this.rest[b]), stiffness })
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i
      if (i < nx) add(k, k + 1, 0.91)
      if (j < ny) add(k, k + nx + 1, 0.98)
      if (i < nx && j < ny) {
        add(k, k + nx + 2, 0.55)
        add(k + 1, k + nx + 1, 0.55)
      }
      if (j < ny - 1) add(k, k + 2 * (nx + 1), 0.19)
      if (i < nx - 1) add(k, k + 2, 0.20)
    }
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i * nx / cols, f = j * ny / rows
      const x = Math.min(nx - 1, Math.floor(u)), y = Math.min(ny - 1, Math.floor(f))
      this.sample.push({ i: y * (nx + 1) + x, s: u - x, t: f - y })
    }
  }

  reset() { this.started = false }

  private colliders(n: Nodes, onGround: boolean) {
    this.space.updateWorldMatrix(true, false)
    const matrix = this.space.matrixWorld
    this.inverse.copy(matrix).invert()
    const endpoint = (name: string, out: Vector3, x = 0, y = 0, z = 0) =>
      out.set(x, y, z).applyMatrix4(n[name].matrixWorld).applyMatrix4(this.inverse)
    const [trunk, thighR, shinR, thighL, shinL, neck, belt] = this.body
    endpoint('Pelvis', trunk.a, 0, -0.02)
    endpoint('Chest', trunk.b, 0, 0.25)
    trunk.prepare(0.195)
    endpoint('Pelvis', belt.a, -0.071, -0.05)
    endpoint('Pelvis', belt.b, 0.071, -0.05)
    belt.prepare(0.167)
    endpoint('ThighR', thighR.a)
    endpoint('ShinR', thighR.b)
    endpoint('ThighL', thighL.a)
    endpoint('ShinL', thighL.b)
    thighR.prepare(0.111)
    thighL.prepare(0.111)
    endpoint('ShinR', shinR.a)
    endpoint('FootR', shinR.b)
    endpoint('ShinL', shinL.a)
    endpoint('FootL', shinL.b)
    shinR.prepare(0.082)
    shinL.prepare(0.082)
    endpoint('Head', neck.a, 0, 0.075, -0.050)
    endpoint('Head', neck.b, 0, 0.270, -0.065)
    neck.prepare(0.165)
    this.back?.updateFrames()
    if(this.kind==='collar') for(const [index,side] of ['R','L'].entries()){
      const arm=this.upperArms[index]
      endpoint('Arm'+side,arm.a)
      endpoint('Arm'+side,arm.b,0,-.15)
      arm.prepare(.098)
    }
    for (const [i, [a, b, radius]] of sayaClothEnvelope.entries()) {
      const c = this.saya[i]
      endpoint('Sheath', c.a, ...a)
      endpoint('Sheath', c.b, ...b)
      c.prepare(radius, sheathSide)
    }
    // The ground plane is expressed in the moving collar frame for settled fabric.
    this.floorNormal.set(matrix.elements[1], matrix.elements[5], matrix.elements[9])
    this.floor = onGround ? (n.Root ?? n.Pelvis).matrixWorld.elements[13] - matrix.elements[13] + 0.014 : -Infinity
  }

  private project(p: Vector3, margin: number) {
    if (this.kind === 'mantle') for (const c of this.body) c.project(p, margin)
    else if (this.kind === 'scarf') this.body[5].project(p, margin)
    else for(const arm of this.upperArms)arm.project(p,.008)
    for (const c of this.saya) c.tuckUnder(p, margin)
    const depth = this.floor - this.floorNormal.dot(p)
    if (depth > 0) p.addScaledVector(this.floorNormal, depth / this.floorNormal.lengthSq())
    this.back?.project(p)
  }

  step(
    n: Nodes, clock: number, speed: number, turn: number, vertical: number,
    land: number, stroke: number, windX: number, windZ: number, death: number, stepGust: number,
  ) {
    this.colliders(n, death > 0.2)
    this.frameChange.multiplyMatrices(this.inverse, this.lastFrame)
    const m = this.frameChange.elements
    if (!this.started || Math.hypot(m[12], m[13], m[14]) > 2) {
      for (let k = 0; k < this.p.length; k++) {
        this.p[k].copy(this.rest[k])
        this.old[k].copy(this.rest[k])
      }
      this.frameChange.identity()
      this.started = true
    }
    this.lastFrame.copy(this.space.matrixWorld)
    const width = this.nx + 1
    const scarf = this.kind === 'scarf'
    const collar = this.kind === 'collar'
    const run = clamp(speed / 9.4, 0, 1.15) * (1 - death)
    const landing = clamp(land / 0.16, 0, 1)
    for (let k = 0; k < this.p.length; k++) {
      const row = Math.floor(k / width) / this.ny, u = (k % width) / this.nx
      const p = this.p[k], old = this.old[k], rest = this.rest[k]
      if (row === 0) {
        p.copy(rest)
        old.copy(rest)
        this.before[k].copy(rest)
        continue
      }
      // Both Verlet samples move into the current collar frame before interpolation.
      p.applyMatrix4(this.frameChange)
      old.applyMatrix4(this.frameChange)
      this.before[k].copy(p)
      const gust = Math.sin(clock * 3 + row * 5.2 + u * 2.1) +
        0.35 * Math.sin(clock * 5.2 - row * 7.1 - u * 2.8)
      const free = row * row * (collar ? 0.16 : 1)
      const back = scarf ? 1 : clamp(0.66 - rest.z, 0.23, 1)
      target.copy(rest)
      target.x += (0.065 * windX + 0.023 * gust + 0.18 * turn + 0.21 * stroke) * free * (1 - death)
      target.z += (-run * (scarf ? 0.80 : 0.82) * back + 0.046 * windZ - 0.053 * gust * run) * free
      target.y += (run * (scarf ? 0.40 : 0.35) * back + 0.11 * landing - 0.014 * clamp(vertical, -7, 7)) * free
      if (this.kind === 'mantle') {
        target.x += Math.sign(rest.x) * 0.38 * stepGust * free
        target.y += 0.28 * stepGust * free
        target.z -= 0.23 * stepGust * free
      }
      delta.subVectors(p, old).multiplyScalar(mix(scarf ? 0.926 : 0.906, 0.77, death))
      old.copy(p)
      force.subVectors(target, p).multiplyScalar((collar ? 185 : scarf ? 32 : 55) + 57 * (1 - row))
      force.addScaledVector(this.floorNormal, -death * 9)
      force.y -= scarf ? 1.7 : 2.8
      force.x += free * (1.9 * gust + 4.1 * stroke) * (1 - death)
      p.add(delta).addScaledVector(force, fixed * fixed)
    }
    for (let iteration = 0; iteration < 5; iteration++) {
      for (const link of this.links) {
        const a = this.p[link.a], b = this.p[link.b], wa = Number(link.a >= width), wb = Number(link.b >= width)
        if (!wa && !wb) continue
        delta.subVectors(b, a)
        const length = delta.length()
        if (length < 1e-6) continue
        delta.multiplyScalar(link.stiffness * (length - link.length) / (length * (wa + wb)))
        if (wa) a.add(delta)
        if (wb) b.sub(delta)
      }
      for (let k = width; k < this.p.length; k++) this.project(this.p[k], 0.03)
    }
  }

  present(n: Nodes, alpha: number, onGround: boolean) {
    // The collar and saya can move between physics steps. Project the final mesh in
    // their current frames, keeping the whole layered surface clear of the fittings.
    this.colliders(n, onGround)
    const width = this.nx + 1, span = this.cols + 1
    const bind = this.surfaces[0].bind
    for (let k = 0; k < this.p.length; k++) {
      if (this.started) this.offsets[k].lerpVectors(this.before[k], this.p[k], alpha).sub(this.rest[k])
      else this.offsets[k].set(0, 0, 0)
    }
    for (let k = 0; k < this.sample.length; k++) {
      const { i, s, t } = this.sample[k], o = 3 * k
      const a = this.offsets[i], b = this.offsets[i+1], c = this.offsets[i+width], d = this.offsets[i+width+1]
      point.set(
        bind[o] + mix(mix(a.x,b.x,s),mix(c.x,d.x,s),t),
        bind[o+1] + mix(mix(a.y,b.y,s),mix(c.y,d.y,s),t),
        bind[o+2] + mix(mix(a.z,b.z,s),mix(c.z,d.z,s),t),
      )
      if (k >= span) {
        this.project(point, 0.036)
        this.project(point, 0.036)
      } else this.back?.project(point)
      for (const f of this.surfaces) f.position.setXYZ(
        k,
        point.x + f.bind[o] - bind[o],
        point.y + f.bind[o+1] - bind[o+1],
        point.z + f.bind[o+2] - bind[o+2],
      )
    }
    for (const f of this.surfaces) {
      const p = f.position.array, normals = f.normal.array
      for (let j = 0; j <= this.rows; j++) for (let i = 0; i <= this.cols; i++) {
        const k = j * span + i, a = 3 * (k - Number(i > 0)), b = 3 * (k + Number(i < this.cols))
        const c = 3 * (k - (j > 0 ? span : 0)), d = 3 * (k + (j < this.rows ? span : 0))
        const ux = p[b] - p[a], uy = p[b+1] - p[a+1], uz = p[b+2] - p[a+2]
        const vx = p[d] - p[c], vy = p[d+1] - p[c+1], vz = p[d+2] - p[c+2]
        const x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux
        const inv = f.flip / Math.max(1e-8, Math.hypot(x, y, z))
        normals[3*k] = x * inv
        normals[3*k+1] = y * inv
        normals[3*k+2] = z * inv
      }
      f.position.needsUpdate = true
      f.normal.needsUpdate = true
    }
  }

  dispose() { for (const f of this.surfaces) f.mesh.geometry.dispose() }
}

export class TravelerFabric {
  private panels: FabricPanel[]
  private clearance: CapeClearance
  private accumulator = 0
  private time = 0
  private settling = false

  constructor(private nodes: Nodes) {
    const n = nodes
    this.clearance=new CapeClearance(n.Cape,n.Scarf,[n.CapeOuter as Mesh,n.ShoulderMantle as Mesh])
    this.panels = [
      new FabricPanel(n.Cape,[n.CapeOuter as Mesh,n.CapeLining as Mesh],15,7,...travelerPanels.cape,'mantle'),
      new FabricPanel(n.Cape,[n.ShoulderMantle as Mesh],12,6,...travelerPanels.mantle,'collar'),
      new FabricPanel(n.Scarf,[n.ScarfSilk as Mesh],2,9,...travelerPanels.scarf,'scarf',this.clearance),
    ]
  }

  update(
    dt: number, speed: number, turn: number, vertical: number, land: number,
    stroke: number, yaw: number, x: number, z: number, death = 0, stepGust = 0,
  ) {
    this.accumulator += Math.min(dt, 0.1)
    this.time += dt
    this.settling = death > 0.2
    while (this.accumulator + 1e-9 >= fixed) {
      this.accumulator -= fixed
      const field = 0.62 + 0.34 * Math.sin(x * 0.063 + z * 0.083 + this.time * 0.41)
      const angle = Math.atan2(meadowWind.x,meadowWind.y) - yaw + .09*Math.sin(this.time*1.2)
      for (const panel of this.panels) panel.step(
        this.nodes, this.time, speed, clamp(turn, -1.5, 1.5), vertical, land, stroke,
        Math.sin(angle) * field, Math.cos(angle) * field, death, stepGust,
      )
    }
  }

  present() {
    this.nodes.Root.updateWorldMatrix(true, true)
    const alpha = clamp(this.accumulator / fixed, 0, 1)
    const [cape,shoulders,scarf]=this.panels
    cape.present(this.nodes,alpha,this.settling)
    shoulders.present(this.nodes,alpha,this.settling)
    this.clearance.updateSurface()
    scarf.present(this.nodes,alpha,this.settling)
  }

  reset() {
    this.time = 0
    this.accumulator = 0
    this.settling = false
    for (const panel of this.panels) panel.reset()
  }

  dispose() { for (const panel of this.panels) panel.dispose() }
}
