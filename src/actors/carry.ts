import type { WeaponModuleSpec } from '../weapons/module'
import { TUNE } from '../core/config'
export type CarryState = 'sheathed' | 'drawing' | 'drawn' | 'sheathing'
export type Draw = 'attack' | 'guard' | 'manual' | 'alert'
export class Carry {
  private readonly drawDurations: Record<Draw, number>
  private readonly sheathDuration: number
  constructor(module?: WeaponModuleSpec) {
    const draw=module?.combatActions.draw.duration ?? TUNE.carry.alertDraw
    this.drawDurations = {
      manual: draw, alert: draw,
      attack: module ? module.quickDraw?.attack ?? draw : TUNE.carry.attackDraw,
      guard: module ? module.quickDraw?.guard ?? draw : TUNE.carry.guardDraw,
    }
    this.sheathDuration=module?.combatActions.sheath.duration ?? TUNE.carry.sheath
  }
  state: CarryState = 'sheathed'
  reason: Draw = 'manual'
  duration = 1
  age = 0
  serial = 0
  flourish = false
  quiet = 0
  autoSheathAfter: number | null = TUNE.carry.idle
  private recentKill = false
  private manualSheath = false
  get immediate() {
    return this.reason === 'attack' || this.reason === 'guard'
  }
  get phase() {
    return Math.min(1, this.age / this.duration)
  }
  get readyForIai() {
    return this.state === 'sheathed' || this.state === 'sheathing' ||
      (this.state === 'drawing' && !this.immediate)
  }
  reset() {
    this.state = 'sheathed'
    this.reason = 'manual'
    this.age = this.quiet = 0
    this.duration = 1
    this.flourish = this.recentKill = this.manualSheath = false
    this.serial++
  }
  hurt() {
    this.quiet = 0
  }
  kill() {
    this.recentKill = true
    this.quiet = 0
  }
  draw(why: Draw) {
    if (this.state === 'drawn' ||
        (this.state === 'drawing' && (this.immediate || why === 'alert' || why === 'manual')))
      return false
    this.state = 'drawing'
    this.reason = why
    this.duration = this.drawDurations[why]
    this.quiet = this.age = 0
    this.serial++
    return true
  }
  sheath(manual: boolean, flourish = this.recentKill) {
    if (this.state === 'sheathed' || this.state === 'sheathing') return false
    this.state = 'sheathing'
    this.manualSheath = manual
    this.flourish = flourish
    this.recentKill = false
    this.duration = this.sheathDuration
    this.age = this.quiet = 0
    this.serial++
    return true
  }
  // Only player intent enters this path. Enemy sentries request their own draw from AI.
  intent(dt: number, engaged: boolean, attack: boolean, guard: boolean, toggle: boolean, busy: boolean, moving = false, airborne = false) {
    if (attack || guard) {
      this.quiet = 0
      this.draw(guard ? 'guard' : 'attack')
      return
    }
    if ((airborne || moving && !this.manualSheath) && this.state === 'sheathing') {
      this.draw('manual')
      return
    }
    if (toggle && !busy) {
      if (this.state === 'sheathed' || this.state === 'sheathing') this.draw('manual')
      else this.sheath(true)
      return
    }
    if (engaged || busy || moving || this.state !== 'drawn') {
      this.quiet = 0
      return
    }
    this.quiet += dt
    if (this.autoSheathAfter !== null && this.quiet + 1e-9 >= this.autoSheathAfter)
      this.sheath(false)

  }
  advance(dt: number) {
    if (this.state !== 'drawing' && this.state !== 'sheathing') return
    this.age += dt
    if (this.age + 1e-9 >= this.duration) {
      this.state = this.state === 'drawing' ? 'drawn' : 'sheathed'
      this.age = this.duration
    }
  }
}
