import { Vector3 } from 'three'
import { TUNE } from '../core/config'
import type { Physics } from '../core/physics'
import { height } from '../world/terrain'

// Only the browser playtest uses this navigator. It guides ordinary WASD around scenery.
export function walkingRoute(physics: Physics, from: Vector3, to: Vector3) {
  const tile = 1.5
  const ix = (x: number) => Math.round(x / tile)
  const limit = Math.floor((TUNE.map.extent - 1) / tile)
  const key = (x: number, z: number) => (x + limit) * (2 * limit + 1) + z + limit
  const tx = ix(to.x),
    tz = ix(to.z),
    sx = ix(from.x),
    sz = ix(from.z)
  type Cell = {
    x: number
    z: number
    cost: number
    score: number
    parent?: Cell
  }
  const first: Cell = { x: sx, z: sz, cost: 0, score: 0 }
  const open = [first],
    best = new Map([[key(sx, sz), 0]]),
    walkable = new Map<number, boolean>()
  const clear = (x: number, z: number) => {
    const id = key(x, z)
    if (!walkable.has(id))
      walkable.set(id, physics.freeSpawn(x * tile, z * tile))
    return walkable.get(id)!
  }
  for (let n = 0; open.length && n < 2600; n++) {
    let lowest = 0
    for (let j = 1; j < open.length; j++)
      if (open[j].score < open[lowest].score) lowest = j
    const cur = open.splice(lowest, 1)[0]
    if (best.get(key(cur.x, cur.z))! < cur.cost) continue
    if (Math.hypot(cur.x - tx, cur.z - tz) <= 1) {
      const route: Vector3[] = []
      for (let c: Cell | undefined = cur; c?.parent; c = c.parent)
        route.push(
          new Vector3(c.x * tile, height(c.x * tile, c.z * tile), c.z * tile),
        )
      return route.reverse()
    }
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dz) continue
        const x = cur.x + dx,
          z = cur.z + dz
        if (
          Math.abs(x) > limit ||
          Math.abs(z) > limit ||
          !clear(x, z) ||
          (dx && dz && (!clear(cur.x + dx, cur.z) || !clear(cur.x, cur.z + dz)))
        )
          continue
        const cost = cur.cost + Math.hypot(dx, dz),
          id = key(x, z)
        if (cost >= (best.get(id) ?? Infinity)) continue
        best.set(id, cost)
        open.push({
          x,
          z,
          cost,
          score: cost + Math.hypot(x - tx, z - tz),
          parent: cur,
        })
      }
  }
  return []
}
