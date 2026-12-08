import { Vector3 } from 'three'
import { height } from '../world/terrain'
import { swordContact } from './combat'
import type { Sweep } from './cut-geometry'
import { techniqueTune } from './techniques'

export type TechniqueStroke = {
  resonant: boolean
  chargingStride: boolean
  cloudbreak: boolean
  landed: boolean
  sentWave: boolean
  chained: boolean
  undertow?: boolean
}

const wave = techniqueTune.wave
type ArcShape = Readonly<{
  range: number; speed: number; width: number; height: number; bend?: number; spread?: number
}>

export class GroundArc {
  distance = 0
  previous = Array.from({ length: wave.segments + 1 }, () => new Vector3())
  front = Array.from({ length: wave.segments + 1 }, () => new Vector3())
  readonly hits = new Set<number>()
  private forward = new Vector3()
  private right = new Vector3()
  private sweep = { a0: new Vector3(), b0: new Vector3(), a1: new Vector3(), b1: new Vector3() }
  readonly origin = new Vector3()
  facing = 0

  constructor(
    origin: Vector3,
    facing: number,
    public stroke: TechniqueStroke,
    private ground = height,
    private shape: ArcShape = wave,
  ) {
    this.restart(origin, facing, shape)
  }

  restart(origin: Vector3, facing: number, shape: ArcShape) {
    this.origin.copy(origin)
    this.facing = facing
    this.shape = shape
    this.distance = 0
    this.hits.clear()
    this.forward.set(Math.sin(facing), 0, Math.cos(facing))
    this.right.set(Math.cos(facing), 0, -Math.sin(facing))
    this.sample(this.previous)
    this.sample(this.front)
  }

  get ended() { return this.distance >= this.shape.range }

  advance(dt: number) {
    this.distance = Math.min(this.shape.range, this.distance + this.shape.speed * dt)
    const scratch = this.previous
    this.previous = this.front
    this.front = scratch
    this.sample(this.front)
  }

  private sample(points: Vector3[]) {
    const shape = this.shape
    const width = shape.width * (1 - (shape.spread ?? 0) * (1 - this.distance / shape.range))
    for (let index = 0; index < points.length; index++) {
      const point = points[index]
      const side = index * 2 / wave.segments - 1
      const along = Math.max(0, this.distance - (shape.bend ?? 1.35) * side * side)
      point.copy(this.origin)
        .addScaledVector(this.forward, along)
        .addScaledVector(this.right, side * width / 2)
      point.y = this.ground(point.x, point.z) + shape.height
    }
  }

  contact(foot: Vector3, radius: number, bodyHeight: number, point: Vector3): Sweep | undefined {
    const middle = this.front[wave.segments / 2]
    if (Math.hypot(middle.x - foot.x, middle.z - foot.z) > this.shape.width / 2 + radius + 1.5)
      return
    for (let j = 0; j < wave.segments; j++) {
      const a0 = this.previous[j], b0 = this.previous[j + 1]
      const a1 = this.front[j], b1 = this.front[j + 1]
      if (swordContact(a0, b0, a1, b1, foot, radius, bodyHeight, 0.16, point)) {
        this.sweep.a0 = a0
        this.sweep.b0 = b0
        this.sweep.a1 = a1
        this.sweep.b1 = b1
        return this.sweep
      }
    }
  }
}

export function sweepAt(point: Vector3, direction: Vector3, width: number): Sweep {
  const side = new Vector3(-direction.z, -0.24, direction.x).normalize().multiplyScalar(width)
  const forward = direction.clone().multiplyScalar(0.52)
  const a = point.clone().sub(side), b = point.clone().add(side)
  return { a0: a.clone().sub(forward), b0: b.clone().sub(forward), a1: a.add(forward), b1: b.add(forward) }
}
