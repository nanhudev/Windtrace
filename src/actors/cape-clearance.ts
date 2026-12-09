import { Box3, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from 'three'

// Each support contains the bind-space vertices of complete triangles for one
// influencing bone. An LBS vertex, and every point inside its triangle, is a
// convex combination of these supports in the posed frame.
export type Section = { bone: number; box: Box3; minimum: number }[]
const point = new Vector3()

export function skinFrames(mesh: SkinnedMesh) {
  return mesh.skeleton.boneInverses.map(matrix => matrix.clone().multiply(mesh.bindMatrix))
}

export function includeVertex(mesh: SkinnedMesh, section: Section, vertex: number, frames: Matrix4[]) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  const first = section.length === 0
  for (const support of section) {
    for (let slot = 0; support.minimum > 0; slot++) {
      if (slot === 4) { support.minimum = 0; break }
      if (skinIndex.getComponent(vertex,slot) === support.bone) {
        support.minimum = Math.min(support.minimum,skinWeight.getComponent(vertex,slot))
        break
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const weight = skinWeight.getComponent(vertex,i)
    if (!weight) continue
    const bone = skinIndex.getComponent(vertex, i)
    let support = section.find(entry => entry.bone === bone)
    if (!support) {
      support = { bone, box: new Box3(), minimum: first ? weight : 0 }
      section.push(support)
    }
    support.box.expandByPoint(point.fromBufferAttribute(position, vertex).applyMatrix4(frames[bone]))
  }
}

const bodyLayout = new WeakMap<SkinnedMesh['geometry'], Section[]>()

export function bodySupports(mesh: SkinnedMesh) {
  const cached = bodyLayout.get(mesh.geometry)
  if (cached) return cached
  const { position } = mesh.geometry.attributes
  const index = mesh.geometry.index!
  const bins = new Map<string, Section>()
  const local = skinFrames(mesh)
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3
    // Split the shoulder band finely. A triangle on the front lapel must
    // not extend the support of a differently weighted rear collar triangle.
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3
    const sleeve = mesh.geometry.attributes.sleeve.getX(a) > .5
    const key = [sleeve ? 'arm' : 'robe', Math.floor(x/.060),Math.floor(y/.052),Math.floor(z/.064)].join(':')
    let section = bins.get(key)
    if (!section) {
      section = []
      bins.set(key, section)
    }
    includeVertex(mesh, section, a, local)
    includeVertex(mesh, section, b, local)
    includeVertex(mesh, section, c, local)
  }
  const sections = Array.from(bins.values())
  bodyLayout.set(mesh.geometry, sections)
  return sections
}

export function sheathSupports(sheath: Object3D) {
  const bins = new Map<number, Box3>()
  const inverse = sheath.matrixWorld.clone().invert()
  const points = [new Vector3(), new Vector3(), new Vector3()]
  sheath.traverse(node => {
    if (!(node instanceof Mesh) || !node.name.startsWith('Saya')) return
    const local = new Matrix4().multiplyMatrices(inverse, node.matrixWorld)
    const { position } = node.geometry.attributes
    const index = node.geometry.index!
    for (let i = 0; i < index.count; i += 3) {
      for (let j = 0; j < 3; j++)
        points[j].fromBufferAttribute(position, index.getX(i + j)).applyMatrix4(local)
      const band = Math.floor((points[0].y + points[1].y + points[2].y) / .14)
      let box = bins.get(band)
      if (!box) {
        box = new Box3()
        bins.set(band, box)
      }
      for (const p of points) box.expandByPoint(p)
    }
  })
  return Array.from(bins.values())
}

// Exact axis-aligned bounds of an affinely transformed box, using the absolute
// linear transform of its half-extents. No corner arrays or temporary boxes.
export function transformBox(source: Box3, matrix: Matrix4, out: Box3) {
  const m = matrix.elements, a = source.min, b = source.max
  const x = (a.x+b.x)*.5, y = (a.y+b.y)*.5, z = (a.z+b.z)*.5
  const hx = b.x-x, hy = b.y-y, hz = b.z-z
  const cx = m[0]*x + m[4]*y + m[8]*z + m[12]
  const cy = m[1]*x + m[5]*y + m[9]*z + m[13]
  const cz = m[2]*x + m[6]*y + m[10]*z + m[14]
  const dx = Math.abs(m[0])*hx + Math.abs(m[4])*hy + Math.abs(m[8])*hz
  const dy = Math.abs(m[1])*hx + Math.abs(m[5])*hy + Math.abs(m[9])*hz
  const dz = Math.abs(m[2])*hx + Math.abs(m[6])*hy + Math.abs(m[10])*hz
  out.min.set(cx-dx, cy-dy, cz-dz)
  out.max.set(cx+dx, cy+dy, cz+dz)
}

const projected = new Box3()
export function poseBounds(sections: Section[], frames: Matrix4[], output: Box3[]) {
  for (let i = 0; i < sections.length; i++) {
    const bounds = output[i].makeEmpty(), section = sections[i]
    let mass = 0, loX = 0, loY = 0, loZ = 0, hiX = 0, hiY = 0, hiZ = 0
    for (let j = 0; j < section.length; j++) {
      const item = section[j]
      transformBox(item.box, frames[item.bone], projected)
      bounds.union(projected)
      // Every vertex reserves at least this much weight for this bone. Only
      // the unreserved fraction can span the union of all its neighbours.
      const w = item.minimum
      mass += w
      loX += w*projected.min.x; loY += w*projected.min.y; loZ += w*projected.min.z
      hiX += w*projected.max.x; hiY += w*projected.max.y; hiZ += w*projected.max.z
    }
    if (mass > 0) {
      const remaining = Math.max(0,1-mass)
      bounds.min.set(loX+remaining*bounds.min.x-1e-6,loY+remaining*bounds.min.y-1e-6,loZ+remaining*bounds.min.z-1e-6)
      bounds.max.set(hiX+remaining*bounds.max.x+1e-6,hiY+remaining*bounds.max.y+1e-6,hiZ+remaining*bounds.max.z+1e-6)
    }
  }
}

function proximity(gap: number, band: number) {
  if (gap <= 0) return 1
  if (gap >= band) return 0
  const x = gap / band
  return 1 - x*x*(3-2*x)
}

export function clearSheath(strip: Box3, sheath: Box3[], side: number) {
  let shift = 0
  for (let i = 0; i < sheath.length; i++) {
    const obstacle = sheath[i]
    // The hip and diagonal back carries use opposite sides. Keep one side for the
    // entire motion; selecting front/back based on overlap causes popping.
    const dy = Math.max(strip.min.y - obstacle.max.y, obstacle.min.y - strip.max.y)
    const separation = side > 0 ? strip.max.x-obstacle.min.x : obstacle.max.x-strip.min.x
    const dz = Math.max(strip.min.z-obstacle.max.z,obstacle.min.z-strip.max.z)
    const locality = side < 0 ? proximity(dz,.05) : 1
    shift = Math.max(shift, (separation+.019) * proximity(dy,.09) * locality)
  }
  return shift
}

export function clearBack(strip: Box3, obstacles: Box3[], initial: number) {
  let shift = initial
  for (let i = 0; i < obstacles.length; i++) {
    const obstacle = obstacles[i]
    const gap = Math.max(strip.min.x - obstacle.max.x, obstacle.min.x - strip.max.x,
      strip.min.y - obstacle.max.y, obstacle.min.y - strip.max.y)
    if (gap < .045)
      shift = Math.max(shift, (strip.max.z - obstacle.min.z + .014) * proximity(gap,.045))
  }
  return shift
}

// Project a strip and an obstacle onto its horizontal normal, horizontal
// tangent and Y. A displacement along the normal separates their supports.
// Leave a free-standing hand or saya on the outside of a panel that already
// passes behind it; broadening the bands makes contact engage gradually.
export function outwardClearance(strip: Box3, normal: Vector3, obstacles: Box3[], backOnly=false) {
  const nx=normal.x, nz=normal.z, ax=Math.abs(nx), az=Math.abs(nz)
  const x=(strip.min.x+strip.max.x)*.5, z=(strip.min.z+strip.max.z)*.5
  const hx=(strip.max.x-strip.min.x)*.5, hz=(strip.max.z-strip.min.z)*.5
  const tangent=nz*x-nx*z, depth=nx*x+nz*z
  const span=az*hx+ax*hz, thickness=ax*hx+az*hz
  let correction=0
  for (let j=0;j<obstacles.length;j++) {
    const b=obstacles[j]
    const dy=Math.max(strip.min.y-b.max.y,b.min.y-strip.max.y)
    if (dy>=.027) continue
    const bx=(b.min.x+b.max.x)*.5,bz=(b.min.z+b.max.z)*.5
    const dx=(b.max.x-b.min.x)*.5,dz=(b.max.z-b.min.z)*.5
    const cross=Math.abs(nz*bx-nx*bz-tangent)-span-az*dx-ax*dz
    if (cross>=.027) continue
    const separation=depth-nx*bx-nz*bz, extent=thickness+ax*dx+az*dz
    if (!backOnly && -separation-extent >= .015) continue
    const delta=(extent+.013-separation)*proximity(Math.max(cross,dy),.027)
    if (delta>correction) correction=delta
  }
  return correction
}
