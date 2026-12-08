import { Vector3 } from 'three'
import { GroundArc, type TechniqueStroke } from './technique-combat'
import { windTune } from './wind-arts'
import { height } from '../world/terrain'

const { slash, piercing, release } = windTune
const slope = { height: 0.95, bend: 0.88 }
const innerSlash = { ...slope, range: slash.range, width: slash.width, speed: 29, spread: 0.48 }
const enhancedSlash = {
  ...innerSlash, range: slash.range * slash.enhancedReach, width: slash.width * slash.enhancedWidth,
  speed: 45, spread: .42,
}
const piercingShapes = [
  { ...slope, range: piercing.range, width: 3.8, speed: 25, spread: 0.31 },
  { ...slope, range: piercing.range, width: 5, speed: 25, spread: 0.31 },
] as const
const vacuumShapes = [
  { ...slope, range: 4.8, width: 2.9, speed: 23, spread: 0.25 },
  { ...slope, range: 6.1, width: 3.6, speed: 25, spread: 0.25 },
] as const
const releaseShapes = [
  { ...slope, range: release.range, width: release.width * .72, speed: 60, spread: 0.55 },
  { ...slope, range: release.range, width: release.width * .77, speed: 49, spread: 0.55 },
  { ...slope, range: release.range, width: release.width, speed: 53, spread: 0.55 },
] as const

export type FrontKind = 'slash' | 'piercing' | 'vacuum' | 'release'

export class WindFront {
  readonly arc: GroundArc
  active = false
  kind: FrontKind = 'slash'
  enhanced = false
  finisherId = 0
  rank = 1
  layer = 0
  serial = 0
  combo?: TechniqueStroke
  constructor(readonly slot: number, ground = height) {
    const stroke: TechniqueStroke = {
      resonant: false, chargingStride: false, cloudbreak: false, landed: false, sentWave: false, chained: false,
    }
    this.arc = new GroundArc(new Vector3(), 0, stroke, ground)
  }

  start(kind: FrontKind, origin: Vector3, facing: number, serial: number, enhanced: boolean, rank: number, layer: number) {
    this.active = true
    this.kind = kind
    this.enhanced = enhanced
    this.finisherId = 0
    this.rank = rank
    this.layer = layer
    this.serial = serial
    this.combo = undefined
    const index = rank > 1 ? 1 : 0
    const shape = kind === 'release' ? releaseShapes[layer] : kind === 'piercing' ? piercingShapes[index] :
      kind === 'vacuum' ? vacuumShapes[index] : enhanced ? enhancedSlash : innerSlash
    this.arc.restart(origin, facing, shape)
  }
}

export const frontCapacity = 8

export class WindMoves {
  readonly fronts: WindFront[]
  constructor(ground = height) {
    this.fronts = Array.from({ length: frontCapacity }, (_, slot) => new WindFront(slot, ground))
  }
  private serial = 0
  readonly vortices = Array.from({ length: 8 }, () => ({ origin: new Vector3(), radius: 0, life: 0, rank: 1 }))

  front(kind: FrontKind, origin: Vector3, facing: number, enhanced = false, rank = 1, layer = 0) {
    const slot = this.fronts.find(entry => !entry.active) ??
      this.fronts.reduce((a, b) => a.serial < b.serial ? a : b)
    slot.start(kind, origin, facing, ++this.serial, enhanced, rank, layer)
    return slot
  }

  vortex(origin: Vector3, rank: number) {
    const slot = this.vortices.reduce((a, b) => a.life <= b.life ? a : b)
    slot.origin.copy(origin)
    slot.radius = windTune.vortex.radius + (rank - 1) * 0.65
    slot.life = windTune.vortex.duration
    slot.rank = rank
    return slot
  }

  clear() {
    for (const front of this.fronts) front.active = false
    for (const vortex of this.vortices) vortex.life = 0
  }
}

export function inReleaseFan(origin: Vector3, facing: number, foot: Vector3, radius: number, ground = height) {
  const x = foot.x - origin.x, z = foot.z - origin.z
  const sin = Math.sin(facing), cos = Math.cos(facing)
  const forward = x * sin + z * cos
  const across = x * cos - z * sin
  return forward >= -radius && forward <= release.range + radius && Math.abs(across) <= releaseHalfWidth(forward) + radius &&
    foot.y - ground(foot.x, foot.z) <= 1.55
}

export function releaseHalfWidth(distance: number) {
  return release.width * (0.45 + 0.55 * Math.max(0, distance) / release.range) / 2
}
