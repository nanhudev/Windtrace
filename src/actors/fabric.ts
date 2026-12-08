import {
  Bone, Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Object3D, Quaternion,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from 'three'
import { clamp } from '../core/config'
import { meadowWind } from '../world/clouds'
import { draperyColors, travelerCape, travelerScarf } from './traveler-material'
import {
  bodySupports, clearBack, clearSheath, includeVertex, poseBounds, sheathSupports, skinFrames,
  transformBox, type Section,
} from './cape-clearance'

const step = 1 / 120
// Isolate the first 12 mm of fabric from the broader, moving shoulders;
// the fixed collar/yoke then stays compact even with a raised arm.
const capeStops = [0,.012,.15,.30,.50,.70,.86,1]
const silkStops = [0,.075,.22,.41,.62,.82,1]
const rowsPerRib = 4
export const travelerPanels = {
  cape: [24, 29], mantle: [24, 9], scarf: [6, 25],
} as const
type Nodes = Record<string, Object3D>
type Drapery = { mesh: SkinnedMesh; bones: Bone[]; sections: Section[]; rest: Vector3[]; stations: number[] }
const drapery = new WeakMap<SkinnedMesh, Drapery>()

function ease(a: number, b: number, value: number) {
  const t = clamp((value-a)/(b-a), 0, 1)
  return t*t*(3-2*t)
}

// Subdivide the actual Chest-weighted collar edges without cutting across a
// corner. The front edge of the yoke and the garment coincide after skinning.
function collarPattern(cape: Object3D, columns: number) {
  let top = cape
  while (top.parent) top = top.parent
  const body = top.getObjectByName('TravelerBody') as SkinnedMesh
  const edge = body.geometry.userData.capeSeam as number[]
  cape.updateWorldMatrix(true,false)
  body.updateWorldMatrix(true,false)
  const intoCape = cape.matrixWorld.clone().invert().multiply(body.matrixWorld)
  const corners = edge.map(id => new Vector3().fromBufferAttribute(body.geometry.attributes.position,id).applyMatrix4(intoCape))
  const row: Vector3[] = []
  for (let i = 0; i < corners.length-1; i++) {
    const first = Math.round(i*columns/(corners.length-1)), end = Math.round((i+1)*columns/(corners.length-1))
    for (let j = first; j < end; j++)
      row.push(corners[i].clone().lerp(corners[i+1],(j-first)/(end-first)))
  }
  row.push(corners.at(-1)!)
  return row
}

// The upper yoke is cut from the same piece as the long diagonal hem. The
// short (+X) side clears the saya; the opposite corner carries the long fold.
export function buildDrapery(parent: Object3D, scarf: boolean, seam?: Bone) {
  const length = scarf ? .64 : .99
  const stations = scarf ? silkStops : capeStops
  const ribs = stations.length, stitches = 1
  const columns = scarf ? travelerPanels.scarf[0] : travelerPanels.cape[0]
  const collar = scarf ? undefined : collarPattern(parent,columns)
  const rows = (ribs - 1) * rowsPerRib + stitches, width = columns+1
  const bones: Bone[] = [], rest: Vector3[] = []
  const positions: number[] = [], indices: number[] = [], indicesSkin: number[] = []
  const weights: number[] = [], colors: number[] = []
  for (let i = 0; i < ribs; i++) {
    const bone = new Bone()
    bone.name = (scarf ? 'Ribbon' : 'Mantle') + 'Rib' + i
    const delta = stations[i] - (stations[i-1] ?? 0)
    bone.position.set(0, -length*delta, -.095*delta)
    const anchor = bones.at(-1) ?? parent
    anchor.add(bone)
    rest.push(bone.position.clone())
    bones.push(bone)
  }
  for (let row = 0; row <= rows; row++) for (let i = 0; i <= columns; i++) {
    const u = 2*i/columns-1, stitch = row === 0
    const section = Math.max(0,row-stitches) / rowsPerRib
    const rib = Math.min(ribs-2, Math.floor(section)), f = section-rib
    const t = stations[rib] + (stations[rib+1] - stations[rib])*f
    let x: number, y: number, z: number
    if (scarf) {
      const halfWidth = (.018 + .005*Math.sin(t*Math.PI))*(1-.42*t**4)
      x = u*halfWidth - .078*t*t
      y = -length*t + .023*u*t**4
      z = (stitch ? 0 : -.024) - .123*t + .012*u*t
    } else {
      const pin = collar![i]
      const shoulder = ease(0,.14,t)
      const armSide = .139 + .132*shoulder + .061*ease(.45,.95,t)
      const swordSide = .139 + .098*shoulder - .097*ease(.24,.77,t)
      x = pin.x*(1-shoulder) + shoulder*(u < 0 ? armSide : swordSide)*u - .047*ease(.18,.93,t)
      const neck = pin.y
      const biasCut = -.079 + .116*u + .047*Math.max(0,u+.08)
      y = -length*t + neck*(1-ease(0,.16,t)) + biasCut*t**3
      const lengthwiseFold = .023*Math.cos(2.2*Math.PI*u+.72*t)
      z = -.035 - .108*t - .034*u*u*shoulder +
        lengthwiseFold*ease(0,.34,t)
      if (stitch) { x = pin.x; y = pin.y; z = pin.z }
    }
    positions.push(x,y,z)
    colors.push(...draperyColors(u,t,scarf))
    indicesSkin.push(stitch ? ribs : rib,rib+1,0,0)
    weights.push(stitch ? 1 : 1-f,stitch ? 0 : f,0,0)
    if (row < rows && i < columns) {
      const a = row*width+i, b = a+1, c = a+width
      indices.push(a,b,c,b,c+1,c)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  geometry.setAttribute('silk',new Float32BufferAttribute(new Float32Array(positions.length/3).fill(Number(scarf)),1))
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(indicesSkin,4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(weights,4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = new SkinnedMesh(geometry,scarf ? travelerScarf : travelerCape)
  mesh.name = scarf ? 'ScarfSilk' : 'CapeOuter'
  mesh.userData.gridWidth = width
  mesh.userData.sewnRows = stitches
  mesh.userData.selvedgeY = collar ? collar[columns/2].y : 0
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  parent.add(mesh)
  parent.updateWorldMatrix(true,true)
  mesh.bind(new Skeleton([...bones,seam ?? parent as Bone]),mesh.matrixWorld.clone())

  const local = skinFrames(mesh), sections: Section[] = []
  const lanes = scarf ? 2 : 4
  for (let rib = 0; rib < ribs-1; rib++) for (let lane = 0; lane < lanes; lane++) {
    const support: Section = []
    const first = rib*rowsPerRib+stitches
    for (let row = first; row <= first+rowsPerRib; row++)
      for (let i = lane*columns/lanes; i <= (lane+1)*columns/lanes; i++)
        includeVertex(mesh,support,row*width+i,local)
    sections.push(support)
  }
  drapery.set(mesh,{ mesh,bones,rest,sections,stations })
  return mesh
}

// Absolute pitch and bank are spring states. Converting them to relative joint
// rotations prevents downstream links accumulating curl past the back plane.
class Chain {
  private readonly pitch: Float64Array
  private readonly bank: Float64Array
  private readonly pitchRate: Float64Array
  private readonly bankRate: Float64Array
  private readonly sideways: Float64Array
  private readonly setback: Float64Array
  private readonly previous = new Quaternion()
  private readonly attitude = new Quaternion()
  private readonly turn = new Quaternion()
  private readonly inverse = new Matrix4()
  private readonly frames: Matrix4[]
  readonly boxes: Box3[]

  constructor(private readonly data: Drapery, private readonly scarf: boolean) {
    const count = data.bones.length
    this.pitch = new Float64Array(count)
    this.bank = new Float64Array(count)
    this.pitchRate = new Float64Array(count)
    this.bankRate = new Float64Array(count)
    this.sideways = new Float64Array(count)
    this.setback = new Float64Array(count)
    this.frames = data.bones.map(() => new Matrix4())
    this.boxes = data.sections.map(() => new Box3())
    this.reset()
  }

  reset() {
    for (let i = 0; i < this.pitch.length; i++)
      this.pitch[i] = (this.scarf ? .115 : .044)*this.data.stations[i]
    this.bank.fill(0)
    this.pitchRate.fill(0)
    this.bankRate.fill(0)
    this.sideways.fill(0)
    this.setback.fill(0)
  }

  advance(stream: number, wind: number, spin: number, time: number) {
    const silk = this.scarf
    for (let i = 1; i < this.pitch.length; i++) {
      const t = this.data.stations[i], exposure = Math.sin(Math.PI*.5*t)**.64
      const ripple = Math.sin(time*(silk ? 3.6 : 2.05)-t*3.10)
      const angle = ((silk ? .115 : .044) + stream*(silk ? 1.14 : .97) +
        wind*.041 + ripple*(.012+.031*stream))*exposure
      const lateral = (spin*(silk ? .73 : .46) + wind*.12 + ripple*.028)*exposure
      // Shared airflow drives the shoulder first. A fraction of the upstream
      // angular velocity then travels down the grain to the light free corners.
      const stiffness = (silk ? 74 : 87) - t*(silk ? 46 : 47)
      const damping = (silk ? 1.29 : 1.48)*Math.sqrt(stiffness)
      this.pitchRate[i] += ((angle-this.pitch[i])*stiffness - this.pitchRate[i]*damping +
        1.2*this.pitchRate[i-1])*step
      this.bankRate[i] += ((lateral-this.bank[i])*stiffness - this.bankRate[i]*damping +
        1.2*this.bankRate[i-1])*step
      this.pitch[i] = clamp(this.pitch[i]+this.pitchRate[i]*step, -.02, 1.45)
      this.bank[i] = clamp(this.bank[i]+this.bankRate[i]*step, -.94, .94)
      if (this.pitch[i] <= -.02 || this.pitch[i] >= 1.45) this.pitchRate[i] = 0
      if (Math.abs(this.bank[i]) >= .94) this.bankRate[i] = 0
    }
  }

  private sample(toCape: Matrix4) {
    const { bones,sections } = this.data
    bones[0].updateWorldMatrix(true,true)
    for (let i = 0; i < bones.length; i++) this.frames[i].multiplyMatrices(toCape,bones[i].matrixWorld)
    poseBounds(sections,this.frames,this.boxes)
  }

  private shift(toCape: Matrix4, offsets: Float64Array, lateral: boolean, side = 1) {
    const { bones } = this.data
    // Bound the difference in offset between neighbours. This only increases
    // clearance. A pair of linear sweeps suffices for the whole chain.
    for (let i = 1; i < offsets.length; i++) offsets[i] = Math.max(offsets[i],offsets[i-1]-.10)
    for (let i = offsets.length-2; i >= 1; i--) offsets[i] = Math.max(offsets[i],offsets[i+1]-.10)
    for (let i = 0; i < bones.length; i++) {
      const delta = side*(offsets[i] - (i ? offsets[i-1] : 0))
      if (delta) {
        this.inverse.multiplyMatrices(toCape,bones[i].parent!.matrixWorld).invert()
        const m = this.inverse.elements, column = lateral ? 0 : 8
        bones[i].position.x -= delta*m[column]
        bones[i].position.y -= delta*m[column+1]
        bones[i].position.z -= delta*m[column+2]
      }
      bones[i].updateWorldMatrix(false,false)
    }
  }

  present(toCape: Matrix4, body: Box3[], saya: Box3[], elapsed: number, side: number, mantle?: Box3[]) {
    const { bones,rest,sections } = this.data
    this.previous.identity()
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i]
      bone.position.copy(rest[i])
      bone.rotation.set(this.pitch[i],this.bank[i]*.26,this.bank[i],'ZXY')
      this.attitude.copy(bone.quaternion)
      bone.quaternion.copy(this.turn.copy(this.previous).invert().multiply(this.attitude))
      this.previous.copy(this.attitude)
      this.sideways[i] = Math.max(0,this.sideways[i] - elapsed*1.28)
      this.setback[i] = Math.max(0,this.setback[i] - elapsed*1.05)
    }
    this.sample(toCape)
    // First establish a single side of the saya in X for every affected strip.
    // Then solve body and silk layers in Z. Neither operation changes Y, and
    // the second cannot invalidate X. Both tests include complete triangles.
    for (let i = 0; i < sections.length; i++) {
      const shift = clearSheath(this.boxes[i],saya,side), support = sections[i]
      for (let j = 0; j < support.length; j++) {
        const bone = support[j].bone
        this.sideways[bone] = Math.max(this.sideways[bone],shift)
      }
    }
    this.shift(toCape,this.sideways,true,side)
    this.sample(toCape)
    for (let i = 0; i < sections.length; i++) {
      const slab = this.boxes[i], support = sections[i]
      let shift = clearBack(slab,body,Math.max(0,slab.max.z+.038))
      if (mantle) shift = clearBack(slab,mantle,shift)
      for (let j = 0; j < support.length; j++) {
        const bone = support[j].bone
        this.setback[bone] = Math.max(this.setback[bone],shift)
      }
    }
    this.shift(toCape,this.setback,false)
    this.sample(toCape)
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
  private readonly sheathSide: number
  private readonly toCape = new Matrix4()
  private readonly sheathFrame = new Matrix4()
  private accumulator = 0
  private elapsed = 0
  private time = 0
  private heading: number | undefined
  private lastSpeed = 0
  private lastX = 0
  private lastZ = 0
  private inertia = 0
  private airflow = 0

  constructor(private readonly nodes: Nodes, private readonly sheath = nodes.Sheath) {
    nodes.Root.updateWorldMatrix(true,true)
    sheath.updateWorldMatrix(true,true)
    this.body = nodes.TravelerBody as SkinnedMesh
    this.cape = new Chain(drapery.get(nodes.CapeOuter as SkinnedMesh)!,false)
    this.scarf = new Chain(drapery.get(nodes.ScarfSilk as SkinnedMesh)!,true)
    this.sections = bodySupports(this.body)
    this.bodyBounds = this.sections.map(() => new Box3())
    this.frames = this.body.skeleton.bones.map(() => new Matrix4())
    this.sheathSide = sheath.position.x < 0 ? -1 : 1
    this.localSheath = sheathSupports(sheath)
    this.sheathBounds = this.localSheath.map(() => new Box3())
  }

  update(dt: number, speed: number, turn: number, vertical: number, land: number,
    stroke: number, yaw: number, x: number, z: number, death = 0, stepGust = 0, wind?: number) {
    if (dt <= 0) return
    this.elapsed += dt
    this.accumulator += Math.min(dt,.10)
    const delta = yaw - (this.heading ?? yaw)
    const rate = Math.atan2(Math.sin(delta),Math.cos(delta))/dt
    const sideSpeed = this.heading === undefined ? 0 :
      ((x-this.lastX)*Math.cos(yaw)-(z-this.lastZ)*Math.sin(yaw))/dt
    const acceleration = this.heading === undefined ? 0 : (speed-this.lastSpeed)/dt
    this.heading = yaw
    this.lastX = x
    this.lastZ = z
    this.lastSpeed = speed
    const spin = clamp(-rate*.115 - turn*.21 - sideSpeed*.038 + stroke*.45,-1.35,1.35)
    const wake = clamp(speed*.126 + stepGust*.36 + Math.max(0,-vertical)*.036 +
      land*.16 + clamp(acceleration*.004,-.24,.19),0,1.32)*(1-death)
    while (this.accumulator+1e-9 >= step) {
      this.accumulator -= step
      this.time += step
      this.inertia += (spin-this.inertia)*(1-Math.exp(-step*8.4))
      this.airflow += (wake-this.airflow)*(1-Math.exp(-step*(wake > this.airflow ? 12 : 5)))
      const breeze = wind ?? (.57+.32*Math.sin(x*.063+z*.083+this.time*.91))*
        (meadowWind.x*Math.cos(yaw)-meadowWind.y*Math.sin(yaw))
      this.cape.advance(this.airflow,breeze,this.inertia,this.time)
      this.scarf.advance(this.airflow,breeze,this.inertia,this.time)
    }
  }

  present() {
    this.nodes.Root.updateWorldMatrix(true,true)
    this.sheath.updateWorldMatrix(true,false)
    this.toCape.copy(this.nodes.Cape.matrixWorld).invert()
    for (let i = 0; i < this.frames.length; i++)
      this.frames[i].multiplyMatrices(this.toCape,this.body.skeleton.bones[i].matrixWorld)
    poseBounds(this.sections,this.frames,this.bodyBounds)
    this.sheathFrame.multiplyMatrices(this.toCape,this.sheath.matrixWorld)
    for (let i = 0; i < this.sheathBounds.length; i++)
      transformBox(this.localSheath[i],this.sheathFrame,this.sheathBounds[i])
    this.cape.present(this.toCape,this.bodyBounds,this.sheathBounds,this.elapsed,this.sheathSide)
    this.scarf.present(this.toCape,this.bodyBounds,this.sheathBounds,this.elapsed,this.sheathSide,this.cape.boxes)
    this.elapsed = 0
  }

  reset() {
    this.accumulator = this.elapsed = this.time = this.inertia = this.airflow = 0
    this.heading = undefined
    this.lastSpeed = this.lastX = this.lastZ = 0
    this.cape.reset()
    this.scarf.reset()
  }

  dispose() {
    this.cape.dispose()
    this.scarf.dispose()
  }
}
