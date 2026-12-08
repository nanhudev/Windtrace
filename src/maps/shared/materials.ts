import * as T from 'three'
import { neutralSky, shadeSurface } from './surface-shader'

export const finishes = {
  soil: { color: '#859476', roughness: .88 },
  granite: { color: '#969a90', roughness: .79 },
  lacquer: { color: '#ae4932', roughness: .51 },
  bark: { color: '#766853', roughness: .92 },
  sand: { color: '#d6aa82', roughness: .87 },
  sandstone: { color: '#bd906e', roughness: .81 },
  snow: { color: '#dbe5f2', roughness: .79 },
  basalt: { color: '#75859b', roughness: .84 },
  ice: { color: '#96c0de', roughness: .43 },
  wood: { color: '#8c6b52', roughness: .84 },
  cloth: { color: '#e6d5b7', roughness: .89 },
  iron: { color: '#6e747c', roughness: .53, metalness: .63 },
  brass: { color: '#c39a5d', roughness: .48, metalness: .65 },
  needle: { color: '#708e60', roughness: .87 },
  paper: { color: '#eedbb7', roughness: .83 },
} satisfies Record<string, T.MeshStandardMaterialParameters>

export type Surface = keyof typeof finishes

export function makeMaterials(atmosphere = neutralSky) {
  const materials = new Set<T.Material>()
  function surface(kind: Surface, options: T.MeshStandardMaterialParameters = {}) {
    const mat = new T.MeshStandardMaterial({
      ...finishes[kind], ...(kind === 'needle' ? { alphaTest: .42 } : {}), ...options,
    })
    mat.name = kind
    const stone = kind === 'granite' || kind === 'basalt' || kind === 'sandstone'
    const timber = kind === 'bark' || kind === 'lacquer' || kind === 'wood'
    shadeSurface(mat, atmosphere, {
      weather: stone || timber, frost: atmosphere.zone === 'snow' && stone,
      foliage: kind === 'needle', ice: kind === 'ice',
      transmission: kind === 'cloth' ? .18 : kind === 'paper' ? .27 : undefined,
    })
    materials.add(mat)
    return mat
  }
  return {
    atmosphere,
    surface,
    dispose() {
      for (const mat of materials) mat.dispose()
      materials.clear()
    },
  }
}
export type Materials = ReturnType<typeof makeMaterials>
