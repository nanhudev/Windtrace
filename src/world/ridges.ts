import * as T from 'three'

const around = 240
const cross = 16
const turn = Math.PI * 2
const ranges = [
  { center: 108, width: 48, rise: 20, crest: '#73938a', valley: '#536e65' },
  { center: 153, width: 61, rise: 39, crest: '#668996', valley: '#456877' },
  { center: 208, width: 73, rise: 58, crest: '#6c8e9c', valley: '#506d84' },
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
        const y = -1.4 + profile * (range.rise * (.25 + 1.28 * mass + .24 * spur) +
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
  const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ vertexColors: true }))
  mesh.name = 'distant'
  return mesh
}
