import RAPIER from '@dimforge/rapier3d-compat'
import { DirectionalLight, Scene, type WebGLRenderer } from 'three'
import type { WorldMapModule } from './types'

export type MapFactory = () => WorldMapModule

// A mount owns its Rapier world. Clients release their own actors/controllers
// first, then release the map while its Rapier handles are still valid.
export function mountMap(factory: MapFactory, renderer: WebGLRenderer, scene = new Scene(), gravity = 21) {
  const physics = new RAPIER.World({ x: 0, y: -gravity, z: 0 })
  const exposure = renderer.toneMappingExposure
  let map: WorldMapModule | undefined
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    try { map?.dispose() } finally { physics.free() }
  }
  try {
    const module = map = factory()
    module.build(scene, renderer, physics)
    let quality = 1
    const setShadowQuality = (next: number) => {
      if (next === quality) return
      quality = next
      const resolution = [1024, 2048, 3072][quality]
      scene.traverse(object => {
        if (!(object instanceof DirectionalLight) || !object.castShadow) return
        const size = Math.max(resolution, object.userData.minimumShadowSize ?? 0)
        if (object.shadow.mapSize.x === size && object.shadow.mapSize.y === size) return
        object.shadow.map?.dispose()
        object.shadow.map = null
        object.shadow.mapSize.set(size, size)
        object.shadow.needsUpdate = true
      })
    }
    return { map: module, scene, physics, dispose, setShadowQuality }
  } catch (error) {
    try { dispose() } finally { renderer.toneMappingExposure = exposure }
    throw error
  }
}

export type MapMount = ReturnType<typeof mountMap>
