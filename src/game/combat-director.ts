import { Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { attackReservations, impactSpacing, type EnemyAttack } from './enemy-attacks'

const angleStep = Math.PI * 0.45
const maxWindowDrift = 0.12
export type FightOrder = {
  primary: boolean
  anchor: Vector3
  reserve(move: EnemyAttack): boolean
}
type Slot = { angle: number; anchor: Vector3 }

export class CombatDirector {
  private slots = new Map<number, Slot>()
  private reserved = new Map<number, number[]>()
  private active: Enemy[] = []
  private nearest = new Set<number>()
  private now = 0
  private player = new Vector3()
  private lastImpact = -Infinity
  private limit = 1
  clear() {
    this.slots.clear()
    this.reserved.clear()
    this.lastImpact = -Infinity
  }
  update(now: number, player: Vector3, enemies: Enemy[], practice: boolean) {
    this.now = now
    this.player.copy(player)
    this.active = enemies.filter((e) => e.alert && e.pos.distanceToSquared(player) < 23 ** 2)
    this.active.sort((a, b) => a.pos.distanceToSquared(player) - b.pos.distanceToSquared(player))
    this.limit = !practice && this.active.some((e) => e.spec.rank !== 'normal' || e.kind === 'wisp') ? 2 : 1
    this.nearest.clear()
    const live = new Set(this.active.map((e) => e.id))
    for (const id of this.slots.keys()) if (!live.has(id)) this.slots.delete(id)
    for (const id of this.reserved.keys()) {
      const enemy = this.active.find((e) => e.id === id)
      if (!enemy || !enemy.attackLive) this.reserved.delete(id)
    }
    for (const e of this.active) if (e.attackLive) this.nearest.add(e.id)
    const scout = this.active.find(e => e.kind === 'wisp' && e.state === 'chase' && e.ready <= .1)
    if (scout && this.nearest.size < this.limit) this.nearest.add(scout.id)
    for (const e of this.active) {
      if (this.nearest.size < this.limit && e.state !== 'broken' && e.state !== 'awaken')
        this.nearest.add(e.id)
      let slot = this.slots.get(e.id)
      if (!slot) {
        const heading = Math.atan2(e.pos.x - player.x, e.pos.z - player.z)
        const available = Array.from({ length: 12 }, (_, j) => heading + j * angleStep)
        const room = (angle: number) => {
          let clearance = 2
          for (const existing of this.slots.values()) {
            const gap = Math.atan2(Math.sin(existing.angle - angle), Math.cos(existing.angle - angle))
            clearance = Math.min(clearance, Math.abs(gap))
          }
          const shift = Math.abs(Math.atan2(Math.sin(angle - heading), Math.cos(angle - heading)))
          return clearance - 0.17 * shift
        }
        const angle = available.reduce((best, candidate) => room(candidate) > room(best) ? candidate : best)
        slot = { angle, anchor: new Vector3() }
        this.slots.set(e.id, slot)
      }
      const d = (e.kind === 'wisp' ? 7.1 : 4.61) + 0.58 * Math.sin(now * 1.2 + e.slot)
      const orbit = slot.angle + 0.13 * Math.sin(now * 1.45 + e.slot)
      slot.anchor.set(player.x + Math.sin(orbit) * d, player.y, player.z + Math.cos(orbit) * d)
    }
  }
  order(enemy: Enemy): FightOrder {
    return {
      primary: this.nearest.has(enemy.id),
      anchor: this.slots.get(enemy.id)?.anchor ?? enemy.home,
      reserve: (move) => this.reserve(enemy, move),
    }
  }
  private reserve(enemy: Enemy, move: EnemyAttack) {
    if (!this.nearest.has(enemy.id) || this.active.filter((e) => e.attackLive && e !== enemy).length >= this.limit)
      return false
    const travel = enemy.kind === 'wisp'
      ? Math.max(0, enemy.pos.distanceTo(this.player) - 1.48) / 8.2 : 0
    const times = attackReservations(move).map((t) => this.now + t + travel)
    const margin = impactSpacing + 2 * maxWindowDrift
    for (const [id, other] of this.reserved) {
      if (id === enemy.id) continue
      if (other.some((t) => times.some((time) => Math.abs(t - time) < margin))) return false
    }
    if (times[0] - this.lastImpact < impactSpacing + maxWindowDrift) return false
    this.reserved.set(enemy.id, times)
    return true
  }
  impact() {
    if (!this.canImpact()) return false
    this.lastImpact = this.now
    return true
  }
  canImpact() { return this.now - this.lastImpact >= impactSpacing - 1e-6 }
}
