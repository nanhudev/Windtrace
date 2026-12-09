import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { steelMaps } from './weapon-textures'
import { katanaSectionScale as metric, katanaGripLead, katanaSeat } from '../weapons/katana-layout'
export { katanaSocketLayout } from '../weapons/katana-layout'
import { tailorUV, travelerSurface, type TravelerFinish } from './traveler-material'

type Position = [number, number, number]
type Point = [number, number, number, number, number]
type Section = [number, number, number, number?]

const tau = 2 * Math.PI
const segments = 24
const seat = 0.129
const mouth = 0.104
const wallX = .0042, wallZ = .004, rimBead = .0009
const mouthSection: Section = [0, .056, .0187, .019]
// Outer koiguchi ellipse in Mouth socket space. The latch glint follows this same rim.
export const sayaMouthRim = {
  x: mouthSection[3]! * metric, y: 0,
  rx: (mouthSection[1] + wallX + rimBead) * metric, rz: (mouthSection[2] + wallZ + rimBead) * metric,
} as const
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function geometry(points: Point[], indices: number[]) {
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(points.flatMap(p => p.slice(0, 3)), 3))
  mesh.setAttribute('uv', new Float32BufferAttribute(points.flatMap(p => p.slice(3)), 2))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}

function grid(rows: Point[][], reverse = false, wrap = false) {
  const stride = rows[0].length
  const indices = []
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < stride - 1; i++) {
      const a = j * stride + i, b = a + 1, d = a + stride, c = d + 1
      indices.push(...(reverse ? [a, c, b, a, d, c] : [a, b, c, a, c, d]))
    }
  }
  const mesh = geometry(rows.flat(), indices)
  if (wrap) {
    const { normal } = mesh.attributes
    for (let j = 0; j < rows.length; j++) {
      const a = j * stride, b = a + stride - 1
      const x = normal.getX(a) + normal.getX(b)
      const y = normal.getY(a) + normal.getY(b)
      const z = normal.getZ(a) + normal.getZ(b)
      const length = Math.hypot(x, y, z)
      normal.setXYZ(a, x / length, y / length, z / length)
      normal.setXYZ(b, x / length, y / length, z / length)
    }
  }
  return mesh
}

function cap(ring: Point[], reverse = false) {
  const count = ring.length - 1
  const center = [0, 1, 2].map(axis => ring.slice(0, count)
    .reduce((sum, point) => sum + point[axis] / count, 0))
  const points: Point[] = ring.map(([x, y, z], i) => [x, y, z, i / count, 0.03])
  points.push([center[0], center[1], center[2], 0.5, 0.13])
  const indices = []
  for (let i = 0; i < count; i++)
    indices.push(...(reverse ? [ring.length, i + 1, i] : [ring.length, i, i + 1]))
  return geometry(points, indices)
}

function roundRow([z, rx, ry, x = 0]: Section, v: number, transform: (point: Position) => Position = point => point): Point[] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const angle = tau * (i % segments) / segments
    return [...transform([x + rx * Math.cos(angle), ry * Math.sin(angle), z]), i / segments, v]
  })
}

function fitting(sections: Section[]) {
  const rows = sections.map((row, i) => roundRow(row, i / (sections.length - 1)))
  return mergeGeometries([grid(rows, false, true), cap(rows[0], true), cap(rows.at(-1)!)])
}

function addPart(
  root: Group,
  name: string,
  geometry: BufferGeometry,
  material: Material,
  finish?: TravelerFinish,
) {
  if (finish) {
    const uv=geometry.attributes.uv
    for(let i=0;i<uv.count;i++) uv.setXY(i,...tailorUV(finish,uv.getX(i),uv.getY(i)))
  }
  const part = new Mesh(geometry, material)
  part.name = name
  root.add(part)
}

const bladeHeel = .153
const yokote = .89

// Each longitudinal band owns its normals. The planes meet at a true ridge,
// while their normals remain continuous along the shallow bend of the back.
function katanaBlade(tip: number) {
  // Mune, shinogi-ji, hiraji, ha. Fraction runs from the back to the edge.
  const face = [[0, 0], [.062, .62], [.30, 1], [.795, .36], [1, .012]]
  const perimeter = [...face, ...face.slice(1).reverse().map(([u, h]) => [u, -h])]
  const sections = Array.from({ length: 17 }, (_, i) => i * yokote / 16)
  const pointSections = [yokote, .923, .95, .975, .989, .997]
  function station(t: number, [u, h]: number[]): Point {
    const point = Math.max(0, (t - yokote) / (1 - yokote))
    const back = mix(.025, .064, t) - .013 * 4 * t * (1 - t)
    const width = mix(.052, .041, t) * (1 - point ** 1.25)
    const half = mix(.0074, .0047, t) * (1 - point)
    // A small oblique yokote separates the long planes from the point polish.
    const tilt = .009 * (u - .5) * Math.max(0, 1 - Math.abs(t - yokote) / .10)
    return [back - u * width, h * half, mix(bladeHeel, tip, t + tilt), u, t + tilt]
  }
  const facets: BufferGeometry[] = []
  for (let i = 0; i < perimeter.length; i++) {
    const a = perimeter[i], b = perimeter[(i + 1) % perimeter.length]
    const row = (t: number) => {
      const r = [station(t, a), station(t, b)]
      // Give the finite thickness of the cutting edge a valid tangent basis.
      if (a[0] === b[0]) r[1][3] -= .004
      return r
    }
    facets.push(grid(sections.map(row)), grid(pointSections.map(row)))
    facets.push(geometry([...row(pointSections.at(-1)!), [.064, 0, tip, (a[0] + b[0]) / 2, 1]], [0, 1, 2]))
  }
  const heel = perimeter.map(p => station(0, p))
  facets.push(cap([...heel, heel[0]], true))
  return mergeGeometries(facets)
}

// Three curved webs leave open sky between a dished rim and the habaki plate.
function openTsuba() {
  const loop = (z: number, r: number) => roundRow([z, .073*r, .059*r], r)
  const rim = grid([
    loop(.115, .84), loop(.113, .94), loop(.116, 1),
    loop(.125, 1), loop(.128, .94), loop(.125, .84), loop(.115, .84),
  ], false, true)
  const webs = [rim, fitting([[.114,.043,.022],[.116,.045,.024],[.125,.045,.024],[.128,.043,.022]])]
  for (let spoke = 0; spoke < 3; spoke++) {
    const rows = Array.from({length: 6}, (_, i) => {
      const t = i / 5, r = .30 + .58*t
      const a = spoke * tau/3 + .34 + .51*Math.sin(Math.PI*t)
      const width = .10 + .10*(1-t)**2 + .05*t*t
      return [[-1,.115],[1,.115],[1,.126],[-1,.126],[-1,.115]].map(([side,z],j) =>
        [.073*r*Math.cos(a+side*width), .059*r*Math.sin(a+side*width), z, t, j/4] as Point)
    })
    webs.push(grid(rows))
  }
  return mergeGeometries(webs)
}

function crossedWrap() {
  const strips: BufferGeometry[] = []
  for (const direction of [-1,1]) {
    const rows = Array.from({length: 49}, (_, i) => {
      const t = i / 48, a = direction*t*tau*4 + .63
      // Low centre ridge catches a thin highlight. Opposite pitches leave the core
      // visible through a continuous row of lozenges on either face of the hilt.
      return [-1,0,1].map((edge,j) => {
        const bulge = (1-Math.abs(edge))*.0018 + .0008
        const rx = .031 + .0015*t
        return [(rx+bulge)*Math.cos(a), (.0197+bulge)*Math.sin(a),
          -.206 + .298*t + edge*.0054, j*.5,t] as Point
      })
    })
    strips.push(grid(rows))
  }
  return mergeGeometries(strips)
}

function menuki() {
  const sides = [-1,1].map(side => {
    const rows: Point[][] = []
    for (let i = 0; i <= 6; i++) {
      const t = i/6, width = .0037*Math.sin(Math.PI*t) + .00025
      rows.push([-1,0,1].map((k,j) => [k*width + .002*Math.sin(t*tau),
        side*(.0202+.0008*(1-Math.abs(k))), -.092+.050*t, j/2,t] as Point))
    }
    return grid(rows)
  })
  return mergeGeometries(sides)
}

export function buildTravelerWeapon(tipDistance: number) {
  const tip = (tipDistance - katanaGripLead) / metric
  const sword = new Group()
  sword.name = 'TravelerKatana'
  const maps = steelMaps()
  const steel = new MeshPhysicalMaterial({
    name: 'Longitudinally polished steel',
    map: maps.base, normalMap: maps.normal, roughnessMap: maps.orm, metalnessMap: maps.orm, aoMap: maps.orm, aoMapIntensity: .32,
    roughness: 1, metalness: 1, anisotropy: .31, anisotropyRotation: Math.PI / 2,
  })
  steel.normalScale.setScalar(.28)
  const fittings=travelerSurface()

  addPart(sword, 'ChippedSteel', katanaBlade(tip), steel)
  addPart(sword, 'Guard', openTsuba(), fittings, 'iron')
  addPart(sword, 'TsukaIto', crossedWrap(), fittings, 'braid')
  addPart(sword, 'Menuki', menuki(), fittings, 'bronze')
  addPart(sword, 'CollarAndPommel', mergeGeometries([
    fitting([[seat, 0.035, 0.013], [0.134, 0.037, 0.014], [0.173, 0.035, 0.012],
      [0.193, 0.033, 0.010], [0.197, 0.032, 0.009]]),
    fitting([[-0.227, 0.026, 0.016], [-0.223, 0.031, 0.0195],
      [-0.216, 0.0325, 0.020], [-0.210, 0.033, 0.021]]),
  ]), fittings, 'bronze')
  addPart(sword, 'Grip', fitting([
    [-0.216, 0.029, 0.0185], [-0.204, 0.030, 0.019], [-0.095, 0.029, 0.0185],
    [0.043, 0.030, 0.019], [0.095, 0.032, 0.020], [0.109, 0.029, 0.0185],
  ]), fittings, 'lining')
  addPart(sword, 'Fuchi', fitting([[.094, .032, .020], [.097, .034, .021],
    [.111, .034, .021], [.114, .032, .020]]), fittings, 'iron')
  const saya = new Group()
  saya.name = 'TravelerSaya'
  // The bore widens towards the mouth to clear the curve along the entire slide.
  const stations: Section[] = [
    mouthSection, [0.006, 0.0555, 0.0186, 0.019],
    [0.024, 0.055, 0.0184, 0.019], [0.128, 0.0545, 0.0180, 0.019],
    [0.405, 0.0525, 0.0175, 0.020], [0.753, 0.049, 0.0168, 0.022],
    [1.087, 0.042, 0.0159, 0.031], [1.300, 0.035, 0.0142, 0.037],
    [1.429, 0.027, 0.0122, 0.049], [1.467, 0.021, 0.0112, 0.054],
    [1.483, 0.017, 0.0095, 0.056], [1.511, 0.0085, 0.0067, 0.064],
  ]
  const depthScale = (tip - seat + 0.034) / 1.52
  const toSaya = ([x, y, z]: Position): Position => [x, mouth - z * depthScale, y]
  const bore = stations.map(([z, rx, ry, x]) =>
    roundRow([z, rx + 0.0017, ry + 0.0014, x], z / 1.52, toSaya))
  const shell = stations.map(([z, rx, ry, x], i) => {
    const metalLip = i < 2 ? rimBead : 0
    return roundRow([z, rx + wallX + metalLip, ry + wallZ + metalLip, x], z / 1.52, toSaya)
  })
  const heel = roundRow([1.520, 0.0065, 0.0049, 0.064], 1, toSaya)
  addPart(saya, 'SayaShell', grid(shell.slice(2, -2), false, true), fittings, 'lacquer')
  addPart(saya, 'SayaLiner', mergeGeometries([grid(bore, true, true), cap(bore.at(-1)!, true)]), fittings, 'lining')
  addPart(saya, 'SayaFittings', mergeGeometries([
    grid([bore[0], ...shell.slice(0, 3)], false, true),
    grid([...shell.slice(-3), heel], false, true),
    cap(heel),
  ]), fittings, 'bronze')
  const koiguchiBands = [.188, 1.27].map((depth, n) => {
    const section = n === 0 ? [.054, .018, .019] : [.036, .0145, .036]
    const rows = [-.005,-.003,.003,.005].map((dz,i) => {
      const bead = i === 1 || i === 2 ? .0015 : .0005
      return roundRow([depth+dz,section[0]+wallX+bead,section[1]+wallZ+bead,section[2]], i/3, toSaya)
    })
    return grid(rows,false,true)
  })
  addPart(saya, 'SayaBands', mergeGeometries(koiguchiBands), fittings, 'bronze')
  const sageoRows: Point[][] = []
  for (let i = 0; i <= 18; i++) {
    const t = i/18, angle = t*tau*1.5 + .3
    sageoRows.push([-1,1].map((k,j) => {
      const along = .225 + .025*t + .004*k
      return [...toSaya([.019+.061*Math.cos(angle), .024*Math.sin(angle), along]), j, t] as Point
    }))
  }
  const tails = [-1,1].map((side) => grid(Array.from({length:8}, (_,i) => {
    const t=i/7
    return [-1,1].map((k,j) => {
      const x = .019+.039+.018*Math.sin(Math.PI*t) + side*.012*t + k*.003
      return [...toSaya([x,.007+.017*Math.sin((t+.12)*Math.PI),.245+.135*t]),j,t] as Point
    })
  })))
  addPart(saya,'SayaSageo',mergeGeometries([grid(sageoRows), ...tails]), fittings,'braid')
  const end = new Group()
  end.name = 'SayaEnd'
  end.position.fromArray(toSaya([.064, 0, 1.520]))
  saya.add(end)
  for (const group of [sword, saya]) group.traverse(node => {
    if (node instanceof Mesh) {
      node.geometry.scale(metric, metric, metric)
      if (group === sword) {
        // Keep the tsuba ahead of the clenched knuckles. Extend only the leading
        // half of the hilt; the wrapping, collar, ridge and actual tip stay aligned.
        const points = node.geometry.attributes.position
        for (let i=0; i<points.count; i++) {
          const z=points.getZ(i)
          points.setZ(i,z + katanaGripLead*Math.max(0,Math.min(1,z/.070)))
        }
      }
    }
    else node.position.multiplyScalar(metric)
  })
  const guardSeat = new Group()
  guardSeat.name = 'HabakiSeat'
  guardSeat.position.z = katanaSeat
  sword.add(guardSeat)
  return { katana: sword, saya }
}
