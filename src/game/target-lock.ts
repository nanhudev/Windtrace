import { Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { clamp, deltaAngle } from '../core/config'
import type { Physics } from '../core/physics'

const acquireRange = 17
const releaseRange = 21
const turn = 8.5
const circle = Math.PI * 2

export class TargetLock {
  target: Enemy | null = null
  private cover = 0
  private trace = 0
  private eye = new Vector3()
  private ray = new Vector3()

  clear() {
    this.target = null
    this.cover = this.trace = 0
  }

  update(dt: number, enemies: readonly Enemy[], physics: Physics, yaw: number, toggle: boolean, cycle: number) {
    const p = physics.pos
    if (this.target && (this.target.hp <= 0 || this.target.removed || this.target.state === 'returning' ||
        this.target.pos.distanceToSquared(p) > releaseRange ** 2)) this.clear()
    if (this.target) {
      this.trace -= dt
      if (this.trace <= 0) {
        this.trace = 0.12
        this.cover = this.visible(this.target, physics) ? 0 : this.cover + 0.12
        if (this.cover >= 0.72) this.clear()
      }
    }
    if (toggle && this.target) {
      this.clear()
      return yaw
    }
    if (toggle || (cycle && this.target))
      this.pick(enemies, physics, yaw, cycle)
    if (!this.target) return yaw
    const wanted = this.heading(this.target, p)
    return yaw + clamp(deltaAngle(yaw, wanted), -turn * dt, turn * dt)
  }

  private heading(e: Enemy, p: Vector3) {
    return Math.atan2(p.x - e.pos.x, p.z - e.pos.z)
  }

  private visible(e: Enemy, physics: Physics) {
    this.eye.copy(physics.pos).y += 1.42
    this.ray.copy(e.pos).y += e.spec.h * 0.68
    this.ray.sub(this.eye)
    const length = this.ray.length()
    return length < 0.04 || !physics.blocked(this.eye, this.ray.divideScalar(length), length - 0.12)
  }

  private pick(enemies: readonly Enemy[], physics: Physics, yaw: number, cycle: number) {
    const p = physics.pos
    const origin = this.target ? this.heading(this.target, p) : yaw
    let best: Enemy | null = null, score = Infinity
    for (const e of enemies) {
      if (e === this.target || e.hp <= 0 || e.removed || e.state === 'returning') continue
      const range = e.pos.distanceToSquared(p)
      if (range > acquireRange ** 2) continue
      const angle = deltaAngle(origin, this.heading(e, p))
      const side = cycle ? (-Math.sign(cycle) * angle + circle) % circle : Math.abs(angle)
      if (!cycle && side > Math.PI * 0.60) continue
      const threat = e.secondsToImpact < 0.8 ? 0.40 : e.alert ? 0.18 : 0
      const rank = cycle ? side + range * 0.0005 : side * 1.85 + range * 0.004 - threat
      if (rank >= score || !this.visible(e, physics)) continue
      best = e
      score = rank
    }
    if (best) {
      this.target = best
      this.trace = this.cover = 0
    }
  }
}
