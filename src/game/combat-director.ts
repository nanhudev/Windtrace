import { Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { contactTime, impactSpacing, type EnemyAttack } from './enemy-attacks'

export type FightOrder = {
  primary: boolean
  anchor: Vector3
  reserve(move: EnemyAttack): boolean
}
type Slot = FightOrder & { angle: number; enemy: Enemy }
type Lane = {
  active: Enemy | null
  candidate: Enemy | null
  last: Enemy | null
  readyAt: number
  firstImpact: number
}
function lane(): Lane {
  return { active: null, candidate: null, last: null, readyAt: 0, firstImpact: -Infinity }
}

export class CombatDirector {
  private melee = lane()
  private ranged = lane()
  private slots = new Map<number, Slot>()
  private fallback: FightOrder = { primary: false, anchor: new Vector3(), reserve: () => false }
  private now = 0
  private player = new Vector3()
  private lastImpact = -Infinity
  activeMelee = 0
  activeRanged = 0

  clear() {
    this.slots.clear()
    this.lastImpact = -Infinity
    this.activeMelee = this.activeRanged = 0
    this.melee = lane()
    this.ranged = lane()
  }

  private laneFor(e: Enemy) { return e.ranged ? this.ranged : this.melee }

  update(now: number, player: Vector3, enemies: readonly Enemy[]) {
    this.now = now
    this.player.copy(player)
    this.activeMelee = this.activeRanged = 0
    this.prepLane(this.melee, player)
    this.prepLane(this.ranged, player)
    for (const [id, slot] of this.slots) if (!slot.enemy.alert) this.slots.delete(id)

    for (const e of enemies) {
      const current = this.laneFor(e)
      const distance = e.pos.distanceToSquared(player)
      if (e.attackLive && e.alert && distance <= 26 ** 2) {
        if (e.ranged) this.activeRanged++
        else this.activeMelee++
        current.active ??= e
      }
      if (!e.alert || distance > 23 ** 2) continue
      if (e.state === 'chase' || e.state === 'intro') {
        if (!current.candidate || this.priority(e, current, player) < this.priority(current.candidate, current, player))
          current.candidate = e
      }
      const slot = this.slots.get(e.id) ?? this.add(e, player)
      const orbit = slot.angle + 0.15 * Math.sin(now * 1.45 + e.slot)
      const radius = (e.ranged ? 7.9 : 4.35) + 0.64 * Math.sin(now * 1.2 + e.slot)
      slot.anchor.set(player.x + Math.sin(orbit) * radius, player.y, player.z + Math.cos(orbit) * radius)
      slot.primary = false
    }
    this.assignPrimary(this.melee)
    this.assignPrimary(this.ranged)
  }

  private assignPrimary(current: Lane) {
    const enemy = current.active ?? current.candidate
    if (!enemy) return
    const slot = this.slots.get(enemy.id)
    if (slot) slot.primary = true
  }

  private prepLane(current: Lane, player: Vector3) {
    const e = current.active
    if (e && (!e.attackLive || e.hp <= 0 || e.pos.distanceToSquared(player) > 26 ** 2)) {
      current.active = null
      current.last = e
      const interrupted = e.hp <= 0 || e.state === 'broken'
      current.readyAt = this.now + 0.60 + (interrupted ? 0 : ((e.id * 3 + e.serial * 5) % 5) * 0.10)
      current.firstImpact = -Infinity
    }
    current.candidate = null
  }

  private priority(e: Enemy, current: Lane, player: Vector3) {
    const distance = Math.sqrt(e.pos.distanceToSquared(player))
    return distance + (e === current.last ? 3.1 : 0) + (e.ready > 0.18 ? 1.5 : 0)
  }

  private add(enemy: Enemy, player: Vector3) {
    const heading = Math.atan2(enemy.pos.x - player.x, enemy.pos.z - player.z)
    let angle = heading, best = -Infinity
    for (let i = 0; i < 12; i++) {
      const candidate = heading + i * Math.PI * 0.45
      let room = 2
      for (const existing of this.slots.values()) {
        const diff = candidate - existing.angle
        room = Math.min(room, Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))))
      }
      const shift = Math.abs(Math.atan2(Math.sin(candidate - heading), Math.cos(candidate - heading)))
      if (room - 0.17 * shift > best) {
        best = room - 0.17 * shift
        angle = candidate
      }
    }
    const slot = { enemy, angle, anchor: new Vector3(), primary: false, reserve: (move: EnemyAttack) => this.reserve(enemy, move) }
    this.slots.set(enemy.id, slot)
    return slot
  }

  order(e: Enemy): FightOrder { return this.slots.get(e.id) ?? this.fallback }

  private reserve(e: Enemy, move: EnemyAttack) {
    const current = this.laneFor(e)
    if (current.candidate !== e || current.active || this.now < current.readyAt) return false
    const travel = e.ranged ? Math.max(0, Math.sqrt(e.pos.distanceToSquared(this.player)) - 1.48) / 8.2 : 0
    const first = this.now + contactTime(move.beats[0]) + travel
    const other = e.ranged ? this.melee : this.ranged
    if (first - this.lastImpact < impactSpacing + 0.12 || Math.abs(first - other.firstImpact) < impactSpacing + 0.12)
      return false
    current.firstImpact = first
    current.active = e
    return true
  }

  impact() {
    if (!this.canImpact()) return false
    this.lastImpact = this.now
    return true
  }
  canImpact() { return this.now - this.lastImpact >= impactSpacing - 1e-6 }
}
