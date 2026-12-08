import {
  BufferGeometry,
  Float32BufferAttribute,
  Color,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Material,
  type MeshPhysicalMaterialParameters,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { lacquerMaps, steelMaps, wrapMaps, type WeaponMaps } from './weapon-textures'

type Position = [number, number, number]
type Point = [number, number, number, number, number]
type Section = [number, number, number, number?]

const tau = 2 * Math.PI
const segments = 24
const seat = 0.129
const mouth = 0.104
const chips = [
  { at: 0.576, before: 0.0064, after: 0.0047, depth: 0.0046 },
  { at: 0.835, before: 0.0031, after: 0.0052, depth: 0.0026 },
]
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

function finish(name: string, maps: WeaponMaps, normal: number, options: MeshPhysicalMaterialParameters = {}) {
  const material = new MeshPhysicalMaterial({
    name,
    map: maps.base,
    metalness: 1,
    metalnessMap: maps.orm,
    roughnessMap: maps.orm,
    normalMap: maps.normal,
    ...options,
  })
  material.normalScale.setScalar(normal)
  return material
}

function fittingMaterial(name: string, color: string, maps: WeaponMaps, roughness: number, metalness: number, relief: number) {
  const material = new MeshStandardMaterial({
    name, color, map: maps.base, roughness, metalness, roughnessMap: maps.orm,
    metalnessMap: maps.orm, normalMap: maps.normal, aoMap: maps.orm, aoMapIntensity: 0.65,
    side: DoubleSide,
  })
  material.normalScale.setScalar(relief)
  return material
}

function addPart(
  root: Group,
  name: string,
  geometry: BufferGeometry,
  material: Material,
  shapes: { name: string; mesh: BufferGeometry }[] = [],
) {
  if (shapes.length) {
    geometry.morphAttributes.position = shapes.map(({ name, mesh }) => {
      mesh.attributes.position.name = name
      return mesh.attributes.position
    })
    geometry.morphAttributes.normal = shapes.map(({ mesh }) => mesh.attributes.normal)
  }
  const part = new Mesh(geometry, material)
  part.name = name
  root.add(part)
}

function katanaBlade(tip: number) {
  const contour = [
    [0, -0.027, 0.026, 0.0076],
    [0.14, -0.028, 0.028, 0.0075],
    [0.35, -0.024, 0.031, 0.0068],
    [0.68, -0.011, 0.040, 0.0060],
    [0.84, 0.001, 0.049, 0.0052],
    [0.92, 0.014, 0.059, 0.0045],
    [0.962, 0.028, 0.064, 0.0032],
    [0.987, 0.047, 0.0669, 0.00155],
    [0.998, 0.060, 0.0651, 0.00060],
    [1, 0.0637, 0.0643, 0.00023],
  ]
  const cross = [
    [0, 0.54], [0.075, 0.88], [0.155, 0.97], [0.315, 1], [0.43, 0.98],
    [0.545, 0.92], [0.65, 0.81], [0.755, 0.59], [0.864, 0.32], [1, 0.05],
  ]
  const profile = [
    ...cross.map(([u, height]) => [u, -height]),
    ...[...cross].reverse(),
  ]
  const start = 0.153
  const samples = [...new Set([
    ...Array.from({ length: 57 }, (_, i) => i / 56),
    ...contour.map(row => row[0]),
    ...chips.flatMap(chip => [chip.at - chip.before, chip.at - chip.before * 0.39,
      chip.at, chip.at + chip.after * 0.29, chip.at + chip.after]),
  ])].sort((a, b) => a - b)
  const rows = samples.map(t => {
    const j = contour.findIndex((row, i) => i > 0 && row[0] >= t)
    const a = contour[j - 1], b = contour[j]
    const f = (t - a[0]) / (b[0] - a[0])
    const left = mix(a[1], b[1], f), right = mix(a[2], b[2], f)
    const half = mix(a[3], b[3], f)
    let chipDepth = 0
    for (const chip of chips) {
      const d = t - chip.at
      chipDepth += chip.depth * Math.max(0, 1 - Math.abs(d) / (d < 0 ? chip.before : chip.after))
    }
    return profile.map(([u, h]) => {
      const fracture = Math.max(0, (u - 0.74) / 0.26) ** 1.7 * chipDepth
      return [mix(left, right, u) - fracture, h * half, mix(start, tip, t), u, t] as Point
    })
  })
  // Preserve the change in angle at the spine and the ridge of the cutting bevel.
  const face = [[0, 1], [1, 2, 3, 4, 5, 6], [6, 7, 8, 9]]
  const last = profile.length - 1
  const bands = [
    ...face, [cross.length - 1, cross.length],
    ...[...face].reverse().map(band => [...band].reverse().map(i => last - i)),
    [last, 0],
  ]
  const facets = bands.map(band => grid(rows.map(row => {
    const points = band.map(i => [...row[i]] as Point)
    if (points[0][3] === points.at(-1)![3])
      points.at(-1)![3] += points[0][3] === 0 ? 0.012 : -0.012
    return points
  })))
  const ring = (row: Point[]) => [...row, row[0]]
  return mergeGeometries([...facets, cap(ring(rows[0]), true), cap(ring(rows.at(-1)!))])
}

function gripWrap() {
  const pieces = []
  for (let i = 0; i < 7; i++) {
    for (const direction of [-1, 1]) {
      const rows = [0, 0.22, 0.5, 0.78, 1].map(v =>
        Array.from({ length: segments + 1 }, (_, j) => {
          const angle = tau * (j % segments) / segments
          const raised = 0.00105 * (1 + direction * Math.sin(angle) * (-1) ** i)
          const roll = Math.sin(Math.PI * v) * 0.0006
          return [
            (0.0315 + raised + roll) * Math.cos(angle),
            (0.0200 + raised + roll) * Math.sin(angle),
            -0.199 + i * 0.0405 + direction * 0.015 * Math.cos(angle) + (v - 0.5) * 0.0162,
            j / segments, v,
          ] as Point
        }),
      )
      pieces.push(grid(rows, false, true))
    }
  }
  return mergeGeometries(pieces)
}

function ribbon(short: boolean, lift: number, curl: number) {
  const width = short ? 0.017 : 0.024
  const length = short ? 0.161 : 0.237
  return grid(Array.from({ length: 14 }, (_, i) => {
    const v = i / 13
    const bend = v * v
    const angle = (short ? -0.83 : 0.35) + v * (short ? 1.49 : -1.19) + (lift * 0.56 - curl * 0.82) * bend
    const x = 0.034 + 0.068 * v + (short ? 0.011 : 0.024) * Math.sin(Math.PI * v) + curl * 0.024 * bend
    const y = (short ? -0.006 : 0.013) - (short ? 0.075 : 0.109) * bend + (lift * 0.096 - curl * 0.043) * bend
    const z = (short ? 0.058 : 0.075) - length * v + (lift * 0.039 + curl * 0.044) * bend
    return [0, 0.10, 0.27, 0.47, 0.69, 0.88, 1].map((u, j) => {
      const side = (u - 0.5) * width * (1 - 0.29 * v + 0.078 * Math.sin(v * 36 + u * 5))
      const crease = (0.0007 + 0.0024 * v) * Math.sin(u * Math.PI * 3.8 + v * 9)
      const torn = [0.004, -0.006, 0.002, -0.009, -0.003, -0.008, 0.002][j] * v ** 12
      return [x + side * Math.cos(angle) - crease * Math.sin(angle),
        y + side * Math.sin(angle) + crease * Math.cos(angle), z + torn, u, v] as Point
    })
  }))
}

export function buildTravelerWeapon(tip: number, ironMaps: WeaponMaps, leather: WeaponMaps) {
  const sword = new Group()
  sword.name = 'TravelerKatana'
  const steelTexture = steelMaps(chips)
  const steel = finish('Directional steel and temper line', steelTexture, 0.41, {
    emissive: new Color(0.010, 0.072, 0.066),
    emissiveMap: steelTexture.emissive,
    anisotropy: 0.24,
    anisotropyRotation: Math.PI / 2,
  })
  const iron = fittingMaterial('Blackened guard iron', '#727171', ironMaps, 0.46, 1, 0.26)
  const fittings = fittingMaterial('Oxidized dark bronze', '#8c8070', ironMaps, 0.37, 1, 0.26)
  const grip = fittingMaterial('Grip backing', '#252728', leather, 0.86, 0, 0.62)
  const textile = wrapMaps()
  const braid = finish('Soot-dark grip wrap', textile, 0.65)
  braid.color.setRGB(0.17, 0.19, 0.20)
  const bandage = finish('Worn bandage linen', textile, 0.78, { side: DoubleSide })

  addPart(sword, 'ChippedSteel', katanaBlade(tip), steel)
  addPart(sword, 'Guard', fitting([
    [0.108, 0.061, 0.035], [0.111, 0.070, 0.041], [0.115, 0.073, 0.042],
    [0.121, 0.073, 0.042], [0.126, 0.067, 0.039], [seat, 0.058, 0.033],
  ]), iron)
  addPart(sword, 'CollarAndPommel', mergeGeometries([
    fitting([[seat, 0.035, 0.013], [0.134, 0.037, 0.014], [0.173, 0.035, 0.012],
      [0.193, 0.033, 0.010], [0.197, 0.032, 0.009]]),
    fitting([[-0.227, 0.026, 0.016], [-0.223, 0.031, 0.0195],
      [-0.216, 0.0325, 0.020], [-0.210, 0.033, 0.021]]),
  ]), fittings)
  addPart(sword, 'Grip', fitting([
    [-0.216, 0.029, 0.0185], [-0.204, 0.030, 0.019], [-0.095, 0.029, 0.0185],
    [0.043, 0.030, 0.019], [0.095, 0.032, 0.020], [0.109, 0.029, 0.0185],
  ]), grip)
  addPart(sword, 'Braid', gripWrap(), braid)
  const knotSections: Section[] = [
    [0.052, 0.030, 0.019], [0.055, 0.034, 0.022], [0.064, 0.038, 0.025, 0.002],
    [0.075, 0.036, 0.024, 0.003], [0.084, 0.031, 0.020],
  ]
  const knotRows = knotSections.map((row, i) => roundRow(row, i / 4))
  addPart(sword, 'BandageKnot', grid(knotRows, false, true), bandage)
  for (const short of [false, true]) {
    addPart(sword, short ? 'BandageTailShort' : 'BandageTailLong', ribbon(short, 0, 0), bandage, [
      { name: 'Lift', mesh: ribbon(short, 1, 0) },
      { name: 'Curl', mesh: ribbon(short, 0, 1) },
    ])
  }
  const saya = new Group()
  saya.name = 'TravelerSaya'
  const lacquer = finish('Weathered charcoal lacquer', lacquerMaps(), 0.43, {
    clearcoat: 0.24,
    clearcoatRoughness: 0.31,
  })
  const rim = fittingMaterial('Patinated iron binding', '#777372', ironMaps, 0.41, 1, 0.26)
  const lining = fittingMaterial('Wooden bore', '#272522', leather, 0.89, 0, 0.62)
  // The bore widens towards the mouth to clear the curve along the entire slide.
  const stations: Section[] = [
    [0, 0.056, 0.0187, 0.019], [0.006, 0.0555, 0.0186, 0.019],
    [0.024, 0.055, 0.0184, 0.019], [0.128, 0.0545, 0.0180, 0.019],
    [0.405, 0.0525, 0.0175, 0.020], [0.753, 0.049, 0.0168, 0.022],
    [1.087, 0.042, 0.0159, 0.031], [1.300, 0.035, 0.0142, 0.037],
    [1.429, 0.027, 0.0122, 0.049], [1.467, 0.021, 0.0112, 0.054],
    [1.483, 0.017, 0.0095, 0.056], [1.511, 0.0085, 0.0067, 0.064],
  ]
  const depthScale = (tip - seat + 0.049) / 1.52
  const toSaya = ([x, y, z]: Position): Position => [x, mouth - z * depthScale, y]
  const bore = stations.map(([z, rx, ry, x]) =>
    roundRow([z, rx + 0.0017, ry + 0.0014, x], z / 1.52, toSaya))
  const shell = stations.map(([z, rx, ry, x], i) => {
    const metalLip = i < 2 ? 0.0009 : 0
    return roundRow([z, rx + 0.0042 + metalLip, ry + 0.004 + metalLip, x], z / 1.52, toSaya)
  })
  const heel = roundRow([1.520, 0.0065, 0.0049, 0.064], 1, toSaya)
  addPart(saya, 'SayaShell', grid(shell.slice(2, -2), false, true), lacquer)
  addPart(saya, 'SayaLiner', mergeGeometries([grid(bore, true, true), cap(bore.at(-1)!, true)]), lining)
  addPart(saya, 'SayaFittings', mergeGeometries([
    grid([bore[0], ...shell.slice(0, 3)], false, true),
    grid([...shell.slice(-3), heel], false, true),
    cap(heel),
  ]), rim)
  return { katana: sword, saya }
}

export async function loadTravelerWeapon(tip: number) {
  const loader = new TextureLoader()
  const assets = import.meta.env.BASE_URL + 'assets/'
  async function loadMaps(kind: 'iron' | 'leather'): Promise<WeaponMaps> {
    const [base, normal, orm] = await Promise.all(['base', 'normal', 'orm'].map(async (channel) => {
      const map = await loader.loadAsync(assets + kind + '-' + channel + '.png')
      map.flipY = false
      map.wrapS = map.wrapT = RepeatWrapping
      map.magFilter = LinearFilter
      map.minFilter = LinearMipmapLinearFilter
      if (channel === 'base') map.colorSpace = SRGBColorSpace
      return map
    }))
    return { base, normal, orm }
  }
  const [iron, leather] = await Promise.all([loadMaps('iron'), loadMaps('leather')])
  return buildTravelerWeapon(tip, iron, leather)
}
