import * as T from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Activity, MapFrame, MapSound, MotionInput, Traversal, Waypoint, WorldMapModule } from '../types'
import type { OutdoorId } from './surface-shader'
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
  id: OutdoorId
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
  const sounds: MapSound[] = []
  const clock = { value: 0 }
  const materials = makeMaterials({ zone: id, clock, sun: new T.Vector3(...look.sun).normalize(), haze: new T.Color(look.haze) })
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
      props = new Props(root, physics, height, id === 'shrine' ? { visual: 154000, shadows: 39000 } : undefined)
      lamps = lighting(s, root, renderer, look, id, clock)
      const mat = groundMaterial(materials, ground)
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
      detail?.update?.(dt, time, p, v, cam, frame)
      if (frame.footstep && !frame.motion.sliding && !frame.motion.quicksand) {
        const color = id === 'snow' ? '#cee4fa' : id === 'desert' ? '#e9ad65' : '#a8976a'
        particles?.spray('dust', p, 4, color, .23, .36, .49, .17, -v.x*.065, -v.z*.065, .13)
      }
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
        if (object instanceof T.InstancedMesh) object.dispose()
        if (!released.has(object.geometry)) {
          object.geometry.dispose()
          released.add(object.geometry)
        }
        for (const mat of ([] as T.Material[]).concat(object.material)) {
          if (!released.has(mat)) mat.dispose()
          released.add(mat)
        }
      })
      props?.dispose()
      world?.dispose()
      materials.dispose()
      root.clear()
      scene = undefined
      world = undefined
      detail = undefined
      props = undefined
      lamps = undefined
      particles = undefined
    },
  }
}

