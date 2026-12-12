import {
  Color, DataTexture, DoubleSide, MeshPhysicalMaterial, NearestFilter, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, ShaderChunk,
  SRGBColorSpace, Vector2,
} from 'three'
import { embroideryMap, fiberMaps, scharrNormals } from './traveler-weave'

const dyes = {
  outer: [new Color(0x112c36), new Color(0x376368)],
  mantle: [new Color(0xc4d1dc), new Color(0xfffaef)],
  lining: [new Color(0x33454a), new Color(0x617372)],
  binding: [new Color(0x927842), new Color(0xb69d65)],
  leather: [new Color(0x1b1719), new Color(0x534038)],
  trousers: [new Color(0x191f28), new Color(0x343e46)],
  shadow: [new Color(0x04080b), new Color(0x0d1519)],
  silk: [new Color(0x7a1b2a), new Color(0xc13a38)],
} as const

export type MasterFinish = keyof typeof dyes
export function finishValue(finish: MasterFinish) {
  // Smooth masks for body materials: +1 worn hide, -1 face cavity, +2 neck linen.
  return finish === 'leather' ? 1 : finish === 'shadow' ? -1 : finish === 'silk' ? 2 : 0
}
export function masterColors(finish: MasterFinish, shade = .5): [number, number, number] {
  const [low, high] = dyes[finish], t = Math.max(0, Math.min(1, shade))
  return [low.r + (high.r-low.r)*t, low.g + (high.g-low.g)*t, low.b + (high.b-low.b)*t]
}
export function draperyColors(across: number, down: number, scarf: boolean) {
  return masterColors(scarf ? 'silk' : 'mantle', .70+.12*Math.cos(across*Math.PI)-.27*down*down)
}

const wool = fiberMaps('wool'), linen = fiberMaps('linen'), leather = fiberMaps('leather')
const embroidery = embroideryMap()
const eyeState = { value: new Vector2(1, 0) }
export function setTravelerEyes(openness: number, focus: number) {
  eyeState.value.set(Math.min(1, Math.max(0, openness)), Math.min(1, Math.max(0, focus)))
}

function garment(name: string, cape: boolean) {
  const material = new MeshPhysicalMaterial({
    name, vertexColors: true, normalMap: wool.normal, roughnessMap: wool.orm, aoMap: wool.orm,
    roughness: 1, aoMapIntensity: .65, sheen: cape ? .34 : .28, sheenRoughness: .79,
    sheenColor: 0xbbc5ba, specularIntensity: .28,
    ...(cape ? { side: DoubleSide } : {}),
  })
  material.normalScale.setScalar(cape ? .24 : .31)
  // vertex uv is the continuous, unwrapped field used to build Three's tangent frame.
  // Artwork UVs stay in full-panel space while the weave repeats inside that space.
  material.onBeforeCompile = shader => {
    const attr = cape ? 'silk' : 'clothFinish'
    shader.vertexShader = `attribute float ${attr}; varying float vFinish;\n` +
      (cape ? '' : 'attribute vec3 faceCoord; varying vec3 vFaceCoord;\n') + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>',
      `#include <color_vertex>\nvFinish = ${attr};` + (cape ? '' : ' vFaceCoord = faceCoord;'))
    shader.uniforms.linenNormal = { value: linen.normal }
    shader.uniforms.linenOrm = { value: linen.orm }
    if (cape) shader.uniforms.sewing = { value: embroidery }
    else {
      shader.uniforms.hideNormal = { value: leather.normal }
      shader.uniforms.hideOrm = { value: leather.orm }
      shader.uniforms.eyeState = eyeState
    }
    shader.fragmentShader = `varying float vFinish; uniform sampler2D linenNormal, linenOrm;\n` +
      (cape ? 'uniform sampler2D sewing;\n' :
        'uniform sampler2D hideNormal, hideOrm; varying vec3 vFaceCoord; uniform vec2 eyeState;\n') + shader.fragmentShader
    // Colors stay legible at gameplay distance. All small changes in brightness
    // come from the weave normal, its physical finish, and low-contrast occlusion.
    const surface = cape ? `
      float silk = clamp(vFinish, 0., 1.);
      vec2 fiberUv = vRoughnessMapUv * mix(vec2(18., 12.6), vec2(1.65, 11.8), silk);
      vec4 stitch = texture2D(sewing, vRoughnessMapUv);
      float gilt = min(1., 1.42*stitch.r) * (1.-silk) * smoothstep(.02,.14,vRoughnessMapUv.y);
      vec3 thread = mix(vec3(.145,.085,.032), vec3(.30,.21,.080), stitch.a);
      diffuseColor.rgb *= gl_FrontFacing ? vec3(1.) : mix(vec3(.79,.83,.84),vec3(1.),silk);
      diffuseColor.rgb = mix(diffuseColor.rgb, thread, gilt);
      roughnessFactor = mix(fiberOrm.g, .47, gilt);
    ` : `
      float silk = smoothstep(1.25,1.85,vFinish);
      float hide = smoothstep(.18,.83,vFinish)*(1.-silk);
      float cavity = clamp(-vFinish,0.,1.);
      // The diagonal cut runs across several rows of the shared torso skin.
      // Evaluate it continuously in bind space to keep the edges clean.
      float lapel = abs(vFaceCoord.x);
      float cut = vFaceCoord.y+.230+.148*smoothstep(.018,.234,lapel);
      float yoke = smoothstep(-.006,.003,cut) * (1.-smoothstep(-.21,-.19,vFaceCoord.y))
        * (1.-smoothstep(.12,.55,vFinish));
      float welt = (1.-smoothstep(.001,.0035,abs(cut-.006)))*(1.-smoothstep(.16,.21,lapel));
      diffuseColor.rgb = mix(diffuseColor.rgb,mix(vec3(.755,.765,.72),vec3(.39,.298,.15),welt),yoke);
      vec2 fiberUv = vRoughnessMapUv * 3.25;
      roughnessFactor = mix(fiberOrm.g,.98,cavity);
    `
    const pick = (base: string, other: string, tex: string) => {
      const blended = `mix(texture2D(${base}, fiberUv),texture2D(${other}, fiberUv),silk)`
      return cape ? blended : `mix(${blended},texture2D(${tex},fiberUv),hide)`
    }
    const orm = `vec4 fiberOrm = ${pick('roughnessMap','linenOrm','hideOrm')};\n`
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      'float roughnessFactor = roughness;\n' + surface.replace('roughnessFactor = ', orm + 'roughnessFactor = '))
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>',
      ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv )', pick('normalMap','linenNormal','hideNormal'))
        .replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale;\n` + (cape
          ? `mapN.xy += (stitch.gb*2.-1.)*gilt*.76;`
          : `mapN.xy *= 1.-cavity;`)))
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>',
      ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'fiberOrm.r'))
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_SHEEN
        material.sheenColor = mix(material.sheenColor, vec3(.23,.090,.068), silk);
        material.sheenRoughness = mix(material.sheenRoughness, .56, silk);
        ${cape ? '' : 'material.sheenColor *= (1.-hide*.91)*(1.-cavity);'}
      #endif
      ${cape ? 'material.specularColor = mix(material.specularColor,vec3(.32,.24,.13),gilt*.34);' : `
        float reflectance = 1.-cavity*.96;
        material.specularColor *= reflectance; material.specularColorBlended *= reflectance; material.specularF90 *= reflectance;`}
    `)
    // A faint cloth-only sky bounce is also present on maps with a darker hemi.
    // The aperture stays light-absorbing; only its two inset irises emit light.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float skyFacing = clamp(.55+.45*transformNormalByInverseViewMatrix(normal,viewMatrix).y,0.,1.);
      outgoingLight += diffuseColor.rgb * vec3(.020,.027,.035)*skyFacing ${cape ? '' : '*(1.-cavity)'};
      #include <opaque_fragment>`)
    if (!cape) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec2 eye = vec2(abs(vFaceCoord.x)-.041,vFaceCoord.y);
      float openEye = eyeState.x;
      float height = max(.00025,.0043*openEye);
      vec2 almond = vec2(eye.x/.015, (eye.y-.17*eye.x)/height);
      float d = length(vec2(almond.x, almond.y*(1.+.40*abs(almond.x))));
      float aa = max(.035,.6*fwidth(d));
      float iris = 1.-smoothstep(1.-aa,1.+aa,d);
      float halo = exp(-1.8*d)*.16;
      vec3 amber = mix(vec3(.62,.265,.065),vec3(1.13,.72,.27),exp(-1.4*dot(almond,almond)));
      float visibility = smoothstep(.86,.99,vFaceCoord.z)*smoothstep(.04,.22,openEye);
      totalEmissiveRadiance += visibility*(iris*amber+halo*vec3(1.,.39,.08))
        *mix(vec3(1.),vec3(1.52,1.62,1.70),eyeState.y);`)
  }
  material.customProgramCacheKey = () => cape ? 'travel-fan-weave-1' : 'travel-robe-weave-1'
  return material
}
export const travelerCloth = garment('Traveler tailored robe', false)
export const travelerCape = garment('Traveler mantle and ribbon', true)
export const travelerScarf = travelerCape
// Nearest-filtered swatches preserve the metal/dielectric split even at a one-pixel silhouette.
// The separate pore atlas supplies the local variation in lacquer, wrap and aged fittings.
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

function fittingPores() {
  const tile = 64, width = tile * names.length
  const normals = new Uint8Array(width * tile * 4), orm = new Uint8Array(normals.length)
  for (const [i,name] of names.entries()) {
    const surface = new Float32Array(tile * tile)
    for (let y=0;y<tile;y++) for (let x=0;x<tile;x++) {
      const u=x/tile, v=y/tile, tau = Math.PI*2
      let relief: number
      switch (name) {
        case 'braid': relief = .52+.26*Math.cos(tau*(6*u+5*v))+.16*Math.cos(tau*(6*u-5*v)); break
        case 'lacquer': relief = .58+.09*Math.sin(tau*(11*u+v)+.46*Math.sin(tau*v))+.05*Math.sin(tau*(3*u+2*v)); break
        case 'lining': relief = .59+.12*Math.cos(tau*(5*u+2*v)); break
        default: relief = .61+.19*Math.sin(tau*(13*u+v))+.09*Math.cos(tau*(u+7*v)); break
      }
      surface[y*tile+x] = relief
      const k = ((y*width)+i*tile+x)*4
      orm[k]=Math.round(255*(.89+.11*relief)); orm[k+1]=Math.round(255*relief)
      orm[k+2]=0; orm[k+3]=255
    }
    const detail=scharrNormals(surface,tile,tile,.94)
    for(let y=0;y<tile;y++) normals.set(detail.subarray(y*tile*4,(y+1)*tile*4),(y*width+i*tile)*4)
  }
  function map(data: Uint8Array) {
    const texture=new DataTexture(data,width,tile,RGBAFormat)
    texture.minFilter=LinearMipmapLinearFilter; texture.magFilter=LinearFilter
    texture.generateMipmaps=true; texture.needsUpdate=true
    return texture
  }
  return { normal:map(normals), orm:map(orm) }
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
  const map = swatches(colors), orm = swatches(surface), pores=fittingPores()
  map.colorSpace = SRGBColorSpace
  weaponSurface = new MeshPhysicalMaterial({
    name: 'Traveler sword fittings', map, roughnessMap: orm, metalnessMap: orm,
    normalMap: pores.normal, aoMap: pores.orm, normalScale: new Vector2(.51,.51),
    roughness: 1, metalness: 1, side: DoubleSide,
  })
  weaponSurface.onBeforeCompile = shader => {
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor += (texture2D(aoMap,vAoMapUv).g-.54)*.095;`)
  }
  return weaponSurface
}
