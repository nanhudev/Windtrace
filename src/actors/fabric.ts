import {
  Bone, Box3, BufferAttribute, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Object3D,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from 'three'
import { clamp } from '../core/config'
import { meadowWind } from '../world/clouds'
import { draperyColors, travelerCape, travelerScarf } from './traveler-material'
import { smooth } from './traveler-sculpt'

const step = 1 / 120
const margin = .014
type Nodes = Record<string, Object3D>
type Support = { bone: number; box: Box3 }
type Section = Support[]
type Drapery = { mesh: SkinnedMesh; bones: Bone[]; sections: Section[]; rest: Vector3[] }
const drapery = new WeakMap<SkinnedMesh, Drapery>()
const scratch = new Vector3(), transformed = new Box3()

function addSupport(section: Section, bone: number, vertex: Vector3) {
  let entry = section.find(part => part.bone === bone)
  if (!entry) {
    entry = { bone, box: new Box3() }
    section.push(entry)
  }
  entry.box.expandByPoint(vertex)
}

function boundVertex(mesh: SkinnedMesh, section: Section, index: number, local: Matrix4[]) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  for (let j = 0; j < 4; j++) {
    if (!skinWeight.getComponent(index, j)) continue
    const bone = skinIndex.getComponent(index, j)
    addSupport(section, bone, scratch.fromBufferAttribute(position, index).applyMatrix4(local[bone]))
  }
}

function skinLocal(mesh: SkinnedMesh) {
  return mesh.skeleton.boneInverses.map(matrix => matrix.clone().multiply(mesh.bindMatrix))
}

// Bounds enclose every contribution of every vertex in a strip. Since linear
// skinning and triangle interpolation are convex, a half-space that clears
// all these supports clears the entire strip, including the spaces between ribs.
export function buildDrapery(parent: Object3D, scarf: boolean, seam?: Bone) {
  const length = scarf ? .71 : .98
  const stations = scarf ? [0,.065,.27,.57,.82,1] : [0,.045,.17,.36,.58,.80,1]
  const ribs = stations.length
  const columns = scarf ? 8 : 24, rowsPerRib = 4
  const stitches = seam ? 1 : 0
  const rows = (ribs - 1) * rowsPerRib + stitches, width = columns + 1
  const bones: Bone[] = [], rest: Vector3[] = []
  const positions: number[] = [], indices: number[] = [], indicesSkin: number[] = []
  const skin: number[] = [], colors: number[] = []
  for (let i = 0; i < ribs; i++) {
    const bone = new Bone()
    bone.name = (scarf ? 'Ribbon' : 'Mantle') + 'Rib' + i
    const interval = stations[i] - (stations[i-1] ?? 0)
    bone.position.set(0, -length * interval, -.175 * interval)
    const anchor = bones.at(-1) ?? parent
    anchor.add(bone)
    rest.push(bone.position.clone())
    bones.push(bone)
  }
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const u = 2 * i / columns - 1
    const stitch = !!seam && j === 0
    const row = Math.max(0,j - stitches)
    const rib = Math.min(ribs - 2, Math.floor(row / rowsPerRib))
    const f = row / rowsPerRib - rib
    const t = stations[rib] + (stations[rib+1] - stations[rib]) * f
    const spread = scarf ? (.035 + .024 * smooth(0,.19,t)) * (1 - .45 * t**4)
      : .131 + .174 * smooth(0,.23,t) + .039 * t
    // Three broad folds shape the silhouette. The panel stays behind the
    // shoulders and opens outboard in a single cut, with a slanted hem.
    const tuck = smooth(.12,.62,t)
    const x = u * spread + (scarf ? -.050 * t * t : -.099 * tuck - .066 * Math.max(0,u) * tuck)
    const collar = scarf ? .008 * u * t : .035 * (1 - smooth(.077,.138,Math.abs(x)))
    const y = -t * length + collar * (1 - smooth(0,.24,t))
      + (scarf ? .026 * u : .041 + .043 * u - .044 * u*u) * t ** 3
    const z = (scarf ? stitch ? -.014 : -.024 : -.035) - (scarf ? .20 * t : .18 * t + .105 * u * u * t)
      + (scarf ? .023 * u * t : .020 * Math.cos(3.4 * Math.PI * u) * t)
    positions.push(x, y, z)
    colors.push(...draperyColors(u,t,scarf))
    indicesSkin.push(stitch ? ribs : rib, rib + 1, 0, 0)
    skin.push(stitch ? 1 : 1 - f, stitch ? 0 : f, 0, 0)
    if (j < rows && i < columns) {
      const a = j * width + i, b = a + 1, c = a + width, d = c + 1
      indices.push(a, b, c, b, d, c)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indicesSkin, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(skin, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = new SkinnedMesh(geometry, scarf ? travelerScarf : travelerCape)
  mesh.name = scarf ? 'ScarfSilk' : 'CapeOuter'
  mesh.userData.gridWidth = width
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  parent.updateWorldMatrix(true, true)
  mesh.bind(new Skeleton(seam ? [...bones,seam] : bones), mesh.matrixWorld.clone())
  const local = skinLocal(mesh)
  const sections = Array.from({ length: ribs - 1 }, (): Section => [])
  for (let i = 0; i < sections.length; i++) {
    const start = (i * rowsPerRib + stitches) * width
    const end = ((i + 1) * rowsPerRib + stitches + 1) * width
    for (let j = start; j < end; j++)
      boundVertex(mesh, sections[i], j, local)
  }
  drapery.set(mesh, { mesh, bones, rest, sections })
  return mesh
}

const bodyLayout = new WeakMap<BufferGeometry, Section[]>()

function bodySupports(mesh: SkinnedMesh) {
  const cached = bodyLayout.get(mesh.geometry)
  if (cached) return cached
  const { position } = mesh.geometry.attributes
  const index = mesh.geometry.index!
  const bins = new Map<string, Section>()
  const local = skinLocal(mesh)
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3
    const key = Math.floor(x / .085) + ':' + Math.floor(y / .093)
    let section = bins.get(key)
    if (!section) {
      section = []
      bins.set(key, section)
    }
    for (const point of [a,b,c]) boundVertex(mesh, section, point, local)
  }
  const sections = [...bins.values()]
  bodyLayout.set(mesh.geometry, sections)
  return sections
}

function weaponSupports(sheath: Object3D) {
  // Use the real saya geometry, including its metal mouth. Each band bounds
  // complete triangles, so even a blade crossing two height bands has no gap.
  const bins = new Map<number, Box3>()
  const inverse = sheath.matrixWorld.clone().invert()
  const points = [new Vector3(), new Vector3(), new Vector3()]
  sheath.traverse(node => {
    if (!(node instanceof Mesh) || !node.name.startsWith('Saya')) return
    const local = new Matrix4().multiplyMatrices(inverse, node.matrixWorld)
    const { position } = node.geometry.attributes
    const index = node.geometry.index!
    for (let i = 0; i < index.count; i += 3) {
      for (let j = 0; j < 3; j++) points[j].fromBufferAttribute(position, index.getX(i + j)).applyMatrix4(local)
      const band = Math.floor((points[0].y + points[1].y + points[2].y) / .24)
      let box = bins.get(band)
      if (!box) {
        box = new Box3()
        bins.set(band, box)
      }
      for (const point of points) box.expandByPoint(point)
    }
  })
  return [...bins.values()]
}

function poseBounds(sections: Section[], frames: Matrix4[], output: Box3[]) {
  for (let i = 0; i < sections.length; i++) {
    const bounds = output[i].makeEmpty()
    for (const { bone, box } of sections[i]) bounds.union(transformed.copy(box).applyMatrix4(frames[bone]))
  }
}

class Chain {
  private readonly pitch: Float64Array
  private readonly yaw: Float64Array
  private readonly pitchRate: Float64Array
  private readonly yawRate: Float64Array
  private readonly required: Float64Array
  private readonly allowance: Float64Array
  private readonly inverse = new Matrix4()
  private readonly back = new Vector3()
  private readonly frames: Matrix4[]
  readonly boxes: Box3[]

  constructor(private readonly data: Drapery, private readonly scarf: boolean) {
    const count = data.bones.length
    this.pitch = new Float64Array(count)
    this.yaw = new Float64Array(count)
    this.pitchRate = new Float64Array(count)
    this.yawRate = new Float64Array(count)
    this.required = new Float64Array(count)
    this.allowance = new Float64Array(count)
    this.frames = data.bones.map(() => new Matrix4())
    this.boxes = data.sections.map(() => new Box3())
    this.reset()
  }

  reset() {
    this.pitch.fill(this.scarf ? .17 : .047)
    this.pitch[0] = 0
    this.pitchRate.fill(0)
    this.yaw.fill(0)
    this.yawRate.fill(0)
    this.allowance.fill(0)
  }

  advance(speed: number, wind: number, inertia: number, time: number) {
    for (let i = 1; i < this.pitch.length; i++) {
      const t = i / (this.pitch.length - 1)
      const wave = Math.sin(time * 4 - 2.45 * t) * (.022 + .032 * speed)
      const lift = (this.scarf ? .15 : .047) + (.18 - .13 * t) * speed + (wind * .08 + wave) * t
      const sweep = inertia * (.12 + .16 * t) + wind * .035 + wave
      const stiffness = (this.scarf ? 71 : 93) - 25 * t
      const damping = (this.scarf ? 11 : 15) - 3 * t
      this.pitchRate[i] += ((lift - this.pitch[i]) * stiffness - this.pitchRate[i] * damping) * step
      this.yawRate[i] += ((sweep - this.yaw[i]) * stiffness - this.yawRate[i] * damping) * step
      this.pitch[i] = clamp(this.pitch[i] + this.pitchRate[i] * step, 0, this.scarf ? .58 : .44)
      this.yaw[i] = clamp(this.yaw[i] + this.yawRate[i] * step, -.31, .31)
      if (this.pitch[i] === 0 || this.pitch[i] >= (this.scarf ? .58 : .44)) this.pitchRate[i] = 0
      if (Math.abs(this.yaw[i]) === .31) this.yawRate[i] = 0
    }
  }

  present(toCape: Matrix4, obstacles: Box3[], saya: Box3[], elapsed: number) {
    const { bones, rest, sections } = this.data
    for (let i = 0; i < bones.length; i++) {
      bones[i].position.copy(rest[i])
      bones[i].rotation.set(this.pitch[i], this.yaw[i], 0, 'YXZ')
    }
    const sample = () => {
      bones[0].updateWorldMatrix(true, true)
      for (let i = 0; i < bones.length; i++) this.frames[i].multiplyMatrices(toCape, bones[i].matrixWorld)
      poseBounds(sections, this.frames, this.boxes)
    }
    sample()
    this.required.fill(0)
    for (let i = 0; i < this.boxes.length; i++) {
      const slab = this.boxes[i]
      // The only allowed correction is along the back direction. A soft
      // approach band anticipates a lateral overlap. Inside the overlap this is
      // an exact separating plane applying to all the vertices of the strip.
      let setback = Math.max(0, slab.max.z + .075)
      for (const obstacle of obstacles) {
        const gap = Math.max(0, slab.min.x - obstacle.max.x, obstacle.min.x - slab.max.x,
          slab.min.y - obstacle.max.y, obstacle.min.y - slab.max.y)
        if (gap >= .055) continue
        const separation = (slab.max.z - obstacle.min.z + margin) * (1 - smooth(0,.055,gap))
        setback = Math.max(setback, separation)
      }
      for (const { bone } of sections[i]) this.required[bone] = Math.max(this.required[bone], setback)
    }
    const gapXY = (a: Box3, b: Box3) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x,
      a.min.y - b.max.y, b.min.y - a.max.y)
    const forbidden: { supports: Section; front: number; back: number }[] = []
    for (const [i, slab] of this.boxes.entries()) for (const obstacle of saya) {
      if (gapXY(slab, obstacle) > 0) continue
      forbidden.push({ supports: sections[i],
        front: slab.min.z - obstacle.max.z - margin,
        back: slab.max.z - obstacle.min.z + margin })
    }
    for (let i = 0; i < bones.length; i++)
      this.required[i] = Math.max(this.required[i], this.allowance[i] - .83 * elapsed)
    let added = false
    do {
      // Keep neighbouring ribs from making a sudden fold. Adding setback
      // preserves the body half-spaces and cannot pull cloth through them.
      for (let i = 1; i < bones.length; i++) this.required[i] = Math.max(this.required[i], this.required[i-1] - .15)
      for (let i = bones.length - 2; i >= 0; i--) this.required[i] = Math.max(this.required[i], this.required[i+1] - .15)
      added = false
      for (const { supports, front, back } of forbidden) {
        // The saya can already be behind a strip. Remain outside on that side
        // when possible. Otherwise clear its rearmost plane with the whole strip.
        if (supports.every(({bone}) => this.required[bone] <= front)
          || supports.every(({bone}) => this.required[bone] >= back)) continue
        for (const { bone } of supports) this.required[bone] = Math.max(this.required[bone],back)
        added = true
      }
    } while (added)
    for (let i = 0; i < bones.length; i++) {
      this.allowance[i] = this.required[i]
      const parent = bones[i].parent!
      this.inverse.multiplyMatrices(toCape, parent.matrixWorld).invert()
      const shift = this.allowance[i] - (i === 0 ? 0 : this.allowance[i-1])
      this.back.set(0,0,-shift).applyMatrix4(this.inverse)
      const frame = this.inverse.elements
      this.back.x -= frame[12]
      this.back.y -= frame[13]
      this.back.z -= frame[14]
      bones[i].position.add(this.back)
      bones[i].updateWorldMatrix(false, false)
    }
    sample()
  }

  dispose() {
    this.data.mesh.geometry.dispose()
    this.data.mesh.skeleton.dispose()
  }
}

export class TravelerFabric {
  private readonly cape: Chain
  private readonly scarf: Chain
  private readonly body: SkinnedMesh
  private readonly sections: Section[]
  private readonly bodyBounds: Box3[]
  private readonly frames: Matrix4[]
  private readonly sheathBounds: Box3[]
  private readonly localSheath: Box3[]
  private readonly toCape = new Matrix4()
  private readonly sheathFrame = new Matrix4()
  private accumulator = 0
  private elapsed = 0
  private time = 0
  private heading: number | undefined
  private inertia = 0

  constructor(private readonly nodes: Nodes, private readonly sheath = nodes.Sheath) {
    nodes.Root.updateWorldMatrix(true,true)
    sheath.updateWorldMatrix(true,true)
    this.body = nodes.TravelerBody as SkinnedMesh
    this.cape = new Chain(drapery.get(nodes.CapeOuter as SkinnedMesh)!, false)
    this.scarf = new Chain(drapery.get(nodes.ScarfSilk as SkinnedMesh)!, true)
    this.sections = bodySupports(this.body)
    this.bodyBounds = this.sections.map(() => new Box3())
    this.frames = this.body.skeleton.bones.map(() => new Matrix4())
    this.localSheath = weaponSupports(sheath)
    this.sheathBounds = this.localSheath.map(() => new Box3())
  }

  update(dt: number, speed: number, turn: number, vertical: number, land: number,
    stroke: number, yaw: number, x: number, z: number, death = 0, stepGust = 0, wind?: number) {
    if (dt <= 0) return
    this.elapsed += dt
    this.accumulator += Math.min(dt, .10)
    const delta = yaw - (this.heading ?? yaw)
    const angularVelocity = Math.atan2(Math.sin(delta), Math.cos(delta)) / dt
    this.heading = yaw
    const spin = clamp(angularVelocity * -.095 - turn * .21 + stroke * .37, -1.35, 1.35)
    const wake = clamp(speed * .116 + stepGust * .42 + land * .14 + Math.max(0,-vertical) * .014,0,1.35) * (1 - death)
    while (this.accumulator + 1e-9 >= step) {
      this.accumulator -= step
      this.time += step
      this.inertia += (spin - this.inertia) * (1 - Math.exp(-step * 7))
      const breeze = wind ?? (.62 + .29 * Math.sin(x * .063 + z * .083 + this.time * 1.1)) *
        (meadowWind.x * Math.cos(yaw) - meadowWind.y * Math.sin(yaw))
      this.cape.advance(wake, breeze, this.inertia, this.time)
      this.scarf.advance(wake, breeze, this.inertia, this.time)
    }
  }

  present() {
    this.nodes.Root.updateWorldMatrix(true,true)
    this.sheath.updateWorldMatrix(true,false)
    this.toCape.copy(this.nodes.Cape.matrixWorld).invert()
    for (let i = 0; i < this.frames.length; i++)
      this.frames[i].multiplyMatrices(this.toCape, this.body.skeleton.bones[i].matrixWorld)
    poseBounds(this.sections, this.frames, this.bodyBounds)
    this.sheathFrame.multiplyMatrices(this.toCape, this.sheath.matrixWorld)
    this.sheathBounds.forEach((box, i) => box.copy(this.localSheath[i]).applyMatrix4(this.sheathFrame))
    this.cape.present(this.toCape, this.bodyBounds, this.sheathBounds, this.elapsed)
    this.scarf.present(this.toCape, this.bodyBounds.concat(this.cape.boxes), this.sheathBounds, this.elapsed)
    this.elapsed = 0
  }

  reset() {
    this.accumulator = this.elapsed = this.time = this.inertia = 0
    this.heading = undefined
    this.cape.reset()
    this.scarf.reset()
  }

  dispose() {
    this.cape.dispose()
    this.scarf.dispose()
  }
}
