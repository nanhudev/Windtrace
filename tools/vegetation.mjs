import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Color, Vector3 } from 'three'
import { Model, png, seeded } from './sculpt.mjs'
import { vegetationKinds, vegetationMaps } from './vegetation-materials.mjs'

const TAU = Math.PI * 2
const CUT = [-0.18, 1.04, 0.025]
const SLOPE = [0.29, -0.13]
const CUT_RADII = [0.62, 0.54]
const treeGreen = ['#597748', '#6d864f', '#819452', '#93a45b'].map(hex => new Color(hex))
const youngGreen = ['#628549', '#779952', '#95ac54', '#b1ba60'].map(hex => new Color(hex))
const grassGreen = ['#5e824d', '#779c54', '#95a85c', '#aeb66a'].map(hex => new Color(hex))
const poppyColors = ['#edc06a', '#d06e44', '#bc503b', '#f0d99d'].map(hex => new Color(hex))
const leafTip = new Color('#d3cb77')
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)
const at = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z]
const range = (count, fn) => Array.from({ length: count }, (_, i) => fn(i))

function pack(names) {
  const model = new Model()
  model.doc.scenes = names.map((name, i) => {
    const root = i === 0 ? 0 : model.node(name)
    model.doc.nodes[root].name = name
    return { name, nodes: [root] }
  })
  return model
}

function material(model, name, hex, kind, doubleSided = false) {
  const id = model.material(name, hex, kind, 0.96, 0, vegetationMaps(kind))
  model.doc.materials[id].doubleSided = doubleSided
  model.doc.materials[id].normalTexture.scale = kind === 'meadow-bark' ? 0.66 : 0.27
  if (kind === 'meadow-blade' || kind === 'meadow-petal') {
    model.doc.samplers[1] ??= { ...model.doc.samplers[0], wrapS: 33071, wrapT: 33071 }
    for (const texture of Object.values(model.tex[kind])) model.doc.textures[texture].sampler = 1
  }
  return id
}

function paintedFace(model, node, mat, a, b, c, tint, shade, uv) {
  const key = `${node}/${mat}`
  const start = model.geo.get(key)?.col.length ?? 0
  model.tri(node, mat, a, b, c, 1, uv)
  const colors = model.geo.get(key).col
  for (let i = start; i < colors.length; i += 3) {
    colors[i] = tint.r * shade
    colors[i + 1] = tint.g * shade
    colors[i + 2] = tint.b * shade
  }
}

function tube(model, node, mat, points, radii, sides) {
  const rings = points.map((point, row) => {
    const start = points[Math.max(0, row - 1)]
    const end = points[Math.min(points.length - 1, row + 1)]
    const axis = new Vector3().fromArray(end).sub(new Vector3().fromArray(start)).normalize()
    const reference = Math.abs(axis.z) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)
    const u = new Vector3().crossVectors(axis, reference).normalize()
    const v = new Vector3().crossVectors(axis, u)
    return range(sides, i => {
      const angle = (TAU * i) / sides + 0.15
      const r = radii[row] * (1 + 0.075 * Math.sin(i * 8.2))
      return new Vector3().fromArray(point)
        .addScaledVector(u, r * Math.cos(angle))
        .addScaledVector(v, r * Math.sin(angle)).toArray()
    })
  })
  model.bridge(node, mat, rings)
}

function crown(model, node, mat, center, radii, palette, random, sides) {
  const [rx, ry, rz] = radii
  const angle = random() * TAU
  const lobes = range(sides, () => 0.83 + random() * 0.31)
  const sizes = [0.52, 1, 0.66]
  const levels = [-0.42, -0.08, 0.5]
  const rings = sizes.map((size, row) => range(sides, i => {
    const a = angle + (TAU * i) / sides
    return at(center,
      rx * (Math.cos(a) * size * lobes[i] + row * 0.065),
      ry * (levels[row] + (random() - 0.5) * 0.3),
      rz * (Math.sin(a) * size * lobes[i] - row * 0.035))
  }))
  const upper = at(center, rx * 0.21, ry * 0.8, -rz * 0.04)
  const lower = at(center, -rx * 0.06, -ry * 0.6, rz * 0.04)
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    const tint = palette[Math.floor(random() * palette.length)]
    const face = (a, b, c, shade) => paintedFace(model, node, mat, a, b, c, tint, shade)
    face(lower, rings[0][i], rings[0][j], 0.6)
    face(rings[0][i], rings[1][i], rings[1][j], 0.72)
    face(rings[0][i], rings[1][j], rings[0][j], 0.78)
    face(rings[1][i], rings[2][i], rings[2][j], 0.94)
    face(rings[1][i], rings[2][j], rings[1][j], 0.88)
    face(upper, rings[2][j], rings[2][i], 1)
  }
}

// Produce the same eccentric grain and blade scoring on both opposing cut faces.
function endGrain(model) {
  const size = 192
  const bands = [0.09, 0.17, 0.28, 0.36, 0.44, 0.55, 0.63, 0.72, 0.79, 0.89, 0.96]
  const cracks = [[-2.62, 0.54], [-0.85, 0.77], [1.36, 0.7]]
  const samples = range(size * size, i => {
    const u = (2 * ((i % size) + 0.5)) / size - 1
    const v = (2 * (Math.floor(i / size) + 0.5)) / size - 1
    const angle = Math.atan2(v - 0.075, u + 0.12)
    const r = Math.hypot((u + 0.12) * 0.98, (v - 0.075) * 1.02)
    const wave = r + r * (0.025 * Math.sin(angle * 3 + r * 7) + 0.018 * Math.cos(angle * 6))
    const band = Math.min(...bands.map(line => Math.abs(line - wave)))
    const ring = Math.exp(-((band / 0.014) ** 2))
    let split = 0
    for (const [direction, start] of cracks) {
      const edge = Math.min(1, Math.max(0, (r - start) * 7))
      const offset = Math.sin((angle - direction + 0.035 * Math.sin(r * 47)) / 2)
      split = Math.max(split, edge * Math.exp(-((offset / 0.012) ** 2)))
    }
    const fiber = Math.sin(u * 116 + v * 48 + 0.5 * Math.sin(v * 13))
    const score = Math.sin(v * 42 + u * 15) ** 12
    return { r, dark: 17 * ring + 64 * split + 3 * fiber + 3 * score }
  })
  const sample = (x, y) => samples[
    Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))
  ]
  const base = png(size, size, (x, y) => {
    const { r, dark } = sample(x, y)
    const sap = Math.min(1, Math.max(0, (r - 0.12) * 1.32))
    return [183 + 53 * sap - dark, 123 + 76 * sap - dark, 73 + 74 * sap - dark * 0.76]
  })
  const normal = png(size, size, (x, y) => {
    const nx = (sample(x + 1, y).dark - sample(x - 1, y).dark) * 0.012
    const ny = (sample(x, y + 1).dark - sample(x, y - 1).dark) * 0.012
    const length = Math.hypot(nx, ny, 1)
    return [128 + (127 * nx) / length, 128 + (127 * ny) / length, 128 + 127 / length]
  })
  const texture = (name, bytes) => {
    const source = model.doc.images.push({ name, bufferView: model.buffer(bytes), mimeType: 'image/png' }) - 1
    return model.doc.textures.push({ source, sampler: 0 }) - 1
  }
  return model.doc.materials.push({
    name: 'Fresh end grain',
    pbrMetallicRoughness: { baseColorTexture: { index: texture('Growth rings', base) }, roughnessFactor: 0.81, metallicFactor: 0 },
    normalTexture: { index: texture('End grain normal', normal), scale: 0.28 },
  }) - 1
}

function trunkRing(center, rx, rz, slant = false) {
  return range(14, i => {
    const angle = (TAU * i) / 14 + 0.12
    const lobe = 1 + 0.085 * Math.sin(angle * 3 + 0.8) + 0.037 * Math.cos(angle * 5)
    const x = rx * Math.cos(angle) * lobe
    const z = -rz * Math.sin(angle) * lobe
    return at(center, x, slant ? SLOPE[0] * x + SLOPE[1] * z : 0, z)
  })
}

function barkWalls(model, node, mat, rings) {
  for (let row = 1; row < rings.length; row++) {
    const lower = rings[row - 1]
    const upper = rings[row]
    const repeat = lower.length === 14 ? 3 : 1
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length
      const u = i * repeat / lower.length
      const nextU = (i + 1) * repeat / lower.length
      const [a, b, c, d] = [[u, lower[i]], [nextU, lower[j]], [nextU, upper[j]], [u, upper[i]]]
        .map(([u, point]) => [u, point[1] * -0.64])
      const shade = 0.76 + 0.24 * (0.5 + 0.5 * Math.sin(i * 12.7))
      model.tri(node, mat, lower[i], lower[j], upper[j], shade, [a, b, c])
      model.tri(node, mat, lower[i], upper[j], upper[i], shade, [a, c, d])
    }
  }
}

function cutFace(model, node, bark, grain, edge, upward) {
  const inner = edge.map((p, i) => mix(CUT, p, 0.921 + 0.035 * Math.sin(i * 4.6)))
  const lip = model.node('CutFace', node)
  for (let i = 0; i < edge.length; i++) {
    const j = (i + 1) % edge.length
    const border = [edge[i], edge[j], inner[j], inner[i]]
    if (!upward) border.reverse()
    model.quad(lip, bark, ...border, 0.87)
    model.tri(lip, grain, CUT, inner[upward ? i : j], inner[upward ? j : i])
  }
  const cap = model.geo.get(`${lip}/${grain}`)
  cap.uv = []
  for (let i = 0; i < cap.p.length; i += 3) {
    cap.uv.push(0.5 + (cap.p[i] - CUT[0]) / 1.48, 0.5 + (cap.p[i + 2] - CUT[2]) / 1.27)
  }
}

function matureTree(directory) {
  const model = pack(['StandingTree', 'TreeStump', 'DetachedCrown', 'WoodChips'])
  const bark = material(model, 'Meadow bark', '#725d45', 'meadow-bark')
  const foliage = material(model, 'Meadow foliage', '#ffffff', 'meadow-leaf')
  const splinter = material(model, 'Split inner wood', '#eac38c', 'meadow-bark')
  const grain = endGrain(model)
  const cut = trunkRing(CUT, ...CUT_RADII, true)
  const foot = trunkRing([0, -0.24, 0], 0.82, 0.71)
  const lower = [foot, trunkRing([-0.042, 0.38, 0], 0.71, 0.59), cut]
  const upper = [cut, trunkRing([-0.32, 1.62, 0.035], 0.55, 0.5), trunkRing([-0.42, 2.83, -0.06], 0.43, 0.38),
    trunkRing([0.13, 4, 0.04], 0.29, 0.27), trunkRing([0.8, 5.23, -0.2], 0.17, 0.15), trunkRing([1.8, 5.94, -0.28], 0.045, 0.04)]
  {
    const node = 1
    barkWalls(model, node, bark, lower)
    for (let i = 1; i < foot.length - 1; i++) model.tri(node, bark, foot[0], foot[i + 1], foot[i])
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + 0.4
      const reach = 1.1 + 0.32 * Math.sin(2.34 * i + 1.5)
      const root = (distance, y) => [Math.sin(a) * reach * distance, y, Math.cos(a) * reach * distance]
      tube(model, node, bark, [[-0.08, 0.4, 0], root(0.68, 0.135), root(1.27, -0.08)], [0.3, 0.205, 0.022], 6)
    }
  }
  const branches = [[-2.45, 4.38, 0.1], [2.75, 4.85, 0.36], [-1.96, 4.33, -1.59], [1.38, 5.51, -1.28],
    [1.42, 4.15, 1.57], [0.45, 5.92, -0.2]]
  {
    const node = 2
    const random = seeded(61393)
    barkWalls(model, node, bark, upper)
    const apex = upper.at(-1)
    for (let i = 1; i < apex.length - 1; i++) model.tri(node, bark, apex[0], apex[i], apex[i + 1])
    for (const [x, y, z] of branches) {
      tube(model, node, bark, [[-0.37, 2.43, 0], [x * 0.29, y - 1.14, z * 0.42],
        [x * 0.72, y - 0.44, z * 0.78], [x, y, z]], [0.30, 0.21, 0.12, 0.028], 7)
      crown(model, node, foliage, [x + 0.13, y + 0.18, z],
        [1.51 + random() * 0.44, 0.63 + random() * 0.3, 1.2 + random() * 0.42], treeGreen, random, 9)
      for (let i = 0; i < 3; i++) {
        const a = random() * TAU
        const lobe = [x + Math.cos(a) * 1.12, y - 0.25 + random() * 0.62, z + Math.sin(a) * 1.03]
        crown(model, node, foliage, lobe, [0.55 + random() * 0.61, 0.27 + random() * 0.24, 0.52 + random() * 0.48], treeGreen, random, 7)
      }
    }
  }
  cutFace(model, 1, bark, grain, cut, true)
  cutFace(model, 2, bark, grain, cut, false)
  const crownNodes = [2, ...model.doc.nodes[2].children]
  for (const geometry of model.geo.values()) {
    if (!crownNodes.includes(geometry.node)) continue
    for (let i = 0; i < geometry.p.length; i++) geometry.p[i] -= CUT[i % 3]
  }
  model.meshInstance('StandingTrunk', 0, 1)
  model.meshInstance('StandingCanopy', 0, 2, CUT)
  const normal = new Vector3(-SLOPE[0], 1, -SLOPE[1]).normalize().toArray()
  for (const node of [0, 1, 2]) model.doc.nodes[node].extras = { cutOrigin: CUT, cutNormal: normal, units: 'metres' }

  const chips = [
    [[-0.22, 0.018, -0.19], 0.26, 0.09, 0.34], [[0.12, 0.013, -0.07], 0.18, 0.069, 2.1],
    [[0.27, 0.012, 0.16], 0.13, 0.055, 0.91], [[-0.12, 0.012, 0.22], 0.17, 0.043, -0.7],
    [[0.016, 0.011, 0.07], 0.106, 0.044, -1.5],
  ]
  for (const [origin, len, width, angle] of chips) {
    const point = (x, y, z) => at(origin, x * Math.cos(angle) - z * Math.sin(angle), y, x * Math.sin(angle) + z * Math.cos(angle))
    const a = point(-len * 0.4, 0, -width / 2), b = point(-len * 0.36, 0, width / 2), c = point(len * 0.6, 0.005, 0)
    const tip = point(-len * 0.2, width * 0.62, -width * 0.1)
    const node = model.node(`Chip${model.doc.nodes[3].children.length + 1}`, 3, origin)
    const [p, q, r, t] = [a, b, c, tip].map(v => at(v, -origin[0], -origin[1], -origin[2]))
    model.tri(node, splinter, p, r, q)
    model.tri(node, splinter, q, r, t, 0.95)
    model.tri(node, splinter, r, p, t, 0.85)
    model.tri(node, bark, p, q, t, 0.95)
  }
  model.save(`${directory}/meadow-tree.glb`)
}

function leafRibbon(model, node, mat, rows, color, heights = range(rows.length, i => i / (rows.length - 1))) {
  for (let i = 1; i < rows.length; i++) {
    const [a, b, c] = rows[i - 1]
    const [d, e, f] = rows[i]
    const uv = (column, row) => [column / 2, 1 - heights[row]]
    const [uvA, uvB, uvC] = range(3, column => uv(column, i - 1))
    const [uvD, uvE, uvF] = range(3, column => uv(column, i))
    const face = (p, q, r, shade, uv) => paintedFace(model, node, mat, p, q, r, color, shade, uv)
    const light = 0.8 + i * 0.035
    face(a, d, e, light, [uvA, uvD, uvE])
    face(a, e, b, light, [uvA, uvE, uvB])
    face(b, e, f, light * 0.88, [uvB, uvE, uvF])
    face(b, f, c, light * 0.88, [uvB, uvF, uvC])
  }
}

function regrowth(directory) {
  const model = pack(['Sprout', 'Sapling', 'YoungTree'])
  const bark = material(model, 'Young bark', '#776244', 'meadow-bark')
  const twig = material(model, 'Living shoots', '#81925b', 'meadow-blade')
  const foliage = material(model, 'New foliage', '#ffffff', 'meadow-leaf')
  const leaves = material(model, 'Split leaves', '#ffffff', 'meadow-blade', true)
  tube(model, 0, twig, [[0, -0.025, 0], [0.002, 0.14, 0], [0.028, 0.27, 0.015], [0.068, 0.395, 0]], [0.024, 0.018, 0.012, 0.006], 5)
  for (let i = 0; i < 6; i++) {
    const a = i * 2.38
    const start = [i * 0.01, 0.116 + i * 0.046, 0]
    const len = 0.24 - i * 0.015
    const p = (distance, y, width) => at(start,
      len * Math.cos(a) * distance + Math.sin(a) * width, y,
      len * Math.sin(a) * distance - Math.cos(a) * width)
    const mid = [p(0.46, 0.04, -len * 0.26), p(0.48, 0.062, 0), p(0.46, 0.032, len * 0.24)]
    const tip = p(1, 0.09, 0)
    leafRibbon(model, 0, leaves, [[p(0, 0, -0.005), start, p(0, 0, 0.005)], mid, [tip, tip, tip]], youngGreen[i % youngGreen.length])
  }
  const buildTree = (node, h, spread, branches) => {
    const random = seeded(977 + node * 259)
    const p = (x, y, z) => [x * spread, y * h, z * spread]
    tube(model, node, bark, [p(0, -0.032, 0), p(-0.11, 0.26, 0.025), p(-0.08, 0.52, -0.03), p(0.17, 0.78, -0.05), p(0.42, 0.94, -0.07)],
      [0.17, 0.12, 0.081, 0.044, 0.015].map(n => n * spread), 7)
    for (const [x, y, z] of branches) {
      tube(model, node, bark, [p(-0.06, y - 0.35, 0.005), p(x * 0.47, y - 0.13, z * 0.51), p(x, y, z)],
        [0.08, 0.052, 0.011].map(n => n * spread), 6)
      crown(model, node, foliage, p(x + 0.1, y, z), [spread * (0.4 + random() * 0.24), h * (0.13 + random() * 0.07), spread * 0.46], youngGreen, random, 7)
      crown(model, node, foliage, p(x + 0.24, y + 0.07, z - 0.11), [spread * 0.33, h * 0.12, spread * 0.31], youngGreen, random, 6)
    }
  }
  buildTree(1, 1.48, 0.66, [[-0.65, 0.7, 0.17], [0.46, 0.79, 0.36], [0.36, 0.95, -0.19]])
  buildTree(2, 3.2, 1.24, [[-0.94, 0.73, -0.06], [0.92, 0.78, 0.37], [-0.52, 0.77, -0.58],
    [0.15, 0.93, -0.36], [0.79, 0.88, -0.19], [0.43, 1.0, 0.07]])
  model.save(`${directory}/meadow-regrowth.glb`)
}

function groundCover(directory) {
  const model = pack(['GrassStanding', 'GrassStubble', 'GrassClippings', 'FlowersStanding', 'FlowersStubble', 'FlowerClippings'])
  const leaf = material(model, 'Folded grass blades', '#ffffff', 'meadow-blade', true)
  const stem = material(model, 'Green stems', '#667e45', 'meadow-blade')
  const petal = material(model, 'Field poppies', '#ffffff', 'meadow-petal', true)
  const pollen = material(model, 'Poppy centers', '#6a4e2b', 'meadow-petal', true)
  const fresh = material(model, 'Pale stem tips', '#e0d193', 'meadow-blade', true)
  const random = seeded(51609)
  const cutHeight = 0.093
  const lay = (p, origin) => {
    const [x, y, z] = p
    const rise = y - cutHeight
    const across = x - origin[0]
    return [origin[0] + 0.18 + 0.24 * across + 0.97 * rise, 0.07 - 0.97 * across + 0.24 * rise, z + 0.035]
  }
  function blade(nodes, x, z, height, width, angle, lean, tint) {
    const [standing, stubble, clippings] = nodes
    const ox = Math.cos(angle), oz = Math.sin(angle)
    const cut = cutHeight / height
    const row = t => {
      const reach = t * t * lean
      const w = (1 - t) ** 0.68 * width
      const p = [x + ox * reach, height * t, z + oz * reach]
      return [at(p, oz * w, 0, -ox * w), at(p, ox * w * 0.22, 0, oz * w * 0.22), at(p, -oz * w, 0, ox * w)]
    }
    const heights = [0, cut, cut + (1 - cut) * 0.49, 1]
    const rows = heights.map(row)
    leafRibbon(model, standing, leaf, rows, tint, heights)
    leafRibbon(model, stubble, leaf, rows.slice(0, 2), tint, heights.slice(0, 2))
    const scatter = ([px, py, pz]) => {
      const rise = py - cutHeight
      return [px + 0.16 + 0.91 * rise, 0.035 + 0.13 * rise - 0.15 * (px - x), pz + 0.3 * rise]
    }
    leafRibbon(model, clippings, leaf, rows.slice(1).map(r => r.map(scatter)), tint, heights.slice(1))
    const [a, b, c] = rows[1]
    model.tri(stubble, fresh, a, b, c)
    model.tri(clippings, fresh, ...[c, b, a].map(scatter))
  }

  const grass = [0, 1, 2]
  const flowers = [3, 4, 5]
  for (const [count, nodes] of [[25, grass], [17, flowers]]) {
    for (let i = 0; i < count; i++) {
      const angle = random() * TAU
      const d = Math.sqrt(random()) * 0.34
      blade(nodes, d * Math.cos(angle), d * Math.sin(angle), 0.19 + random() * 0.32,
        0.018 + random() * 0.029, angle + random() * 0.8, 0.084 + random() * 0.18,
        grassGreen[Math.floor(random() * grassGreen.length)].clone().lerp(leafTip, random() * 0.13))
    }
  }

  for (let i = 0; i < 8; i++) {
    const a = i * 2.399 + random() * 0.24
    const d = i === 0 ? 0.025 : 0.13 + random() * 0.23
    const origin = [d * Math.cos(a), 0, d * Math.sin(a)]
    const h = 0.25 + random() * 0.35
    const drift = 0.065 + random() * 0.067
    const p = t => at(origin, drift * t ** 2, h * t, -0.04 * t ** 2)
    const low = p(cutHeight / h), mid = p(0.65), tip = p(1)
    const stemRing = (center, r) => range(5, j => at(center, r * Math.cos((j * TAU) / 5), 0, -r * Math.sin((j * TAU) / 5)))
    const rings = [stemRing(origin, 0.01), stemRing(low, 0.008), stemRing(mid, 0.007), stemRing(tip, 0.006)]
    const radius = 0.044 + random() * 0.042
    const tint = poppyColors[i % poppyColors.length]
    const headPoint = (angle, r, y) => at(tip, r * Math.cos(angle - a), y + r * 0.17 * Math.sin(angle), r * Math.sin(angle - a))
    const petals = range(5, j => {
      const angle = j * TAU / 5
      return [headPoint(angle, radius * 0.13, 0.008), headPoint(angle - 0.58, radius * 0.88, 0.022),
        headPoint(angle, radius, 0.033), headPoint(angle + 0.62, radius * 0.92, 0.022)]
    })
    const restingPoints = [...rings.slice(1).flat(), ...petals.flat()]
    const restHeight = Math.min(...restingPoints.map(point => lay(point, origin)[1]))
    const fall = point => at(lay(point, origin), 0, 0.008 - restHeight, 0)
    barkWalls(model, 3, stem, rings)
    barkWalls(model, 4, stem, rings.slice(0, 2))
    barkWalls(model, 5, stem, rings.slice(1).map(ring => ring.map(fall)))
    for (let j = 0; j < 5; j++) {
      const a = rings[1][j], b = rings[1][(j + 1) % 5]
      model.tri(4, fresh, low, a, b)
      model.tri(5, fresh, fall(low), fall(b), fall(a))
    }
    for (const [node, transform] of [[3, q => q], [5, fall]]) {
      for (let j = 0; j < 5; j++) {
        const angle = j * TAU / 5
        const [root, l, m, r] = petals[j].map(transform)
        paintedFace(model, node, petal, root, l, m, tint, 0.93, [[0.5, 0.98], [0.08, 0.3], [0.5, 0.05]])
        paintedFace(model, node, petal, root, m, r, tint, 0.78, [[0.5, 0.98], [0.5, 0.05], [0.92, 0.3]])
        model.tri(node, pollen, transform(at(tip, 0, 0.02, 0)),
          transform(headPoint(angle + TAU / 5, radius * 0.21, 0.016)),
          transform(headPoint(angle, radius * 0.21, 0.016)))
      }
    }
  }
  model.save(`${directory}/meadow-groundcover.glb`)
}

const output = fileURLToPath(new URL('../.runtime/asset-references/vegetation', import.meta.url))
mkdirSync(output, { recursive: true })
for (const kind of vegetationKinds) {
  for (const [suffix, image] of Object.entries(vegetationMaps(kind))) {
    writeFileSync(new URL(`../.runtime/asset-references/${kind}-${suffix}.png`, import.meta.url), image)
  }
}
matureTree(output)
regrowth(output)
groundCover(output)
