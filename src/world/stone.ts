import * as T from 'three'
import { rng } from '../core/config'

export function weatheredStone() {
  const size = 256
  const elevation = new Float32Array(size * size)
  const mineral = new Uint8Array(size * size * 4)
  const normals = new Uint8Array(mineral.length)
  const turn = Math.PI * 2
  const unit = (n: number) => Math.max(0, Math.min(1, n))
  const random = rng(1471)
  const pattern = (scale: number) => {
    const values = Float32Array.from({ length: scale * scale }, random)
    return (x: number, y: number) => {
      const u = x * scale / size, v = y * scale / size
      const i = Math.floor(u), j = Math.floor(v)
      const f = T.MathUtils.smoothstep(u - i, 0, 1)
      const g = T.MathUtils.smoothstep(v - j, 0, 1)
      const at = (a: number, b: number) => values[((b + scale) % scale) * scale + (a + scale) % scale]
      return T.MathUtils.lerp(T.MathUtils.lerp(at(i,j),at(i+1,j),f),
        T.MathUtils.lerp(at(i,j+1),at(i+1,j+1),f),g)
    }
  }
  const wear = pattern(11), grit = pattern(83), pores = pattern(47)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size * turn, v = y / size * turn
      const abrasion = wear(x,y)
      const warp = .63 * Math.sin(u * 2 - v) + 1.48 * (abrasion - .5)
      const lamina = (.34 + abrasion * .31) * Math.sin(v * 8 + u + warp) +
        .22 * Math.sin(v * 19 + u * 2 + warp * 2.1)
      const grain = grit(x,y) * 2 - 1
      const pits = T.MathUtils.smoothstep(pores(x,y),.59,.95)
      const index = y * size + x
      elevation[index] = lamina * .52 + .21 * grain - .35 * pits
      mineral.set([
        Math.round(255 * (1 - .22 * pits)),
        Math.round(255 * unit(.83 + lamina * .15 + pits * .19)),
        0, 255,
      ], index * 4)
    }
  const sample = (x: number, y: number) => elevation[((y + size) % size) * size + (x + size) % size]
  const normal = new T.Vector3()
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      normal.set(sample(x - 1, y) - sample(x + 1, y),
        sample(x, y - 1) - sample(x, y + 1), 1.2).normalize()
      normals.set([
        Math.round((normal.x * .5 + .5) * 255),
        Math.round((normal.y * .5 + .5) * 255),
        Math.round((normal.z * .5 + .5) * 255), 255,
      ], (y * size + x) * 4)
    }
  const texture = (bytes: Uint8Array) => {
    const map = new T.DataTexture(bytes, size, size)
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.minFilter = T.LinearMipmapLinearFilter
    map.magFilter = T.LinearFilter
    map.generateMipmaps = true
    map.anisotropy = 4
    map.needsUpdate = true
    return map
  }
  const base = new T.TextureLoader().load(import.meta.env.BASE_URL + 'assets/stone-base.png')
  base.wrapS = base.wrapT = T.RepeatWrapping
  base.colorSpace = T.SRGBColorSpace
  base.anisotropy = 4
  const finish = texture(mineral)
  return new T.MeshStandardMaterial({
    map: base, normalMap: texture(normals), normalScale: new T.Vector2(.82, .82),
    roughness: .99, roughnessMap: finish, aoMap: finish,
    vertexColors: true, side: T.DoubleSide,
  })
}
