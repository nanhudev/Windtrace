import {
  DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter,
  MeshPhysicalMaterial, RGBAFormat, SRGBColorSpace,
} from 'three'

const size = 2048
const tile = 512
const pad = 12
type Finish = {
  column: number; row: number; span?: number; color: [number, number, number]
  kind: 'wool' | 'linen' | 'hide' | 'metal' | 'lacquer' | 'mask'
  roughness: number; metal?: number; trim?: boolean
}
const finishes = {
  cape: { column:0, row:0, span:2, color:[33,70,70], kind:'wool', roughness:.83, trim:true },
  hood: { column:2, row:0, color:[36,75,75], kind:'wool', roughness:.85 },
  scarf: { column:3, row:0, color:[134,40,36], kind:'linen', roughness:.82 },
  hide: { column:2, row:1, color:[72,52,40], kind:'hide', roughness:.55 },
  mask: { column:3, row:1, color:[4,7,9], kind:'mask', roughness:1 },
  gold: { column:0, row:2, color:[151,112,66], kind:'metal', roughness:.45, metal:.76 },
  boot: { column:1, row:2, color:[66,47,36], kind:'hide', roughness:.58 },
  lacquer: { column:2, row:2, color:[24,26,27], kind:'lacquer', roughness:.42, metal:.06 },
  braid: { column:3, row:2, color:[43,45,44], kind:'linen', roughness:.79 },
  linen: { column:0, row:3, color:[127,119,99], kind:'linen', roughness:.82 },
  sole: { column:1, row:3, color:[36,31,27], kind:'hide', roughness:.62 },
  tunic: { column:2, row:3, color:[29,49,54], kind:'wool', roughness:.87 },
  lining: { column:3, row:3, color:[37,44,46], kind:'hide', roughness:.63 },
} satisfies Record<string, Finish>
export type TravelerFinish = keyof typeof finishes

export function tailorUV(name: TravelerFinish, u: number, v: number) {
  const { column, row, span = 1 } = finishes[name] as Finish
  return [(column * tile + pad + u * (span * tile - 2 * pad - 1) + .5) / size,
    (row * tile + pad + v * (span * tile - 2 * pad - 1) + .5) / size] as const
}

const tau = Math.PI * 2
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a:number,b:number,t:number) => a + (b-a)*t
const byte = (x: number) => Math.round(clamp(x, 0, 255))
const line = (s:number, thickness:number) => 1-clamp((Math.abs(s)-thickness*.52)/thickness*.70)
function hash(x: number, y: number) {
  const n = Math.imul(x ^ 81481, 374761393) + Math.imul(y ^ 13171, 668265263)
  return ((Math.imul(n ^ (n >>> 13), 1274126177) ^ (n >>> 16)) >>> 0) / 4294967296
}

function embroidery(u: number, v: number) {
  const edge = Math.min(u,1-u)
  const guide = Math.max(line(edge-.013,.0024),line(edge-.019,.0017),line(v-.899,.0025),
    line(v-.916,.0036),line(v-.979,.0021),line(v-.988,.0022))
  const diamonds = Math.abs((u*16)%1-.5)*2 + Math.abs(v-.948)/.026
  const hem = Math.max(line(diamonds-.90,.055),line(diamonds-.43,.043))
  let feather = 0
  if (Math.abs(u-.52)<.088 && v>.26 && v<.54) {
    const x=u-.52
    const y=v-.375
    feather=Math.max(line(x+.09*y,.0025),line(y-.46*Math.abs(x)-.022,.0026),
      line(y-.64*Math.abs(x)-.061,.0023),line(y-.68*Math.abs(x)-.096,.0020))
    feather*=clamp((.082-Math.abs(x))/.016)*clamp((v-.27)/.045)*clamp((.522-v)/.032)
  }
  return Math.max(guide,hem,feather)
}

type Maps = { color: DataTexture; surface: DataTexture; normal: DataTexture }
let maps: Maps | undefined
function makeTexture(bytes: Uint8Array, srgb = false) {
  const result = new DataTexture(bytes, size, size, RGBAFormat)
  if (srgb) result.colorSpace = SRGBColorSpace
  result.magFilter = LinearFilter
  result.minFilter = LinearMipmapLinearFilter
  result.generateMipmaps = true
  result.anisotropy = 4
  result.needsUpdate = true
  return result
}

function buildMaps(): Maps {
  const color = new Uint8Array(size*size*4), surface = new Uint8Array(color.length)
  const normal = new Uint8Array(color.length)
  for (const [name, spec] of Object.entries(finishes) as [TravelerFinish, Finish][]) {
    const { column, row, span=1, kind, roughness, metal=0, trim } = spec
    const width = tile*span, extent=width-2*pad-1
    const relief = new Float32Array(width*width)
    const wool=kind==='wool', linen=kind==='linen', cloth=wool||linen
    const bristle=kind==='hide', gilded=kind==='metal'
    for(let y=0;y<width;y++) for(let x=0;x<width;x++) {
      const u=clamp((x-pad)/extent), v=clamp((y-pad)/extent)
      const ix=Math.round(u*extent), iy=Math.round(v*extent)
      const broad=.52*Math.sin(u*31+Math.sin(v*17))+.3*Math.sin(v*46-u*20)
      const grit=hash(ix,iy)-.5, pores=hash(ix>>1,iy>>1)-.5
      const warp=Math.sin(tau*(ix*.149+iy*.108)), weft=Math.sin(tau*iy*.217)
      const weave=.67*warp+.33*weft
      const embroideryMask=trim?embroidery(u,v):0
      const sand=trim?Math.pow(v,18)*(.53+.3*broad):0
      const toe=name==='boot'?clamp((.23-Math.min(u,1-u))*3)*clamp((v-.44)*1.5):0
      const brow=name==='hood'?clamp((.12-v)*7)*(.52+.35*Math.cos(tau*u)):0
      const abrasion=gilded?clamp((broad+grit-.18)*1.2):0
      const carved=gilded?line(Math.sin(tau*u*8+3*v)-Math.cos(tau*v*3),.11)*clamp(.8-1.4*Math.abs(v-.55)):0
      const stained=name==='linen'?clamp((Math.sin(u*18+v*11)+broad-.86)*.6):0
      relief[y*width+x]=cloth?weave*(wool?.16:.10)+.055*grit+.79*embroideryMask
        : bristle?.21*pores+.12*grit+.03*broad : gilded?.082*grit-.31*carved : .068*pores+.044*broad
      const dye = cloth?weave*3.5+broad*5.8:bristle?pores*12+broad*10:grit*2+broad*4
      const i=((row*tile+y)*size+column*tile+x)*4
      color[i]=byte(mix(spec.color[0]+dye+toe*15+sand*15-stained*31-carved*28,181+warp*8,embroideryMask))
      color[i+1]=byte(mix(spec.color[1]+dye+toe*13+sand*10-stained*41-carved*25,138+warp*8,embroideryMask))
      color[i+2]=byte(mix(spec.color[2]+dye+toe*11+sand*5-stained*34-carved*19,68+warp*5,embroideryMask))
      surface[i]=byte(247-39*brow-11*Math.max(0,-broad)-7*carved)
      surface[i+1]=byte(255*clamp(roughness+weave*(cloth?.045:.019)+sand*.075+toe*.060+.043*pores+abrasion*.07-embroideryMask*.19))
      surface[i+2]=byte(255*clamp(metal+embroideryMask*.53))
      color[i+3]=surface[i+3]=255
    }
    const at=(x:number,y:number)=>relief[Math.max(0,Math.min(width-1,y))*width+Math.max(0,Math.min(width-1,x))]
    for(let y=0;y<width;y++) for(let x=0;x<width;x++) {
      // Scharr gradients keep the relief isotropic at diagonal stitches.
      const dx=(3*(at(x-1,y-1)-at(x+1,y-1))+10*(at(x-1,y)-at(x+1,y))+3*(at(x-1,y+1)-at(x+1,y+1)))/16
      const dy=(3*(at(x-1,y-1)-at(x-1,y+1))+10*(at(x,y-1)-at(x,y+1))+3*(at(x+1,y-1)-at(x+1,y+1)))/16
      const scale=127/Math.hypot(dx,dy,1)
      const i=((row*tile+y)*size+column*tile+x)*4
      normal[i]=byte(128+dx*scale); normal[i+1]=byte(128+dy*scale); normal[i+2]=byte(128+scale); normal[i+3]=255
    }
  }
  return {color:makeTexture(color,true),surface:makeTexture(surface),normal:makeTexture(normal)}
}

let fabric: MeshPhysicalMaterial | undefined
export function travelerSurface() {
  if (fabric) return fabric
  const {color,surface,normal}=maps??=buildMaps()
  fabric=new MeshPhysicalMaterial({
    name:'Traveler woven and fitted surfaces', map:color, normalMap:normal, aoMap:surface,
    roughnessMap:surface, metalnessMap:surface, roughness:1, metalness:1,
    sheen:.23, sheenColor:0x748c7d, sheenRoughness:.87, specularIntensity:.43,
    side:DoubleSide,
  })
  fabric.customProgramCacheKey=()=> 'traveler-wool'
  return fabric
}

export function travelerScarf() {
  const cloth=travelerSurface().clone()
  cloth.name='Backlit linen'
  cloth.sheenColor.setHex(0xa65e49)
  cloth.customProgramCacheKey=()=> 'traveler-linen'
  cloth.onBeforeCompile=(shader)=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',[
      '#if NUM_DIR_LIGHTS > 0',
      'float linenBack = max(0., -dot(normal, directionalLights[0].direction));',
      'outgoingLight += diffuseColor.rgb * vec3(1.08,.42,.18) * linenBack * .62;',
      '#endif',
      '#include <opaque_fragment>',
    ].join('\n'))
  }
  return cloth
}

