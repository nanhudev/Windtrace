import type { MapId, WorldMapModule } from './types'

const loaders = {
  shrine: () => import('./shrine/index'),
  desert: () => import('./desert/index'),
  snow: () => import('./snow/index'),
  ash: () => import('./ash/index'),
} satisfies Record<MapId, () => Promise<{ createMap(): WorldMapModule }>>

export function mapId(value: string | null | undefined): MapId | undefined {
  return value && Object.hasOwn(loaders, value) ? value as MapId : undefined
}

export function loadMapFactory(id: MapId) {
  return loaders[id]().then(module => module.createMap)
}
