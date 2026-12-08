import { clamp } from '../core/config'
import type { EnemyKind } from '../actors/enemy'

export const duelRules = {
  parryPosture: { roamer: 1, beast: 0.72, guardian: 0.4, duelist: 0.28, wisp: 0.84 },
  postureBreak: 1.8,
  postureRest: 2.2,
  postureDecay: 0.12,
  playerBreak: 0.8,
  playerDecay: 0.51,
  perfectDodge: 0.4,
  perfectDodgeRate: 0.56,
  exposedTime: 1.25,
  heal: 40,
  breatheTime: 0.6,
  maxBreaths: 3,
  windPerDodge: 38,
  windPerFinisher: 52,
  finisherHeal: 24,
  finisherArtWind: 15,
  groveHeal: 26,
} as const

export type BreathSave = {
  charges: number
  wind: number
  kills: number
  parries: number
}

export class DuelDefense {
  posture = 0
  broken = 0
  wind = 0
  charges: number = duelRules.maxBreaths
  breathing = 0
  kills = 0
  parries = 0

  reset(saved?: BreathSave) {
    this.posture = this.broken = this.breathing = 0
    this.charges = saved?.charges ?? duelRules.maxBreaths
    this.wind = saved?.wind ?? 0
    this.kills = saved?.kills ?? 0
    this.parries = saved?.parries ?? 0
  }

  snapshot(): BreathSave {
    return { charges: this.charges, wind: Math.floor(this.wind), kills: this.kills, parries: this.parries }
  }

  tick(dt: number, held: boolean) {
    if (this.broken > 0) {
      this.broken = Math.max(0, this.broken - dt)
      if (this.broken === 0) this.posture = 0.35
    } else if (!held) {
      this.posture = Math.max(0, this.posture - dt * duelRules.playerDecay)
    }
  }

  block(weight: number) {
    this.posture = Math.min(1, this.posture + 0.30 * weight)
    if (this.posture < 1) return false
    this.broken = duelRules.playerBreak
    return true
  }

  parry() {
    this.posture = clamp(this.posture - 0.19, 0, 0.99)
    if (++this.parries !== 3) return
    this.parries = 0
    this.refill()
  }

  kill() {
    if (++this.kills !== 4) return
    this.kills = 0
    this.refill()
  }
  private refill() {
    this.charges = Math.min(duelRules.maxBreaths, this.charges + 1)
  }

  gainWind(amount: number) {
    this.wind += amount
    if (this.wind < 100) return
    if (this.charges >= duelRules.maxBreaths) {
      this.wind = 99
      return
    }
    this.wind -= 100
    this.refill()
  }

  begin() {
    if (this.charges === 0 || this.breathing > 0) return false
    this.breathing = duelRules.breatheTime
    return true
  }

  breathe(dt: number) {
    if (this.breathing <= 0) return false
    this.breathing = Math.max(0, this.breathing - dt)
    if (this.breathing > 1e-8) return false
    this.breathing = 0
    this.charges--
    return true
  }
}

export const trialDistance = 7.5
export const trialEntry = 1.2
export const trialLessons = [
  { name: '一阶 · 听风', help: '刃光转白时轻点防反', kind: 'roamer', goal: 3 },
  { name: '二阶 · 逐影', help: '精准防反，或用风步擦身而过', kind: 'beast', goal: 3 },
  { name: '三阶 · 问道', help: '闪开猩红危技，击破剑士两次架势', kind: 'duelist', goal: 2 },
] as const satisfies ReadonlyArray<{ name: string; help: string; kind: EnemyKind; goal: number }>

export class SwordTrial {
  tier = 0
  progress = 0
  wait = 0
  finished = false

  get lesson() { return trialLessons[this.tier] }

  reset() {
    this.tier = this.progress = this.wait = 0
    this.finished = false
  }

  earn(action: 'parry' | 'evade' | 'break') {
    if (this.finished || this.wait > 0) return false
    const counts = this.tier === 0 ? action === 'parry'
      : this.tier === 1 ? action !== 'break' : action === 'break'
    if (!counts || ++this.progress < this.lesson.goal) return false
    if (this.tier === trialLessons.length - 1) this.finished = true
    else this.wait = 0.92
    return true
  }

  advance(dt: number) {
    if (this.wait === 0) return false
    this.wait = Math.max(0, this.wait - dt)
    if (this.wait > 0) return false
    this.tier++
    this.progress = 0
    return true
  }
}
