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
  cape: { column:0, row:0, span:2, color:[43,95,90], kind:'wool', roughness:.80, trim:true },
  hood: { column:2, row:0, color:[39,82,79], kind:'wool', roughness:.82 },
  mantle: { column:0, row:3, color:[48,93,88], kind:'wool', roughness:.81 },
  scarf: { column:3, row:0, color:[153,45,43], kind:'linen', roughness:.57 },
  hide: { column:2, row:1, color:[81,57,43], kind:'hide', roughness:.53 },
  mask: { column:3, row:1, color:[4,7,9], kind:'mask', roughness:1 },
  gold: { column:0, row:2, color:[171,121,62], kind:'metal', roughness:.34, metal:.87 },
  boot: { column:1, row:2, color:[76,53,39], kind:'hide', roughness:.59 },
  lacquer: { column:2, row:2, color:[25,30,29], kind:'lacquer', roughness:.31, metal:.11 },
  linen: { column:1, row:3, color:[127,119,99], kind:'linen', roughness:.82 },
  sole: { column:3, row:3, color:[36,31,27], kind:'hide', roughness:.62 },
  tunic: { column:3, row:2, color:[43,67,71], kind:'wool', roughness:.85 },
  lining: { column:2, row:3, color:[51,63,62], kind:'hide', roughness:.63 },
} satisfies Record<string, Finish>
export type TravelerFinish = keyof typeof finishes | 'braid'

export function tailorUV(name: TravelerFinish, u: number, v: number) {
  if (name === 'braid') return tailorUV('lining', u * .68 + .16, v * .60 + .20)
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
  const scallop=line(v-.949-.012*Math.cos(tau*u*18),.0032)
  const under=line(v-.945+.013*Math.cos(tau*u*18),.0020)
  const stitch=line(Math.abs((u*36)%1-.5)+Math.abs(v-.954)/.027-.37,.060)
  const hem=Math.max(scallop,under,stitch*.75)
  let feather = 0
  const x = u - .54, y = v - .31
  if (Math.abs(x)<.11 && y>-.10 && y<.22) {
    const stem=line(x-.06*y-.66*y*y,.0027)*clamp((.22-y)/.035)
    const wing=Math.abs(x-.014)
    const curve=y-.017-.73*wing-1.5*wing*wing
    const fronds=Math.max(line(curve,.0030),line(curve-.046,.0028),line(curve-.093,.0024))
    feather=Math.max(stem,fronds*clamp((.104-wing)/.024)*clamp((wing-.008)/.013))
      *clamp((y+.097)/.052)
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
  for (const [name, spec] of Object.entries(finishes) as [keyof typeof finishes, Finish][]) {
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
      const piping=name==='mantle'?Math.max(line(v-.934,.010),.64*line(v-.872,.004),
        .76*line(Math.min(u,1-u)-.027,.007))*clamp(.74+.33*Math.sin(u*153)):0
      const embroideryMask=trim?embroidery(u,v):piping
      const sand=trim?Math.pow(v,18)*(.53+.3*broad):0
      const toe=name==='boot'?clamp((.23-Math.min(u,1-u))*3)*clamp((v-.44)*1.5):0
      const brow=name==='hood'?clamp((.12-v)*7)*(.52+.35*Math.cos(tau*u)):0
      const silk=name==='scarf'
      const lacquer=kind==='lacquer'
      const grain=Math.sin(tau*(iy*.043+ix*.017))
      const abrasion=gilded?clamp((broad+grit-.18)*1.2):0
      const carved=gilded?line(Math.sin(tau*u*8+3*v)-Math.cos(tau*v*3),.11)*clamp(.8-1.4*Math.abs(v-.55)):0
      const stained=name==='linen'?clamp((Math.sin(u*18+v*11)+broad-.86)*.6):0
      relief[y*width+x]=cloth?weave*(wool?.29:silk?.14:.13)+.055*grit+.79*embroideryMask
        : bristle?.21*pores+.12*grit+.03*broad : gilded?.072*grit-.31*carved : lacquer?.084*grain+.028*pores : .068*pores+.044*broad
      const dye = cloth?weave*4.8+broad*7.4:bristle?pores*12+broad*10:grit*2+broad*4+Number(lacquer)*grain*3
      const i=((row*tile+y)*size+column*tile+x)*4
      color[i]=byte(mix(spec.color[0]+dye+toe*15+sand*15-stained*31-carved*28,181+warp*8,embroideryMask))
      color[i+1]=byte(mix(spec.color[1]+dye+toe*13+sand*10-stained*41-carved*25,138+warp*8,embroideryMask))
      color[i+2]=byte(mix(spec.color[2]+dye+toe*11+sand*5-stained*34-carved*19,68+warp*5,embroideryMask))
      surface[i]=byte(247-39*brow-11*Math.max(0,-broad)-7*carved)
      surface[i+1]=byte(255*clamp(roughness+weave*(cloth?.045:.019)+sand*.075-toe*.045+.043*pores+abrasion*.07-embroideryMask*.19))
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
    sheen:.36, sheenColor:0x829d8d, sheenRoughness:.78, specularIntensity:.50,
    side:DoubleSide,
  })
  fabric.customProgramCacheKey=()=> 'traveler-wool'
  return fabric
}

export function travelerScarf() {
  const cloth=travelerSurface().clone()
  cloth.name='Backlit silk twill'
  cloth.sheen=.43
  cloth.sheenRoughness=.57
  cloth.sheenColor.setHex(0x99503e)
  cloth.clearcoat=.13
  cloth.clearcoatRoughness=.47
  cloth.customProgramCacheKey=()=> 'traveler-silk'
  cloth.onBeforeCompile=(shader)=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',[
      '#if NUM_DIR_LIGHTS > 0',
      'float silkBack = max(0., -dot(normal, directionalLights[0].direction));',
      'outgoingLight += diffuseColor.rgb * vec3(1.08,.42,.18) * silkBack * .48;',
      '#endif',
      '#include <opaque_fragment>',
    ].join('\n'))
  }
  return cloth
}

