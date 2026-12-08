import {
  Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshPhysicalMaterial,
  RGBAFormat, SRGBColorSpace,
} from 'three'

const stone = new Color(0x28363e), nap = new Color(0x434c55), lining = new Color(0x10171c)
const boot = new Color(0x212023), red = new Color(0x923c40), silkEdge = new Color(0x542f3b)
const sample = new Color()
const unit = (v: number) => Math.max(0, Math.min(1, v))
const blend = (a: number, b: number, v: number) => {
  const t = unit((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const travelerCloth = new MeshPhysicalMaterial({
  name: 'Traveler plain cloth', vertexColors: true, roughness: .87,
  sheen: .32, sheenColor: 0x8b929c, sheenRoughness: .82, specularIntensity: .27,
})

// Evaluate the edge of the wrapped collar in bind space, so the narrow red
// band stays crisp through joint bends on the same single surface.
travelerCloth.onBeforeCompile = shader => {
  shader.uniforms.collarSilk = { value: red }
  shader.vertexShader = 'varying vec3 clothRest;\n' + shader.vertexShader
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nclothRest = position;')
  shader.fragmentShader = 'varying vec3 clothRest; uniform vec3 collarSilk;\n' + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    float foldY = clothRest.y + .17 * clothRest.x - .12 * clothRest.z;
    float collar = smoothstep(1.408, 1.415, foldY) * (1. - smoothstep(1.464, 1.473, foldY));
    collar *= 1. - smoothstep(.122, .152, abs(clothRest.x));
    diffuseColor.rgb = mix(diffuseColor.rgb, collarSilk * (0.76 + 0.24 * smoothstep(1.414,1.462,foldY)), collar);
  `)
}

export const travelerCape = new MeshPhysicalMaterial({
  name: 'Traveler mantle', vertexColors: true, side: DoubleSide, roughness: .85,
  sheen: .32, sheenColor: 0xa4adb4, sheenRoughness: .78, specularIntensity: .29,
})

export const travelerScarf = new MeshPhysicalMaterial({
  name: 'Traveler crimson silk', vertexColors: true, side: DoubleSide, roughness: .82,
  sheen: .38, sheenColor: 0x9c5f67, sheenRoughness: .81, specularIntensity: .28,
})

export function travelerColors(x: number, y: number, z: number, recess: number) {
  const drape = .14 + .32 * blend(.85, 1.9, y) + .10 * Math.cos(17 * x - y * 2)
  sample.copy(stone).lerp(nap, drape).lerp(boot, 1 - blend(.14, .34, y))
  const lapel = x - (.130 - .36 * (y - 1.04))
  const front = blend(.045,.115,z) * blend(.77,.96,y) * (1 - blend(1.37,1.47,y))
  sample.lerp(nap, front * .48 * blend(-.017,.014,lapel) * (1 - blend(.082,.13,lapel)))
  sample.lerp(lining, front * .32 * (1 - blend(.004,.020,Math.abs(lapel))))
  sample.lerp(lining, (1 - blend(.006, .050, recess)) * blend(.043, .106, z) * blend(1.48, 1.60, y))
  return [sample.r, sample.g, sample.b]
}

export function draperyColors(across: number, down: number, scarf: boolean) {
  const light = unit(.27 + .10 * Math.cos(across * Math.PI * 4) + down * .17)
  if (scarf) sample.copy(red).lerp(silkEdge, light)
  else sample.copy(stone).lerp(nap, light + .19 * blend(.91, 1, down))
  return [sample.r, sample.g, sample.b]
}

// The katana still shares one compact atlas across its metal, grip and saya.
const finishes = {
  iron: [0x434449, .43, .88],
  bronze: [0x827059, .35, .89],
  lacquer: [0x202527, .28, .06],
  lining: [0x303137, .63, .11],
  braid: [0x333435, .77, .01],
} as const
export type TravelerFinish = keyof typeof finishes
const tile = 128, atlas = tile * Object.keys(finishes).length, pad = 6
const names = Object.keys(finishes) as TravelerFinish[]

export function tailorUV(name: TravelerFinish, u: number, v: number) {
  const interior = tile - pad * 2 - 1
  return [(names.indexOf(name) * tile + pad + u * interior + .5) / atlas,
    (pad + v * interior + .5) / tile] as const
}

let weaponSurface: MeshPhysicalMaterial | undefined
export function travelerSurface() {
  if (weaponSurface) return weaponSurface
  const colors = new Uint8Array(atlas * tile * 4), surface = new Uint8Array(colors.length)
  for (const [i, name] of names.entries()) {
    const [hex, roughness, metalness] = finishes[name]
    for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) {
      const index = (y * atlas + i * tile + x) * 4
      const tone = 1 + .025 * Math.cos(x * Math.PI * 2 / tile) * Math.cos(y * Math.PI / tile)
      const thread = name === 'braid' ? .034 * Math.sin((x + y) * .85) : 0
      colors.set([(hex >> 16) * (tone + thread), (hex >> 8 & 255) * (tone + thread),
        (hex & 255) * (tone + thread), 255], index)
      surface.set([255, 255 * (roughness + thread), 255 * metalness, 255], index)
    }
  }
  function texture(data: Uint8Array) {
    const tex = new DataTexture(data, atlas, tile, RGBAFormat)
    tex.magFilter = LinearFilter
    tex.minFilter = LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    return tex
  }
  const map = texture(colors)
  map.colorSpace = SRGBColorSpace
  const orm = texture(surface)
  weaponSurface = new MeshPhysicalMaterial({
    name: 'Traveler sword fittings', map, roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1, side: DoubleSide,
  })
  return weaponSurface
}
