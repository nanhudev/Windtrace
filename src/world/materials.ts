import * as T from 'three'
import { rng } from '../core/config'
import { surfaceMaps as bakeSurfaceMaps } from '../procedural/textures'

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

export function surfaceMaps(kind: SurfaceKind): Maps {
  const ready = cache.get(kind)
  if (ready) return ready
  const landscape = kind === 'bark' || kind === 'stone' || kind === 'soil' || kind === 'turf'
  const size = landscape ? 512 : 256
  const random = rng(20181 + kind.charCodeAt(0) * 37 + kind.length)
  const broad = noise(6, random), middle = noise(26, random), grit = noise(111, random)
  const baked = bakeSurfaceMaps('chapter-one/' + kind, {
    size,
    strength: kind === 'bark' ? 4.7 : landscape ? 3.25 : 1 / .56,
    sample(x, y) {
      const u = x / size, v = y / size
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
        rough = .64 + .23*groove + .07*(1 - splinter)
      } else if (kind === 'stone') {
        const seam = T.MathUtils.smoothstep(middle(u+.087*large,v-.06*large),.76,.93)
        const bedding = Math.sin(turn*(v*9+u*.94)+large*3.3)
        const damp = T.MathUtils.smoothstep(large*.66 + m*.34,.47,.74)
        voids = .54*seam
        relief = .38*m + .17*bedding + .27*fine - .49*seam
        light = .83 + .15*large + .086*bedding - .29*seam
        rough = mix(.77 + .11*m,.38 + .14*m,damp) + .09*seam
        blue = .9 + .11*large
      } else if (kind === 'soil') {
        const gritBed = T.MathUtils.smoothstep(middle(u*2,v*2),.65,.92)
        relief = .18*large + .55*gritBed + .29*fine
        light = .72 + .14*m + .21*gritBed + .12*fine
        voids = .28 * (1-gritBed)*(1-m)
        rough = mix(.72 + .18*m,.49 + .13*fine,gritBed)
        red = 1.04
        blue = .83 + .12*gritBed
      } else if (kind === 'turf' || kind === 'canopy') {
        const shoots = middle(u+.028*Math.sin(v*turn*2),v)
        voids = .27*(1-shoots)**2
        relief = .18*large + .49*shoots + (kind === 'turf' ? .30 : .17)*fine
        light = .61 + .31*shoots + .13*fine
        red = .94
        blue = .90 + .09*large
        if (kind === 'turf') rough = .65 + .23*shoots
      } else {
        const rib = kind === 'cloth' ? Math.sin(u*turn*92)*Math.cos(v*turn*78)
          : Math.sin(u*turn*6) * (.64+.36*Math.cos(v*turn))
        relief = .20*m + .14*fine + .16*rib
        light = .77 + .13*large + .10*fine + .055*rib
        rough = .85 + .1*m
      }
      return {
        height: relief, color: [light * red * 255, light * green * 255, light * blue * 255],
        roughness: rough, ao: 1 - voids * .79, metalness: 1,
      }
    },
  }, false)
  const maps = { map: baked.base, normalMap: baked.normal, roughnessMap: baked.orm, aoMap: baked.orm }
  cache.set(kind,maps)
  return maps
}

export function surface(kind: SurfaceKind, roughness = 1, metalness = 0) {
  return new T.MeshStandardMaterial({
    ...surfaceMaps(kind), normalScale: new T.Vector2(.65,.65),
    roughness, metalness, vertexColors: true, side: T.DoubleSide,
  })
}
