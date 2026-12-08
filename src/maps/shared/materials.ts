import * as T from 'three'
import { clamp, fract, mix, smooth } from './terrain'
import { neutralSky, shadeSurface } from './surface-shader'

export type Surface = 'soil' | 'granite' | 'lacquer' | 'bark' | 'sand' | 'sandstone' | 'snow' |
  'basalt' | 'ice' | 'wood' | 'cloth' | 'iron' | 'brass' | 'needle' | 'paper'
interface Profile {
  low: string
  high: string
  rough: readonly [number, number]
  normal: number
  scale: number
  relief: (u: number, v: number, n: number, w: number) => number
}
const wave = (x: number) => Math.sin(Math.PI * 2 * x)
const grain = (u: number, v: number, f: number) => wave(u * f + wave(v * 1.9 + u * .7) * .30 + periodic(u, v, 7) * .65)
const bed = (u: number, v: number, f: number) => wave(v * f + wave(u * 1.1) * .11 + periodic(u, v, 5) * .59)
function ripple(u: number, v: number, n: number) {
  const a = v * 17 + u * 3 + wave(u * 2 + v) * .46 + periodic(u, v, 5) * .71
  const b = v * 31 - u * 8 + wave(u * 2 - v * 3) * .52
  const f = fract(a)
  return (f < .78 ? f / .78 : (1 - f) / .22) ** 1.58 * (.24 + .53 * smooth(.22, .83, n)) +
    wave(b) * .105 * (.37 + .63 * wave(a * .26) ** 2)
}
const profiles: Record<Surface, Profile> = {
  soil: { low:'#5a6650', high:'#a89a6e', rough:[.57,.89], normal:.77, scale:3.4,
    relief:(u,v,n,w)=> n*.62+w*.075+bed(u,v,5)*.092+periodic(u,v,74)*.105 },
  granite: { low:'#5b646a', high:'#b5b5a1', rough:[.55,.92], normal:.82, scale:2.7,
    relief:(u,v,n,w)=> n*.58+w*.18+bed(u+v*.18,v,3)*.138+periodic(u,v,83)*.12 },
  lacquer: { low:'#602016', high:'#d95836', rough:[.26,.81], normal:.80, scale:1,
    relief:(u,v,n,w)=> grain(u,v,16)*.18+grain(u+v*.17,v,31)*.12+n*.41+w*.21 },
  bark: { low:'#423127', high:'#8a725b', rough:[.65,.92], normal:1.06, scale:1,
    relief:(u,v,n,w)=> Math.abs(grain(u,v,12))**3*.51+grain(u,v,27)*.18+n*.27+w*.19 },
  sand: { low:'#c28158', high:'#f4c889', rough:[.54,.91], normal:.75, scale:5.3,
    relief:(u,v,n,w)=> ripple(u,v,n)*.88+n*.16+w*.038 },
  sandstone: { low:'#835546', high:'#d4ad83', rough:[.49,.91], normal:1.04, scale:2.5,
    relief:(u,v,n,w)=> bed(u+v*.18,v,6)*.25+bed(u,v,17)*.071+n*.39+w*.177 },
  snow: { low:'#acbcd1', high:'#fff3dc', rough:[.39,.91], normal:.72, scale:4.8,
    relief:(u,v,n,w)=> Math.abs(bed(u,v,9))**3*(.11+n*.27)+n*.62+w*.10+periodic(u,v,99)*.09 },
  basalt: { low:'#465261', high:'#9198a7', rough:[.40,.92], normal:1.10, scale:3.2,
    relief:(u,v,n,w)=> bed(u+v*.19,v,8)*.27+grain(u,v,10)*.081+n*.51+w*.17 },
  ice: { low:'#6399b9', high:'#c0e3ee', rough:[.25,.73], normal:.96, scale:2.1,
    relief:(u,v,n,w)=> bed(u,v,11)*.14+grain(u,v,6)*.13+n*.33+w*.34 },
  wood: { low:'#5a4030', high:'#ae8a64', rough:[.44,.89], normal:.91, scale:1,
    relief:(u,v,n,w)=> grain(u,v,12)*.26+grain(u,v,37)*.14+n*.27+w*.11 },
  cloth: { low:'#908b82', high:'#f4e6ca', rough:[.58,.89], normal:.53, scale:1,
    relief:(u,v,n)=> grain(u,v,53)*.13+bed(u,v,59)*.13+n*.23 },
  iron: { low:'#282931', high:'#8c7e72', rough:[.28,.79], normal:.76, scale:1,
    relief:(u,v,n,w)=> n*.34+w*.36+bed(u,v,13)*.12 },
  brass: { low:'#785031', high:'#ddad61', rough:[.26,.69], normal:.55, scale:1,
    relief:(u,v,n,w)=> n*.38+w*.20+bed(u,v,17)*.12 },
  needle: { low:'#415c40', high:'#a0b370', rough:[.45,.81], normal:.53, scale:1,
    relief:(u,v,n,w)=> grain(u,v,23)*.23+n*.24+w*.20 },
  paper: { low:'#b5a889', high:'#fff2d9', rough:[.60,.89], normal:.46, scale:1,
    relief:(u,v,n)=> n*.31+bed(u,v,49)*.057 },
}

function hash(x: number, y: number) {
  let n = Math.imul(x ^ 2017, 1597334677) ^ Math.imul(y ^ 769, 3812015801)
  n = Math.imul(n ^ n >>> 13, 1274126177)
  return ((n ^ n >>> 16) >>> 0) / 4294967296
}
const wrap = (x: number, p: number) => (x % p + p) % p
function periodic(u: number, v: number, p: number) {
  const x = u * p, y = v * p, a = Math.floor(x), b = Math.floor(y)
  const f = smooth(0, 1, x-a), g = smooth(0, 1, y-b)
  const ax = wrap(a,p), bx = wrap(a+1,p), ay = wrap(b,p), by = wrap(b+1,p)
  return mix(mix(hash(ax,ay),hash(bx,ay),f),mix(hash(ax,by),hash(bx,by),f),g)
}
function cells(u: number, v: number, p: number) {
  const x = u*p, y = v*p, ix = Math.floor(x), iy = Math.floor(y)
  let a = 4, b = 4
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const i = ix+dx, j = iy+dy, gx = wrap(i,p), gy = wrap(j,p)
    const d = (x-i-hash(gx,gy))**2 + (y-j-hash(gx+17,gy+25))**2
    if (d < a) { b = a; a = d } else if (d < b) b = d
  }
  return smooth(.006,.43,Math.sqrt(b)-Math.sqrt(a))
}
function texture(bytes: Uint8Array, size: number, color = false) {
  const texture = new T.DataTexture(bytes,size,size)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  if (color) texture.colorSpace = T.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}
function buildMap(kind: Surface) {
  const p = profiles[kind]
  const size = kind === 'cloth' || kind === 'paper' || kind === 'needle' ? 256 : 512
  const length = size ** 2
  const albedo = new Uint8Array(length*4), normal = new Uint8Array(length*4), orm = new Uint8Array(length*4)
  const height = new Float32Array(length), field = new Float32Array(length), speckle = new Float32Array(length)
  const low = new T.Color(p.low).convertLinearToSRGB(), high = new T.Color(p.high).convertLinearToSRGB()
  const metallic = kind === 'brass' || kind === 'iron'
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x/size, v = y/size, i = y*size+x
    const f = periodic(u,v,6)*.44 + periodic(u,v,17)*.28 + periodic(u,v,43)*.17 + periodic(u,v,107)*.11
    const c = cells(u+(periodic(u,v,7)-.5)*.067,v+(periodic(u,v,9)-.5)*.081,kind==='sand'?43:25)
    field[i] = f
    speckle[i] = c
    height[i] = p.relief(u,v,f,c) + hash(x,y)*.043
  }
  const at = (x: number, y: number) => height[wrap(y,size)*size+wrap(x,size)]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const j = y*size+x, i = j*4, n = field[j], w = speckle[j], h = height[j]
    const du = (3*(at(x+1,y-1)+at(x+1,y+1)-at(x-1,y-1)-at(x-1,y+1)) + 10*(at(x+1,y)-at(x-1,y)))*p.normal/5.9
    const dv = (3*(at(x+1,y+1)+at(x-1,y+1)-at(x+1,y-1)-at(x-1,y-1)) + 10*(at(x,y+1)-at(x,y-1)))*p.normal/5.9
    const z = 1/Math.hypot(du,dv,1)
    const cavity = clamp((at(x-1,y)+at(x+1,y)+at(x,y+1)+at(x,y-1)-4*h)*1.8)
    const scar = kind==='lacquer' ? (1-smooth(.20,.42,n))*smooth(.11,.46,cavity+1-w) : 0
    const tint = clamp(.18+n*.47+h*.29-cavity*.17+hash(x+51,y+73)*.077)
    albedo[i] = mix(mix(low.r,high.r,tint),.38,scar*.69)*255
    albedo[i+1] = mix(mix(low.g,high.g,tint),.27,scar*.69)*255
    albedo[i+2] = mix(mix(low.b,high.b,tint),.18,scar*.69)*255
    albedo[i+3] = 255
    normal[i]=(1-du*z)*127.5; normal[i+1]=(1-dv*z)*127.5; normal[i+2]=(1+z)*127.5; normal[i+3]=255
    orm[i]=(1-cavity*.43-(1-w)*.07)*255
    orm[i+1]=mix(p.rough[0],p.rough[1],clamp(n*.74+cavity*.36+scar*.44))*255
    orm[i+2]=(metallic ? Math.max(.20,.68+n*.27-cavity*.56-(1-w)*.16) : 0)*255
    orm[i+3]=clamp(h)*255
  }
  return { albedo: texture(albedo,size,true), normal: texture(normal,size), orm: texture(orm,size) }
}

export function makeMaterials(atmosphere = neutralSky) {
  const maps = new Map<Surface, ReturnType<typeof buildMap>>()
  const materials = new Set<T.Material>()
  function surface(kind: Surface, options: T.MeshStandardMaterialParameters = {}) {
    let mapsForSkin = maps.get(kind)
    if (!mapsForSkin) { mapsForSkin = buildMap(kind); maps.set(kind, mapsForSkin) }
    const metallic = kind === 'iron' || kind === 'brass'
    const mat = new T.MeshStandardMaterial({
      map: mapsForSkin.albedo, normalMap: mapsForSkin.normal, aoMap: mapsForSkin.orm,
      roughnessMap: mapsForSkin.orm, metalnessMap: mapsForSkin.orm,
      roughness: 1, metalness: +metallic, ...(kind === 'needle' ? { alphaTest: .42 } : {}), ...options,
    })
    mat.name = kind
    const triplanar = ['granite','sand','sandstone','snow','basalt','ice','soil'].includes(kind)
    const coated = kind === 'lacquer' || kind === 'wood' || kind === 'bark'
    shadeSurface(mat, atmosphere, {
      scale: profiles[kind].scale, triplanar, coated, weather: triplanar || coated,
      frost: atmosphere.zone === 'snow' && ['basalt','ice','granite'].includes(kind),
      foliage: kind === 'needle', refracts: kind === 'ice',
      transmission: kind === 'cloth' ? .28 : kind === 'paper' ? .43 : kind === 'ice' ? .39 : undefined,
    })
    materials.add(mat)
    return mat
  }
  return {
    atmosphere,
    surface,
    dispose() {
      for (const mat of materials) mat.dispose()
      for (const set of maps.values()) for (const texture of Object.values(set)) texture.dispose()
    },
  }
}
export type Materials = ReturnType<typeof makeMaterials>
