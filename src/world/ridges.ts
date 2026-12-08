import * as T from 'three'

const around = 220
const cross = 14
const turn = Math.PI * 2
const ranges = [
  { center: 227, width: 77, rise: 36, crest: '#76968f', valley: '#576f69' },
  { center: 305, width: 97, rise: 57, crest: '#6e90a5', valley: '#57788b' },
  { center: 386, width: 108, rise: 76, crest: '#819cb4', valley: '#658198' },
]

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
        // A low saddle due north gives the cleft tower a sky backdrop from the
        // return pass, then opens into three distinct ranges beyond the altar.
        const bearing=u*turn
        const northSaddle=T.MathUtils.smoothstep(Math.cos(bearing-Math.PI+.08*layer),.82,.995)
        const y = -12 + profile * (range.rise * (1-.64*northSaddle) * (.25 + 1.28 * mass + .24 * spur) +
          6 * fold - 5.2 * (1 - furrow) ** 2)
        const rad = range.center + (slope - .54) * range.width +
          (fold - .5) * 13 + (furrow - .5) * 5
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
