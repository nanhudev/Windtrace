import {
  Color, DataTexture, DoubleSide, MeshPhysicalMaterial, NearestFilter, RGBAFormat, SRGBColorSpace,
} from 'three'

// Dyes are specified in sRGB and interpolated in linear light. Garment colors
// live on the tailoring vertices, so a seam follows its panel through skinning.
const dyes = {
  outer:   [new Color(0x203239), new Color(0x37515a)],
  lining:  [new Color(0x8b9a9b), new Color(0xc5cbc5)],
  binding: [new Color(0x677774), new Color(0x99a39b)],
  leather: [new Color(0x242a2c), new Color(0x414644)],
  shadow:  [new Color(0x080f15), new Color(0x17242a)],
  silk:    [new Color(0x632f36), new Color(0x8d4243)],
} as const

export type MasterFinish = keyof typeof dyes

export function masterColors(finish: MasterFinish, shade = .5): [number, number, number] {
  const [low, high] = dyes[finish]
  const t = Math.max(0, Math.min(1, shade))
  return [low.r + (high.r - low.r) * t, low.g + (high.g - low.g) * t, low.b + (high.b - low.b) * t]
}

export function draperyColors(across: number, down: number, scarf: boolean) {
  // A broad bias in the fabric's dye leaves all smaller folds to actual light.
  const bias = .42 + .14 * across - .10 * down
  return masterColors(scarf ? 'silk' : 'outer', bias)
}

export const travelerCloth = new MeshPhysicalMaterial({
  name: 'Traveler tailored robe', vertexColors: true, roughness: .84,
  sheen: .28, sheenColor: 0x9cafb1, sheenRoughness: .79, specularIntensity: .27,
})

// clothFinish varies continuously at the glove/cuff and boot/pant transitions.
// Positive values polish the leather; negative values absorb light in the hood.
function finishVarying(shader: Parameters<MeshPhysicalMaterial['onBeforeCompile']>[0], attribute: string) {
  shader.vertexShader = `attribute float ${attribute};\nvarying float vClothFinish;\n` + shader.vertexShader
  shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>',
    `#include <color_vertex>\nvClothFinish = ${attribute};`)
  shader.fragmentShader = 'varying float vClothFinish;\n' + shader.fragmentShader
}

travelerCloth.onBeforeCompile = shader => {
  finishVarying(shader, 'clothFinish')
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    float leather = max(vClothFinish, 0.0);
    float recess = max(-vClothFinish, 0.0);
    roughnessFactor = mix(mix(roughnessFactor, .68, leather), .98, recess);`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
    #include <lights_physical_fragment>
    #ifdef USE_SHEEN
      material.sheenColor *= (1.0 - leather * .93) * (1.0 - recess);
    #endif
    float reflectance = 1.0 - recess * .96;
    material.specularColor *= reflectance;
    material.specularColorBlended *= reflectance;
    material.specularF90 *= reflectance;`)
}

// Both fabrics share a GPU draw. The reverse of the mantle reveals a cool stone
// facing when the train turns. The ribbon stays oxblood on both sides.
export const travelerCape = new MeshPhysicalMaterial({
  name: 'Traveler mantle and ribbon', vertexColors: true, side: DoubleSide, roughness: .85,
  sheen: .37, sheenColor: 0xa4b5b6, sheenRoughness: .79, specularIntensity: .29,
})
export const travelerScarf = travelerCape
const reverseDye = new Color(0x859593)
const silkLuster = new Color(0xb67c73).multiplyScalar(.52)
travelerCape.onBeforeCompile = shader => {
  finishVarying(shader, 'silk')
  shader.uniforms.mantleReverse = { value: reverseDye }
  shader.uniforms.silkLuster = { value: silkLuster }
  shader.fragmentShader = 'uniform vec3 mantleReverse; uniform vec3 silkLuster;\n' + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    float silk = vClothFinish;
    float reverse = gl_FrontFacing ? 0.0 : 1.0 - silk;
    diffuseColor.rgb = mix(diffuseColor.rgb, mantleReverse, reverse);`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = mix(roughnessFactor, .54, silk);`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
    #include <lights_physical_fragment>
    #ifdef USE_SHEEN
      material.sheenColor = mix(material.sheenColor, silkLuster, silk);
      material.sheenRoughness = mix(material.sheenRoughness, .50, silk);
    #endif`)
}

// The sword, grip and lacquered sheath have their own modeled profiles. Each
// finish only needs one albedo and one roughness/metalness swatch in the batch.
const finishes = {
  iron: [0x434449, .43, .88],
  bronze: [0x827059, .35, .89],
  lacquer: [0x202527, .28, .06],
  lining: [0x303137, .63, .04],
  braid: [0x333435, .77, .01],
} as const
export type TravelerFinish = keyof typeof finishes
const names = Object.keys(finishes) as TravelerFinish[]

export function tailorUV(name: TravelerFinish, u: number, v: number) {
  return [(names.indexOf(name) + .25 + .5 * u) / names.length, v] as const
}

let weaponSurface: MeshPhysicalMaterial | undefined
export function travelerSurface() {
  if (weaponSurface) return weaponSurface
  const colors = new Uint8Array(names.length * 4), surface = new Uint8Array(colors.length)
  names.forEach((name, i) => {
    const [hex, roughness, metalness] = finishes[name]
    colors.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], i * 4)
    surface.set([255, Math.round(255 * roughness), Math.round(255 * metalness), 255], i * 4)
  })
  function swatches(data: Uint8Array) {
    const tex = new DataTexture(data, names.length, 1, RGBAFormat)
    tex.magFilter = tex.minFilter = NearestFilter
    tex.needsUpdate = true
    return tex
  }
  const map = swatches(colors), orm = swatches(surface)
  map.colorSpace = SRGBColorSpace
  weaponSurface = new MeshPhysicalMaterial({
    name: 'Traveler sword fittings', map, roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1, side: DoubleSide,
  })
  return weaponSurface
}
