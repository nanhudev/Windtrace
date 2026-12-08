import * as T from 'three'
import type { Waypoint, WorldMapModule } from '../types'
import { createAtmosphere } from './atmosphere'
import { createStoneMaterials } from './materials'
import { townMemories } from './memories'
import { buildRuins, type Ruins } from './ruins'
import { createImprints } from './shadows'
import { ashHeight, buildTerrain } from './terrain'
import { buildQuay, oldRoad } from './waterfront'

function groundView(id: string, name: string, x: number, z: number,
  look: readonly [number, number], pitch: number, distance = 5.2): Waypoint {
  return { id, name, at: [x, ashHeight(x, z), z], look, camera: { distance, pitch } }
}

const waypoints = [
  groundView('levee', '旧堤南口', -17, 109, [-9, 46], .105),
  groundView('riverbed', '干河桥列', -12, 66, [17, 45], .14),
  groundView('cutwater', '巨墩背面', 4.8, 31.3, [-.6, 47], .105),
  groundView('procession', '留影大阶', 12.6, -8.27, [-3.5, -26], .093),
  groundView('windows', '空窗背街', -30.4, -30.9, [-29.7, -21.2], .33, 4.15),
  groundView('stillpoint', '白寂震心', 5.1, -87.8, [15, -115], .105),
] satisfies Waypoint[]

export interface AshMapModule extends WorldMapModule {
  replaceHero: Ruins['replaceHero']
}

export function createMap(): AshMapModule {
  const root = new T.Group()
  root.name = '留影残墟'
  const memories = townMemories()
  // Only crowds hush the wind. The empty centre and the lone figure stay silent in a different way.
  const crowds = memories.filter(stamp => stamp.z < 0 && stamp.z > -57)
  const cleanup: (() => void)[] = []
  let buildings: Ruins | undefined
  let atmosphere: ReturnType<typeof createAtmosphere> | undefined
  let hush = 0, entered = 0, near = false
  let hushStart = -Infinity
  let surface = '旧堤石面'
  function dispose() {
    for (const release of cleanup.splice(0).reverse()) release()
    root.removeFromParent()
    buildings = undefined
    atmosphere = undefined
    hush = entered = 0
    near = false
    hushStart = -Infinity
  }

  return {
    id: 'ash', name: '留影残墟', subtitle: '风还记得那条路。', size: 280,
    height: ashHeight,
    replaceHero: (slot, load) => buildings?.replaceHero(slot, load) ?? Promise.resolve(false),
    getSpawn: () => waypoints[0],
    getWaypoints: () => waypoints,
    build(scene, renderer, world) {
      if (root.parent) dispose()
      scene.add(root)
      const clock = { value: 0 }
      const materials = createStoneMaterials(clock)
      cleanup.push(() => Object.values(materials).forEach(material => material.dispose()))
      const road = oldRoad(materials.stone)
      cleanup.push(() => road.dispose())
      const imprints = createImprints(memories)
      cleanup.push(() => imprints.dispose())
      for (const material of [...Object.values(materials), road]) imprints.apply(material)
      const terrain = buildTerrain(root, world, materials, road)
      cleanup.push(() => terrain.dispose())
      const quay = buildQuay(root, world, materials)
      cleanup.push(() => quay.dispose())
      const ruins = buildings = buildRuins(root, world, materials, ashHeight)
      cleanup.push(() => ruins.dispose())
      imprints.bakeReceivers(world)
      const sky = atmosphere = createAtmosphere(scene, renderer, clock)
      cleanup.push(() => sky.dispose())
    },
    update(dt, time, player, _velocity, camera, frame) {
      let intensity = 0
      if (frame?.mode !== 'fly') {
        for (const memory of crowds) {
          const dx = memory.x - player.x, dz = memory.z - player.z
          const dy = memory.y - player.y
          const d2 = dx * dx + dz * dz + dy * dy
          intensity = Math.max(intensity, 1 - T.MathUtils.smoothstep(d2, 1.2, 33))
        }
      }
      if (intensity > .64 && !near) {
        entered++
        near = true
        hushStart = time
      }
      else if (intensity < .16) near = false
      // One held breath. Staying in the crowd lets the underlying wind slowly return.
      const stillness = intensity * (1 - .89 * T.MathUtils.smoothstep(time - hushStart, 1.8, 4.1))
      hush = T.MathUtils.damp(hush, stillness, stillness > hush ? 3.2 : 1.3, dt)
      surface = player.z > 77 ? '旧堤石面' : player.z > 6 ? '干涸河床' :
        player.z > -56 ? '旧町石板' : player.z > -85 ? '破碎长道' : '漂白石灰岩'
      atmosphere?.update(dt, time, player, camera, hush)
    },
    windHush: () => hush,
    activity: () => ({ name: hush > .46 ? '风声渐息' : '微风', surface, disturbed: entered,
      lit: 0, prints: 0, splashes: 0 }),
    dispose,
  }
}
