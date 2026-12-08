import { seeded } from './sculpt.mjs'

const TAU = Math.PI * 2
const clamp = value => Math.min(1, Math.max(0, value))
const sin = cycle => Math.sin(cycle * TAU)
const cos = cycle => Math.cos(cycle * TAU)
const wrap = (value, size) => ((value % size) + size) % size
const smooth = t => clamp(t) ** 2 * (3 - 2 * clamp(t))

function bark(u, v) {
  const centeredU = wrap(u - 0.36 + 0.5, 1) - 0.5
  const centeredV = wrap(v - 0.57 + 0.5, 1) - 0.5
  const knot = 0.047 * Math.exp(-90 * centeredU ** 2 - 53 * centeredV ** 2)
  const x = u + knot + 0.011 * sin(3 * v + 2 * u) + 0.012 * sin(v) * cos(3 * u)
    + 0.005 * sin(5 * v - 2 * u)
  const ridges = 0.5 + 0.5 * sin(9 * x + 0.11 * sin(4 * u))
  const cracks = (0.5 + 0.5 * cos(15 * x + 0.17 * sin(5 * x) + 0.055 * sin(3 * v))) ** 11
    * (0.73 + 0.27 * sin(3 * v - 9 * u) * cos(4 * v + 2 * u))
  const fibers = sin(47 * x + 0.04 * sin(8 * v + 2 * x)) * (0.64 + 0.36 * sin(2 * v + 3 * x))
  const flakes = sin(17 * u + 0.2 * sin(6 * v)) * cos(13 * v + 3 * u)
  const weather = sin(3 * u + 2 * v) * cos(2 * v - 5 * u)
  const shade = 21 * ridges - 63 * cracks + 8 * fibers + 7 * flakes + 15 * weather
  return {
    height: 0.34 * ridges - 0.33 * cracks + 0.062 * fibers + 0.077 * flakes,
    color: [221 + shade, 211 + shade, 190 + shade * 0.89],
    ao: 0.97 - 0.32 * cracks - 0.08 * (1 - ridges),
    roughness: 0.88 + 0.08 * cracks - 0.12 * ridges,
  }
}

function canopy() {
  const count = 8
  const random = seeded(77421)
  const leaves = Array.from({ length: count * count }, () => {
    const angle = random() * TAU
    return {
      offsetX: (random() - 0.5) * 0.6,
      offsetY: (random() - 0.5) * 0.6,
      axisX: Math.cos(angle),
      axisY: Math.sin(angle),
      length: 0.5 + random() * 0.22,
      width: 0.22 + random() * 0.21,
      tone: random(),
    }
  })
  return (u, v) => {
    const x = u * count - 0.5, y = v * count - 0.5
    const cx = Math.floor(x), cy = Math.floor(y)
    let h = -0.18, pigment = 0.36, vein = 0, edge = 1
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        const l = leaves[wrap(i, count) + wrap(j, count) * count]
        const dx = x - i - l.offsetX, dy = y - j - l.offsetY
        const along = (dx * l.axisX + dy * l.axisY) / l.length
        const across = (dy * l.axisX - dx * l.axisY) / l.width
        const distance = Math.abs(along) ** 1.18 + across ** 2
        if (distance >= 1) continue
        const rib = Math.exp(-22 * Math.abs(across))
        const branch = Math.exp(-13 * Math.abs(sin((along - 0.22 * Math.abs(across)) * 2.5)))
        const surface = 0.07 + l.tone * 0.14 + (1 - distance) * 0.22 + rib * 0.045
        if (surface <= h) continue
        h = surface
        pigment = l.tone
        vein = rib * 0.46 + branch * 0.25
        edge = distance
      }
    }
    const shade = pigment * 25 + vein * 13 - smooth((edge - 0.63) / 0.37) * 31
    return {
      height: h,
      color: [208 + shade, 219 + shade, 193 + shade * 0.92],
      ao: 0.99 - 0.25 * smooth((edge - 0.77) / 0.23),
      roughness: 0.68 + pigment * 0.14,
    }
  }
}

function blade(u, v) {
  const age = 1 - v
  const rib = Math.exp(-34 * Math.abs(u - 0.5 + 0.024 * sin(2 * v)))
  const veins = (0.5 + 0.5 * cos(11 * u + 0.18 * sin(3 * v))) ** 4
  const bruises = smooth((sin(3 * u + v) * sin(5 * v - 2 * u) - 0.31) / 0.69)
  const shade = 24 * age + 15 * rib + 8 * veins - 15 * bruises
  return {
    height: 0.24 * rib + 0.065 * veins + 0.025 * sin(28 * u + 0.15 * sin(2 * v)),
    color: [204 + shade, 217 + shade, 169 + shade * 0.91],
    ao: 0.7 + 0.28 * smooth(age * 2.65) - 0.13 * bruises,
    roughness: 0.72 + v * 0.17,
  }
}

function petal(u, v) {
  const fan = (u - 0.5) / (0.46 + (1 - v) * 0.54)
  const grain = 0.5 + 0.5 * cos(23 * fan + 0.32 * sin(2.8 * v + fan))
  const sheet = 0.5 + 0.5 * cos(4 * fan + 0.3 * sin(v * 1.1))
  const root = smooth((v - 0.57) / 0.43)
  const shade = 12 * grain + 10 * sheet - root * 54
  return {
    height: 0.065 * grain + 0.12 * sheet + 0.026 * sin(u * 31 + v * 12),
    color: [227 + shade, 214 + shade, 207 + shade],
    ao: 1 - 0.22 * root,
    roughness: 0.81 - root * 0.1,
  }
}

export const vegetationProfiles = {
  'meadow-bark': { size: 256, detail: 1.42, tile: true, sample: bark },
  'meadow-leaf': { size: 128, detail: 0.64, tile: true, sample: canopy() },
  'meadow-blade': { size: 128, detail: 0.85, tile: false, sample: blade },
  'meadow-petal': { size: 96, detail: 0.53, tile: false, sample: petal },
}
export const texKinds = ['linen', 'stone', 'iron', 'leather', 'bark', 'grass']
export function legacyHeight(kind) {
  const n = kind === 'linen' ? 256 : 128,
    noise = seeded(505 + texKinds.indexOf(kind) * 77),
    h = new Float32Array(n * n)
  const valueField = (cells) => {
    const v = Array.from({ length: cells * cells }, () => noise() - 0.5)
    return (x, y) => {
      const fx = (x * cells) / n,
        fy = (y * cells) / n,
        ix = Math.floor(fx),
        iy = Math.floor(fy),
        u = fx - ix,
        w = fy - iy,
        sm = (t) => t * t * (3 - 2 * t),
        at = (a, b) => v[((b + cells) % cells) * cells + ((a + cells) % cells)],
        a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sm(u),
        b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sm(u)
      return a + (b - a) * sm(w)
    }
  }
  const low = valueField(5),
    med = valueField(13),
    fine = valueField(37)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const w = Math.sin(((TAU * x) / n) * 8 + Math.sin(((TAU * y) / n) * 2)),
        f = Math.sin(((TAU * y) / n) * 7 + Math.sin(((TAU * x) / n) * 3))
      const grain = noise() - 0.5
      h[y * n + x] =
        kind === 'linen'
          ? 0.034 * Math.sin((TAU * (x + y * 2)) / 8) +
            0.022 * Math.cos((TAU * (y * 2 - x)) / 8) +
            0.024 * w + 0.035 * low(x, y) + 0.019 * grain
          : kind === 'iron'
            ? 0.036 * Math.sin(((x + y) * Math.PI) / 2) + 0.025 * grain
            : kind === 'bark'
              ? 0.27 * w +
                0.12 * Math.sin(((TAU * x) / n) * 23 + 3 * f) +
                0.055 * grain
              : kind === 'grass'
                ? 0.027 * w + 0.022 * f + 0.055 * grain
                : 0.22 * low(x, y) +
                  0.15 * med(x, y) +
                  0.1 * fine(x, y) +
                  0.065 * grain
    }
  return { size: n, heights: h }
}
