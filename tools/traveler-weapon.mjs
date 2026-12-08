import { BufferGeometry, Float32BufferAttribute } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Model } from './sculpt.mjs'
import { lacquerMaps, steelMaps, wrapMaps } from './weapon-textures.mjs'

const tau = 2 * Math.PI
const segments = 24
export const travelerBladeTip = [0.064, 0, 1.70]
const tip = travelerBladeTip[2]
const seat = 0.129
const mouth = 0.104
const chips = [
  { at: 0.576, before: 0.0064, after: 0.0047, depth: 0.0046 },
  { at: 0.835, before: 0.0031, after: 0.0052, depth: 0.0026 },
]
const mix = (a, b, t) => a + (b - a) * t

function geometry(points, indices) {
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(points.flatMap(p => p.slice(0, 3)), 3))
  mesh.setAttribute('uv', new Float32BufferAttribute(points.flatMap(p => p.slice(3)), 2))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}

function grid(rows, reverse = false, wrap = false) {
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

function cap(ring, reverse = false) {
  const count = ring.length - 1
  const center = [0, 1, 2].map(axis => ring.slice(0, count)
    .reduce((sum, point) => sum + point[axis] / count, 0))
  const points = ring.map((point, i) => [...point.slice(0, 3), i / count, 0.03])
  points.push([...center, 0.5, 0.13])
  const indices = []
  for (let i = 0; i < count; i++)
    indices.push(...(reverse ? [ring.length, i + 1, i] : [ring.length, i, i + 1]))
  return geometry(points, indices)
}

function roundRow([z, rx, ry, x = 0], v, transform = point => point) {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const angle = tau * (i % segments) / segments
    return [...transform([x + rx * Math.cos(angle), ry * Math.sin(angle), z]), i / segments, v]
  })
}

function fitting(sections) {
  const rows = sections.map((row, i) => roundRow(row, i / (sections.length - 1)))
  return mergeGeometries([grid(rows, false, true), cap(rows[0], true), cap(rows.at(-1))])
}

function asset(name) {
  const model = new Model()
  model.doc.nodes[0].name = name
  return model
}

function textureSet(model, name, maps) {
  const doc = model.doc
  const sampler = doc.samplers.push({ ...doc.samplers[0], wrapS: 33071, wrapT: 33071 }) - 1
  return Object.fromEntries(Object.entries(maps).map(([label, bytes]) => {
    const source = doc.images.push({
      bufferView: model.buffer(bytes), mimeType: 'image/png', name: name + '_' + label,
    }) - 1
    return [label, doc.textures.push({ source, sampler }) - 1]
  }))
}

function paint(model, name, maps, options = {}) {
  const { color = [1, 1, 1, 1], normal = 0.65, glow, doubleSided = false, extensions } = options
  if (extensions) {
    model.doc.extensionsUsed = [...new Set([...(model.doc.extensionsUsed ?? []), ...Object.keys(extensions)])]
  }
  return model.doc.materials.push({
    name,
    doubleSided,
    pbrMetallicRoughness: {
      baseColorFactor: color,
      baseColorTexture: { index: maps.base },
      metallicRoughnessTexture: { index: maps.orm },
    },
    normalTexture: { index: maps.normal, scale: normal },
    ...(glow && { emissiveTexture: { index: maps.emissive }, emissiveFactor: glow }),
    ...(extensions && { extensions }),
  }) - 1
}

function addPart(model, name, mesh, material, shapes = []) {
  const node = model.node(name, 0)
  const { position, normal, uv } = mesh.attributes
  const { array, count } = mesh.index
  const indexBuffer = model.buffer(Buffer.from(array.buffer, array.byteOffset, array.byteLength))
  const indices = model.doc.accessors.push({
    bufferView: indexBuffer, componentType: array instanceof Uint32Array ? 5125 : 5123, count, type: 'SCALAR',
  }) - 1
  const primitive = {
    attributes: {
      POSITION: model.acc(position.array, 'VEC3', true),
      NORMAL: model.acc(normal.array, 'VEC3'),
      TEXCOORD_0: model.acc(uv.array, 'VEC2'),
    },
    indices,
    material,
  }
  if (shapes.length) {
    primitive.targets = shapes.map(shape => Object.fromEntries(
      ['position', 'normal'].map(key => [
        key.toUpperCase(),
        model.acc(shape.mesh.attributes[key].array.map((n, i) => n - mesh.attributes[key].array[i]),
          'VEC3', key === 'position'),
      ]),
    ))
  }
  model.doc.nodes[node].mesh = model.doc.meshes.push({
    name,
    primitives: [primitive],
    ...(shapes.length && { extras: { targetNames: shapes.map(shape => shape.name) } }),
  }) - 1
}

function katanaBlade() {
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
      return [mix(left, right, u) - fracture, h * half, mix(start, tip, t), u, t]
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
    const points = band.map(i => [...row[i]])
    if (points[0][3] === points.at(-1)[3])
      points.at(-1)[3] += points[0][3] === 0 ? 0.012 : -0.012
    return points
  })))
  const ring = row => [...row, row[0]]
  return mergeGeometries([...facets, cap(ring(rows[0]), true), cap(ring(rows.at(-1)))])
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
          ]
        }),
      )
      pieces.push(grid(rows, false, true))
    }
  }
  return mergeGeometries(pieces)
}

function ribbon(short, lift, curl) {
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
        y + side * Math.sin(angle) + crease * Math.cos(angle), z + torn, u, v]
    })
  }))
}

export function writeTravelerWeaponAssets() {
  const sword = asset('TravelerKatana')
  const steel = paint(sword, 'Directional steel and temper line', textureSet(sword, 'steel', steelMaps(chips)), {
    normal: 0.41,
    glow: [0.010, 0.072, 0.066],
    extensions: { KHR_materials_anisotropy: { anisotropyStrength: 0.24, anisotropyRotation: Math.PI / 2 } },
  })
  const iron = sword.material('Blackened guard iron', '727171', 'iron', 0.46, 1)
  const fittings = sword.material('Oxidized dark bronze', '8c8070', 'iron', 0.37, 1)
  const grip = sword.material('Grip backing', '252728', 'leather', 0.86)
  const textile = textureSet(sword, 'woven_bandage', wrapMaps())
  const braid = paint(sword, 'Soot-dark grip wrap', textile, { color: [0.17, 0.19, 0.20, 1] })
  const bandage = paint(sword, 'Worn bandage linen', textile, { normal: 0.78, doubleSided: true })

  addPart(sword, 'ChippedSteel', katanaBlade(), steel)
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
  const knotRows = [
    [0.052, 0.030, 0.019], [0.055, 0.034, 0.022], [0.064, 0.038, 0.025, 0.002],
    [0.075, 0.036, 0.024, 0.003], [0.084, 0.031, 0.020],
  ].map((row, i) => roundRow(row, i / 4))
  addPart(sword, 'BandageKnot', grid(knotRows, false, true), bandage)
  for (const short of [false, true]) {
    addPart(sword, short ? 'BandageTailShort' : 'BandageTailLong', ribbon(short, 0, 0), bandage, [
      { name: 'Lift', mesh: ribbon(short, 1, 0) },
      { name: 'Curl', mesh: ribbon(short, 0, 1) },
    ])
  }
  sword.save('public/assets/traveler-katana.glb')

  const saya = asset('TravelerSaya')
  const lacquer = paint(saya, 'Weathered charcoal lacquer', textureSet(saya, 'saya', lacquerMaps()), {
    normal: 0.43,
    extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.24, clearcoatRoughnessFactor: 0.31 } },
  })
  const rim = saya.material('Patinated iron binding', '777372', 'iron', 0.41, 1)
  const lining = saya.material('Wooden bore', '272522', 'leather', 0.89)
  // The bore widens towards the mouth to clear the curve along the entire slide.
  const stations = [
    [0, 0.056, 0.0187, 0.019], [0.006, 0.0555, 0.0186, 0.019],
    [0.024, 0.055, 0.0184, 0.019], [0.128, 0.0545, 0.0180, 0.019],
    [0.405, 0.0525, 0.0175, 0.020], [0.753, 0.049, 0.0168, 0.022],
    [1.087, 0.042, 0.0159, 0.031], [1.300, 0.035, 0.0142, 0.037],
    [1.429, 0.027, 0.0122, 0.049], [1.467, 0.021, 0.0112, 0.054],
    [1.483, 0.017, 0.0095, 0.056], [1.511, 0.0085, 0.0067, 0.064],
  ]
  const depthScale = (tip - seat + 0.049) / 1.52
  const toSaya = ([x, y, z]) => [x, mouth - z * depthScale, y]
  const bore = stations.map(([z, rx, ry, x]) =>
    roundRow([z, rx + 0.0017, ry + 0.0014, x], z / 1.52, toSaya))
  const shell = stations.map(([z, rx, ry, x], i) => {
    const metalLip = i < 2 ? 0.0009 : 0
    return roundRow([z, rx + 0.0042 + metalLip, ry + 0.004 + metalLip, x], z / 1.52, toSaya)
  })
  const heel = roundRow([1.520, 0.0065, 0.0049, 0.064], 1, toSaya)
  addPart(saya, 'SayaShell', grid(shell.slice(2, -2), false, true), lacquer)
  addPart(saya, 'SayaLiner', mergeGeometries([grid(bore, true, true), cap(bore.at(-1), true)]), lining)
  addPart(saya, 'SayaFittings', mergeGeometries([
    grid([bore[0], ...shell.slice(0, 3)], false, true),
    grid([...shell.slice(-3), heel], false, true),
    cap(heel),
  ]), rim)
  saya.save('public/assets/traveler-saya.glb')
}
