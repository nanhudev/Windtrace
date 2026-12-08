import * as T from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Activity, MapFrame, MapId, MapSound, MotionInput, Traversal, Waypoint, WorldMapModule } from '../types'
import { ordinaryMotion } from '../types'
import { groundMaterial, type GroundLook } from './ground-look'
import type { Slash } from './interactive'
import { lighting, type Look } from './light'
import { makeMaterials, type Materials } from './materials'
import { Particles } from './particles'
import { Props } from './props'
import { makeGround, type GroundPaint, type Height } from './terrain'

export interface OutdoorContext {
  root: T.Group
  props: Props
  materials: Materials
  particles: Particles
  height: Height
  sky: Look
  play: (sound: MapSound) => void
}
export interface OutdoorDetail {
  update?(dt: number, time: number, p: T.Vector3, v: T.Vector3, cam: T.PerspectiveCamera, frame: MapFrame): void
  movement?(input: MotionInput): Readonly<Traversal>
  slash?(slash: Slash): void
  activity(): Activity
  dispose?(): void
}
interface OutdoorSettings {
  id: MapId
  title: string
  subtitle: string
  size: number
  tiles: number
  subdivisions: number
  height: Height
  paint: GroundPaint
  ground: GroundLook
  look: Look
  waypoints: readonly Waypoint[]
  decorate(ctx: OutdoorContext): OutdoorDetail
}
export function outdoor(settings: OutdoorSettings): WorldMapModule {
  const { id, title, subtitle, size, look, ground } = settings
  const root = new T.Group()
  root.name = title
  const materials = makeMaterials()
  const sounds: MapSound[] = []
  const clock = { value: 0 }
  let world: ReturnType<typeof makeGround> | undefined
  let detail: OutdoorDetail | undefined, props: Props | undefined, scene: T.Scene | undefined
  let lamps: ReturnType<typeof lighting> | undefined, particles: Particles | undefined
  const height = (x: number, z: number) => world?.height(x, z) ?? settings.height(x, z)
  return {
    id, name: title, subtitle, size, height,
    build(s, renderer, physics) {
      if (world) throw Error('Map already mounted')
      scene = s
      scene.add(root)
      props = new Props(root, physics)
      lamps = lighting(s, root, renderer, look)
      const mat = groundMaterial(materials, ground, lamps.sun, clock)
      world = makeGround(root, physics, size, settings.height, mat, settings.paint, settings.tiles, settings.subdivisions)
      particles = new Particles(root)
      detail = settings.decorate({ root, props, materials, particles, height, sky: look, play: (sound) => sounds.push(sound) })
      props.flush()
    },
    update(dt, time, p, v, cam, frame = { grounded: true, motion: ordinaryMotion, mode: 'walk' }) {
      clock.value = time
      const focus = frame.mode === 'fly' ? cam.position : p
      lamps?.update(focus, cam)
      props?.update(cam, focus)
      for (const g of world?.chunks ?? []) {
        const sphere = g.geometry.boundingSphere!
        g.castShadow = sphere.center.distanceToSquared(focus) < (sphere.radius + 70) ** 2
      }
      detail?.update?.(dt, time, p, v, cam, frame)
      particles?.update(dt)
    },
    getSpawn: () => settings.waypoints[0],
    getWaypoints: () => settings.waypoints,
    movement: (input) => detail?.movement?.(input) ?? ordinaryMotion,
    slash(slash) { detail?.slash?.(slash) },
    activity: () => detail?.activity() ?? { name: '', surface: '', lit: 0, disturbed: 0, prints: 0, splashes: 0 },
    drainSounds() { return sounds.splice(0) },
    dispose() {
      detail?.dispose?.()
      ground.tracks?.dispose()
      lamps?.dispose()
      scene?.remove(root)
      const released = new Set<unknown>()
      root.traverse((object) => {
        if (object instanceof T.Light && 'shadow' in object) (object.shadow as T.LightShadow).dispose()
        if (!(object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Line)) return
        if (!(object instanceof T.InstancedMesh) && !released.has(object.geometry)) {
          object.geometry.dispose()
          released.add(object.geometry)
        }
        for (const mat of ([] as T.Material[]).concat(object.material)) {
          if (!released.has(mat)) mat.dispose()
          released.add(mat)
        }
      })
      props?.dispose()
      materials.dispose()
      root.clear()
      scene = undefined
      world = undefined
      detail = undefined
    },
  }
}

