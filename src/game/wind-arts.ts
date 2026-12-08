import { clamp } from '../core/config'

export const windArts = {
  slash: {
    name: '断风·大斜斩', keyLabel: 'E', iconKey: 'slash', unlockLevel: 1, costPips: 1, cooldownMax: 4,
    detail: '蓄势 0.22 秒后放出 4.5 米斜刃。精准防反或抓住破势空当时，可零风息瞬发更宽的 6.3 米金白贯穿斩。',
  },
  pursuit: {
    name: '追风·疾步居合', keyLabel: 'F / 1', iconKey: 'pursuit', unlockLevel: 1, costPips: 1, cooldownMax: 5.5,
    detail: '突进 8.5 米穿阵，前 0.18 秒无敌。突进中可预按左键，转身定格后挑空，再用 Space + 左键下劈。',
  },
  repulse: {
    name: '回风·散阵波', keyLabel: 'C / 2', iconKey: 'repulse', unlockLevel: 2, costPips: 1, cooldownMax: 7,
    detail: '震退 5.5 米内的轻型敌人，削减重型敌人架势，将敌方飞行物沿来路打回并造成双倍伤害。',
  },
  release: {
    name: '风息解放·无想一闪', keyLabel: 'X / 3', iconKey: 'release', unlockLevel: 3, costPips: 3, cooldownMax: 18,
    detail: '归鞘聚风 0.35 秒后斩出三道贯穿剑气，沿前方 11 × 4 米留下风痕，0.25 秒后引爆破势。',
  },
} as const

export type WindArt = keyof typeof windArts
export const windArtIds = Object.keys(windArts) as WindArt[]
export const windBindings: Readonly<Record<string, WindArt | undefined>> = {
  KeyE: 'slash', KeyF: 'pursuit', Digit1: 'pursuit', Numpad1: 'pursuit',
  KeyC: 'repulse', Digit2: 'repulse', Numpad2: 'repulse',
  KeyX: 'release', Digit3: 'release', Numpad3: 'release',
}

export const windTune = {
  floor: 34, twoPips: 67, max: 100, light: 8, finisher: 14, dodge: 28, parry: 35, kill: 20,
  quietDelay: 1.4, regeneration: 9, dodgeWindow: 0.2,
  slash: { windup: 0.22, range: 4.5, width: 5.3, enhancedReach: 1.4, enhancedWidth: 1.62, enhancedDamage: 1.65 },
  pursuit: {
    distance: 8.5, duration: 0.25, invulnerable: 0.18, followup: 0.64, halfWidth: 0.95, damage: 24,
    turnStop: .05, turnRange: 4.8, linkBuffer: .46, riseAssist: .27,
  },
  repulse: { radius: 5.5, damage: 18 },
  release: { charge: 0.35, aftershock: 0.25, range: 11, width: 4, damage: 39, detonation: 54, hitstop: 0.05 },
  piercing: { range: 10, damage: 21 },
  vortex: { duration: 2.5, radius: 2.45 },
  stillwater: { heal: 12 },
  aerial: { radius: 2.45, damage: 18, expansion: 0.6, refund: 15, diveDelay: .16, diveSpeed: 8.4 },
  ward: { reduction: 0.2, speed: 0.12 },
} as const

export type WindSave = { energy: number; cooldowns: Partial<Record<WindArt, number>> }
export type WindSkillState = Readonly<{
  id: WindArt
  name: string
  keyLabel: string
  iconKey: string
  unlocked: boolean
  unlockLevel: number
  costPips: number
  cooldownRemaining: number
  cooldownMax: number
  isParryEnhanced: boolean
  isReady: boolean
}>
export type WindHUDState = Readonly<{
  windEnergy: number
  windPips: number
  parryWindowProgress: number
  skills: readonly WindSkillState[]
}>

export function decodeWind(value: unknown): WindSave | undefined {
  if (typeof value !== 'object' || value === null || !('energy' in value) ||
    typeof value.energy !== 'number' || !Number.isFinite(value.energy)) return
  const cooldowns: WindSave['cooldowns'] = {}
  const source = 'cooldowns' in value ? value.cooldowns : null
  if (source && typeof source === 'object') {
    const entries = source as Record<string, unknown>
    for (const id of windArtIds) {
      const time = entries[id]
      if (typeof time === 'number' && Number.isFinite(time))
        cooldowns[id] = clamp(time, 0, windArts[id].cooldownMax)
    }
  }
  return { energy: clamp(value.energy, 0, windTune.max), cooldowns }
}

export class WindGauge {
  private charge: number = windTune.floor
  private quiet = 0
  private cooldowns: Record<WindArt, number> = { slash: 0, pursuit: 0, repulse: 0, release: 0 }

  get energy() { return this.charge }
  get pips() {
    return this.charge >= windTune.max ? 3 : this.charge >= windTune.twoPips ? 2 :
      this.charge >= windTune.floor ? 1 : 0
  }

  gain(amount: number) {
    this.charge = Math.min(windTune.max, this.charge + amount)
  }

  resetCooldown(id: WindArt) { this.cooldowns[id] = 0 }

  restore(save?: WindSave) {
    this.charge = save?.energy ?? windTune.floor
    this.quiet = 0
    for (const id of windArtIds) this.cooldowns[id] = save?.cooldowns[id] ?? 0
  }

  save(): WindSave { return { energy: this.charge, cooldowns: { ...this.cooldowns } } }

  tick(dt: number, engaged: boolean) {
    for (const id of windArtIds) this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt)
    const previous = this.quiet
    this.quiet = engaged ? 0 : previous + dt
    if (this.quiet > windTune.quietDelay && this.charge < windTune.floor) {
      const active = Math.min(dt, this.quiet - windTune.quietDelay)
      this.charge = Math.min(windTune.floor, this.charge + windTune.regeneration * active)
    }
  }

  ready(id: WindArt, level: number, parry: boolean) {
    const spec = windArts[id]
    return level >= spec.unlockLevel && (id === 'slash' && parry ||
      this.cooldowns[id] === 0 && this.pips >= spec.costPips)
  }

  spend(id: WindArt, level: number, parry: boolean) {
    if (!this.ready(id, level, parry)) return false
    if (id !== 'slash' || !parry) {
      const pip = this.pips > 1 ? windTune.max - windTune.twoPips : windTune.floor
      this.charge -= id === 'release' ? windTune.max : pip
    }
    this.cooldowns[id] = windArts[id].cooldownMax
    this.quiet = 0
    return true
  }

  snapshot(level: number, canAct: boolean, parryWindowProgress: number, parryPursuit = false): WindHUDState {
    const parry = parryWindowProgress > 0
    const skills = windArtIds.map((id) => {
      const { name, keyLabel, iconKey, unlockLevel, costPips, cooldownMax } = windArts[id]
      return Object.freeze({
        id, name, keyLabel, iconKey, unlockLevel, costPips, cooldownMax,
        unlocked: level >= unlockLevel, cooldownRemaining: this.cooldowns[id],
        isParryEnhanced: id === 'slash' && parry,
        isReady: (canAct || id === 'slash' && parry || id === 'pursuit' && parryPursuit) && this.ready(id, level, parry),
      })
    })
    return Object.freeze({ windEnergy: this.charge, windPips: this.pips, parryWindowProgress, skills: Object.freeze(skills) })
  }
}
