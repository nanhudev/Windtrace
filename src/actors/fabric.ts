import { BufferAttribute, DynamicDrawUsage, Matrix4, Mesh, Object3D, Vector3 } from 'three'
import { clamp } from '../core/config'
import { meadowWind } from '../world/clouds'
import { CapeClearance } from './cape-clearance'
import { travelerPanels } from './traveler-procedural'

type Nodes = Record<string, Object3D>
type Link = { a: Vector3; b: Vector3; length: number; left: number; right: number }
type ClothKind = 'mantle' | 'collar' | 'scarf'
const fixed = 1 / 120
const iterations = 5
const gravity = 9.81
const v = () => new Vector3()
const delta = v(), force = v(), point = v(), air = v(), contact = v()
const sheathSide = new Vector3(-1, 0, -0.22)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)

// Continuous at both ends of the contact band, with full correction inside the shell.
function softContact(depth: number, band: number) {
  if (depth <= -band) return 0
  if (depth >= band) return depth
  return (depth + band) ** 2 / (4 * band)
}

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
    this.side.copy(preferredSide ?? point.set(0, 0, -1))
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
    const distance = delta.length(), r = this.radius + padding
    const push = softContact(r - distance, 0.014)
    if (push <= 0) return
    if (distance > 1e-5) p.addScaledVector(delta, push / distance)
    else p.addScaledVector(this.side, push)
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
    const rounded = Math.sqrt(Math.max(0, r * r - distance * distance) + 0.006 ** 2)
    // Retain the inner route around the saya mouth throughout the draw.
    const push = softContact(rounded - delta.dot(this.side), 0.010) * (1 - smooth(u))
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
  private breeze = v()
  private down = v()
  private skin: { points: Vector3[]; cols: number; rows: number }
  private pinned: number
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
    this.skin = { points: this.p, cols: nx, rows: ny }
    this.pinned = nx + 1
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
      const x = i * cols / nx, y = j * rows / ny
      const col = Math.min(cols - 1, Math.floor(x)), row = Math.min(rows - 1, Math.floor(y))
      const a = row * (cols + 1) + col, b = a + cols + 1
      const p = v().fromBufferAttribute(source, a)
        .lerp(v().fromBufferAttribute(source, a + 1), x - col)
        .lerp(v().fromBufferAttribute(source, b)
          .lerp(v().fromBufferAttribute(source, b + 1), x - col), y - row)
      this.rest.push(p)
      this.p.push(p.clone())
      this.old.push(p.clone())
      this.before.push(p.clone())
      this.offsets.push(v())
    }
    const add = (i: number, j: number, stiffness: number) => {
      const a = this.p[i], b = this.p[j]
      const left = i < this.pinned ? 0 : 1
      const right = j < this.pinned ? 0 : 1
      if (left + right) this.links.push({
        a, b, length: a.distanceTo(b),
        left: stiffness * left / (left + right), right: stiffness * right / (left + right),
      })
    }
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i
      if (i < nx) add(k, k + 1, 0.87)
      if (j < ny) add(k, k + nx + 1, 0.96)
      if (i < nx && j < ny) {
        add(k, k + nx + 2, 0.46)
        add(k + 1, k + nx + 1, 0.46)
      }
      if (j < ny - 1) add(k, k + 2 * (nx + 1), kind === 'collar' ? 0.23 : 0.11)
      if (i < nx - 1) add(k, k + 2, 0.14)
    }
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = i * nx / cols, f = j * ny / rows
      const x = Math.min(nx - 1, Math.floor(u)), y = Math.min(ny - 1, Math.floor(f))
      this.sample.push({ i: y * (nx + 1) + x, s: u - x, t: f - y })
    }
  }

  get lattice() { return this.skin }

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
    this.down.copy(this.floorNormal).multiplyScalar(-gravity / this.floorNormal.lengthSq())
    this.floor = onGround ? (n.Root ?? n.Pelvis).matrixWorld.elements[13] - matrix.elements[13] + 0.014 : -Infinity
  }

  private collide(p: Vector3, padding: number) {
    if (this.kind === 'mantle') for (const c of this.body) c.project(p, .013)
    else if (this.kind === 'scarf') this.body[5].project(p, .012)
    else for (const arm of this.upperArms) arm.project(p, .008)
    for (const c of this.saya) c.tuckUnder(p, padding)
    const depth = this.floor - this.floorNormal.dot(p)
    if (depth > 0) p.addScaledVector(this.floorNormal, depth / this.floorNormal.lengthSq())
    this.back?.project(p)
  }

  step(
    n: Nodes, clock: number, windX: number, windZ: number,
    stroke: number, death: number, gust: number, wake: number,
  ) {
    this.colliders(n, death > 0.2)
    this.frameChange.multiplyMatrices(this.inverse, this.lastFrame)
    const m = this.frameChange.elements
    if (!this.started || Math.hypot(m[12], m[13], m[14]) > 1.65) {
      for (let k = 0; k < this.p.length; k++) {
        this.p[k].copy(this.rest[k])
        this.old[k].copy(this.rest[k])
      }
      this.frameChange.identity()
      this.started = true
    }
    this.lastFrame.copy(this.space.matrixWorld)
    // Apply the world wind in the collar frame without rotating the cloth's inertia.
    const inv = this.inverse.elements
    this.breeze.set(inv[0]*windX + inv[8]*windZ, inv[1]*windX + inv[9]*windZ, inv[2]*windX + inv[10]*windZ)
    const scarf = this.kind === 'scarf', collar = this.kind === 'collar'
    const damping = Math.exp(-(collar ? 3.3 : scarf ? 1.45 : 1.85) * fixed)
    for (let k = 0; k < this.p.length; k++) {
      const p = this.p[k], old = this.old[k], rest = this.rest[k]
      if (k < this.pinned) {
        p.copy(rest)
        old.copy(rest)
        this.before[k].copy(rest)
        continue
      }
      p.applyMatrix4(this.frameChange)
      old.applyMatrix4(this.frameChange)
      this.before[k].copy(p)
      const row = Math.floor(k / this.pinned) / this.ny
      const u = (k % this.pinned) / this.nx
      const flutter = Math.sin(clock * 7.9 - row * 5.2 + u * 4.4)
      const slack = Math.sin(row * 1.4)
      const airflow = (1 - .83 * death) * (collar ? .44 : 1)
      delta.subVectors(p, old)
      air.copy(this.breeze)
      // The wake is a short gust through the trailing edge, in velocity units.
      air.x += slack * (1.7 * stroke + flutter * .46 + Math.sign(rest.x) * gust * .66)
      air.y += slack * (gust * .89 + wake * .66 + flutter * .23)
      air.z -= slack * gust * 3.5
      air.addScaledVector(delta, -1 / fixed)
      air.clampLength(0, 15)
      const slip = air.length()
      force.copy(this.down).addScaledVector(air, airflow * (.52 + .17 * slip))
      const lift = airflow * slack * clamp(-air.z, 0, 9) * (scarf ? .57 : .43)
      force.addScaledVector(this.down, -lift / gravity)
      // Weak shape memory is concentrated near the sewn edge. The hem and the
      // scarf tail respond to tension, gravity and the air, not an animated target.
      const memory = collar ? 15 : (scarf ? 4 : 12) * (1 - row) ** 4
      force.addScaledVector(contact.subVectors(rest, p), memory * (1 - death))
      old.copy(p)
      p.addScaledVector(delta, damping).addScaledVector(force, fixed * fixed)
    }
    for (let iteration = 0; iteration < iterations; iteration++) {
      for (const { a, b, length, left, right } of this.links) {
        delta.subVectors(b, a)
        const span = delta.length()
        if (span <= 1e-7) continue
        delta.multiplyScalar((span - length) / span)
        a.addScaledVector(delta, left)
        b.addScaledVector(delta, -right)
      }
      for (let k = this.pinned; k < this.p.length; k++) {
        const p = this.p[k]
        contact.copy(p)
        this.collide(p, .031)
        // Absorb correction into Verlet history so a moving collider doesn't
        // turn the normal impulse into a bounce on the following step.
        this.old[k].addScaledVector(contact.subVectors(p, contact), .78)
      }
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
      if (k >= span) this.collide(point, .040)
      else this.back?.project(point)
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
      new FabricPanel(n.Cape,[n.CapeOuter as Mesh,n.CapeLining as Mesh],22,12,...travelerPanels.cape,'mantle'),
      new FabricPanel(n.Cape,[n.ShoulderMantle as Mesh],16,6,...travelerPanels.mantle,'collar'),
      new FabricPanel(n.Scarf,[n.ScarfSilk as Mesh],4,15,...travelerPanels.scarf,'scarf',this.clearance),
    ]
  }

  update(
    dt: number, _speed: number, turn: number, vertical: number, land: number,
    stroke: number, _yaw: number, x: number, z: number, death = 0, stepGust = 0,
  ) {
    this.accumulator += Math.min(dt, 0.1)
    this.settling = death > 0.2
    while (this.accumulator + 1e-9 >= fixed) {
      this.accumulator -= fixed
      this.time += fixed
      const field = 1.55 + 0.92 * Math.sin(x * 0.063 + z * 0.083 + this.time * 1.07)
      const breezeX = meadowWind.x * field, breezeZ = meadowWind.y * field
      const flick = clamp(stroke + turn * .23, -1.8, 1.8)
      const wake = Math.min(1.5, land * 6 + Math.max(0, -vertical) * .05)
      const [cape, shoulders, scarf] = this.panels
      for (const panel of [cape, shoulders]) panel.step(
        this.nodes, this.time, breezeX, breezeZ, flick, death, stepGust, wake,
      )
      this.clearance.updateLattice(cape.lattice, shoulders.lattice)
      scarf.step(this.nodes, this.time, breezeX, breezeZ, flick, death, stepGust, wake)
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
    // The knot caps the ribbon where its sewn edge clears the moving mantle.
    const edge = (this.nodes.ScarfSilk as Mesh).geometry.attributes.position
    this.nodes.ScarfKnot.position.fromBufferAttribute(edge, travelerPanels.scarf[0] / 2)
    this.nodes.ScarfKnot.position.z -= .012
  }

  reset() {
    this.time = 0
    this.accumulator = 0
    this.settling = false
    for (const panel of this.panels) panel.reset()
  }

  dispose() { for (const panel of this.panels) panel.dispose() }
}
