import * as T from 'three'
import { clamp, rng } from '../core/config'

export type SurfaceKind = 'turf' | 'soil' | 'bark' | 'canopy' | 'blade' | 'petal' | 'stone' | 'cloth'
type Maps = { map: T.DataTexture; normalMap: T.DataTexture; roughnessMap: T.DataTexture; aoMap: T.DataTexture }
const cache = new Map<SurfaceKind, Maps>()
const turn = 2 * Math.PI
const mix = T.MathUtils.lerp

function noise(period: number, random: () => number) {
  const grid = Float32Array.from({ length: period * period }, random)
  return (x: number, y: number) => {
    const u = x * period, v = y * period
    const i = Math.floor(u), j = Math.floor(v)
    const a = u - i, b = v - j
    const at = (ix: number, iy: number) =>
      grid[((iy % period + period) % period) * period + (ix % period + period) % period]
    const s = a*a*(3-2*a), t = b*b*(3-2*b)
    return mix(mix(at(i,j),at(i+1,j),s),mix(at(i,j+1),at(i+1,j+1),s),t)
  }
}

function mapOf(data: Uint8Array, size: number, colorSpace: T.ColorSpace = T.NoColorSpace) {
  const tex = new T.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = colorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export function surfaceMaps(kind: SurfaceKind): Maps {
  const ready = cache.get(kind)
  if (ready) return ready
  const size = kind === 'bark' || kind === 'stone' || kind === 'soil' ? 512 : 256
  const random = rng(20181 + kind.charCodeAt(0) * 37 + kind.length)
  const broad = noise(6, random), middle = noise(26, random), grit = noise(111, random)
  const fields = new Float32Array(size * size)
  const color = new Uint8Array(fields.length * 4)
  const finish = new Uint8Array(color.length)
  const normals = new Uint8Array(color.length)
  const byte = (v: number) => Math.round(clamp(v,0,1) * 255)
  for (let i = 0; i < fields.length; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size
    const large = broad(u,v), m = middle(u,v), fine = grit(u,v)
    let relief = .26*m + .18*fine, light = .77 + .17*large, rough = .94, voids = .05
    let red = 1, green = .99, blue = .96
    if (kind === 'bark') {
      const grain = u + .16*(broad(u*2,v)-.5) + .036*Math.sin(v*turn + u*turn*2)
      const fibers = middle(grain*2,v + .12*Math.sin(grain*turn*3))
      const laminated = Math.sin(grain*turn*8 + fibers*1.22)
      const scar = T.MathUtils.smoothstep(middle(grain*2,v*2),.65,.91)
      const groove = (1 - Math.abs(laminated)) ** 3
      const splinter = middle(u*3,v + .17*Math.sin(u*turn))
      voids = groove * (.33 + .52*splinter) + .15*scar
      relief = .66 - .58*voids + .28*splinter + .24*fine
      light = .91 - .37*voids + .14*(splinter-.5)
      green = .94
      blue = .83 + .13*large
      rough = .83 + .13*groove
    } else if (kind === 'stone') {
      const seam = T.MathUtils.smoothstep(middle(u+.087*large,v-.06*large),.76,.93)
      const bedding = Math.sin(turn*(v*9+u*.94)+large*3.3)
      voids = .64*seam
      relief = .34*m + .14*bedding + .17*fine - .53*seam
      light = .83 + .15*large + .086*bedding - .29*seam
      rough = .79 + .16*m + .06*seam
      blue = .9 + .11*large
    } else if (kind === 'soil') {
      const gritBed = T.MathUtils.smoothstep(middle(u*2,v*2),.65,.92)
      relief = .14*large + .56*gritBed + .17*fine
      light = .72 + .14*m + .21*gritBed + .12*fine
      voids = .28 * (1-gritBed)*(1-m)
      rough = .83 + .15*(1-gritBed)
      red = 1.04
      blue = .83 + .12*gritBed
    } else if (kind === 'turf' || kind === 'canopy') {
      const shoots = middle(u+.028*Math.sin(v*turn*2),v)
      voids = .27*(1-shoots)**2
      relief = .18*large + .49*shoots + .17*fine
      light = .61 + .31*shoots + .13*fine
      red = .94
      blue = .90 + .09*large
    } else {
      const rib = kind === 'cloth' ? Math.sin(u*turn*92)*Math.cos(v*turn*78)
        : Math.sin(u*turn*6) * (.64+.36*Math.cos(v*turn))
      relief = .20*m + .14*fine + .16*rib
      light = .77 + .13*large + .10*fine + .055*rib
      rough = .85 + .1*m
    }
    fields[i] = relief
    color.set([byte(light*red),byte(light*green),byte(light*blue),255],i*4)
    finish.set([byte(1-voids*.79),byte(rough),255,255],i*4)
  }
  const at = (x: number,y: number) => fields[((y+size)%size)*size+(x+size)%size]
  const n = new T.Vector3()
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nw=at(x-1,y+1), n0=at(x,y+1), ne=at(x+1,y+1)
    const w=at(x-1,y), e=at(x+1,y), sw=at(x-1,y-1), s0=at(x,y-1), se=at(x+1,y-1)
    n.set((3*(nw+sw-ne-se)+10*(w-e)) / 16,
      (3*(sw+se-nw-ne)+10*(s0-n0)) / 16, kind === 'bark' ? .32 : .56).normalize()
    normals.set([byte(.5+n.x*.5),byte(.5+n.y*.5),byte(.5+n.z*.5),255],(y*size+x)*4)
  }
  const orm = mapOf(finish,size)
  const maps = {
    map: mapOf(color,size,T.SRGBColorSpace),
    normalMap: mapOf(normals,size),
    roughnessMap: orm,
    aoMap: orm,
  }
  cache.set(kind,maps)
  return maps
}

export function surface(kind: SurfaceKind, roughness = 1, metalness = 0) {
  return new T.MeshStandardMaterial({
    ...surfaceMaps(kind), normalScale: new T.Vector2(.65,.65),
    roughness, metalness, vertexColors: true, side: T.DoubleSide,
  })
}
