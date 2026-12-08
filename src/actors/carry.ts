import { TUNE } from '../core/config'
const timing = TUNE.carry
export type CarryState = 'sheathed' | 'drawing' | 'drawn' | 'sheathing'
type Draw = 'attack' | 'guard' | 'alert'
export class Carry {
  state: CarryState = 'sheathed'
  duration = 1
  age = 0
  serial = 0
  flourish = false
  manual = false
  quiet = 0
  afterFight = false
  wasAlert = false
  immediate = false
  get phase() {
    return Math.min(1, this.age / this.duration)
  }
  reset() {
    this.state = 'sheathed'
    this.age = this.quiet = 0
    this.duration = 1
    this.manual =
      this.afterFight =
      this.wasAlert =
      this.flourish =
      this.immediate =
        false
    this.serial++
  }
  draw(why: Draw) {
    if (
      this.state === 'drawn' ||
      (this.state === 'drawing' &&
        !this.manual &&
        (why === 'alert' || this.immediate))
    )
      return false
    this.state = 'drawing'
    this.duration =
      why === 'attack'
        ? timing.attackDraw
        : why === 'guard'
          ? timing.guardDraw
          : timing.alertDraw
    this.immediate = why !== 'alert'
    this.age = 0
    this.manual = false
    this.serial++
    return true
  }
  sheath(manual: boolean, flourish = false) {
    if (this.state === 'sheathed' || this.state === 'sheathing') return false
    this.state = 'sheathing'
    this.duration = flourish ? timing.flourish : timing.sheath
    this.age = 0
    this.manual = manual
    this.flourish = flourish
    this.serial++
    return true
  }
  intent(
    dt: number,
    alert: boolean,
    close: boolean,
    attacking: boolean,
    guarding: boolean,
    manual: boolean,
    action: boolean,
    killed: boolean,
  ) {
    if (attacking || guarding || action || alert) this.quiet = 0
    else this.quiet += dt
    if (this.wasAlert && !alert) {
      this.afterFight = killed
      this.manual = false
    }
    if (attacking || guarding) this.draw(guarding ? 'guard' : 'attack')
    else if (manual && !action) this.sheath(true, killed)
    else if (close && !this.manual && this.state === 'sheathed')
      this.draw('alert')
    else if (
      !alert &&
      !action &&
      this.state === 'drawn' &&
      this.quiet >= (this.afterFight ? timing.afterFight : timing.idle)
    )
      this.sheath(false, this.afterFight)
    if (!alert && !close) this.manual = false
    this.wasAlert = alert
  }
  advance(dt: number) {
    if (this.state !== 'drawing' && this.state !== 'sheathing') return
    this.age += dt
    if (this.phase >= 1)
      this.state = this.state === 'drawing' ? 'drawn' : 'sheathed'
  }
}
