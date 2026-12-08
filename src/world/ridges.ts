import * as T from 'three'

const around = 168
const cross = 10
const turn = Math.PI * 2
const ranges = [
  { center: 246, width: 80, rise: 42, crest: '#92aca1', valley: '#77978d' },
  { center: 317, width: 88, rise: 66, crest: '#9ab3bd', valley: '#7998aa' },
  { center: 404, width: 98, rise: 89, crest: '#adbfd1', valley: '#90a9bf' },
]

// Each asymmetric spur reads as a long shoulder climbing to a cut peak.
function peak(angle: number, summit: number, west: number, east: number) {
  const offset = Math.atan2(Math.sin(angle-summit), Math.cos(angle-summit))
  return Math.max(0, 1 - Math.abs(offset) / (offset < 0 ? west : east))
}

function ridgeNoise(angle: number, frequency: number, seed: number) {
  const sector = angle * frequency
  const i = Math.floor(sector)
  const sample = (n: number) => {
    const wrapped = ((n % frequency) + frequency) % frequency
    const value = Math.sin(wrapped * 91.43 + seed * 37.19) * 12157.57
    return value - Math.floor(value)
  }
  const t = sector - i
  return T.MathUtils.lerp(sample(i), sample(i + 1), t * t * (3 - 2 * t))
}

export function distantRidges() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const color = new T.Color()
  for (const [layer, range] of ranges.entries()) {
    const start = positions.length / 3
    const crest = new T.Color(range.crest), valley = new T.Color(range.valley)
    for (let j = 0; j <= cross; j++) {
      const slope = j / cross
      const profile = Math.sin(Math.PI * slope) ** 1.38
      for (let i = 0; i < around; i++) {
        const u = i / around + .073 * layer
        const mass = .45 * ridgeNoise(u, 7, layer + 4) +
          .39 * ridgeNoise(u, 13, layer + 8) + .16 * ridgeNoise(u, 25, layer + 16)
        const furrow = ridgeNoise(u + .052 * slope + .02 * mass, 31, layer + 1)
        const fold = ridgeNoise(u - .034 * slope, 17, layer + 9)
        const spur = T.MathUtils.smoothstep(ridgeNoise(u + .011 * slope, 21, layer + 17), .35, .83)
        // The northern saddle clears the tower silhouette and opens a line
        // between two mountain shoulders when viewed from the cliff above it.
        const angle = turn*u
        const pass = Math.exp(-((Math.sin(angle-.07*layer)/(.24+layer*.04))**2)) *
          T.MathUtils.smoothstep(-Math.cos(angle),.68,1)
        const shoulder = .87 + .18*Math.cos(3*angle+layer)
        const spines = layer===0
          ? 23*peak(angle,Math.PI+.68,.31,.17) + 11*peak(angle,Math.PI+.47,.16,.13)
          : layer===1
            ? 39*peak(angle,Math.PI+.46,.31,.19) + 20*peak(angle,Math.PI+.68,.11,.27)
              + 25*peak(angle,Math.PI-.86,.32,.11)
            : 52*peak(angle,Math.PI-.42,.25,.39) + 25*peak(angle,Math.PI-.69,.26,.15)
              + 35*peak(angle,Math.PI+.92,.3,.22)
        const y = -12 + profile * (1 - pass*(.93-layer*.06)) *
          (range.rise * (.30 + 1.26*mass + .23*spur) * shoulder + spines + 6*fold - 5*(1-furrow)**2)
        const rad = range.center + (slope - .54) * range.width +
          (fold - .5) * 20 + (furrow - .5) * 7 + 8*Math.cos(2*angle+.47*layer)
        positions.push(Math.sin(u * turn) * rad, y, Math.cos(u * turn) * rad)
        color.copy(valley).lerp(crest, .17 + .49 * profile + .25 * fold)
        color.toArray(colors, colors.length)
        if (j === cross) continue
        const a = start + j * around + i
        const b = start + j * around + (i + 1) % around
        indices.push(a, a + around, b, b, a + around, b + around)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
