import { TUNE, deltaAngle } from '../core/config'
import { bossId, camps, closestCamp, fixedPosts, Growth, thresholds, totalFoes, type SkillId } from '../game/field'
import { duelRules, type BreathSave } from '../game/duel'
import { isTechnique, type Technique } from '../game/techniques'
import { decodeWind, type WindSave } from '../game/wind-arts'
import { availableStorage, parse, read, record, write, type BrowserStorage } from './storage'


export const saveKey = 'windtrace.save.v1'
export const introKey = 'windtrace.introSeen.v1'
const previousSaveKey = 'windtrace.journey.v1'
const previousIntroKey = 'windtrace.opening.seen.v1'

export type JourneySave = {
  seed: number
  position: [number, number]
  yaw: number
  facing: number
  pitch: number
  firstPerson: boolean
  hp: number
  elapsed: number
  level: number
  xp: number
  totalXp: number
  pendingUpgrades: number
  owned: SkillId[]
  parries: number
  counters: number
  tutorialReleased: boolean
  defeated: number[]
  techniques?: Technique[]
  breath?: BreathSave
  wind?: WindSave

  foes: number[]
  completed: boolean
}

export function summarizeJourney(save: JourneySave | null) {
  if (!save) return null
  return { level: save.level, kills: save.defeated.length, total: totalFoes,
    region: camps[closestCamp(...save.position)].name, completed: save.completed }
}

export type JourneyResult = {
  outcome: 'won' | 'lost'
  elapsed: number
  kills: number
  parries: number
}

const trialBestKey = 'windtrace.parry.best.v1'
const previousThresholds = [50, 80, 110, 150] as const
const legacyAppendedScouts = 2

function numberIn(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
}

function whole(value: unknown, high = Number.MAX_SAFE_INTEGER): value is number {
  return numberIn(value, 0, high) && Number.isInteger(value)
}

export function decodeJourney(value: unknown, legacy = false): JourneySave | null {
  const s = record(value)
  const { seed, position, yaw, facing, pitch, firstPerson, hp, elapsed, level, xp, parries, counters, tutorialReleased, foes } = s
  const totalXp = legacy ? s.earned : s.totalXp
  const storedCurve = Array.isArray(s.techniques) ? thresholds : previousThresholds
  if (
    !whole(seed, 0xffffffff) ||
    !Array.isArray(position) || position.length !== 2 ||
    !numberIn(position[0], -89, 89) || !numberIn(position[1], -89, 89) ||
    !numberIn(yaw, -Math.PI, Math.PI) || !numberIn(pitch, -1.22, 1.22) ||
    (!legacy && !numberIn(facing, -Math.PI, Math.PI)) ||
    typeof firstPerson !== 'boolean' || !whole(hp, TUNE.health) || hp === 0 ||
    !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
    !whole(level, thresholds.length + 1) || level < 1 ||
    !whole(xp) || !whole(totalXp) || xp > totalXp ||
    (level <= storedCurve.length && xp >= storedCurve[level - 1]) ||
    !whole(parries) || !whole(counters) ||
    !Array.isArray(foes) || (foes.length !== totalFoes && foes.length !== totalFoes + legacyAppendedScouts) || !foes.every((n: unknown) => whole(n, 10000))
  ) return null
  const currentFoes = foes.slice(0, totalFoes)
  if (foes.length > totalFoes) {
    let appendedScout = totalFoes
    for (let i = 0; i < totalFoes; i++) {
      if (fixedPosts[i].post[0] === 'wisp')
        currentFoes[i] = Math.min(currentFoes[i], foes[appendedScout++])
    }
  }
  const killed = currentFoes.flatMap((hp, index) => hp === 0 ? [index + 1] : [])
  const savedKills = foes.flatMap((hp, index) => hp === 0 ? [index + 1] : [])
  const defeated = legacy ? savedKills : s.defeated
  const pendingUpgrades = legacy ? 0 : s.pendingUpgrades
  const owned = legacy ? (parries > 0 ? ['wind-slash'] : []) : s.owned
  const completed = killed.includes(bossId)
  if (!Array.isArray(defeated) || new Set(defeated).size !== savedKills.length ||
      defeated.length !== savedKills.length || !savedKills.every((id) => defeated.includes(id)) ||
      (!legacy && (typeof s.completed !== 'boolean' || s.completed !== completed)) ||
      !whole(pendingUpgrades, level - 1) || !Array.isArray(owned) ||
      owned.some((skill) => skill !== 'wind-slash') || new Set(owned).size !== owned.length) return null

  const savedBreath = record(s.breath)
  const breath = whole(savedBreath.charges, duelRules.maxBreaths) && whole(savedBreath.wind, 99) &&
    whole(savedBreath.kills, 3) && whole(savedBreath.parries, 2)
    ? { charges: savedBreath.charges, wind: savedBreath.wind, kills: savedBreath.kills, parries: savedBreath.parries } : undefined
  const growth = new Growth()
  growth.restore(totalXp, Array.isArray(s.techniques) ? s.techniques.filter(isTechnique) : [])
  const wind = decodeWind(s.wind)
  return {
    seed, position: [position[0], position[1]], yaw, pitch, firstPerson, hp, elapsed,
    facing: numberIn(facing, -Math.PI, Math.PI) ? facing : deltaAngle(0, yaw + Math.PI),
    level: growth.level, xp: growth.xp, totalXp, pendingUpgrades: growth.pending, owned: [...owned], parries, counters,
    ...(Array.isArray(s.techniques) ? { techniques: [...growth.selections] } : {}),
    ...(wind ? { wind } : {}),
    tutorialReleased: tutorialReleased === true, defeated: killed, foes: [...currentFoes], completed,
    ...(breath ? { breath } : {}),

  }
}

function decodeResult(value: unknown): JourneyResult | null {
  const { outcome, elapsed, kills, parries } = record(value)
  if ((outcome !== 'won' && outcome !== 'lost') ||
      !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
      !whole(kills, totalFoes + legacyAppendedScouts) || !whole(parries)) return null
  return { outcome, elapsed, kills: Math.min(kills, totalFoes), parries }
}

export class JourneyStore {
  checkpoint: JourneySave | null = null
  result: JourneyResult | null = null
  seenOpening = false
  trialBest = 0
  status: 'saved' | 'memory' | 'conflict' = 'saved'
  private raw: string | null = null
  private legacy = false

  constructor(private storage: BrowserStorage | null | undefined = availableStorage()) {
    this.refresh()
    this.seenOpening = read(storage, introKey) === '1' || read(storage, previousIntroKey) === '1'
    const best = Number(read(storage, trialBestKey))
    this.trialBest = whole(best) ? best : 0

    if (!storage) this.status = 'memory'
  }

  private persisted() {
    const fresh = read(this.storage, saveKey)
    return fresh !== null ? { raw: fresh, legacy: false }
      : { raw: read(this.storage, previousSaveKey), legacy: true }
  }

  refresh() {
    const current = this.persisted()
    if (this.status === 'memory' && current.raw === this.raw && current.legacy === this.legacy) return
    this.raw = current.raw
    this.legacy = current.legacy
    const data = parse(current.raw)
    this.checkpoint = data.version === 1 ? decodeJourney(data.checkpoint, current.legacy) : null
    this.result = data.version === 1 ? decodeResult(data.result) : null
    if (this.storage) this.status = 'saved'
  }

  rememberOpening() {
    this.seenOpening = true
    write(this.storage, introKey, '1')
  }

  rememberTrialBest(best: number) {
    if (best <= this.trialBest) return
    const stored = Number(read(this.storage, trialBestKey))
    this.trialBest = Math.max(best, whole(stored) ? stored : 0)
    write(this.storage, trialBestKey, String(this.trialBest))
  }

  save(checkpoint: JourneySave, replace = false) {
    const decoded = decodeJourney(checkpoint)
    return decoded !== null && this.commit(decoded, this.result, replace)
  }

  settle(result: JourneyResult, checkpoint = this.checkpoint) {
    return this.commit(checkpoint, result, false)
  }

  clear(replace = false) {
    const current = this.persisted()
    if (!replace && (current.raw !== this.raw || current.legacy !== this.legacy)) {
      this.refresh()
      this.status = 'conflict'
      return false
    }
    if (this.storage?.removeItem) {
      try {
        this.storage.removeItem(previousSaveKey)
        this.storage.removeItem(saveKey)
        this.checkpoint = this.result = null
        this.raw = null
        this.legacy = true
        this.status = 'saved'
        return true
      } catch { /* A tombstone can still work when removal is blocked. */ }
    }
    this.commit(null, null, true)
    return this.status === 'saved'
  }

  private commit(checkpoint: JourneySave | null, result: JourneyResult | null, replace: boolean) {
    const current = this.persisted()
    if (current.raw !== this.raw || current.legacy !== this.legacy) {
      this.refresh()
      if (!replace) {
        this.status = 'conflict'
        return false
      }
    }
    const encoded = JSON.stringify({ version: 1, checkpoint, result })
    const written = write(this.storage, saveKey, encoded)
    this.checkpoint = checkpoint
    this.result = result
    this.status = written ? 'saved' : 'memory'
    if (written) {
      this.raw = encoded
      this.legacy = false
    }
    return true
  }
}
