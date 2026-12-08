import { Bone, BufferGeometry, Float32BufferAttribute, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { travelerCloth, travelerColors } from './traveler-material'

type Point = readonly [number, number, number]
type Field = (x: number, y: number, z: number) => number
type Influence = [Bone, number]

export const smooth = (lo: number, hi: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

function join(a: number, b: number, radius: number) {
  const overlap = Math.max(0, radius - Math.abs(a - b)) / radius
  return Math.min(a, b) - radius * .25 * overlap * overlap
}

function volume(x: number, y: number, z: number, rx: number, ry: number, rz: number, power = 2) {
  return ((Math.abs(x / rx) ** power + Math.abs(y / ry) ** power + Math.abs(z / rz) ** power)
    ** (1 / power) - 1) * Math.min(rx, ry, rz)
}

// Draw one indexed surface from the zero set. Neighboring cells share every
// edge, including the armpits, crotch and the recessed face of the hood.
function contour(field: Field) {
  const step = .028, nx = 42, ny = 78, nz = 24
  const start: Point = [-.568, -.117, -.306]
  const pitch = nx * ny
  const values = new Float32Array(pitch * nz)
  const vertex = new Int32Array(values.length).fill(-1)
  const positions: number[] = [], indices: number[] = []
  const corners = [0, 1, nx, nx + 1, pitch, pitch + 1, pitch + nx, pitch + nx + 1]
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    values[x + y * nx + z * pitch] = field(start[0] + x * step, start[1] + y * step, start[2] + z * step)
  }
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const cell = x + y * nx + z * pitch
    const first = values[cell] < 0
    if (corners.every(c => (values[cell + c] < 0) === first)) continue
    let px = 0, py = 0, pz = 0, count = 0
    for (let a = 0; a < 8; a++) for (const axis of [1, 2, 4]) {
      if (a & axis) continue
      const b = a | axis, u = values[cell + corners[a]], v = values[cell + corners[b]]
      if ((u < 0) === (v < 0)) continue
      const t = u / (u - v)
      px += (a & 1) + (axis === 1 ? t : 0)
      py += ((a >> 1) & 1) + (axis === 2 ? t : 0)
      pz += ((a >> 2) & 1) + (axis === 4 ? t : 0)
      count++
    }
    vertex[cell] = positions.length / 3
    positions.push(start[0] + (x + px / count) * step, start[1] + (y + py / count) * step,
      start[2] + (z + pz / count) * step)
    const quad = (axis: number, sideA: number, sideB: number) => {
      if ((values[cell + axis] < 0) === first) return
      const a = vertex[cell], b = vertex[cell - sideA], c = vertex[cell - sideA - sideB], d = vertex[cell - sideB]
      if (first) indices.push(a, b, c, a, c, d)
      else indices.push(a, c, b, a, d, c)
    }
    if (y && z) quad(1, nx, pitch)
    if (x && z) quad(nx, pitch, 1)
    if (x && y) quad(pitch, 1, nx)
  }
  // Relax the cell-centre sampling lightly while retaining the broad cut
  // planes. Vertex indices remain welded.
  const neighbors = Array.from({ length: positions.length / 3 }, () => new Set<number>())
  for (let i = 0; i < indices.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = indices[i + j], b = indices[i + (j + 1) % 3]
    neighbors[a].add(b)
    neighbors[b].add(a)
  }
  for (let pass = 0; pass < 2; pass++) {
    const before = positions.slice()
    for (let i = 0; i < neighbors.length; i++) for (let axis = 0; axis < 3; axis++) {
      let sum = 0
      for (const other of neighbors[i]) sum += before[3*other + axis]
      const offset = 3*i + axis
      positions[offset] += .18 * (sum / neighbors[i].size - before[offset])
    }
  }
  return { positions, indices }
}

function shape(bones: Record<string, Bone>) {
  const at = (name: string) => bones[name].getWorldPosition(new Vector3())
  const limbs = [0, 1, 2, 3].map(i => {
    const side = i % 2 === 0 ? 'R' : 'L', leg = i >= 2
    const joints = (leg ? ['Thigh', 'Shin', 'Foot'] : ['Arm', 'Fore', 'Hand']).map(name => bones[name + side])
    const [base, middle, end] = joints.map(node => at(node.name))
    const upper = middle.clone().sub(base), lower = end.clone().sub(middle)
    const alongUpper = upper.clone().divideScalar(upper.lengthSq())
    const alongLower = lower.clone().divideScalar(lower.lengthSq())
    return { joints, base, middle, end, alongUpper, alongLower, leg }
  })
  function trunk(x: number, y: number, z: number) {
    const hips = volume(x, y - .865, z - .005, .208, .176, .134, 2.55)
    const tabard = volume(x + .023 * (y - .77), y - .811 + .12 * x, z - .018, .207, .246, .151, 3.2)
    const waist = volume(x, y - 1.010, z, .165, .246, .119, 2.35)
    const breast = volume(x, y - 1.235, z + .013, .240, .228, .140, 2.5)
    const shoulder = volume(x, y - 1.379 + .10 * Math.abs(x), z + .015, .273, .113, .148, 2.65)
    const neck = volume(x, y - 1.461, z + .017, .102, .106, .108)
    const wrap = volume(x, y - 1.439 + .17 * x - .12 * z, z + .006, .127, .043, .123, 2.75)
    const coat = join(join(join(hips, tabard, .060), waist, .068), breast, .055)
    return join(join(join(coat, shoulder, .056), neck, .049), wrap, .025)
  }

  function hoodCavity(x: number, y: number, z: number) {
    return volume(x, y - 1.696 + .07 * z, z - .192, .098, .126, .140, 2.05)
  }

  function hood(x: number, y: number, z: number) {
    const brow = volume(x * (1 + .85 * Math.max(0, y - 1.67)), y - 1.681,
      z + .020 + .38 * Math.max(0, y - 1.70), .157, .194, .177, 2.43)
    const crown = volume(x + .014, y - 1.793, z + .106, .113, .130, .143, 2.12)
    const tip = volume(x + .019, y - 1.843, z + .157, .060, .079, .088, 2.08)
    return -join(-join(join(brow, crown, .055), tip, .038), hoodCavity(x, y, z), .014)
  }

  // A single field controls the cloth and boot/hand silhouette. Joint fields
  // are blended before extracting any vertices, so no submesh can pull away.
  function limbField(limb: typeof limbs[number], x: number, y: number, z: number) {
    const { base, middle, end, alongUpper, alongLower, leg } = limb
    const u = (x - base.x) * alongUpper.x + (y - base.y) * alongUpper.y
    const v = (x - middle.x) * alongLower.x + (y - middle.y) * alongLower.y
    const fraction = Math.max(0, Math.min(2, u <= 1 ? u : v + 1))
    const a = fraction <= 1 ? base : middle, b = fraction <= 1 ? middle : end
    const t = fraction <= 1 ? fraction : fraction - 1
    const cx = a.x + (b.x - a.x) * t, cy = a.y + (b.y - a.y) * t
    const upperRadius = leg ? .113 : .088, middleRadius = leg ? .069 : .055
    const endRadius = leg ? .048 : .042
    const r = fraction <= 1 ? upperRadius + (middleRadius - upperRadius) * t
      : middleRadius + (endRadius - middleRadius) * t + (leg ? .013 : .009) * Math.sin(t * Math.PI)
    const cloth = volume(x - cx, y - cy, z - (leg ? .012 * Math.sin(fraction * 2) : -.018),
      r, r * (leg ? 1.16 : .72 + .44 * smooth(0,.50,fraction)), r * (leg ? 1.11 : 1.04), 2.35)
    const palmOrBoot = leg
      ? volume(x - end.x, y - end.y + .026, z - .068, .055, .057, .136, 2.85)
      : volume(x - end.x - (end.x > 0 ? .007 : -.007), y - end.y + .043, z + .011, .038, .063, .040, 2.65)
    return join(cloth, palmOrBoot, leg ? .040 : .028)
  }

  function field(x: number, y: number, z: number) {
    const diagonal = volume(x - (.22 - .21 * y), y - 1.166,
      z - .105 + .26 * x * x, .148, .279, .050, 2.9)
    const head = join(join(trunk(x, y, z), diagonal, .030), hood(x, y, z), .036)
    return limbs.reduce((distance, limb) => join(distance, limbField(limb, x, y, z), limb.leg ? .056 : .048), head)
  }

  function weights(x: number, y: number, z: number) {
    const body = trunk(x, y, z)
    let closest = limbs[0], limbDistance = Infinity
    for (const limb of limbs) {
      const distance = limbField(limb, x, y, z)
      if (distance < limbDistance) {
        closest = limb
        limbDistance = distance
      }
    }
    const influences: Influence[] = []
    const arm = !closest.leg
    const sleeve = smooth(-.040, .040, body - limbDistance)
    const head = smooth(1.429, 1.550, y)
    const upperBody = smooth(.945, 1.166, y)
    const torso = (1 - sleeve) * (1 - head)
    const spine = torso * (1 - upperBody) * smooth(.88, 1.01, y)
    influences.push([bones.Head, head * (1 - sleeve)], [bones.Chest, torso * upperBody],
      [bones.Spine, spine], [bones.Pelvis, torso * (1 - upperBody) - spine])
    const [top, mid, end] = closest.joints, m = closest.middle, e = closest.end
    const bend = 1 - smooth(m.y - .08, m.y + .07, y)
    const extremity = 1 - smooth(e.y - .04, e.y + .064, y)
    if (arm) {
      const shoulder = smooth(.205, .324, Math.abs(x)) * (1 - smooth(1.329, 1.43, y))
      influences.push([bones['Clav' + top.name.at(-1)], sleeve * (1 - shoulder) * (1 - bend)])
      influences.push([top, sleeve * shoulder * (1 - bend)])
    } else influences.push([top, sleeve * (1 - bend)])
    influences.push([mid, sleeve * bend * (1 - extremity)], [end, sleeve * bend * extremity])
    return { influences, arm: arm ? sleeve : 0, recess: hoodCavity(x, y, z) }
  }
  return { field, weights }
}

let pattern: BufferGeometry | undefined

export function sculptTraveler(bones: Record<string, Bone>, order: Bone[]) {
  if (!pattern) {
    const { field, weights } = shape(bones)
    const { positions, indices } = contour(field)
    const skinIndex: number[] = [], skinWeight: number[] = [], colors: number[] = [], sleeve: number[] = []
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.slice(i, i + 3)
      const { influences, arm, recess } = weights(x, y, z)
      const largest = influences.sort((a, b) => b[1] - a[1]).slice(0, 4)
      const sum = largest.reduce((total, [, weight]) => total + weight, 0)
      for (let j = 0; j < 4; j++) {
        skinIndex.push(largest[j] ? order.indexOf(largest[j][0]) : 0)
        skinWeight.push(largest[j] ? largest[j][1] / sum : 0)
      }
      sleeve.push(arm)
      colors.push(...travelerColors(x, y, z, recess))
    }
    pattern = new BufferGeometry()
    pattern.setAttribute('position', new Float32BufferAttribute(positions, 3))
    pattern.setAttribute('color', new Float32BufferAttribute(colors, 3))
    pattern.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4))
    pattern.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4))
    pattern.setAttribute('sleeve', new Float32BufferAttribute(sleeve, 1))
    pattern.setIndex(indices)
    pattern.computeVertexNormals()
  }
  const mesh = new SkinnedMesh(pattern, travelerCloth)
  mesh.name = 'TravelerBody'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
